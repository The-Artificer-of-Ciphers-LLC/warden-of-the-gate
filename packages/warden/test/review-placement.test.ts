import { readFileSync } from 'node:fs';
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

// W-36 (#96): the sprawl finding also covers a new harness or fixture set for code that already has a test home (ADR 0017 "Review reports sprawl").
// A redundant added test (one that kills no new mutant) is NOT a finding: it is shown on the card only (ADR 0017 status line, 2026-11-27; PRD section 5 Review [S]).
const HOME = homes({ 'src/review/slice.ts': 'test/review-slice.test.ts' });
const FIXTURE = { path: 'test/fixtures/review-slice-cases.json', status: 'added', patch: patch('{"a": 1}') };
const HARNESS = { path: 'test/harness/run-slice.ts', status: 'added', patch: patch('export const run = () => 1;') };

test('a new fixture file or harness under the test paths for code that has a test home is a sprawl finding naming the file and the existing home', () => {
  const f = placementFindings([SRC, FIXTURE, HARNESS], HOME);
  assert.deepEqual(f.map((x) => x.path), ['test/fixtures/review-slice-cases.json', 'test/harness/run-slice.ts']);
  for (const x of f) { assert.ok(isScanFinding(x)); assert.equal(x.severity, 'minor'); assert.match(x.rationale, /src\/review\/slice\.ts/); assert.match(x.rationale, /test\/review-slice\.test\.ts/); assert.match(x.correction, /existing test file/); }
  assert.equal(new Set(f.map((x) => x.id)).size, f.length, 'finding ids are unique');
});

test('a new fixture or harness is not sprawl when the change adds a new unit, when the home is unknown or absent, or when the file is a snapshot or an ordinary new case', () => {
  assert.deepEqual(placementFindings([SRC, { path: 'src/review/fresh.ts', status: 'added', patch: patch('export const a = 1;') }, FIXTURE], HOME), [], 'a new unit may bring its own fixtures');
  assert.deepEqual(placementFindings([SRC, FIXTURE], homes({ 'src/review/slice.ts': undefined })), [], 'unknown placement is reported as unknown, not as sprawl');
  assert.deepEqual(placementFindings([SRC, FIXTURE], homes({ 'src/review/slice.ts': null })), [], 'no home yet: the fixture belongs with the first test file');
  assert.deepEqual(placementFindings([SRC, { path: 'test/__snapshots__/slice.snap', status: 'added', patch: patch('x') }], HOME), [], 'snapshots are the test-diff scan\'s business');
  assert.deepEqual(placementFindings([SRC, { path: 'test/review-slice.test.ts', status: 'modified', patch: patch("test('a new case', () => {});") }], HOME), []);
  assert.deepEqual(placementFindings([SRC, { path: 'docs/fixtures/x.json', status: 'added', patch: patch('{}') }], HOME), [], 'a file outside the test paths is not test support');
});

test('there is no redundant-test check: an added test that adds nothing is never a finding, whatever it repeats', () => {
  const dup = { path: 'test/review-slice.test.ts', status: 'modified', patch: patch("test('same as the one above', () => { assert.equal(1, 1); });") };
  assert.deepEqual(placementFindings([SRC, dup], HOME), []);
  const src = readFileSync(new URL('../src/review/placement.ts', import.meta.url), 'utf8'); assert.doesNotMatch(src.replace(/\/\*[\s\S]*?\*\//g, ''), /redundan/i, 'no code path for a redundant test (S-3: card only)');
});
