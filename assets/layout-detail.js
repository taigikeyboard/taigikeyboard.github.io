// A layout's own page: its author, signed in, edits and deletes it here. For anyone else nothing is
// drawn and nothing is asked.
import { call, editAddress, errorText, isAccount, ownActions, rememberAccount, signIn } from './layout-own.js';

const slot = document.getElementById('layout-owner');
const status = document.getElementById('layout-owner-status');
const { id, account } = slot.dataset;

async function show() {
  const { layouts } = await call('GET', '/mine');
  const layout = layouts.find((own) => own.id === id);
  // gone from main: this page goes with the next deploy
  slot.replaceChildren(...(layout ? [ownActions(layout, { edit: () => location.assign(editAddress(id)), write })] : []));
}

async function write(path, body) {
  status.textContent = '';
  const buttons = slot.querySelectorAll('button');
  for (const button of buttons) button.disabled = true;
  try {
    await call('POST', path, body);
  } catch (error) {
    if (error.code === 'signed_out') {
      signIn(location.pathname);
      return;
    }
    status.textContent = errorText(error);
  }
  await show().catch(console.error);
  for (const button of buttons) button.disabled = button.dataset.off === 'true';
}

if (isAccount(account)) {
  slot.hidden = false;
  try {
    await show();
  } catch (error) {
    // signed out since: the gallery page is where one signs in
    if (error.code === 'signed_out') rememberAccount(null);
    slot.hidden = true;
  }
}
