// The gallery page's lower part: the signed-in contributor's own layouts, and the form. The form sends
// a new layout to taigikeyboard's issue form (.github/ISSUE_TEMPLATE/layout.yml there) with the fields
// filled, and an edit of one's own layout to the Worker (docs/layouts.md).
import { prepareForm } from './layout-record.js';
import { call, editAddress, errorText, link, ownActions, rememberAccount, root, signIn, strings, WorkerError } from './layout-own.js';

const ISSUE_URL = 'https://github.com/taigikeyboard/taigikeyboard/issues/new';
// GitHub answers 414 past its server limit (as assets/translate.js).
const MAX_URL_LENGTH = 8000;
const FIELDS = ['code', 'name', 'description'];
const DRAFT = 'layout-draft';
// prepareForm's issues → locale keys.
const PROBLEMS = {
  empty: 'error_empty', no_code: 'error_code', goodtaigi_code: 'error_goodtaigi', broken_code: 'error_broken', code_too_long: 'error_broken',
  name_too_long: 'error_name_long', description_too_long: 'error_description_long', one_line: 'error_line', hidden_character: 'error_character',
  repeated: 'error_repeated', url_too_long: 'error_url',
};

const byId = (id) => document.getElementById(`layout-${id}`);
const status = byId('account-status');
const form = byId('form');
const heading = document.getElementById('share');
const share = heading.textContent;
const fields = Object.fromEntries(FIELDS.map((name) => [name, byId(name)]));

// The layout being edited, or null while the form sends a new one.
let editing = null;

// Instant: the site scrolls smoothly, and an animation is cut short by a load or a focus change.
const show = (element) => element.scrollIntoView({ behavior: 'instant', block: 'center' });

// The status line is above the form: bring it into view.
function say(text) {
  status.textContent = text;
  show(status);
}

function showSignedIn(user) {
  rememberAccount(user);
  byId('signed-in').hidden = !user;
  byId('signed-out').hidden = Boolean(user);
  byId('who').textContent = user ? `@${user.login}` : '';
}

// Form

function mark(name, code) {
  byId(`${name}-problem`).textContent = code ? strings[PROBLEMS[`${name}_${code}`] ?? PROBLEMS[code]] : '';
  if (code) fields[name].setAttribute('aria-invalid', 'true');
  else fields[name].removeAttribute('aria-invalid');
}

function showIssues(issues) {
  for (const name of FIELDS) mark(name, issues.find(({ field }) => field === name)?.code);
  const first = FIELDS.find((name) => issues.some(({ field }) => field === name));
  if (first) fields[first].focus();
}

// `id` is the layout to edit, null for a new one.
function fillForm(id, values = {}) {
  editing = id;
  for (const name of FIELDS) {
    fields[name].value = values[name] ?? '';
    mark(name, null);
  }
  heading.textContent = id ? strings.editing : share;
  byId('cancel').hidden = !id;
}

// What was typed survives going to GitHub to sign in and back.
function saveDraft() {
  const values = Object.fromEntries(FIELDS.map((name) => [name, fields[name].value]));
  if (editing || Object.values(values).some(Boolean)) sessionStorage.setItem(DRAFT, JSON.stringify({ id: editing, ...values }));
}
function restoreDraft(signedIn) {
  const draft = sessionStorage.getItem(DRAFT);
  if (!draft) return;
  const { id, ...values } = JSON.parse(draft);
  // only an edit needs signing in
  if (id && !signedIn) return;
  sessionStorage.removeItem(DRAFT);
  fillForm(id, values);
}

function showError(error) {
  const { code, data } = error;
  if (code === 'signed_out') showSignedIn(null);
  if (code === 'invalid') showIssues(data.issues);
  else if (code === 'repeated') showIssues([{ field: 'code', code }]);
  else say(errorText(error));
  if (!(error instanceof WorkerError)) console.error(error);
}

function openIssue({ code, name, description }) {
  const url = `${ISSUE_URL}?${new URLSearchParams({ template: 'layout.yml', title: `[layout] ${name}`, code, name, description })}`;
  // The share code is a few hundred characters, so a long description is what overflows.
  if (url.length > MAX_URL_LENGTH) {
    showIssues([{ field: 'description', code: 'url_too_long' }]);
    return;
  }
  const tab = window.open(url, '_blank');
  if (tab) tab.opener = null;
  // Blocked (some in-app browsers): go there in this tab.
  else location.assign(url);
}

// Runs one write with the controls off, then shows the layouts as the Worker now sees them.
async function write(path, body) {
  status.textContent = '';
  const controls = document.querySelectorAll('#layout-signed-in button, #layout-form :is(button, input, textarea)');
  for (const control of controls) control.disabled = true;
  let failure = null;
  try {
    await call('POST', path, body);
    if (body.id === editing) fillForm(null);
  } catch (error) {
    failure = error;
  }
  // after a failure too: the layout may be gone or changed since the list was drawn. The write's own
  // outcome is what gets reported, never this.
  await showOwn().catch(console.error);
  for (const control of controls) control.disabled = control.dataset.off === 'true';
  if (failure) showError(failure);
  else if (path === '/edit') say(strings.sent);
}

// Own layouts

function startEdit({ id, entry }) {
  fillForm(id, entry);
  heading.scrollIntoView({ behavior: 'instant' });
  fields.name.focus({ preventScroll: true });
}

function ownRow(layout) {
  const row = document.createElement('li');
  const name = link(layout.entry.name, `${root}${layout.id}/`);
  name.className = 'layout-own-name';
  row.append(name, ownActions(layout, { edit: () => startEdit(layout), write }));
  return row;
}

async function showOwn() {
  const { layouts } = await call('GET', '/mine');
  byId('own-list').replaceChildren(...layouts.map(ownRow));
  return layouts;
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const { issues, layout, ...values } = prepareForm(Object.fromEntries(FIELDS.map((name) => [name, fields[name].value])));
  showIssues(issues);
  if (issues.length > 0) return;
  if (editing) write('/edit', { id: editing, ...values });
  else openIssue(values);
});
for (const name of FIELDS) fields[name].addEventListener('input', () => mark(name, null));
byId('cancel').addEventListener('click', () => fillForm(null));
byId('sign-in').addEventListener('click', () => {
  saveDraft();
  signIn(`${root}#mine`);
});
byId('sign-out').addEventListener('click', async () => {
  // a failure leaves the session to expire on its own
  await call('POST', '/logout').catch(() => {});
  fillForm(null);
  showSignedIn(null);
});

let layouts = [];
const user = await call('GET', '/session').catch(() => null);
if (user) {
  try {
    layouts = await showOwn();
  } catch (error) {
    showError(error);
  }
}
showSignedIn(user);
restoreDraft(Boolean(user));
if (location.hash === '#mine') show(byId('account'));
// arriving from a layout's page (layout-detail.js) to edit it
const asked = layouts.find(({ id, state }) => editAddress(id).endsWith(`/${location.hash}`) && state !== 'deleting' && state !== 'stuck');
if (asked) startEdit(asked);
