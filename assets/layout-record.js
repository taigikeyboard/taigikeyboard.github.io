// A layout's text and share code, and the files its contributor's edits are kept in: shared by the
// pages, the Worker (worker/) and the build and CI scripts (tools/layouts/), so it uses only what
// browsers, Workers and Node.js all provide. Design: docs/layouts.md.

// One file per edited or deleted layout, named after its submission issue.
export const EDITS_DIR = 'layout-edits';

// Maximum lengths in Unicode code points, so an Extension B Hanji like 𪜶 is one character. The app
// caps the name inside a layout at 40 too.
export const LIMITS = Object.freeze({ name: 40, description: 1000, code: 8000 });

// The share text the apps write for a regular layout (CustomLayoutLink.swift / CustomLayoutLink.kt in
// taigikeyboard); a GoodTaigi layout's has another prefix and is not taken here.
const CODE_RE = /taigi-layout:v1\.([A-Za-z0-9_-]+)/;
const GOODTAIGI_PREFIX = 'taigi-goodtaigi:';

// Each base's character keys below its digit row, per script, and the function keys of its rows:
// the counts of taigikeyboard's tools/layouts/geometry/base-geometry.json, which
// tools/layouts/record.test.mjs compares with this table. Both apps refuse a layout with other counts
// or other function keys.
const ROMANIZATION_ROWS = [['shift', 'backspace'], ['numeric', 'emoji', 'space', 'translate', 'return']];
export const BASES = Object.freeze({
  phahTaigi: { keys: { tl: 27, poj: 27 }, functionRows: ROMANIZATION_ROWS },
  qwerty: { keys: { tl: 28, poj: 29 }, functionRows: ROMANIZATION_ROWS },
  moe1: { keys: { tl: 27, poj: 27 }, functionRows: ROMANIZATION_ROWS },
  moe2: { keys: { tl: 29, poj: 29 }, functionRows: ROMANIZATION_ROWS },
  tps: { keys: { tl: 44, poj: 44 }, functionRows: [['backspace'], ['numeric', 'space', 'emoji', 'return']] },
});

// Characters that could hide text: control, invisible, separators, surrogates, private use, unassigned.
const HIDDEN_RE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}\p{Co}\p{Cn}]/u;

// Some older logins end in a hyphen.
export const LOGIN_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;
export const isAccountId = (value) => Number.isSafeInteger(value) && value > 0;

// A contributor's GitHub noreply address, the author of every submission commit.
export const NOREPLY_RE = /^(\d+)\+([A-Za-z0-9-]+)@users\.noreply\.github\.com$/;

// A problem with one field; the site words it from `code`.
export const issue = (field, code, details = {}) => ({ field, code, ...details });

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isStrings = (value) => Array.isArray(value) && value.every((item) => typeof item === 'string');
// A field the apps read as optional: absent and null are the same.
const optional = (value, check) => value === undefined || value === null || check(value);

// A row's function keys may be reordered, never moved to another row, added or dropped.
function fitsFunctionRows(functionKeys, rows) {
  const flat = [...functionKeys];
  return flat.length === rows.flat().length && rows.every((row) => flat.splice(0, row.length).sort().join() === [...row].sort().join());
}

// Whether both apps can import the record (CustomLayout `init(from:)` + `isValid` / `fromJson` +
// CustomLayoutTables.isValid), but for one check left to them: that each key exists on that base.
function isLayoutRecord(record) {
  return (
    isObject(record) &&
    typeof record.name === 'string' &&
    typeof record.base === 'string' &&
    Object.hasOwn(BASES, record.base) &&
    (record.script === 'tl' || record.script === 'poj') &&
    Array.isArray(record.keys) &&
    record.keys.length === BASES[record.base].keys[record.script] &&
    record.keys.every((key) => key === null || typeof key === 'string') &&
    new Set(record.keys.filter((key) => key !== null)).size === record.keys.filter((key) => key !== null).length &&
    optional(record.functionKeys, (value) => isStrings(value) && fitsFunctionRows(value, BASES[record.base].functionRows)) &&
    optional(record.hasEmojiKey, (value) => typeof value === 'boolean') &&
    optional(record.isUniversal, (value) => typeof value === 'boolean') &&
    optional(record.callouts, (value) => isObject(value) && Object.values(value).every(isStrings))
  );
}

