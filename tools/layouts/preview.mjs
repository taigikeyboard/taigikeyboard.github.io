import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { editPath, serializeEdit } from '../../assets/layout-record.js';
import worker from '../../worker/src/index.js';
import { sign } from '../../worker/src/session.js';
import { readEdits } from './edits.mjs';
import { fakeGitHub, pkcs8Pem, RECORDS_URL, REPO } from './fake-github.mjs';

// The whole site on this machine, `make layouts-preview`: the real Worker against the tests' in-memory
// GitHub. Nothing is sent; a restart forgets every edit, and the pages themselves never change.

const SITE_PORT = Number(process.env.PORT ?? 8000);
const WORKER_PORT = SITE_PORT + 1;
const SITE = `http://127.0.0.1:${SITE_PORT}`;
const WORKER = `http://127.0.0.1:${WORKER_PORT}`;
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml' };
// how long a delete stays "being deleted" before the fake CI merges it
const CI_MS = 5000;

// Signing in makes you whoever sent the newest layout.
const records = JSON.parse(readFileSync('layout/records.json', 'utf8'));
const USER = { id: records[0].contributorId, login: records[0].contributor };

const temp = mkdtempSync(join(tmpdir(), 'layout-preview-'));
const DIST = join(temp, 'site');
writeFileSync(join(temp, 'config.yml'), `layout_worker: ${WORKER}\n`);
execFileSync('bundle', ['exec', 'jekyll', 'build', '--config', `_config.yml,${join(temp, 'config.yml')}`, '--destination', DIST], { stdio: 'inherit' });

const { edits } = readEdits('.');
const gh = fakeGitHub(records, Object.fromEntries([...edits].map(([id, edit]) => [editPath(id), serializeEdit(edit.deleted ? null : edit)])));
globalThis.fetch = gh.fetch;
const limiter = { limit: async () => ({ success: true }) };
const env = {
  GITHUB_CLIENT_ID: 'preview', GITHUB_CLIENT_SECRET: 'preview', GITHUB_APP_PRIVATE_KEY: await pkcs8Pem(), SESSION_KEY: 'preview-session-key-of-32-characters', GITHUB_REPO: REPO, BASE_BRANCH: 'main', SITE_ORIGIN: SITE, RECORDS_URL,
  CAP_PER_CONTRIBUTOR: '5', CAP_TOTAL: '100', CAP_PER_DAY: '20', WRITE_LIMITER: limiter, READ_LIMITER: limiter,
};

async function answerWorker(req, url) {
  if (url.pathname === '/login') {
    const session = await sign(env.SESSION_KEY, '__Host-session', { ...USER, exp: Math.floor(Date.now() / 1000) + 3600 });
    const headers = { Location: SITE + (url.searchParams.get('return') ?? '/layout/'), 'Set-Cookie': `__Host-session=${session}; Path=/; HttpOnly; Secure; SameSite=Lax` };
    return new Response(null, { status: 302, headers });
  }
  const body = req.method === 'POST' ? await new Response(req).text() : undefined;
  const response = await worker.fetch(new Request(url, { method: req.method, headers: req.headers, body }), env);
  if (req.method === 'POST') {
    console.log(`${url.pathname} → ${response.status}; ${gh.pulls.map((pr) => `#${pr.number} ${pr.title} (${pr.state})`).join(', ')}`);
    for (const { number } of gh.pulls.filter((pr) => pr.autoMerge && pr.state === 'open')) setTimeout(() => gh.pulls[number - 1].state === 'open' && gh.merge(number), CI_MS);
  }
  return response;
}

async function answerSite(req, url) {
  // one origin only, the one the Worker answers
  if (url.pathname === '/' || req.headers.host !== new URL(SITE).host) return new Response(null, { status: 302, headers: { Location: `${SITE}${url.pathname === '/' ? '/layout/' : url.pathname}` } });
  const path = normalize(decodeURIComponent(url.pathname.slice(1)));
  const file = path === '.' || path.endsWith('/') ? join(path, 'index.html') : path;
  try {
    return new Response(readFileSync(join(DIST, file)), { headers: { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' } });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}

const serve = (port, origin, answer) =>
  createServer(async (req, res) => {
    const response = await answer(req, new URL(req.url, origin)).catch((error) => new Response(String(error), { status: 500 }));
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  }).listen(port, '127.0.0.1');
serve(WORKER_PORT, WORKER, answerWorker);
serve(SITE_PORT, SITE, answerSite);
console.log(`${SITE}/layout/`);
