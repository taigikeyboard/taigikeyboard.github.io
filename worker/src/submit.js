import { editPath, EDITS_DIR, fromRecord, isLayoutId, issue, layoutIdentity, parseEditPath, prepareForm, readEdit, serializeEdit, withEdit, withoutRepeats } from '../../assets/layout-record.js';
import { api, GitHubError, graphql, installationToken } from './github.js';

// Editing, deleting and listing a contributor's own layouts (docs/layouts.md). A layout is its first
// submission, a record the site publishes at RECORDS_URL, with the edit file on `main` applied. Waiting
// changes are open pull requests, whose branch says it all —
// layout-edit/<account id>/<layout id> (the maintainer merges it) or
// layout-delete/<account id>/<layout id> (merges by itself, so it must never hold anything but a delete).

const EDIT = 'layout-edit';
const DELETE = 'layout-delete';
const BRANCH_RE = new RegExp(`^(${EDIT}|${DELETE})/(\\d+)/([^/]+)$`);
const MAX_COMMITS = 20;
const DAY = 24 * 3600_000;
// open pull requests are read 100 to a page; past this many pages (fork spam) the Worker refuses to
// work rather than miss one
const MAX_PAGES = 3;
// The checks take a minute or two. A delete still open after this long failed them, or GitHub dropped it.
const DELETE_TIME = 15 * 60_000;

const PULL_REQUESTS = `query PullRequests($owner: String!, $name: String!, $base: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    base: ref(qualifiedName: $base) { target { ... on Commit { oid tree { oid } } } }
    recent: pullRequests(first: 100, orderBy: { field: CREATED_AT, direction: DESC }) {
      nodes { createdAt headRefName isCrossRepository }
    }
    open: pullRequests(states: OPEN, first: 100, after: $after, orderBy: { field: CREATED_AT, direction: DESC }) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id
        number
        url
        headRefName
        isCrossRepository
        mergeable
        autoMergeRequest { enabledAt }
        commits { totalCount }
        headRef { target { ... on Commit { oid committedDate tree { oid } } } }
      }
    }
  }
}`;

// Every edit file in a commit, in one call.
const EDITS = `query Edits($owner: String!, $name: String!, $folder: String!) {
  repository(owner: $owner, name: $name) {
    object(expression: $folder) { ... on Tree { entries { name object { ... on Blob { text } } } } }
  }
}`;

// Files by `<commit>:<path>` (variables e0…).
const filesQuery = (count) => {
  const names = Array.from({ length: count }, (_, i) => `e${i}`);
  return `query Files($owner: String!, $name: String!, ${names.map((name) => `$${name}: String!`).join(', ')}) {
  repository(owner: $owner, name: $name) {
${names.map((name) => `    ${name}: object(expression: $${name}) { ... on Blob { text } }`).join('\n')}
  }
}`;
};

const AUTO_MERGE = `mutation AutoMerge($pullRequest: ID!, $head: GitObjectID!) {
  enablePullRequestAutoMerge(input: { pullRequestId: $pullRequest, expectedHeadOid: $head, mergeMethod: MERGE }) { clientMutationId }
}`;

const NO_AUTO_MERGE = `mutation NoAutoMerge($pullRequest: ID!) {
  disablePullRequestAutoMerge(input: { pullRequestId: $pullRequest }) { clientMutationId }
}`;

