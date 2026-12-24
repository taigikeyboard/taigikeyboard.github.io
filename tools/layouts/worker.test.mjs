import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { readEdit, serializeEdit } from '../../assets/layout-record.js';
import { clearTokenCache } from '../../worker/src/github.js';
import worker from '../../worker/src/index.js';
import { sign } from '../../worker/src/session.js';
import { fakeGitHub, pkcs8Pem, RECORDS_URL, REPO } from './fake-github.mjs';
import { formOf, LAYOUT, recordOf, shareCode } from './fixtures.mjs';

const API = 'https://layout-api.taigikeyboard.tw';
const SITE = 'https://taigikeyboard.tw';
const OCTOCAT = { id: 583231, login: 'octocat' };
const MALLORY = { id: 99, login: 'mallory' };
// one of octocat's, one of mallory's and six of hubot's, newest first
const RECORDS = [recordOf(), recordOf({ number: 9, contributor: 'mallory', contributorId: 99, layout: { ...LAYOUT, name: 'nine' } }), ...Array.from({ length: 6 }, (_, i) => recordOf({ number: 8 - i, contributor: 'hubot', contributorId: 5, layout: { ...LAYOUT, name: `hubot ${i}` } }))];
const HUBOT = { id: 5, login: 'hubot' };
const FILE = 'layout-edits/1494.json';
const realFetch = globalThis.fetch;
const realError = console.error;
const pem = await pkcs8Pem();
let env;
let gh;
let log;

beforeEach(() => {
  const limiter = () => ({ limit: async () => ({ success: true }) });
  env = {
    GITHUB_CLIENT_ID: 'Iv1.test', GITHUB_CLIENT_SECRET: 's', GITHUB_APP_PRIVATE_KEY: pem, SESSION_KEY: 'k'.repeat(32), GITHUB_REPO: REPO, BASE_BRANCH: 'main', SITE_ORIGIN: SITE, RECORDS_URL,
    CAP_PER_CONTRIBUTOR: '5', CAP_TOTAL: '100', CAP_PER_DAY: '20', WRITE_LIMITER: limiter(), READ_LIMITER: limiter(),
  };
  log = [];
  console.error = (line) => log.push(line);
  clearTokenCache();
  gh = fakeGitHub(RECORDS);
  globalThis.fetch = gh.fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  console.error = realError;
});

const session = async (user, exp = Math.floor(Date.now() / 1000) + 60) => `__Host-session=${await sign(env.SESSION_KEY, '__Host-session', { ...user, exp })}`;
const get = (path, headers = {}) => worker.fetch(new Request(`${API}${path}`, { headers }), env);
async function post(path, body, user = OCTOCAT, headers = {}) {
  const response = await worker.fetch(new Request(`${API}${path}`, { method: 'POST', headers: { Origin: SITE, ...(user && { Cookie: await session(user) }), ...headers }, body: JSON.stringify(body) }), env);
  return { status: response.status, ...(await response.json()) };
}
const mine = async (user = OCTOCAT) => (await (await get('/mine', { Cookie: await session(user) })).json()).layouts;
const states = async (user) => (await mine(user)).map(({ id, state }) => [id, state]);
const edit = (n, changes) => ({ id: '1494', ...formOf(n), ...changes });
const setCookies = (response) => response.headers.getSetCookie();

// Sign-in

async function signIn({ path = '/en/layout/', code = 'good', state } = {}) {
  const login = await get(`/login?return=${encodeURIComponent(path)}`);
  const authorize = new URL(login.headers.get('Location'));
  assert.equal(authorize.searchParams.get('code_challenge_method'), 'S256');
  const oauth = setCookies(login)[0].split(';')[0];
  return get(`/callback?code=${code}&state=${state ?? authorize.searchParams.get('state')}`, { Cookie: oauth });
}

test('sign-in sets the session, gives the token back and returns to the page', async () => {
  const response = await signIn({ path: '/en/layout/1494/#edit-1494' });
  assert.equal(response.headers.get('Location'), `${SITE}/en/layout/1494/#edit-1494`);
  const cookie = setCookies(response).find((value) => value.startsWith('__Host-session='));
  assert.match(cookie, /; Path=\/; Max-Age=86400; HttpOnly; Secure; SameSite=Lax$/);
  assert.deepEqual(gh.revoked, ['user-token']);
  assert.deepEqual(await (await get('/session', { Cookie: cookie.split(';')[0] })).json(), OCTOCAT);
});

