// Reads layout-edits/ and applies it to the first submissions (layout/records.json, which taigikeyboard's
// build_index.py writes). Run by `make layouts-data`:
//   node tools/layouts/edits.mjs RECORDS.json OUTPUT.json — what _data/community_layouts.json holds.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { editPath, EDITS_DIR, fromRecord, layoutIdentity, parseEditPath, readEdit, withEdit, withoutRepeats } from '../../assets/layout-record.js';

// layout-edits/ under `root` → { edits: Map of layout id to readEdit's, errors: [{ path, text }] }.
export function readEdits(root) {
  const edits = new Map();
  const errors = [];
  const folder = join(root, EDITS_DIR);
  for (const file of existsSync(folder) ? readdirSync(folder) : []) {
    if (file === 'README.md' || file === '.DS_Store') continue;
    const path = `${EDITS_DIR}/${file}`;
    const id = parseEditPath(path);
    if (id === null) {
      errors.push({ path, text: 'not a layout edit file name' });
      continue;
    }
    const edit = readEdit(readFileSync(join(root, path), 'utf8'));
    errors.push(...edit.errors.map((text) => ({ path, text })));
    if (edit.errors.length === 0) edits.set(id, edit);
  }
  return { edits, errors };
}

// Every layout that is not deleted, repeats included: [{ id, entry, layout }], in the records' order (newest first).
export const applyEdits = (records, edits) => records.map(fromRecord).map((file) => withEdit(file, edits.get(file.id))).filter(Boolean);

// Layouts an edit made the same as another → [{ path, text, other }], for the newer one. Two that were
// submitted the same are nobody's edit: the site shows the earlier one.
export function repeats(records, files) {
  const submitted = new Map(records.map(({ number, layout }) => [String(number), layoutIdentity(layout)]));
  const seen = new Map();
  return files.toReversed().flatMap(({ id, layout }) => {
    const identity = layoutIdentity(layout);
    const first = seen.get(identity);
    if (first === undefined) seen.set(identity, id);
    return first === undefined || (submitted.get(id) === identity && submitted.get(first) === identity) ? [] : [{ path: editPath(id), text: `the same layout as ${first}`, other: editPath(first) }];
  });
}

// JSON that Jekyll, which reads it as YAML, takes too: YAML refuses these characters unescaped.
export const toData = (value) => JSON.stringify(value).replace(/[\x7f-\x9f\ufffe\uffff]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [records, output] = process.argv.slice(2);
  const { edits, errors } = readEdits('.');
  if (errors.length > 0) throw new Error(errors.map(({ path, text }) => `${path}: ${text}`).join('\n'));
  const all = applyEdits(JSON.parse(readFileSync(records, 'utf8')), edits);
  const shown = withoutRepeats(all);
  for (const { id } of all.filter((file) => !shown.includes(file))) console.warn(`layout ${id} left out: the same as an earlier one`);
  const layouts = shown.map(({ id, entry, layout }) => ({ number: Number(id), ...entry, description: entry.description.split(/\n+/), layout }));
  writeFileSync(output, toData(layouts));
}
