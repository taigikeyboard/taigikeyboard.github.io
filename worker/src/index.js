import { isAccountId, issue, LOGIN_RE } from '../../assets/layout-record.js';
import { api, authorizeUrl, exchangeCode, revokeToken } from './github.js';
import { base64url, cookie, randomToken, readCookie, sign, verify } from './session.js';
import { deleteLayout, editLayout, listOwn, SubmitError, withdraw } from './submit.js';

// Layout Worker (docs/layouts.md): GitHub sign-in for the layout pages, and the endpoints that turn a
// contributor's edit or delete into a pull request. Routes: GET /login, /callback, /session, /mine;
// POST /logout, /edit, /delete, /withdraw.

// __Host-: Secure, Path=/ and no Domain, so a sibling *.taigikeyboard.tw page cannot plant one.
const SESSION_COOKIE = '__Host-session';
const OAUTH_COOKIE = '__Host-oauth';
const SESSION_SECONDS = 24 * 3600;
const OAUTH_SECONDS = 10 * 60;
const MAX_BODY_BYTES = 64 * 1024;
const HOME = '/layout/';
// Where the browser may land after sign-in: a page of this site, nothing that could leave it.
const RETURN_RE = /^\/(?:en\/|ja\/)?layout\/(?:[A-Za-z0-9-]+\/)*(?:#[a-z0-9-]+)?$/;

const inSeconds = (seconds) => Math.floor(Date.now() / 1000) + seconds;

function corsHeaders(env, request) {
  if (request.headers.get('Origin') !== env.SITE_ORIGIN) return { Vary: 'Origin' };
  return {
    'Access-Control-Allow-Origin': env.SITE_ORIGIN,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET, POST',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
}

function respond(status, body, headers, cookies = []) {
  const all = new Headers({ 'Cache-Control': 'no-store', ...headers });
  for (const value of cookies) all.append('Set-Cookie', value);
  return new Response(body, { status, headers: all });
}

const json = (env, request, status, data, cookies) =>
  respond(status, JSON.stringify(data), { 'Content-Type': 'application/json', ...corsHeaders(env, request) }, cookies);

const redirect = (location, cookies) => respond(302, null, { Location: location }, cookies);

const returnUrl = (env, path) => env.SITE_ORIGIN + (typeof path === 'string' && RETURN_RE.test(path) ? path : HOME);

async function login(env, request) {
  const url = new URL(request.url);
  const state = randomToken();
  const verifier = randomToken();
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const oauth = await sign(env.SESSION_KEY, OAUTH_COOKIE, { state, verifier, path: url.searchParams.get('return'), exp: inSeconds(OAUTH_SECONDS) });
  return redirect(authorizeUrl(env, { state, challenge, redirectUri: `${url.origin}/callback` }), [cookie(OAUTH_COOKIE, oauth, OAUTH_SECONDS)]);
}

async function callback(env, request) {
  const url = new URL(request.url);
  const oauth = await verify(env.SESSION_KEY, OAUTH_COOKIE, readCookie(request, OAUTH_COOKIE));
  const cookies = [cookie(OAUTH_COOKIE, '', 0)];
  const code = url.searchParams.get('code');
  // Denied consent, an expired attempt or a forged state all end on the site, signed out.
  if (oauth && code && url.searchParams.get('state') === oauth.state) {
    try {
      const token = await exchangeCode(env, { code, verifier: oauth.verifier, redirectUri: `${url.origin}/callback` });
      const { id, login: name } = await api(token, 'GET', '/user');
      cookies.push(cookie(SESSION_COOKIE, await sign(env.SESSION_KEY, SESSION_COOKIE, { id, login: name, exp: inSeconds(SESSION_SECONDS) }), SESSION_SECONDS));
      // the token has told who signed in, all it was for
      await revokeToken(env, token).catch((err) => console.error(`worker: token not revoked: ${err.message}`));
    } catch (err) {
      console.error(`worker: sign-in failed: ${err.message}`);
    }
  }
  return redirect(returnUrl(env, oauth?.path), cookies);
}

// The signed-in account, or a 401.
async function currentUser(env, request) {
  const session = await verify(env.SESSION_KEY, SESSION_COOKIE, readCookie(request, SESSION_COOKIE));
  // Defence in depth behind the signature: the identity must look like a GitHub account.
  if (!session || !isAccountId(session.id) || !LOGIN_RE.test(session.login)) throw new SubmitError(401, 'signed_out');
  return { id: session.id, login: session.login };
}

// A missing binding is a deployment error, so the route fails closed rather than run unlimited.
async function spend(env, limiter, user) {
  if (!env[limiter]) throw new Error(`rate limit binding ${limiter} is missing`);
  if (!(await env[limiter].limit({ key: String(user.id) })).success) throw new SubmitError(429, 'too_fast');
}

async function readBody(request) {
  if (Number(request.headers.get('Content-Length')) > MAX_BODY_BYTES) throw new SubmitError(413, 'too_large');
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) throw new SubmitError(413, 'too_large');
  try {
    const body = JSON.parse(text);
    if (body !== null && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch {
    // reported below
  }
  throw new SubmitError(400, 'invalid', { issues: [issue('body', 'not_object')] });
}

const WRITES = {
  '/edit': editLayout,
  '/delete': deleteLayout,
  '/withdraw': withdraw,
};

async function route(env, request) {
  const { pathname } = new URL(request.url);
  if (request.method === 'OPTIONS') return respond(204, null, corsHeaders(env, request));
  if (request.method === 'GET') {
    if (pathname === '/login') return login(env, request);
    if (pathname === '/callback') return callback(env, request);
    if (pathname === '/session') return json(env, request, 200, await currentUser(env, request));
    if (pathname === '/mine') {
      const user = await currentUser(env, request);
      await spend(env, 'READ_LIMITER', user);
      return json(env, request, 200, { layouts: await listOwn(env, user) });
    }
  }
  if (request.method === 'POST' && (pathname === '/logout' || Object.hasOwn(WRITES, pathname))) {
    // Cross-site request forgery guard: only the site's own pages may post.
    if (request.headers.get('Origin') !== env.SITE_ORIGIN) throw new SubmitError(403, 'forbidden_origin');
    if (pathname === '/logout') return json(env, request, 200, {}, [cookie(SESSION_COOKIE, '', 0)]);
    const user = await currentUser(env, request);
    await spend(env, 'WRITE_LIMITER', user);
    return json(env, request, 200, await WRITES[pathname](env, user, await readBody(request)));
  }
  throw new SubmitError(404, 'not_found');
}

async function handle(env, request) {
  try {
    return await route(env, request);
  } catch (err) {
    if (err instanceof SubmitError) return json(env, request, err.status, { error: err.code, ...err.details });
    // Details go to the Worker log; the contributor sees a generic retry message.
    console.error(`worker: ${request.method} ${new URL(request.url).pathname} failed: ${err.stack ?? err}`);
    return json(env, request, 502, { error: 'try_later' });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // Plain HTTP never reaches the routes: a man in the middle could read or alter it.
    if (url.protocol === 'http:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
      url.protocol = 'https:';
      return respond(308, null, { Location: url.toString() });
    }
    const response = await handle(env, request);
    if (url.protocol === 'https:') response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    return response;
  },
};