test('a forged state, a refused code or a denied consent signs nobody in', async () => {
  for (const attempt of [{ state: 'forged' }, { code: 'bad' }, { code: '' }]) {
    const response = await signIn(attempt);
    assert.equal(response.status, 302);
    assert.ok(!setCookies(response).some((value) => value.startsWith('__Host-session=')));
  }
});

test('sign-in never leaves the site', async () => {
  for (const path of ['https://evil.example/', '//evil.example/', '/layout/../x/', '/layout//evil.example/', '/layout/\\evil.example/', '/other/', '/layout/@evil', '/fr/layout/', '']) {
    assert.equal((await signIn({ path })).headers.get('Location'), `${SITE}/layout/`, path);
  }
});

test('writes need the site as origin and a valid session', async () => {
  assert.equal((await post('/delete', { id: '1494' }, OCTOCAT, { Origin: 'https://evil.example' })).error, 'forbidden_origin');
  assert.equal((await post('/delete', { id: '1494' }, null)).status, 401);
  assert.equal((await post('/delete', { id: '1494' }, null, { Cookie: await session(OCTOCAT, 1) })).status, 401);
  // a value signed for the sign-in attempt is no session
  const oauth = await sign(env.SESSION_KEY, '__Host-oauth', { ...OCTOCAT, exp: 1e10 });
  assert.equal((await post('/delete', { id: '1494' }, null, { Cookie: `__Host-session=${oauth}` })).status, 401);
  assert.deepEqual(gh.calls, []);
});

test('a rate-limited account is refused before GitHub is called; a missing limiter fails closed', async () => {
  env.WRITE_LIMITER = { limit: async ({ key }) => ({ success: key !== '583231' }) };
  assert.equal((await post('/edit', edit(1))).error, 'too_fast');
  delete env.WRITE_LIMITER;
  assert.equal((await post('/edit', edit(1))).status, 502);
  assert.deepEqual(gh.calls, []);
});

// Editing

test('an edit is one commit by the contributor on a pull request that waits', async () => {
  const { status, state, pullRequest } = await post('/edit', edit(1));
  assert.deepEqual([status, state, pullRequest.number], [200, 'edited', 1]);
  const [pr] = gh.pulls;
  assert.deepEqual([pr.branch, pr.autoMerge, pr.state], ['layout-edit/583231/1494', false, 'open']);
  const commit = gh.commit(pr.branch);
  assert.deepEqual(commit.author, { name: 'octocat', email: '583231+octocat@users.noreply.github.com' });
  assert.match(commit.message, /\n\nCo-authored-by: octocat <583231\+octocat@users\.noreply\.github\.com>$/);
  assert.deepEqual([...gh.files(pr.branch)], [[FILE, serializeEdit(formOf(1))]]);
  assert.equal(gh.files('main').size, 0);
  const [layout] = await mine();
  assert.deepEqual([layout.state, layout.entry.name, layout.entry.submitted], ['edited', 'layout 1', '2026-12-24']);
  gh.merge(1);
  assert.deepEqual((await mine()).map(({ state: now, entry }) => [now, entry.name]), [['published', 'layout 1']]);
});

test('the next edit joins the one that waits', async () => {
  await post('/edit', edit(1));
  assert.deepEqual([(await post('/edit', edit(2))).pullRequest.number, gh.pulls.length, (await mine())[0].entry.name], [1, 1, 'layout 2']);
  assert.equal((await post('/edit', edit(2))).error, 'unchanged');
});

test('sending the layout as it is changes nothing', async () => {
  assert.equal((await post('/edit', { id: '1494', name: '我 ê 齒盤', description: '說明\n第二段', code: shareCode(LAYOUT) })).error, 'unchanged');
});

test('what a contributor typed stays out of the pull request text', async () => {
  await post('/edit', edit(1, { name: '@everyone fixes #1' }));
  assert.ok(!`${gh.pulls[0].title}${gh.pulls[0].body}`.includes('everyone'));
});

test('a form that does not pass names its fields and never reaches GitHub', async () => {
  const { status, error, issues } = await post('/edit', { id: '1494', name: '', description: 'd', code: 'x' });
  assert.deepEqual([status, error, issues.map(({ field, code }) => `${field} ${code}`)], [400, 'invalid', ['code no_code', 'name empty']]);
  assert.deepEqual(gh.calls, []);
});

