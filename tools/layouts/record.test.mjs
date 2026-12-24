import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { BASES, editPath, fromRecord, layoutIdentity, parseEditPath, prepareForm, readEdit, readShareCode, serializeEdit, withEdit, withoutRepeats } from '../../assets/layout-record.js';
import { formOf, KEYS, LAYOUT, recordOf, shareCode } from './fixtures.mjs';

const codes = (body) => prepareForm({ name: 'n', description: 'd', code: shareCode(LAYOUT), ...body }).issues.map(({ field, code }) => `${field}: ${code}`);
const payload = (text) => `taigi-layout:v1.${Buffer.from(text).toString('base64url')}`;

test('a share code is found inside a pasted message and kept without it', () => {
  const read = readShareCode(`看覓：${shareCode(LAYOUT)} 感謝`);
  assert.equal(read.code, shareCode(LAYOUT));
  assert.deepEqual(read.layout, LAYOUT);
});

test('a share code without the optional fields reads, as the apps read it', () => {
  assert.ok(readShareCode(shareCode({ name: '', base: 'tps', script: 'tl', keys: Array(44).fill(null), functionKeys: null })).layout);
});

test('text that holds no layout is refused with the reason', () => {
  const reason = (text) => readShareCode(text).issue?.code;
  assert.equal(reason('  '), 'empty');
  assert.equal(reason('hello'), 'no_code');
  // a GoodTaigi layout's share text
  assert.equal(reason(shareCode(LAYOUT).replace('taigi-layout', 'taigi-goodtaigi')), 'goodtaigi_code');
  assert.equal(reason(shareCode(LAYOUT).slice(0, -9)), 'broken_code');
  assert.equal(reason(payload('['.repeat(5000))), 'broken_code');
  assert.equal(reason('taigi-layout:v1.'.padEnd(8001, 'A')), 'too_long');
});

test('a layout with a field of the wrong type is refused', () => {
  const wrong = [{ base: 'dvorak' }, { script: 'tps' }, { name: 1 }, { keys: [1] }, { keys: 'abc' }, { functionKeys: [1] }, { hasEmojiKey: 'yes' }, { callouts: { a: 'á' } }, { callouts: [] }, { isUniversal: 1 },
    // what the apps refuse on import: a key too few, a key twice, a function key missing or on the other row
    { keys: KEYS.slice(1) }, { keys: ['w', ...KEYS.slice(1)] }, { functionKeys: ['shift', 'backspace'] }, { functionKeys: ['backspace', 'numeric', 'shift', 'space', 'emoji', 'translate', 'return'] },
    { base: 'constructor' }, { base: 'tps' }];
  for (const change of wrong) assert.equal(readShareCode(shareCode({ ...LAYOUT, ...change })).issue?.code, 'broken_code', JSON.stringify(change));
});

test('layouts are identical whatever order their keys were written in', () => {
  const reversed = Object.fromEntries(Object.entries(LAYOUT).reverse());
  assert.notEqual(shareCode(reversed), shareCode(LAYOUT));
  assert.equal(layoutIdentity(reversed), layoutIdentity(LAYOUT));
  assert.notEqual(layoutIdentity({ ...LAYOUT, keys: KEYS.toReversed() }), layoutIdentity(LAYOUT));
});

test('form text is cleaned, then checked against its limits', () => {
  const form = prepareForm({ name: '  a  ', description: ' 1 \r\n\r\n\r\n\r\n2 ', code: shareCode(LAYOUT) });
  assert.deepEqual([form.name, form.description, form.issues], ['a', '1\n\n2', []]);
  assert.deepEqual(codes({ name: '𪜶'.repeat(40) }), []);
  assert.deepEqual(codes({ name: '𪜶'.repeat(41) }), ['name: too_long']);
  assert.deepEqual(codes({ name: 'a\nb' }), ['name: one_line']);
  assert.deepEqual(codes({ name: 'a\u200Bb', description: '\u202Ex' }), ['name: hidden_character', 'description: hidden_character']);
  assert.deepEqual(codes({ description: 'x'.repeat(1001) }), ['description: too_long']);
  assert.deepEqual(codes({ name: undefined, description: 7 }), ['name: empty', 'description: empty']);
});

test('an edit file is named after its layout, nothing that could leave the folder', () => {
  assert.equal(parseEditPath(editPath('1369')), '1369');
  for (const path of ['layout-edits/a/1.json', 'layout-edits/1.md', 'layout-edits/01.json', 'x/layout-edits/1.json', 'layout-edits/../1.json']) assert.equal(parseEditPath(path), null, path);
});

test('an edit file reads back; any other form is refused', () => {
  const edit = formOf(1);
  assert.deepEqual(readEdit(serializeEdit(edit)), { deleted: false, ...edit, layout: { ...LAYOUT, name: 'n1' }, errors: [] });
  assert.deepEqual(readEdit(serializeEdit(null)), { deleted: true, errors: [] });
  const strict = ['not as serializeEdit writes it'];
  assert.deepEqual(readEdit(serializeEdit({ ...edit, name: ' x' })).errors, strict);
  assert.deepEqual(readEdit(`${JSON.stringify({ ...edit, contributor: 'mallory' }, null, 2)}\n`).errors, strict);
  assert.deepEqual(readEdit('{').errors, ['not JSON']);
  for (const text of ['null', '7', '{"deleted":true}']) assert.ok(readEdit(text).errors.length > 0, text);
});

test('an edit changes the text and the layout, never whose it is or when it was sent', () => {
  const file = fromRecord(recordOf());
  assert.equal(withEdit(file, undefined), file);
  assert.equal(withEdit(file, readEdit(serializeEdit(null))), null);
  const { id, entry, layout } = withEdit(file, readEdit(serializeEdit(formOf(1))));
  assert.deepEqual([id, entry, layout.name], ['1494', { ...formOf(1), contributor: 'octocat', contributor_id: 583231, submitted: '2026-12-24' }, 'n1']);
});

test('of identical layouts the earliest is shown, and the next one once that is deleted', () => {
  const files = [3, 2, 1].map((number) => fromRecord(recordOf({ number, ...(number === 2 && { layout: { ...LAYOUT, name: 'two' } }) })));
  assert.deepEqual(withoutRepeats(files).map(({ id }) => id), ['2', '1']);
  assert.deepEqual(withoutRepeats(files.slice(0, 2)).map(({ id }) => id), ['3', '2']);
});

test("the bases match the key geometry of taigikeyboard's apps", () => {
  const geometry = JSON.parse(readFileSync(join(process.env.TAIGIKEYBOARD ?? '../taigikeyboard', 'tools/layouts/geometry/base-geometry.json'), 'utf8'));
  const names = Object.entries(BASES).flatMap(([base, { keys }]) => (base === 'tps' ? ['tps'] : Object.keys(keys).map((script) => `${base}/${script}`)));
  assert.deepEqual(Object.keys(geometry).sort(), names.sort());
  for (const [name, { rows }] of Object.entries(geometry)) {
    const [base, script = 'tl'] = name.split('/');
    assert.equal(rows.flat().filter((cell) => typeof cell === 'string').length, BASES[base].keys[script], name);
    const functions = rows.map((row) => row.flatMap((cell) => (typeof cell === 'string' ? [] : [cell.function]))).filter((row) => row.length > 0);
    assert.deepEqual(functions.map((row) => row.sort()), BASES[base].functionRows.map((row) => [...row].sort()), name);
  }
});
