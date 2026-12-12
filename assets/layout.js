// Layout submission page: checks the share code, name and description, then opens the
// repository's layout issue form with the three fields filled.
(function () {
	'use strict';

	var ISSUE_URL = 'https://github.com/taigikeyboard/taigikeyboard/issues/new';
	// The share text the app writes. Only the prefix is checked here; the repository's workflow
	// (tools/layouts/apply_submission.py) reads the layout inside.
	var CODE_PREFIX = 'taigi-layout:v1.';
	// Same limits tools/layouts/apply_submission.py enforces, counted in code points as Python does,
	// so an Extension B Hanji like 𪜶 is one character.
	var MAX_NAME = 40;
	var MAX_DESCRIPTION = 1000;
	var REJECTED_CHARACTER = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}\p{Co}\p{Cn}]/u;
	// A longer URL is refused, since GitHub answers 414 past its server limit (as assets/translate.js).
	var MAX_URL_LENGTH = 8000;

	var strings = JSON.parse(document.getElementById('layout-strings').textContent);
	var form = document.getElementById('layout-form');
	var fields = {
		code: document.getElementById('layout-code'),
		name: document.getElementById('layout-name'),
		description: document.getElementById('layout-description')
	};

	function problemOf(id) {
		return document.getElementById(fields[id].id + '-problem');
	}

	function clear(id) {
		problemOf(id).textContent = '';
		fields[id].removeAttribute('aria-invalid');
	}

	function mark(id, reason) {
		var problem = problemOf(id);
		// Cleared first, so the alert is read again when the same reason repeats.
		problem.textContent = '';
		fields[id].setAttribute('aria-invalid', 'true');
		requestAnimationFrame(function () { problem.textContent = reason; });
	}

	// Returns the reason a text field cannot be sent, or '' when it can.
	function textProblem(text, limit, longReason, multiline) {
		if (!text) return strings.error_empty;
		if (Array.from(text).length > limit) return longReason;
		if (!multiline && text.indexOf('\n') !== -1) return strings.error_line;
		if (REJECTED_CHARACTER.test(text.replace(/\n/g, ''))) return strings.error_character;
		return '';
	}

	function issueUrl(values) {
		var params = new URLSearchParams({
			template: 'layout.yml',
			title: '[layout] ' + values.name,
			code: values.code,
			name: values.name,
			description: values.description
		});
		var url = ISSUE_URL + '?' + params.toString();
		return url.length <= MAX_URL_LENGTH ? url : '';
	}

	function send(event) {
		event.preventDefault();
		var values = {};
		Object.keys(fields).forEach(function (id) {
			clear(id);
			values[id] = fields[id].value.trim();
		});
		var problems = {
			code: !values.code ? strings.error_empty :
				values.code.indexOf(CODE_PREFIX) === -1 ? strings.error_code : '',
			name: textProblem(values.name, MAX_NAME, strings.error_name_long, false),
			description: textProblem(values.description, MAX_DESCRIPTION, strings.error_description_long, true)
		};
		var url = '';
		if (!problems.code && !problems.name && !problems.description) {
			url = issueUrl(values);
			// The share code is a few hundred characters, so a long description is what overflows.
			if (!url) problems.description = strings.error_url;
		}
		var firstInvalid = null;
		Object.keys(fields).forEach(function (id) {
			if (!problems[id]) return;
			mark(id, problems[id]);
			firstInvalid = firstInvalid || fields[id];
		});
		if (firstInvalid) {
			firstInvalid.focus();
			return;
		}
		var tab = window.open(url, '_blank');
		if (tab) {
			tab.opener = null;
		} else {
			// Blocked (some in-app browsers): go there in this tab; the text rides in the URL.
			window.location.href = url;
		}
	}

	Object.keys(fields).forEach(function (id) {
		fields[id].addEventListener('input', function () { clear(id); });
	});
	form.addEventListener('submit', send);
})();