test('only the form\'s own fields are written', async () => {
  await post('/edit', edit(1, { contributor_id: 99, deleted: true }));
  assert.deepEqual(readEdit(gh.files('layout-edit/583231/1494').get(FILE)).errors, []);
});

test('a layout that is already there, published or waiting, is refused', async () => {
  assert.equal((await post('/edit', edit(1, { id: '9', code: shareCode(LAYOUT) }), MALLORY)).error, 'repeated');
  await post('/edit', edit(1));
  assert.equal((await post('/edit', edit(1, { id: '9' }), MALLORY)).error, 'repeated');
});

test('caps: open edits per account, and pull requests a day', async () => {
  const ids = ['8', '7', '6', '5', '4', '3'];
  for (const id of ids.slice(0, 5)) assert.equal((await post('/edit', edit(id, { id }), HUBOT)).status, 200);
  assert.equal((await post('/edit', edit(3, { id: '3' }), HUBOT)).error, 'cap_contributor');
  assert.equal((await post('/edit', edit(1))).status, 200);
  env.CAP_PER_DAY = '5';
  // withdrawing one frees its place among the open ones, not among the day's
  await post('/withdraw', { id: '8' }, HUBOT);
  assert.equal((await post('/edit', edit(3, { id: '3' }), HUBOT)).error, 'cap_day');
  gh.pulls.forEach((pr) => (pr.createdAt = '2020-01-01T00:00:00Z'));
  assert.equal((await post('/edit', edit(3, { id: '3' }), HUBOT)).status, 200);
  env.CAP_TOTAL = '';
  assert.equal((await post('/edit', edit(9, { id: '9' }), MALLORY)).status, 502);
});

test('an edit never rides on an auto-merge the maintainer turned on', async () => {
  await post('/edit', edit(1));
  gh.pulls[0].autoMerge = true;
  assert.equal((await post('/edit', edit(2))).status, 200);
  assert.equal(gh.pulls[0].autoMerge, false);
});

test('an edit that conflicts is rebuilt on the current main', async () => {
  await post('/edit', edit(1));
  gh.write(FILE, serializeEdit(formOf(5)));
  gh.pulls[0].conflicting = true;
  await post('/edit', edit(2));
  assert.deepEqual([gh.commit('layout-edit/583231/1494').parents, gh.pulls.length], [[gh.refs.get('main')], 1]);
});

test('withdrawing an edit leaves the published layout', async () => {
  await post('/edit', edit(1));
  assert.equal((await post('/withdraw', { id: '1494' }, MALLORY)).status, 403);
  assert.equal((await post('/withdraw', { id: '1494' })).state, 'published');
  assert.deepEqual([await states(), gh.pulls[0].state], [[['1494', 'published']], 'closed']);
});

test("nobody edits or deletes another contributor's layout", async () => {
  assert.equal((await post('/edit', edit(1), MALLORY)).error, 'not_yours');
  assert.equal((await post('/delete', { id: '1494' }, MALLORY)).error, 'not_yours');
  // the same login on another account is another contributor
  assert.equal((await post('/delete', { id: '1494' }, { id: 77, login: 'octocat' })).error, 'not_yours');
  assert.deepEqual([gh.pulls.length, await states(MALLORY)], [0, [['9', 'published']]]);
});

test('an id that is no layout is refused', async () => {
  for (const id of ['../../x', '', 1494, null, undefined]) assert.equal((await post('/delete', { id })).status, 400, String(id));
  assert.equal((await post('/delete', { id: '77' })).status, 404);
});

test('a renamed account keeps its layouts', async () => {
  assert.equal((await post('/edit', edit(1), { id: 583231, login: 'octodog' })).status, 200);
});

test('without the first submissions nothing is written', async () => {
  env.RECORDS_URL = 'https://api.github.com/user';
  assert.equal((await post('/delete', { id: '1494' })).status, 502);
  assert.equal(gh.pulls.length, 0);
});

// Deleting

