// Layout store: draws each community layout's keyboard from its record and the base geometry
// (taigikeyboard tools/layouts/geometry/), filters the gallery, and copies a layout's share code. previewRows is also loaded by
// tools/layout-store.test.mjs, which checks it against taigikeyboard's preview fixture.
(function () {
	'use strict';

	// What a function key shows; the app draws icons, a preview only needs to read alike.
	var FUNCTION_FACES = {
		shift: '⇧',
		backspace: '⌫',
		numeric: '123',
		emoji: '☺',
		space: '',
		translate: '文',
		'return': '↵'
	};

	/**
	 * The key rows the app previews for `record` (its digit row first, if the base has one): the
	 * record's keys and function keys in the base's places, a removed key and a hidden emoji key left
	 * out, a row left empty dropped. A label is a string, a function key `{function: name}`. Null when
	 * the record does not fit any base table. Rows follow the base geometry, which carries Android's
	 * order (`,` before the emoji key).
	 * @param {Object<string, {digits: string[], rows: Array<Array<string|{function: string}>>}>} geometry
	 * @param {{base: string, script: string, keys: Array<string|null>, functionKeys?: string[], hasEmojiKey?: boolean}} record
	 * @returns {Array<Array<string|{function: string}>>|null}
	 */
	function previewRows(geometry, record) {
		// A TPS record's script is unused (the app resets it on import).
		var table = geometry[record.base === 'tps' ? 'tps' : record.base + '/' + record.script];
		if (!table || !Array.isArray(record.keys)) return null;
		var baseFunctionKeys = [];
		var labelCount = 0;
		table.rows.forEach(function (row) {
			row.forEach(function (cell) {
				if (typeof cell === 'string') labelCount++;
				else baseFunctionKeys.push(cell.function);
			});
		});
		// A record saved before function keys could move has none: the base's order.
		var functionKeys = record.functionKeys || baseFunctionKeys;
		if (record.keys.length !== labelCount || functionKeys.length !== baseFunctionKeys.length) return null;

		var nextKey = 0;
		var nextFunction = 0;
		var rows = table.digits.length ? [table.digits.slice()] : [];
		table.rows.forEach(function (row) {
			var keys = [];
			row.forEach(function (cell) {
				if (typeof cell === 'string') {
					var label = record.keys[nextKey++];
					if (typeof label === 'string') keys.push(label);
				} else {
					var name = functionKeys[nextFunction++];
					if (name !== 'emoji' || record.hasEmojiKey !== false) keys.push({ function: name });
				}
			});
			if (keys.length) rows.push(keys);
		});
		return rows;
	}

	if (typeof module === 'object' && module.exports) {
		module.exports = { previewRows: previewRows };
		return;
	}

	function drawPreview(container, rows) {
		rows.forEach(function (row) {
			var line = document.createElement('div');
			line.className = 'layout-store-row';
			row.forEach(function (cell) {
				var key = document.createElement('span');
				key.className = 'layout-store-key';
				if (typeof cell === 'string') {
					key.textContent = cell;
				} else {
					key.dataset.function = cell.function;
					// The name is contributor text: only the faces' own names, never Object.prototype's.
					key.textContent = Object.prototype.hasOwnProperty.call(FUNCTION_FACES, cell.function)
						? FUNCTION_FACES[cell.function]
						: '';
				}
				line.appendChild(key);
			});
			container.appendChild(line);
		});
	}

	function copyCode(button, strings) {
		var code = button.dataset.code;
		function done() {
			// The status beside the button says it to a screen reader.
			var status = button.nextElementSibling;
			button.textContent = status.textContent = strings.copied;
			setTimeout(function () {
				button.textContent = strings.copy;
				status.textContent = '';
			}, 2000);
		}
		// Clipboard refused (an insecure origin, a denied permission): show the code to copy by hand.
		function showCode() {
			window.prompt(strings.copy, code);
		}
		if (navigator.clipboard && navigator.clipboard.writeText) {
			navigator.clipboard.writeText(code).then(done, showCode);
		} else {
			showCode();
		}
	}

	var geometry = JSON.parse(document.getElementById('layout-store-geometry').textContent);
	var strings = JSON.parse(document.getElementById('layout-store-strings').textContent);
	// Copy buttons first: a preview that fails to draw never leaves them dead.
	document.querySelectorAll('.layout-store-copy').forEach(function (button) {
		button.addEventListener('click', function () { copyCode(button, strings); });
	});
	var filters = document.querySelector('.layout-store-filters');
	if (filters) {
		filters.hidden = false;
		filters.addEventListener('click', function (event) {
			var chosen = event.target.closest('button');
			if (!chosen) return;
			filters.querySelectorAll('button').forEach(function (button) {
				button.setAttribute('aria-pressed', String(button === chosen));
			});
			document.querySelectorAll('.layout-store-card').forEach(function (card) {
				card.hidden = Boolean(chosen.dataset.filter) && card.dataset.kind !== chosen.dataset.filter;
			});
		});
	}
	document.querySelectorAll('.layout-store-preview').forEach(function (container) {
		var rows = previewRows(geometry, JSON.parse(container.dataset.layout));
		if (rows) drawPreview(container, rows);
	});
})();