// The share code inside `text` and the layout it holds → { code, layout }, or { issue } when there
// is none. Only the matched text is kept, so a pasted chat message leaves nothing behind.
export function readShareCode(text) {
  if (typeof text !== 'string' || text.trim() === '') return { issue: issue('code', 'empty') };
  if (text.length > LIMITS.code) return { issue: issue('code', 'too_long', { max: LIMITS.code }) };
  const match = CODE_RE.exec(text);
  if (!match) return { issue: issue('code', text.includes(GOODTAIGI_PREFIX) ? 'goodtaigi_code' : 'no_code') };
  let layout;
  try {
    const binary = atob(match[1].replace(/-/g, '+').replace(/_/g, '/'));
    layout = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, (c) => c.charCodeAt(0))));
  } catch {
    return { issue: issue('code', 'broken_code') };
  }
  return isLayoutRecord(layout) ? { code: match[0], layout } : { issue: issue('code', 'broken_code') };
}

// Equal for two layouts exactly when their records are, whatever order the app wrote the keys in
// (iOS sorts them, Android does not).
export function layoutIdentity(layout) {
  return JSON.stringify(layout, (_, value) =>
    isObject(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value,
  );
}

// Of identical layouts only the earliest submission is shown. `files` is newest first, as is the result.
export function withoutRepeats(files) {
  const seen = new Set();
  const isFirst = ({ layout }) => seen.size < seen.add(layoutIdentity(layout)).size;
  return files.toReversed().filter(isFirst).reverse();
}

function textIssue(value, field) {
  if (typeof value !== 'string' || value === '') return issue(field, 'empty');
  if (Array.from(value).length > LIMITS[field]) return issue(field, 'too_long', { max: LIMITS[field] });
  if (field === 'name' && value.includes('\n')) return issue(field, 'one_line');
  return HIDDEN_RE.test(value.replaceAll('\n', '')) ? issue(field, 'hidden_character') : null;
}

// Form text as it is kept: NFC, LF, no space around a line, no more than one empty line in a row.
function cleanText(value) {
  if (typeof value !== 'string') return '';
  const lines = value.normalize('NFC').replace(/\r\n?/g, '\n').split('\n').map((line) => line.trim());
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// What the form sends → { name, description, code, layout, issues }; used before a submission (site)
// and on it (Worker).
export function prepareForm(body) {
  const name = cleanText(body?.name);
  const description = cleanText(body?.description);
  const read = readShareCode(body?.code);
  const issues = [read.issue, textIssue(name, 'name'), textIssue(description, 'description')].filter(Boolean);
  return { name, description, code: read.code, layout: read.layout, issues };
}

const FIELDS = Object.freeze(['name', 'description', 'code']);
const DELETED = '{\n  "deleted": true\n}\n';

const ID_RE = /^[1-9]\d{0,8}$/;
const PATH_RE = new RegExp(`^${EDITS_DIR}/([^/]+)\\.json$`);
export const isLayoutId = (value) => typeof value === 'string' && ID_RE.test(value);
export const editPath = (id) => `${EDITS_DIR}/${id}.json`;

// The layout id in an edit file's path, or null.
export function parseEditPath(path) {
  const id = PATH_RE.exec(path)?.[1];
  return isLayoutId(id) ? id : null;
}

// An edit as its file's text; null for a deleted layout.
export const serializeEdit = (edit) =>
  edit === null ? DELETED : `${JSON.stringify(Object.fromEntries(FIELDS.map((field) => [field, edit[field]])), null, 2)}\n`;

// An edit file's text → { deleted, name, description, code, layout, errors }: strict, since only the
// Worker and the maintainer write these, and any other form was written by something else.
export function readEdit(text) {
  if (text === DELETED) return { deleted: true, errors: [] };
  let edit;
  try {
    edit = JSON.parse(text);
  } catch {
    return { errors: ['not JSON'] };
  }
  const { issues, layout, ...form } = prepareForm(edit);
  const errors = issues.map(({ field, code }) => `${field}: ${code}`);
  if (errors.length === 0 && serializeEdit(form) !== text) errors.push('not as serializeEdit writes it');
  return { deleted: false, ...form, layout, errors };
}

// A record of the first submission (taigikeyboard's tools/layouts/build_index.py) as { id, entry, layout }.
export const fromRecord = (record) => ({
  id: String(record.number),
  entry: {
    name: record.title,
    description: record.description.join('\n'),
    code: record.code,
    contributor: record.contributor,
    contributor_id: record.contributorId,
    submitted: record.submitted,
  },
  layout: record.layout,
});

// The layout once `edit` (readEdit's) is applied; null when that deletes it.
export function withEdit(file, edit) {
  if (!edit) return file;
  if (edit.deleted) return null;
  const { name, description, code, layout } = edit;
  return { ...file, entry: { ...file.entry, name, description, code }, layout };
}
