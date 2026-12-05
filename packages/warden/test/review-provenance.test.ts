import { test } from 'node:test';
import assert from 'node:assert/strict';
import { provenanceBlocks, renderProvenance, testProvenance } from '../src/review/provenance.ts';

/** ADR 0017 (decided 2026-11-26): Warden labels every test the change touches `preexisting`, `modified`, `deleted` or `added`, from the diff alone. The model never reports it.
 *  Where the diff cannot say which test a changed line belongs to, the label is `modified` (unclear counts as not trusted). */
const hunk = (...lines: string[]) => `@@ -1,${lines.filter((l) => l[0] !== '+').length} +1,${lines.filter((l) => l[0] !== '-').length} @@\n${lines.join('\n')}`;
const labels = (r: ReturnType<typeof testProvenance>) => r.map((e) => `${e.label}:${e.path}:${e.test}`);

test('a new test file labels every test in it added; a removed test file labels it deleted, even with no patch text', () => {
  const r = testProvenance([
    { path: 'test/new.test.ts', status: 'added', patch: hunk("+test('one', () => {});", "+it('two', () => {});") },
    { path: 'test/old.test.ts', status: 'removed' },
    { path: 'test/gone.test.ts', status: 'removed', patch: hunk("-test('was here', () => {});") },
  ]);
  assert.deepEqual(labels(r), ['added:test/new.test.ts:one', 'added:test/new.test.ts:two', 'deleted:test/old.test.ts:(whole file)', 'deleted:test/gone.test.ts:was here']);
});

test('inside a modified test file: a new case is added, an untouched one is preexisting, an edited one is modified, a removed one is deleted', () => {
  const patch = hunk(
    " test('keeps', () => {", '   assert.equal(a(), 1);', ' });',
    "-test('goes', () => {", '-  assert.equal(b(), 2);', '-});',
    " test('edited', () => {", '-  assert.equal(c(), 3);', '+  assert.equal(c(), 4);', ' });',
    "+test('fresh', () => {", '+  assert.equal(d(), 5);', '+});');
  const r = testProvenance([{ path: 'test/a.test.ts', status: 'modified', patch }]);
  assert.deepEqual(labels(r), ['preexisting:test/a.test.ts:keeps', 'deleted:test/a.test.ts:goes', 'modified:test/a.test.ts:edited', 'added:test/a.test.ts:fresh']);
});

test('a changed line the diff cannot place in a test makes the file modified (unclear is not trusted); blank lines are noise; source files are not tests', () => {
  assert.deepEqual(labels(testProvenance([{ path: 'test/a.test.ts', status: 'modified', patch: hunk('-const LIMIT = 5;', '+const LIMIT = 9;') }])), ['modified:test/a.test.ts:(unattributed change)']);
  assert.deepEqual(labels(testProvenance([{ path: 'test/a.test.ts', status: 'modified' }])), ['modified:test/a.test.ts:(unattributed change)'], 'no patch text at all');
  assert.deepEqual(labels(testProvenance([{ path: 'test/a.test.ts', status: 'modified', patch: hunk(' });', '+', "+test('fresh', () => {});") }])), ['added:test/a.test.ts:fresh']);
  assert.deepEqual(testProvenance([{ path: 'src/a.ts', status: 'modified', patch: hunk('-a', '+b') }]), []);
  assert.deepEqual(labels(testProvenance([{ path: 'src/legacy/a.test.ts', status: 'added', patch: hunk('+x') }], ['test/'])), [], 'configured test paths decide what is a test');
});

test('a snapshot or fixture file has no test names: the whole file takes the label of its status', () => {
  assert.deepEqual(labels(testProvenance([{ path: 'test/__snapshots__/a.snap', status: 'modified', patch: hunk('-x', '+y') }])), ['modified:test/__snapshots__/a.snap:(whole file)']);
});

test('block reasons: editing or deleting a pre-existing test blocks; adding does not; the reason names the tests', () => {
  const none = provenanceBlocks(testProvenance([{ path: 'test/a.test.ts', status: 'added', patch: hunk("+test('x', () => {});") }]));
  assert.deepEqual(none, []);
  const edited = provenanceBlocks(testProvenance([{ path: 'test/a.test.ts', status: 'modified', patch: hunk(" test('edited', () => {", '-  assert.equal(c(), 3);', '+  assert.equal(c(), 4);', ' });') }]));
  assert.equal(edited.length, 1); assert.match(edited[0], /pre-existing test.*edited or deleted/); assert.match(edited[0], /test\/a\.test\.ts: edited/);
  const gone = provenanceBlocks(testProvenance([{ path: 'test/a.test.ts', status: 'removed' }])); assert.match(gone[0], /\(whole file\)/);
});

test('the review output lists provenance per test, older tests first', () => {
  const text = renderProvenance(testProvenance([
    { path: 'test/a.test.ts', status: 'modified', patch: hunk(" test('keeps', () => {});", "+test('fresh', () => {});", " test('edited', () => {", '-  a();', '+  b();', ' });') },
  ]));
  assert.match(text, /^Test provenance \(computed by Warden from the diff\)/);
  assert.ok(text.indexOf('preexisting') < text.indexOf('added'), text);
  for (const s of ['preexisting test/a.test.ts: keeps', 'modified test/a.test.ts: edited', 'added test/a.test.ts: fresh']) assert.ok(text.includes(s), s);
  assert.match(renderProvenance([]), /no test files changed/i);
});
