// CI gate for a pull request's layout edits: whether the files read, and who may change them.
//
//   node validate.mjs --records RECORDS.json --base <sha> --head <sha>   # mode from the PR_* env
//
// Run from the base revision's checkout with the head checkout as the working directory, so a pull
// request cannot change the code that judges it. A contributor's own delete merges by itself once the
// `build` job, this step included, passes (docs/layouts.md).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { EDITS_DIR, NOREPLY_RE, parseEditPath, readEdit } from '../../assets/layout-record.js';
import { applyEdits, readEdits, repeats } from './edits.mjs';

// The GitHub App's bot login: only its pull requests count as a contributor's.
const APP_LOGIN = 'taigikeyboard-layout[bot]';
const DELETE_PREFIX = 'layout-delete/';
const TRUSTED_ASSOCIATIONS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);

// delete: opened by the GitHub App from a layout-delete/* branch → marks one layout of its author's as
//   deleted and nothing else; the only kind that merges without the maintainer.
// edit: opened by the GitHub App from any other branch of this repository → ownership checks.
// member: opened by someone with write access → the files must read, the merge is the review.
// outside: anyone else → may not change layout-edits/; edits come through the site.
export function pullRequestMode({ author, association, headRepo, repo, headRef }) {
  if (author === APP_LOGIN && headRepo === repo) return headRef?.startsWith(DELETE_PREFIX) ? 'delete' : 'edit';
  return TRUSTED_ASSOCIATIONS.has(association) ? 'member' : 'outside';
}

const git = (root, args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });

// `git … --name-status -z` output → [{ status, path }], renames split into delete + add.
function nameStatus(root, args) {
  const fields = git(root, [...args, '--name-status', '--no-renames', '-z']).split('\0').filter(Boolean);
  return Array.from({ length: fields.length / 2 }, (_, i) => ({ status: fields[2 * i], path: fields[2 * i + 1] }));
}

const editAt = (root, revision, path) => readEdit(git(root, ['show', `${revision}:${path}`]));

// One change by account `author`: only the contributor's own layouts, by the first submission's record.
function changeErrors(root, sha, author, owners, { status, path }) {
  const say = (text) => [`${sha}: ${path} ${text}`];
  const id = parseEditPath(path);
  if (id === null) return say('is not a layout edit: a contributor changes nothing else');
  if (status !== 'A' && status !== 'M') return say(`has change type ${status}`);
  if (!owners.has(id)) return say('names no submitted layout');
  if (owners.get(id) !== author) return say(`belongs to account ${owners.get(id)}, not to the commit author ${author}`);
  return status === 'M' && editAt(root, `${sha}^`, path).deleted ? say('is deleted already') : [];
}

// Pull request checks over base..head, per mode → { errors, changed: paths }.
export function validatePullRequest(root, base, head, mode, records) {
  const changes = nameStatus(root, ['diff', `${base}...${head}`]);
  const changed = changes.map(({ path }) => path);
  if (mode === 'member') return { errors: [], changed };
  if (mode === 'outside') return { errors: changed.filter((path) => path.startsWith(`${EDITS_DIR}/`)).map((path) => `${path}: layouts change only through the site`), changed };
  const owners = new Map(records.map(({ number, contributorId }) => [String(number), contributorId]));
  // One line per commit, oldest first: sha, parent shas, author email.
  const commits = git(root, ['log', '--reverse', '--format=%H%x00%P%x00%ae', `${base}..${head}`]).split('\n').filter(Boolean).map((line) => line.split('\0'));
  const errors = commits.flatMap(([sha, parents, email]) => {
    if (parents.includes(' ')) return [`${sha}: a contributor's pull request has no merge commits`];
    const match = NOREPLY_RE.exec(email);
    if (!match) return [`${sha}: author ${email} is not <id>+<login>@users.noreply.github.com`];
    return nameStatus(root, ['diff-tree', '--no-commit-id', '-r', sha]).flatMap((change) => changeErrors(root, sha, Number(match[1]), owners, change));
  });
  const deletes = ({ status, path }) => status !== 'D' && parseEditPath(path) !== null && editAt(root, head, path).deleted;
  if (mode === 'delete' && (commits.length !== 1 || changes.length !== 1 || !deletes(changes[0]))) errors.push('a delete is one commit that marks one layout as deleted');
  return { errors, changed };
}

// The files' errors a pull request answers for: those of the files it changes, and a repeat of a layout
// it changes. A bad file already on main stops the build itself (`make layouts-data`), naming that file.
export const errorsOf = (errors, changed) => errors.filter(({ path, other }) => changed.includes(path) || changed.includes(other));

function main() {
  const { values } = parseArgs({ options: { records: { type: 'string' }, base: { type: 'string' }, head: { type: 'string' } } });
  const records = JSON.parse(readFileSync(values.records, 'utf8'));
  const { env } = process;
  const mode = pullRequestMode({ author: env.PR_AUTHOR, association: env.PR_AUTHOR_ASSOCIATION, headRepo: env.PR_HEAD_REPO, repo: env.GITHUB_REPOSITORY, headRef: env.PR_HEAD_REF });
  const pr = validatePullRequest('.', values.base, values.head, mode, records);
  const tree = readEdits('.');
  const files = errorsOf([...tree.errors, ...repeats(records, applyEdits(records, tree.edits))], pr.changed);
  const errors = [...files.map(({ path, text }) => `${path}: ${text}`), ...pr.errors];
  for (const error of errors) console.error(`::error::${error}`);
  console.log(`${mode} pull request: ${errors.length === 0 ? 'ok' : `${errors.length} errors`}`);
  process.exitCode = errors.length === 0 ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
