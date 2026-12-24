// Checks the layout store's previewRows (assets/layout-store.js) against taigikeyboard's preview
// fixture: the rows the Android app previews for each edited record. Run: make test
// (TAIGIKEYBOARD = the taigikeyboard checkout, default ../taigikeyboard).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';

const { previewRows } = createRequire(import.meta.url)('../../assets/layout-store.js');
const geometryDir = join(process.env.TAIGIKEYBOARD ?? '../taigikeyboard', 'tools/layouts/geometry');
const read = (name) => JSON.parse(readFileSync(join(geometryDir, name), 'utf8'));
const geometry = read('base-geometry.json');

for (const fixture of read('preview-fixture.json')) {
	test(fixture.case, () => {
		assert.deepEqual(previewRows(geometry, fixture.record), fixture.rows);
	});
}

test('a record that fits no base table draws nothing', () => {
	const fresh = read('preview-fixture.json')[0].record;
	assert.equal(previewRows(geometry, { ...fresh, base: 'dvorak' }), null);
	assert.equal(previewRows(geometry, { ...fresh, keys: fresh.keys.slice(1) }), null);
	assert.equal(previewRows(geometry, { ...fresh, functionKeys: ['shift'] }), null);
});
