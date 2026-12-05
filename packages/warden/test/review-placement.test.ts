import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEST_PLACEMENT_RULE, findTestHomes, placementFindings, testHomeCandidates } from '../src/review/placement.ts';
import { isScanFinding } from '../src/review/test-scan.ts';

/** ADR 0017 (decided 2026-11-26): new behavior gets new cases in the existing test file for that code; a new test file is allowed only for a new unit. A new test file for code that already has a test home is a Review finding.
 *  Where Warden cannot tell the test home, it says nothing rather than raise a sprawl finding. */
const patch = (...added: string[]) => `@@ -0,0 +1,${added.length} @@\n${added.map((l) => '+' + l).join('\n')}`;
const SRC = { path: 'src/review/slice.ts', status: 'modified', patch: '@@ -1 +1 @@\n-a\n+b' };
const NEW_TEST = (imp = "import { runReview } from '../src/review/slice.ts';") => ({ path: 'test/review-slice-extra.test.ts', status: 'added', patch: patch(imp, "test('x', () => {});") });
const homes = (m: Record<string, string | null | undefined>) => (p: string) => m[p];

test('a new test file that imports code which already has a test home is a finding with the home named; it is recomputed by Warden, never asked of the model', () => {
  const f = placementFindings([SRC, NEW_TEST()], homes({ 'src/review/slice.ts': 'test/review-slice.test.ts' }));
  assert.equal(f.length, 1); assert.equal(f[0].path, 'test/review-slice-extra.test.ts'); assert.ok(isScanFinding(f[0]));
  assert.match(f[0].rationale, /new test file.*src\/review\/slice\.ts.*test\/review-slice\.test\.ts/); assert.match(f[0].correction, /existing test file/);
});

test('no finding when the change adds a new unit, when the test home is unknown or absent, when the new test does not import changed code, or when the file is not a test', () => {
  const H = homes({ 'src/review/slice.ts': 'test/review-slice.test.ts' });
  assert.deepEqual(placementFindings([SRC, { path: 'src/review/fresh.ts', status: 'added', patch: patch('export const a = 1;') }, NEW_TEST()], H), [], 'a new module may bring its own test file');
  assert.deepEqual(placementFindings([SRC, NEW_TEST()], homes({ 'src/review/slice.ts': undefined })), [], 'unknown placement is reported as unknown, not as sprawl');
  assert.deepEqual(placementFindings([SRC, NEW_TEST()], homes({ 'src/review/slice.ts': null })), [], 'the code had no test home, so this file is the home');
  assert.deepEqual(placementFindings([SRC, NEW_TEST("import { z } from '../src/other.ts';")], H), []);
  assert.deepEqual(placementFindings([SRC, { path: 'test/review-slice.test.ts', status: 'modified', patch: patch("test('a new case', () => {});") }], H), [], 'a new case in the existing file is the rule');
  assert.deepEqual(placementFindings([SRC, { path: 'docs/x.md', status: 'added', patch: patch('x') }], H), []);
});

test('test homes are found by the repository conventions: test or tests directories, beside the file, a directory-prefixed name, spec files, python and go', () => {
  const c = testHomeCandidates('src/review/slice.ts');
  for (const p of ['test/slice.test.ts', 'test/review-slice.test.ts', 'tests/slice.test.ts', 'src/review/slice.test.ts', 'src/review/__tests__/slice.test.ts', 'test/slice.spec.ts']) assert.ok(c.includes(p), p);
  assert.ok(testHomeCandidates('pkg/mod/util.py').includes('tests/test_util.py')); assert.ok(testHomeCandidates('pkg/mod/util.go').includes('pkg/mod/util_test.go'));
});

test('findTestHomes probes the base revision for each candidate: the first that exists is the home, none is null, a failing probe is unknown', async () => {
  const have = new Set(['test/review-slice.test.ts']);
  const got = await findTestHomes(['src/review/slice.ts', 'src/review/lone.ts', 'src/review/broken.ts'], async (p) => { if (p.includes('broken')) throw new Error('boom'); return have.has(p) ? 'x' : null; });
  assert.deepEqual([...got], [['src/review/slice.ts', 'test/review-slice.test.ts'], ['src/review/lone.ts', null], ['src/review/broken.ts', undefined]]);
});

test('the rule sentence tells the implementer to add cases to the existing file and to open a new file only for a new unit', () => {
  assert.match(TEST_PLACEMENT_RULE, /new cases in the existing test file/); assert.match(TEST_PLACEMENT_RULE, /do not edit existing cases/i); assert.match(TEST_PLACEMENT_RULE, /new test file only for a new function, module or class/);
});
