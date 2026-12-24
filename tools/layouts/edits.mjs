// Reads layout-edits/ and applies it to the first submissions (layout/records.json, which taigikeyboard's
// build_index.py writes). Run by `make layouts-data`:
//   node tools/layouts/edits.mjs RECORDS.json OUTPUT.json — what _data/community_layouts.json holds.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { editPath, EDITS_DIR, fromRecord, layoutIdentity, parseEditPath, readEdit, withEdit } from '../../assets/layout-record.js';

// layout-edits/ under `root` → { edits: Map of layout id to readEdit's, errors: [{ path, text }] }.
export function readEdits(root) {
  const edits = new Map();
  const errors = [];
  const folder = join(root, EDITS_DIR);
  for (const file of existsSync(folder) ? readdirSync(folder) : []) {
    if (file === 'README.md') continue;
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

// Every layout as the site shows it: [{ id, entry, layout }], in the records' order (newest first).
export const applyEdits = (records, edits) => records.map(fromRecord).map((file) => withEdit(file, edits.get(file.id))).filter(Boolean);

// Two edited layouts that are the same → [{ path, text, other }], for the newer one.
export function repeats(files) {
  const seen = new Map();
  return files.toReversed().flatMap(({ id, layout }) => {
    const identity = layoutIdentity(layout);
    const first = seen.get(identity);
    if (first === undefined) seen.set(identity, id);
    return first === undefined ? [] : [{ path: editPath(id), text: `the same layout as ${first}`, other: editPath(first) }];
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [records, output] = process.argv.slice(2);
  const { edits, errors } = readEdits('.');
  if (errors.length > 0) throw new Error(errors.map(({ path, text }) => `${path}: ${text}`).join('\n'));
  const layouts = applyEdits(JSON.parse(readFileSync(records, 'utf8')), edits).map(({ id, entry, layout }) => ({ number: Number(id), ...entry, description: entry.description.split(/\n+/), layout }));
  writeFileSync(output, JSON.stringify(layouts));
}
