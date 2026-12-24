import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { serializeEdit } from '../../assets/layout-record.js';
import { applyEdits, readEdits, repeats, toData } from './edits.mjs';
import { formOf, LAYOUT, recordOf, shareCode } from './fixtures.mjs';
import { errorsOf, pullRequestMode, validatePullRequest } from './validate.mjs';

const OWNER = '583231+octocat@users.noreply.github.com';
const OTHER = '99+mallory@users.noreply.github.com';
// newest first, as build_index.py writes them
const RECORDS = [recordOf({ number: 9, contributor: 'mallory', contributorId: 99, layout: { ...LAYOUT, name: 'nine' } }), recordOf({ number: 7, layout: { ...LAYOUT, name: 'seven' } }), recordOf({ number: 1 })];
const DELETE = serializeEdit(null);

// A repository without edits but for `files`; `commit(files, email)` writes files (null removes) on top.
function repository(t, files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'layout-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: root, encoding: 'utf8' }).trim();
  const commit = (changes, email = OWNER) => {
    for (const [path, content] of Object.entries(changes)) {
      if (content === null) rmSync(join(root, path));
      else {
        mkdirSync(join(root, path, '..'), { recursive: true });
        writeFileSync(join(root, path), content);
      }
    }
    git('add', '-A');
    git('commit', '-q', `--author=x <${email}>`, '-m', 'x');
    return git('rev-parse', 'HEAD');
  };
  git('init', '-q', '-b', 'main');
  const base = commit({ 'README.md': 'site', ...files });
  const errors = (mode = 'edit') => validatePullRequest(root, base, git('rev-parse', 'HEAD'), mode, RECORDS).errors.map((error) => error.replace(/^[0-9a-f]{40}: /, ''));
  return { root, commit, errors };
}

test('contributors edit and delete their own layouts', (t) => {
  const repo = repository(t);
  repo.commit({ 'layout-edits/1.json': serializeEdit(formOf(1)) });
  repo.commit({ 'layout-edits/1.json': serializeEdit(formOf(2)) });
  repo.commit({ 'layout-edits/7.json': DELETE }, '583231+renamed@users.noreply.github.com');
  assert.deepEqual(repo.errors(), []);
});

test("nobody changes another contributor's layout", (t) => {
  for (const text of [DELETE, serializeEdit(formOf(1))]) {
    const repo = repository(t);
    repo.commit({ 'layout-edits/1.json': text }, OTHER);
    assert.deepEqual(repo.errors(), ['layout-edits/1.json belongs to account 583231, not to the commit author 99']);
  }
});

test('a contributor changes nothing else', (t) => {
  const repo = repository(t, { 'layout-edits/1.json': serializeEdit(formOf(1)), 'layout-edits/7.json': DELETE });
  repo.commit({ 'layout-edits/8.json': DELETE });
  repo.commit({ 'layout-edits/7.json': serializeEdit(formOf(2)) });
  repo.commit({ 'layout-edits/1.json': null });
  repo.commit({ '.github/workflows/x.yml': 'x' });
  repo.commit({ 'README.md': 'x' }, 'someone@example.com');
  assert.deepEqual(repo.errors(), [
    'layout-edits/8.json names no submitted layout',
    'layout-edits/7.json is deleted already',
    'layout-edits/1.json has change type D',
    '.github/workflows/x.yml is not a layout edit: a contributor changes nothing else',
    'author someone@example.com is not <id>+<login>@users.noreply.github.com',
  ]);
});

test('outside pull requests leave layout-edits/ alone; members are judged by the merge', (t) => {
  const repo = repository(t);
  repo.commit({ 'layout-edits/1.json': DELETE, 'README.md': 'x' }, OTHER);
  assert.deepEqual(repo.errors('outside'), ['layout-edits/1.json: layouts change only through the site']);
  assert.deepEqual(repo.errors('member'), []);
});