// A refusal the contributor sees; the site words it from `code`.
export class SubmitError extends Error {
  constructor(status, code, details) {
    super(code);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const commitOf = (ref) => ref?.target && { oid: ref.target.oid, tree: ref.target.tree.oid };

// An edit file, or null for none and for one that does not read (CI reports it).
function readFile(id, text) {
  if (typeof text !== 'string') return null;
  const edit = readEdit(text);
  if (edit.errors.length === 0) return edit;
  console.error(`worker: ${editPath(id)} does not read: ${edit.errors.join('; ')}`);
  return null;
}

// The first submissions. The edge may serve a copy some minutes old: a record never changes, and a
// layout that is not on the site yet cannot be edited yet either.
async function firstSubmissions(env) {
  const response = await fetch(env.RECORDS_URL);
  if (!response.ok) throw new Error(`${env.RECORDS_URL} → ${response.status}`);
  return (await response.json()).map(fromRecord);
}

class Repo {
  constructor(env, token) {
    this.env = env;
    this.token = token;
    [this.owner, this.name] = env.GITHUB_REPO.split('/');
    this.base = env.BASE_BRANCH;
  }

  call(method, path, body) {
    return api(this.token, method, `/repos/${this.owner}/${this.name}${path}`, body);
  }

  query(operationName, query, variables) {
    return graphql(this.token, operationName, query, { owner: this.owner, name: this.name, ...variables });
  }

  // → { base, layouts, open, recent }: main's tip and its layouts [{ id, entry, layout }]; this
  // Worker's open pull requests [{ kind, account, id, nodeId, number, url, branch, commits, head,
  // committedAt, autoMerge, conflicting, file }] with the layout as an edit would leave it as `file`; and its newest
  // ones of any state [{ account, createdAt }].
  async snapshot() {
    const open = [];
    let base;
    let recent;
    let after = null;
    for (let page = 1; ; page++) {
      const { repository } = await this.query('PullRequests', PULL_REQUESTS, { base: `refs/heads/${this.base}`, after });
      base ??= commitOf(repository.base);
      recent ??= repository.recent.nodes.flatMap((pr) => {
        const match = pr.isCrossRepository ? null : BRANCH_RE.exec(pr.headRefName);
        return match ? [{ account: Number(match[2]), createdAt: Date.parse(pr.createdAt) }] : [];
      });
      for (const pr of repository.open.nodes) {
        const match = pr.isCrossRepository ? null : BRANCH_RE.exec(pr.headRefName);
        const head = commitOf(pr.headRef);
        if (!match || !head || !isLayoutId(match[3])) continue;
        open.push({ kind: match[1], account: Number(match[2]), id: match[3], nodeId: pr.id, number: pr.number, url: pr.url, branch: pr.headRefName, commits: pr.commits.totalCount, head, committedAt: Date.parse(pr.headRef.target.committedDate), autoMerge: pr.autoMergeRequest !== null, conflicting: pr.mergeable === 'CONFLICTING' });
      }
      if (!repository.open.pageInfo.hasNextPage) break;
      if (page === MAX_PAGES) throw new Error(`more than ${MAX_PAGES * 100} open pull requests; close some before submissions can resume`);
      after = repository.open.pageInfo.endCursor;
    }
    if (!base) throw new Error(`base branch ${this.base} not found`);
    const waiting = open.filter(({ kind }) => kind === EDIT);
    const [records, folder, files] = await Promise.all([
      firstSubmissions(this.env),
      this.query('Edits', EDITS, { folder: `${base.oid}:${EDITS_DIR}` }),
      waiting.length === 0
        ? null
        : this.query('Files', filesQuery(waiting.length), Object.fromEntries(waiting.map(({ head, id }, i) => [`e${i}`, `${head.oid}:${editPath(id)}`]))),
    ]);
    const edits = new Map((folder.repository.object?.entries ?? []).flatMap(({ name, object }) => {
      const id = parseEditPath(`${EDITS_DIR}/${name}`);
      return id === null ? [] : [[id, readFile(id, object?.text)]];
    }));
    const layouts = withoutRepeats(records.map((file) => withEdit(file, edits.get(file.id))).filter(Boolean));
    waiting.forEach((pr, i) => {
      const edit = readFile(pr.id, files.repository[`e${i}`]?.text);
      const file = layouts.find(({ id }) => id === pr.id);
      pr.file = file && edit ? withEdit(file, edit) : null;
    });
    return { base, layouts, open, recent };
  }

  // One commit by `user` on top of `parent`, writing the layout's edit file. The contributor is
  // the author and is named again in the message, so the credit survives however it is merged.
  async commit(parent, id, text, message, user) {
    const item = { path: editPath(id), mode: '100644', type: 'blob', content: text };
    const tree = await this.call('POST', '/git/trees', { base_tree: parent.tree, tree: [item] });
    const author = { name: user.login, email: `${user.id}+${user.login}@users.noreply.github.com` };
    const { sha } = await this.call('POST', '/git/commits', {
      message: `${message}\n\nCo-authored-by: ${author.name} <${author.email}>`,
      tree: tree.sha,
      parents: [parent.oid],
      author,
    });
    return sha;
  }

  // `branch` at `sha`: new, or moved there when a closed pull request left it behind.
  async putBranch(branch, sha) {
    try {
      await this.call('POST', '/git/refs', { ref: `refs/heads/${branch}`, sha });
    } catch (err) {
      if (!(err instanceof GitHubError && err.status === 422)) throw err;
      await this.moveBranch(branch, sha, true);
    }
  }

  // Without `force`, fast-forward only: a concurrent write to the branch fails instead of being lost.
  moveBranch(branch, sha, force) {
    return this.call('PATCH', `/git/refs/heads/${branch}`, { sha, force });
  }

  async openPullRequest(branch, title, user) {
    // the names people gave stay out of titles and bodies, where "@login" notifies and "fixes #12" closes
    const pr = await this.call('POST', '/pulls', { title, head: branch, base: this.base, body: `Sent by @${user.login} from the layout page.` });
    return { nodeId: pr.node_id, number: pr.number, url: pr.html_url };
  }

  async closePullRequest({ number, branch }) {
    await this.call('PATCH', `/pulls/${number}`, { state: 'closed' });
    await this.call('DELETE', `/git/refs/heads/${branch}`);
  }

  // Lets a delete merge once the required checks pass → whether it will. Any refusal leaves the pull
  // request open, listed as stuck, and deleting again comes back here with a new commit. GitHub also
  // refuses when no required check is outstanding ("clean status").
  async mergeWhenChecked({ nodeId, number }, head) {
    try {
      await this.query('AutoMerge', AUTO_MERGE, { pullRequest: nodeId, head });
      return true;
    } catch (err) {
      console.error(`worker: pull request #${number}: auto-merge not turned on: ${err.message}`);
      return false;
    }
  }

  // A review covers what the pull request held then: a later edit never rides on an auto-merge the
  // maintainer turned on. A failure here stops the edit.
  async stopAutoMerge({ nodeId, autoMerge }) {
    if (autoMerge) await this.query('NoAutoMerge', NO_AUTO_MERGE, { pullRequest: nodeId });
  }
}

const openRepo = async (env) => new Repo(env, await installationToken(env));

// A missing or malformed cap is a deployment error: fail closed rather than run uncapped.
function cap(env, name) {
  const value = Number(env[name]);
  if (!Number.isInteger(value) || value < 1) throw new Error(`${name} is not a positive whole number: ${env[name]}`);
  return value;
}

// Pull requests of any state count: withdrawing one frees its open slot, so the open ones alone
// would not stop an account that sends and withdraws in a loop.
function checkDailyCap(env, user, { recent }, now) {
  const today = recent.filter(({ account, createdAt }) => account === user.id && now - createdAt < DAY);
  if (today.length >= cap(env, 'CAP_PER_DAY')) throw new SubmitError(429, 'cap_day');
}

function checkCaps(env, user, state, now) {
  const waiting = state.open.filter(({ kind }) => kind === EDIT);
  if (waiting.filter(({ account }) => account === user.id).length >= cap(env, 'CAP_PER_CONTRIBUTOR')) throw new SubmitError(429, 'cap_contributor');
  if (waiting.length >= cap(env, 'CAP_TOTAL')) throw new SubmitError(429, 'cap_total');
  checkDailyCap(env, user, state, now);
}

// Refuses a layout that is on the site or waiting under another id.
function refuseRepeated({ layouts, open }, layout, ownId) {
  const identity = layoutIdentity(layout);
  const held = [...layouts, ...open.map(({ file }) => file)].find((file) => file && file.id !== ownId && layoutIdentity(file.layout) === identity);
  if (held) throw new SubmitError(409, 'repeated');
}

function readForm(body) {
  const { issues, layout, ...fields } = prepareForm(body);
  if (issues.length > 0) throw new SubmitError(400, 'invalid', { issues });
  return { layout, fields };
}

function readId(body) {
  if (!isLayoutId(body.id)) throw new SubmitError(400, 'invalid', { issues: [issue('id', 'not_layout_id')] });
  return body.id;
}

// Layout `id`: published, submission (its waiting edit) and deletion (its waiting delete). Refuses
// anyone but the contributor, by account id.
function ownLayout({ layouts, open }, user, id) {
  const published = layouts.find((file) => file.id === id);
  if (!published) throw new SubmitError(404, 'not_found');
  if (published.entry.contributor_id !== user.id) throw new SubmitError(403, 'not_yours');
  const requests = open.filter((pr) => pr.id === id && pr.account === user.id);
  return { published, submission: requests.find(({ kind }) => kind === EDIT) ?? null, deletion: requests.find(({ kind }) => kind === DELETE) ?? null };
}

// A delete that will not merge by itself as it stands.
const isStuck = ({ autoMerge, conflicting, committedAt }, now) => !autoMerge || conflicting || now - committedAt > DELETE_TIME;

const answer = (id, state, pr) => ({ id, state, pullRequest: pr && { number: pr.number, url: pr.url } });

export async function editLayout(env, user, body, now = Date.now()) {
  const id = readId(body);
  const { layout, fields } = readForm(body);
  const repo = await openRepo(env);
  const state = await repo.snapshot();
  const { published, submission, deletion } = ownLayout(state, user, id);
  if (deletion) throw new SubmitError(409, 'being_deleted');
  const text = serializeEdit(fields);
  if (text === serializeEdit((submission?.file ?? published).entry)) throw new SubmitError(400, 'unchanged');
  refuseRepeated(state, layout, id);
  const title = `Edit layout ${id}`;
  // an edit of a waiting edit is one more commit on its pull request, or, when main has changed under
  // it, one new commit on the current main
  if (submission) {
    if (!submission.conflicting && submission.commits >= MAX_COMMITS) throw new SubmitError(429, 'cap_contributor');
    await repo.stopAutoMerge(submission);
    await repo.moveBranch(submission.branch, await repo.commit(submission.conflicting ? state.base : submission.head, id, text, title, user), submission.conflicting);
    return answer(id, 'edited', submission);
  }
  checkCaps(env, user, state, now);
  const branch = `${EDIT}/${user.id}/${id}`;
  await repo.putBranch(branch, await repo.commit(state.base, id, text, title, user));
  return answer(id, 'edited', await repo.openPullRequest(branch, title, user));
}

// A delete that is on its way is left alone, so asking again starts no new checks. One that got stuck
// is rebuilt on the current main, whatever stopped it: a new commit runs the checks again, and GitHub
// turns auto-merge on only while they are outstanding. A waiting edit is closed after the delete
// exists, so a failure in between loses nothing.
export async function deleteLayout(env, user, body, now = Date.now()) {
  const id = readId(body);
  const repo = await openRepo(env);
  const state = await repo.snapshot();
  const { submission, deletion } = ownLayout(state, user, id);
  let pr = deletion;
  let merging = deletion !== null && !isStuck(deletion, now);
  if (!merging) {
    const branch = `${DELETE}/${user.id}/${id}`;
    const title = `Delete layout ${id}`;
    if (!deletion) checkDailyCap(env, user, state, now);
    const head = await repo.commit(state.base, id, serializeEdit(null), title, user);
    if (deletion) await repo.moveBranch(branch, head, true);
    else {
      await repo.putBranch(branch, head);
      pr = await repo.openPullRequest(branch, title, user);
    }
    merging = (deletion?.autoMerge ?? false) || (await repo.mergeWhenChecked(pr, head));
  }
  if (submission) await repo.closePullRequest(submission);
  return answer(id, merging ? 'deleting' : 'stuck', pr);
}

// Takes back a waiting edit; what is published stays.
export async function withdraw(env, user, body) {
  const id = readId(body);
  const repo = await openRepo(env);
  const { submission } = ownLayout(await repo.snapshot(), user, id);
  if (submission) await repo.closePullRequest(submission);
  return answer(id, 'published', null);
}

// The contributor's own layouts, newest first: [{ id, state, entry, pullRequest }], `state` being
// published, edited (an edit waiting; `entry` is the edit), deleting, or stuck (a delete that needs
// asking for again).
export async function listOwn(env, user, now = Date.now()) {
  const state = await (await openRepo(env)).snapshot();
  return state.layouts
    .filter(({ entry }) => entry.contributor_id === user.id)
    .sort((a, b) => Number(b.id) - Number(a.id))
    .map(({ id, entry }) => {
      const { submission, deletion } = ownLayout(state, user, id);
      if (deletion) return { ...answer(id, isStuck(deletion, now) ? 'stuck' : 'deleting', deletion), entry };
      return { ...answer(id, submission ? 'edited' : 'published', submission), entry: submission?.file?.entry ?? entry };
    });
}
