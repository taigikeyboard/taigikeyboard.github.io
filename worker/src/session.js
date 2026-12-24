// Signed values (HMAC-SHA256) and the cookies that carry them: the sign-in session and the
// short-lived OAuth state. A value is `<base64url JSON>.<base64url signature>` with an `exp` (Unix
// seconds) and a `use` inside, so the Worker needs no storage to trust it later, and a value signed
// for one use (the OAuth state) is never accepted as another (the session).

const encoder = new TextEncoder();

export function base64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const fromBase64url = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export const randomToken = () => base64url(crypto.getRandomValues(new Uint8Array(32)));

function hmacKey(secret) {
  // an unset secret would let anyone sign a session
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('SESSION_KEY is not set (32+ characters)');
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function sign(secret, use, payload) {
  const body = base64url(encoder.encode(JSON.stringify({ ...payload, use })));
  const signature = await crypto.subtle.sign('HMAC', await hmacKey(secret), encoder.encode(body));
  return `${body}.${base64url(new Uint8Array(signature))}`;
}

// The payload, or null when the value is malformed, forged, expired or signed for another use.
export async function verify(secret, use, value, now = Date.now()) {
  // outside the try: a missing secret is a deployment error, not a bad cookie
  const key = await hmacKey(secret);
  const [body, signature, extra] = typeof value === 'string' ? value.split('.') : [];
  if (!body || !signature || extra !== undefined) return null;
  try {
    if (!(await crypto.subtle.verify('HMAC', key, fromBase64url(signature), encoder.encode(body)))) return null;
    const payload = JSON.parse(new TextDecoder().decode(fromBase64url(body)));
    return payload.use === use && typeof payload.exp === 'number' && payload.exp * 1000 > now ? payload : null;
  } catch {
    return null;
  }
}

export function readCookie(request, name) {
  for (const part of (request.headers.get('Cookie') ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

// HttpOnly: page scripts never see the value. SameSite=Lax: the site (taigikeyboard.tw) and the
// Worker (a subdomain) are the same site, so the site's credentialed fetch carries it, while other
// sites' cross-site POSTs do not.
export const cookie = (name, value, maxAge) => `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