test('deleting a layout merges by itself and leaves only the mark', async () => {
  const { state, pullRequest } = await post('/delete', { id: '1494' });
  assert.equal(state, 'deleting');
  const pr = gh.pulls[pullRequest.number - 1];
  assert.deepEqual([pr.branch, pr.autoMerge], ['layout-delete/583231/1494', true]);
  assert.deepEqual(await states(), [['1494', 'deleting']]);
  gh.merge(pullRequest.number);
  assert.deepEqual([...gh.files('main')], [[FILE, serializeEdit(null)]]);
  assert.deepEqual(await states(), []);
  assert.equal((await post('/edit', edit(1))).status, 404);
  // what was deleted may be shared again by anyone
  assert.equal((await post('/edit', edit(1, { id: '9', code: shareCode(LAYOUT) }), MALLORY)).status, 200);
});

test('nothing joins a delete: an edit is refused while it waits', async () => {
  await post('/delete', { id: '1494' });
  const before = gh.refs.get('layout-delete/583231/1494');
  assert.equal((await post('/edit', edit(1))).error, 'being_deleted');
  assert.deepEqual([gh.refs.get('layout-delete/583231/1494'), gh.pulls.length], [before, 1]);
});

test('deleting closes a waiting edit too, and only the delete gets auto-merge', async () => {
  await post('/edit', edit(1));
  assert.equal((await post('/delete', { id: '1494' })).state, 'deleting');
  assert.deepEqual(gh.pulls.map(({ state, autoMerge }) => [state, autoMerge]), [['closed', false], ['open', true]]);
});

test('a delete on its way is left alone, however often it is asked for', async () => {
  await post('/delete', { id: '1494' });
  const head = gh.refs.get('layout-delete/583231/1494');
  assert.equal((await post('/delete', { id: '1494' })).state, 'deleting');
  assert.deepEqual([gh.refs.get('layout-delete/583231/1494'), gh.pulls.length], [head, 1]);
});

test('a delete GitHub will not merge by itself shows as stuck, is never merged here, and can be asked for again', async () => {
  gh.autoMergeError = 'Pull request Pull request is in clean status';
  assert.equal((await post('/delete', { id: '1494' })).state, 'stuck');
  assert.match(log.join(), /auto-merge not turned on/);
  assert.deepEqual([await states(), gh.pulls[0].state], [[['1494', 'stuck']], 'open']);
  gh.autoMergeError = null;
  assert.equal((await post('/delete', { id: '1494' })).state, 'deleting');
  assert.deepEqual([await states(), gh.pulls.length], [[['1494', 'deleting']], 1]);
});

test('a delete whose checks failed shows as stuck after a while, and asking again runs them anew', async () => {
  await post('/delete', { id: '1494' });
  const branch = 'layout-delete/583231/1494';
  const first = gh.refs.get(branch);
  gh.commit(branch).date = new Date(Date.now() - 16 * 60_000).toISOString();
  assert.deepEqual(await states(), [['1494', 'stuck']]);
  assert.equal((await post('/delete', { id: '1494' })).state, 'deleting');
  assert.notEqual(gh.refs.get(branch), first);
  assert.deepEqual([await states(), gh.pulls.length], [[['1494', 'deleting']], 1]);
});

test('a delete whose checks passed before auto-merge was on is repaired by a new commit', async () => {
  gh.autoMergeError = 'try again';
  await post('/delete', { id: '1494' });
  gh.autoMergeError = null;
  gh.checked.add(gh.refs.get('layout-delete/583231/1494'));
  assert.equal((await post('/delete', { id: '1494' })).state, 'deleting');
});

test('a delete that conflicts is rebuilt on the current main', async () => {
  await post('/delete', { id: '1494' });
  gh.write(FILE, serializeEdit(formOf(5)));
  gh.pulls[0].conflicting = true;
  assert.deepEqual(await states(), [['1494', 'stuck']]);
  assert.equal((await post('/delete', { id: '1494' })).state, 'deleting');
  assert.deepEqual(gh.commit('layout-delete/583231/1494').parents, [gh.refs.get('main')]);
});

test('a full waiting list never keeps anyone from deleting', async () => {
  env.CAP_TOTAL = '1';
  await post('/edit', edit(8, { id: '8' }), HUBOT);
  assert.equal((await post('/delete', { id: '1494' })).status, 200);
});

test("a fork's branch with the same name counts for nothing", async () => {
  await post('/edit', edit(8, { id: '8' }), HUBOT);
  Object.assign(gh.pulls[0], { fork: true, branch: 'layout-delete/583231/1494' });
  gh.refs.set('layout-delete/583231/1494', 'c0');
  assert.deepEqual(await states(), [['1494', 'published']]);
});