test("only the App's own branches count as a contributor's", () => {
  const pr = { author: 'taigikeyboard-layout[bot]', association: 'NONE', headRepo: 'o/r', repo: 'o/r' };
  assert.equal(pullRequestMode(pr), 'edit');
  assert.equal(pullRequestMode({ ...pr, headRef: 'layout-delete/1/2' }), 'delete');
  assert.equal(pullRequestMode({ ...pr, headRepo: 'fork/r', headRef: 'layout-delete/1/2' }), 'outside');
  assert.equal(pullRequestMode({ ...pr, author: 'someone' }), 'outside');
  assert.equal(pullRequestMode({ ...pr, author: 'someone', association: 'MEMBER' }), 'member');
});

test('a delete merges by itself, so it is one commit deleting one own layout', (t) => {
  const alone = 'a delete is one commit that marks one layout as deleted';
  const deleted = repository(t);
  deleted.commit({ 'layout-edits/1.json': DELETE });
  assert.deepEqual(deleted.errors('delete'), []);
  // an edit added to the branch later must not ride along
  deleted.commit({ 'layout-edits/7.json': serializeEdit(formOf(1)) });
  assert.deepEqual(deleted.errors('delete'), [alone]);
  const edit = repository(t);
  edit.commit({ 'layout-edits/1.json': serializeEdit(formOf(1)) });
  assert.deepEqual(edit.errors('delete'), [alone]);
  const undo = repository(t, { 'layout-edits/1.json': serializeEdit(formOf(1)) });
  undo.commit({ 'layout-edits/1.json': null });
  assert.ok(undo.errors('delete').includes(alone));
  const other = repository(t);
  other.commit({ 'layout-edits/1.json': DELETE }, OTHER);
  assert.equal(other.errors('delete').length, 1);
});

test('the site shows the edits and leaves out what was deleted', (t) => {
  const { root } = repository(t, { 'layout-edits/README.md': 'x', 'layout-edits/1.json': serializeEdit(formOf(1)), 'layout-edits/9.json': DELETE });
  const { edits, errors } = readEdits(root);
  assert.deepEqual([errors, applyEdits(RECORDS, edits).map(({ id, entry }) => [id, entry.name])], [[], [['7', '我 ê 齒盤'], ['1', 'layout 1']]]);
});

test('an edit that repeats another layout, a stray file and a broken one are found', (t) => {
  // the same layout with its keys in another order
  const seven = shareCode(Object.fromEntries(Object.entries({ ...LAYOUT, name: 'seven' }).reverse()));
  const { root } = repository(t, { 'layout-edits/9.json': serializeEdit(formOf(1, { code: seven })), 'layout-edits/notes.txt': 'x', 'layout-edits/1.json': '{}' });
  const { edits, errors } = readEdits(root);
  assert.ok(errors.some(({ path }) => path === 'layout-edits/notes.txt') && errors.some(({ path }) => path === 'layout-edits/1.json'));
  assert.deepEqual(repeats(RECORDS, applyEdits(RECORDS, edits)), [{ path: 'layout-edits/9.json', text: 'the same layout as 7', other: 'layout-edits/7.json' }]);
});

test('two layouts submitted the same block neither contributor\'s next edit', () => {
  const records = [recordOf({ number: 2 }), recordOf({ number: 1 })];
  assert.deepEqual(repeats(records, applyEdits(records, new Map())), []);
});

test('the data holds no character YAML refuses', () => {
  const value = { keys: ['a\x80b', '\x7f', '\uffff', '𪜶ㆠ'] };
  assert.match(toData(value), /^[^\x7f-\x9f\uffff]*$/);
  assert.deepEqual(JSON.parse(toData(value)), value);
});

test('a pull request answers only for the files it changes', () => {
  const errors = [{ path: 'layout-edits/2.json', text: 'the same layout as 1', other: 'layout-edits/1.json' }, { path: 'layout-edits/3.json', text: 'not JSON' }];
  assert.deepEqual(errorsOf(errors, ['layout-edits/4.json']), []);
  assert.deepEqual(errorsOf(errors, ['layout-edits/1.json']), [errors[0]]);
  assert.deepEqual(errorsOf(errors, ['layout-edits/3.json']), [errors[1]]);
});
