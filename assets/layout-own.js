// What the gallery page (layout.js) and a layout's page (layout-detail.js) share: calls to the Worker,
// and the buttons for a contributor's layout. The session lives in an HttpOnly cookie on the Worker's
// host (worker/src/index.js), so every call sends credentials and no script sees the session itself.

const data = (id) => JSON.parse(document.getElementById(id).textContent);
export const strings = { ...data('layout-strings'), ...data('layout-actions') };
export const { worker, root } = document.getElementById('layout-actions').dataset;

export class WorkerError extends Error {
  constructor(code, data) {
    super(code);
    this.code = code;
    this.data = data;
  }
}

export async function call(method, path, body) {
  const response = await fetch(`${worker}${path}`, {
    method,
    credentials: 'include',
    ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const data = await response.json();
  if (!response.ok) throw new WorkerError(data.error, data);
  return data;
}

// To GitHub, and back to `path` signed in.
export const signIn = (path) => location.assign(`${worker}/login?return=${encodeURIComponent(path)}`);

export const errorText = ({ code }) => strings[`error_${code}`] ?? strings.error_try_later;

// The gallery page's address that opens the form with this layout in it.
export const editAddress = (id) => `${root}#edit-${id}`;

// Who last signed in here, so that a layout's page asks the Worker only when its author opens it. It
// decides what is shown and nothing else: the Worker checks every write.
const ACCOUNT = 'layout-account';
export const rememberAccount = (user) => (user ? localStorage.setItem(ACCOUNT, user.id) : localStorage.removeItem(ACCOUNT));
export const isAccount = (id) => localStorage.getItem(ACCOUNT) === id;

function actionButton(text, name, off, run) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'translate-suggest';
  button.textContent = text;
  button.setAttribute('aria-label', `${text} ${name}`);
  button.disabled = off;
  button.dataset.off = off;
  button.addEventListener('click', run);
  return button;
}

export function link(text, href) {
  const element = document.createElement(href ? 'a' : 'span');
  if (href) element.href = href;
  element.textContent = text;
  return element;
}

// The buttons for one of the contributor's layouts (from /mine). `write(path, body)` sends a change.
export function ownActions({ id, state, entry, pullRequest }, { edit, write }) {
  const actions = document.createElement('div');
  actions.className = 'layout-own-actions';
  // The buttons tell the other states: "withdraw" for a waiting edit, both off while deleting. Only a
  // delete that did not go through needs words.
  if (state === 'stuck') {
    const label = link(strings.stuck, pullRequest.url);
    label.className = 'layout-own-state';
    actions.append(label);
  }
  actions.append(
    actionButton(strings.edit, entry.name, state === 'deleting' || state === 'stuck', edit),
    ...(state === 'edited' ? [actionButton(strings.withdraw, entry.name, false, () => write('/withdraw', { id }))] : []),
    // on for a stuck delete: deleting again repairs it
    actionButton(strings.delete, entry.name, state === 'deleting', () => write('/delete', { id })),
  );
  return actions;
}
