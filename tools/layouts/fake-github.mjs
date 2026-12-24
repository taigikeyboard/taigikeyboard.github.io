import assert from 'node:assert/strict';

// An in-memory GitHub for the Worker: the tests (worker.test.mjs) and the local preview
// (preview.mjs) run the real Worker against it. Git objects are refs → commits → trees
// (maps of path → text); only the calls the Worker makes are there, and anything else fails.

export const REPO = 'taigikeyboard/taigikeyboard.github.io';
export const RECORDS_URL = 'https://taigikeyboard.tw/layout/records.json';

// A throwaway GitHub App key: the fake GitHub accepts any signed JWT.
export async function pkcs8Pem() {
  const { privateKey } = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign']);
  return `-----BEGIN PRIVATE KEY-----\n${Buffer.from(await crypto.subtle.exportKey('pkcs8', privateKey)).toString('base64')}\n-----END PRIVATE KEY-----\n`; // gitleaks:allow (made on the spot, opens nothing)
}

// `records`: what RECORDS_URL serves; `files`: path → text on main. `gh.user` is who GitHub's /user names.
export function fakeGitHub(records, files = {}) {
  const trees = new Map([['t0', new Map(Object.entries(files))]]);
  const commits = new Map([['c0', { tree: 't0', parents: [] }]]);
  const refs = new Map([['main', 'c0']]);
  const gh = {
    user: { id: 583231, login: 'octocat' },
    pulls: [],
    calls: [],
    revoked: [],
    // what enablePullRequestAutoMerge answers with, when it fails
    autoMergeError: null,
    // commits whose checks passed: GitHub refuses to turn auto-merge on there
    checked: new Set(),
    refs,
    // a branch's files, and its newest commit
    files: (branch) => trees.get(commits.get(refs.get(branch)).tree),
    commit: (branch) => commits.get(refs.get(branch)),
    // merges a pull request whose branch is on top of main (as CI and the maintainer do)
    merge(number) {
      const pr = gh.pulls[number - 1];
      refs.set('main', refs.get(pr.branch));
      refs.delete(pr.branch);
      pr.state = 'merged';
    },
    // someone else changes main
    write(path, text) {
      const tree = new Map(gh.files('main'));
      if (text === null) tree.delete(path);
      else tree.set(path, text);
      trees.set(`t${trees.size}`, tree);
      commits.set(`c${commits.size}`, { tree: `t${trees.size - 1}`, parents: [refs.get('main')] });
      refs.set('main', `c${commits.size - 1}`);
    },
  };
  const reply = (status, data) => new Response(data === undefined ? null : JSON.stringify(data), { status });
  const target = (sha) => ({ target: { oid: sha, committedDate: commits.get(sha).date, tree: { oid: commits.get(sha).tree } } });
  const read = (expression) => {
    const [sha, path] = expression.split(':');
    return trees.get(commits.get(sha).tree).get(path);
  };
  const ahead = (branch) => {
    let count = 0;
    for (let sha = refs.get(branch); sha && sha !== 'c0' && !refs.get('main').includes(sha); [sha] = commits.get(sha).parents) count += 1;
    return count;
  };

  function graphql({ operationName, query, variables }) {
    assert.match(query, new RegExp(`^(query|mutation) ${operationName}\\b`));
    if (operationName === 'NoAutoMerge') {
      gh.pulls.find(({ nodeId }) => nodeId === variables.pullRequest).autoMerge = false;
      return { data: {} };
    }
    if (operationName === 'AutoMerge') {
      if (gh.autoMergeError) return { errors: [{ message: gh.autoMergeError }] };
      const pr = gh.pulls.find(({ nodeId }) => nodeId === variables.pullRequest);
      assert.equal(variables.head, refs.get(pr.branch), 'expectedHeadOid must be the head');
      if (gh.checked.has(variables.head)) return { errors: [{ message: 'Pull request Pull request is in clean status' }] };
      pr.autoMerge = true;
      return { data: {} };
    }
    assert.deepEqual([variables.owner, variables.name], REPO.split('/'));
    const repository = {};
    if (operationName === 'PullRequests') {
      assert.equal(variables.base, 'refs/heads/main');
      const newest = gh.pulls.toReversed();
      const open = newest.filter(({ state }) => state === 'open');
      const start = Number(variables.after ?? 0);
      repository.base = target(refs.get('main'));
      repository.recent = { nodes: newest.slice(0, 100).map((pr) => ({ createdAt: pr.createdAt, headRefName: pr.branch, isCrossRepository: Boolean(pr.fork) })) };
      repository.open = {
        pageInfo: { hasNextPage: start + 100 < open.length, endCursor: String(start + 100) },
        nodes: open.slice(start, start + 100).map((pr) => ({
          id: pr.nodeId,
          number: pr.number,
          url: pr.url,
          headRefName: pr.branch,
          isCrossRepository: Boolean(pr.fork),
          mergeable: pr.conflicting ? 'CONFLICTING' : 'MERGEABLE',
          autoMergeRequest: pr.autoMerge ? { enabledAt: pr.createdAt } : null,
          commits: { totalCount: ahead(pr.branch) },
          headRef: refs.has(pr.branch) ? target(refs.get(pr.branch)) : null,
        })),
      };
    } else if (operationName === 'Edits') {
      const [sha, folder] = variables.folder.split(':');
      const entries = [...trees.get(commits.get(sha).tree)].filter(([path]) => path.startsWith(`${folder}/`)).map(([path, text]) => ({ name: path.slice(folder.length + 1), object: { text } }));
      repository.object = entries.length > 0 ? { entries } : null;
    } else if (operationName === 'Files') {
      for (const [name, expression] of Object.entries(variables).filter(([key]) => /^e\d+$/.test(key))) {
        const text = read(expression);
        repository[name] = text === undefined ? null : { text };
      }
    } else assert.fail(`fake GitHub: unknown operation ${operationName}`);
    return { data: { repository } };
  }

  gh.fetch = async (input, { method = 'GET', headers = {}, body: text } = {}) => {
    if (String(input) === RECORDS_URL) return reply(200, records);
    const { host, pathname } = new URL(input);
    const body = text && JSON.parse(text);
    gh.calls.push(`${method} ${pathname}`);
    if (host === 'github.com' && pathname === '/login/oauth/access_token') {
      return reply(200, body.code === 'good' && body.code_verifier ? { access_token: 'user-token' } : { error: 'bad_verification_code' });
    }
    if (pathname.startsWith('/applications/') && pathname.endsWith('/token') && method === 'DELETE') {
      assert.match(headers.Authorization, /^Basic /);
      gh.revoked.push(body.access_token);
      return reply(204);
    }
    if (pathname === '/user') return headers.Authorization === 'Bearer user-token' ? reply(200, gh.user) : reply(401, {});
    if (pathname === `/repos/${REPO}/installation`) return reply(200, { id: 42 });
    if (pathname === '/app/installations/42/access_tokens') {
      assert.deepEqual(body, { repositories: ['taigikeyboard.github.io'], permissions: { contents: 'write', pull_requests: 'write' } });
      return reply(201, { token: 'inst-token', expires_at: new Date(Date.now() + 3600_000).toISOString() });
    }
    assert.equal(headers.Authorization, 'Bearer inst-token', `${method} ${pathname} must use the installation token`);
    if (pathname === '/graphql') return reply(200, graphql(body));

    const path = pathname.slice(`/repos/${REPO}`.length);
    if (method === 'POST' && path === '/git/trees') {
      const tree = new Map(trees.get(body.base_tree));
      for (const item of body.tree) {
        tree.set(item.path, item.content);
      }
      const sha = `t${trees.size}`;
      trees.set(sha, tree);
      return reply(201, { sha });
    }
    if (method === 'POST' && path === '/git/commits') {
      const sha = `c${commits.size}`;
      commits.set(sha, { ...body, date: new Date().toISOString() });
      return reply(201, { sha });
    }
    if (method === 'POST' && path === '/git/refs') {
      const branch = body.ref.replace('refs/heads/', '');
      if (refs.has(branch)) return reply(422, { message: 'Reference already exists' });
      refs.set(branch, body.sha);
      return reply(201, {});
    }
    if (method === 'POST' && path === '/pulls') {
      assert.ok(refs.has(body.head) && body.base === 'main');
      const number = gh.pulls.length + 1;
      const pr = { number, nodeId: `PR_${number}`, url: `https://github.com/${REPO}/pull/${number}`, branch: body.head, title: body.title, body: body.body, state: 'open', autoMerge: false, createdAt: new Date().toISOString() };
      gh.pulls.push(pr);
      return reply(201, { number, node_id: pr.nodeId, html_url: pr.url });
    }
    const branch = /^\/git\/refs\/heads\/(.+)$/.exec(path)?.[1];
    if (branch && !refs.has(branch)) return reply(422, { message: 'Reference does not exist' });
    if (branch && method === 'PATCH') {
      if (!body.force && commits.get(body.sha).parents[0] !== refs.get(branch)) return reply(422, { message: 'Update is not a fast forward' });
      refs.set(branch, body.sha);
      return reply(200, {});
    }
    if (branch && method === 'DELETE') {
      refs.delete(branch);
      return reply(204);
    }
    const [, number] = /^\/pulls\/(\d+)$/.exec(path) ?? [];
    if (number && method === 'PATCH') {
      gh.pulls[number - 1].state = body.state;
      return reply(200, {});
    }
    return reply(404, { message: `fake GitHub: no route ${method} ${pathname}` });
  };
  return gh;
}
