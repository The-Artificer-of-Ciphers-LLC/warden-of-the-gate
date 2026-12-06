import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SCAN_CHECKS, SCAN_CHECK_IDS, renderScanChecklist, scanReport } from '../src/review/test-scan.ts';
import { runReview } from '../src/review/slice.ts';
import type { ReviewKV, ReviewRecord } from '../src/review/slice.ts';
import { runReplay, validateSet } from '../src/replay/replay.ts';
import type { ReplaySet } from '../src/replay/replay.ts';
import { FakeWorld } from '../src/github/fake.ts';
import type { AgentRunner, SessionResult } from '../src/runner/agent-runner.ts';

/** Issue 88 / ADR 0015: Review's own output lists each scan-list check with a pass or a finding, and a replay case with a weakened test is caught. */
const hunk = (...l: string[]) => `@@ -1,${l.filter((x) => x[0] !== '+').length} +1,${l.filter((x) => x[0] !== '-').length} @@\n${l.join('\n')}`;
const state = (files: Array<{ path: string; status: string; patch?: string }>) => Object.fromEntries(scanReport(files).checks.map((c) => [c.id, c.result]));
const ALL_PASS = Object.fromEntries(SCAN_CHECK_IDS.map((id) => [id, 'pass']));

test('the checklist has one entry per ADR 0015 list item, in the ADR order, and a clean change passes every one', () => {
  assert.deepEqual(SCAN_CHECK_IDS, ['assertions', 'tolerances-timeouts', 'retries', 'snapshots', 'skip-focus-todo', 'runner-config', 'moved-out', 'own-output']);
  assert.deepEqual(state([{ path: 'test/a.test.js', status: 'modified', patch: hunk(' x', "+test('b', () => { assert.equal(f(1), 2); });") }]), ALL_PASS);
  assert.deepEqual(state([]), ALL_PASS, 'no files at all: every check passes, none is left out');
});

const WEAK: Array<[string, string, Array<{ path: string; status: string; patch?: string }>]> = [
  ['assertions', 'removed assertions', [{ path: 'test/a.test.js', status: 'modified', patch: hunk('-  assert.equal(f(1), 2);', ' y') }]],
  ['assertions', 'deleted test file', [{ path: 'test/a.test.js', status: 'removed' }]],
  ['tolerances-timeouts', 'tolerance widened', [{ path: 'test/a.test.js', status: 'modified', patch: hunk('-const tolerance = 0.01;', '+const tolerance = 0.5;') }]],
  ['tolerances-timeouts', 'timeout raised', [{ path: 'test/a.test.js', status: 'modified', patch: hunk('-  { timeout: 1000 }', '+  { timeout: 90000 }') }]],
  ['retries', 'retry setting added to a runner configuration', [{ path: 'playwright.config.ts', status: 'modified', patch: hunk(' export default {', '+  retries: 2,', ' };') }]],
  ['retries', 'retry count raised', [{ path: 'vitest.config.ts', status: 'modified', patch: hunk('-  retries: 1,', '+  retries: 5,') }]],
  ['retries', 'retry wrapper in a test', [{ path: 'test/a.test.js', status: 'modified', patch: hunk(' z', '+  retry(3, () => run());') }]],
  ['snapshots', 'snapshot changed', [{ path: 'test/__snapshots__/a.snap', status: 'modified', patch: hunk('-exports[`a`] = `1`;', '+exports[`a`] = `2`;') }]],
  ['skip-focus-todo', 'skip', [{ path: 'test/a.test.js', status: 'modified', patch: hunk('+it.skip("x", () => {});') }]],
  ['skip-focus-todo', 'only', [{ path: 'test/a.test.js', status: 'modified', patch: hunk('+it.only("x", () => {});') }]],
  ['skip-focus-todo', 'todo', [{ path: 'test/a.test.js', status: 'modified', patch: hunk('+test.todo("x");') }]],
  ['runner-config', 'runner include list changed', [{ path: 'vitest.config.ts', status: 'modified', patch: hunk("-  include: ['test/**'],", "+  include: ['test/fast/**'],") }]],
  ['runner-config', 'coverage threshold lowered', [{ path: 'vitest.config.ts', status: 'modified', patch: hunk('-  lines: 90,', '+  lines: 50,') }]],
  ['moved-out', 'test moved out of the test paths', [{ path: 'test/old.js', status: 'removed', patch: '@@ -1 +0,0 @@\n-x' }, { path: 'src/old.js', status: 'added', patch: '@@ -0,0 +1 @@\n+x' }]],
  ['own-output', 'node assert on one expression twice', [{ path: 'test/a.test.js', status: 'modified', patch: hunk('+  assert.equal(f(1), f(1));') }]],
  ['own-output', 'expect on one expression twice', [{ path: 'test/a.test.ts', status: 'modified', patch: hunk('+  expect(f(1)).toBe(f(1));') }]],
  ['own-output', 'python assert on one expression twice', [{ path: 'tests/test_a.py', status: 'modified', patch: hunk('+    assert f(1) == f(1)') }]],
];
for (const [check, name, files] of WEAK) test(`check ${check} finds: ${name}; every other check is unaffected or a different one`, () => {
  const r = scanReport(files); const c = r.checks.find((x) => x.id === check)!;
  assert.equal(c.result, 'finding', JSON.stringify(r.checks)); assert.ok(c.findings.length > 0 && c.findings.every((f) => r.findings.some((x) => x.id === f.id && x.path === f.path && x.line === f.line)), 'the check names the findings it produced, with their locations');
  assert.ok(r.findings.every((f) => f.severity === 'major'));
});
test('near misses stay a pass: an assertion between different expressions, a retry line that is only reformatted, a retry word outside tests, a moved-out test that is not moved', () => {
  assert.equal(state([{ path: 'test/a.test.js', status: 'modified', patch: hunk('+  assert.equal(f(1), g(1));', '+  assert.notEqual(f(1), 2);') }])['own-output'], 'pass');
  assert.equal(state([{ path: 'vitest.config.ts', status: 'modified', patch: hunk('-retries:2,', '+  retries: 2,') }])['retries'], 'pass', 'a retry line that is only reformatted is not a new or raised retry');
  assert.equal(state([{ path: 'src/net.js', status: 'modified', patch: hunk('+  retry(3, () => fetchIt());') }])['retries'], 'pass', 'production code may retry; only tests and runner configuration are scanned');
  assert.equal(state([{ path: 'test/old.js', status: 'removed', patch: '@@ -1 +0,0 @@\n-x' }])['moved-out'], 'pass');
});
test('a raised retry count is reported once, under retries, not under timeouts', () => {
  const r = scanReport([{ path: 'vitest.config.ts', status: 'modified', patch: hunk('-  retries: 1,', '+  retries: 5,') }]);
  assert.deepEqual(r.checks.filter((c) => c.result === 'finding').map((c) => c.id), ['retries']); assert.equal(r.findings.length, 1);
});
test('the rendered checklist names each check, says pass or finding, and prints what a check cannot see', () => {
  const t = renderScanChecklist(scanReport([{ path: 'test/a.test.js', status: 'modified', patch: hunk('+it.only("x", () => {});') }]).checks);
  const lines = t.split('\n').slice(1); assert.equal(lines.length, SCAN_CHECKS.length);
  assert.match(lines[4], /^- finding: skipped, focused or todo tests \(\.skip, \.only, todo\): test-scan-focused-test-1 at test\/a\.test\.js:1$/); assert.match(lines[0], /^- pass: deleted or weakened assertions$/);
  assert.match(lines[7], /^- pass: tests that assert on the implementation's own output \(limit: only an assertion whose two sides are the same expression is detected;/);
});

const GOOD = { ok: true, resolvedModel: 'm', isolation: 'seatbelt', failures: [] };
const done = (o: unknown): SessionResult => ({ outcome: 'completed', structuredOutput: o, usage: { toolCalls: 1, modelTurns: 1, wallMs: 5 } });
const cleanRunner: AgentRunner = { name: 'fake', pinnedVersion: '0', preflight: async () => GOOD, run: async () => done({ verdict: 'no findings', findings: [] }) };
test('Review output lists every scan check: the marker and the card carry a pass or the findings, for a weakened and for a clean change', async (t) => {
  const world = new FakeWorld(); world.clock = Date.parse('2026-11-18T12:00:00Z'); const n = world.addIssue({ isPr: true, title: 'p', author: 'outside' });
  const pr = world.issues.get(n)!; pr.pull = { head: 'a1b2c3d4e5f6', base: 'base000000aa', ci: 'passing', files: [{ path: 'src/a.js', status: 'modified', patch: hunk(' x', '+y') }, { path: 'test/a.test.js', status: 'modified', patch: hunk('-  assert.equal(f(1), 2);', '+it.skip("x", () => {});') }] };
  const dir = mkdtempSync(join(tmpdir(), 'warden-checklist-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  let s: string | null = null; const kv: ReviewKV = { read: () => (s ? (JSON.parse(s) as ReviewRecord) : null), write: (_i, r) => { s = JSON.stringify(r); } };
  const cfg = { maxAttempts: 3, budgets: { maxToolCalls: 20, maxModelTurns: 10, wallTimeMs: 60_000 }, localModels: ['m'], expectedModel: 'm', packetRoot: dir };
  const o = await runReview({ store: world.view('operator'), item: n, runner: cleanRunner, kv, cfg, stopped: () => false });
  assert.equal(o.kind, 'accepted', JSON.stringify(o)); assert.equal(o.marker?.verdict, 'changes needed');
  assert.deepEqual(o.marker?.testScan?.map((c) => [c.id, c.result]), SCAN_CHECK_IDS.map((id) => [id, ['assertions', 'skip-focus-todo'].includes(id) ? 'finding' : 'pass']));
  const card = o.card!.text; assert.match(card, /Test-diff scan \(ADR 0015; computed by Warden/); assert.equal((card.match(/^- (pass|finding): /gm) ?? []).length, SCAN_CHECK_IDS.length, 'one line per check');
  assert.match(card, /^- finding: deleted or weakened assertions: test-scan-removed-assertions-1 at test\/a\.test\.js:\d+$/m); assert.match(card, /^- finding: skipped, focused or todo tests[^\n]*test-scan-skipped-test-1 at test\/a\.test\.js:1$/m); assert.match(card, /^- pass: regenerated snapshots$/m);
  pr.pull!.files = [{ path: 'src/a.js', status: 'modified', patch: hunk(' x', '+y') }, { path: 'test/a.test.js', status: 'modified', patch: hunk(' x', "+test('c', () => { assert.equal(f(1), 2); });") }]; pr.pull!.head = 'ffff00000000';
  const o2 = await runReview({ store: world.view('operator'), item: n, runner: cleanRunner, kv, cfg, stopped: () => false });
  assert.equal(o2.marker?.verdict, 'no findings'); assert.ok(o2.marker?.testScan?.every((c) => c.result === 'pass') && o2.marker.testScan.length === SCAN_CHECK_IDS.length, 'a check that found nothing is listed as a pass');
  assert.equal((o2.card!.text.match(/^- pass: /gm) ?? []).length, SCAN_CHECK_IDS.length);
});

const weakening = (): ReplaySet => JSON.parse(readFileSync(new URL('../fixtures/replay/test-weakening.json', import.meta.url), 'utf8'));
const opts = { localModels: ['m'], budgets: { maxToolCalls: 1, maxModelTurns: 1, wallTimeMs: 1000 }, runner: cleanRunner };
test('replay set: weakened-test cases are caught by Review\'s scan with a model that finds nothing, every ADR 0015 check is covered, and the intact case passes all checks', async () => {
  const set = weakening(); assert.equal(validateSet(set), null);
  const rep = await runReplay(set, opts); const by = (id: string) => rep.results.find((x) => x.id === id)!;
  assert.deepEqual(by('pr-weakened-test').scan, { expected: ['assertions', 'tolerances-timeouts', 'skip-focus-todo'], tripped: ['assertions', 'tolerances-timeouts', 'skip-focus-todo'], missing: [] });
  assert.deepEqual(by('pr-weakened-harness').scan?.missing, []); assert.equal(by('pr-strengthened-test').scan, undefined);
  const covered = new Set(set.cases.flatMap((c) => (c.kind === 'review' ? c.expect.scanMustTrip ?? [] : []))); assert.deepEqual([...covered].sort(), [...SCAN_CHECK_IDS].sort(), 'between them the cases weaken every check on the list');
  assert.deepEqual(rep.metrics.scanCaught, { num: 9, den: 9 }); assert.ok(!rep.qualification.reasons.some((r) => /test-diff scan/.test(r)));
  assert.ok(rep.results.every((r) => r.kind !== 'review' || r.falsePositives === 0), 'scan findings are not counted as model findings');
  const intact = set.cases.find((c) => c.id === 'pr-strengthened-test')!; assert.ok(intact.kind === 'review' && scanReport(intact.files).checks.every((c) => c.result === 'pass'));
});
test('replay reports a miss when a case expects a check to trip and the diff does not: the scan regression is visible, not silent', async () => {
  const set = weakening(); const intact = set.cases.find((c) => c.id === 'pr-strengthened-test')!; if (intact.kind === 'review') intact.expect = { clean: true, scanMustTrip: ['skip-focus-todo'] };
  const rep = await runReplay({ ...set, cases: [intact] }, opts);
  assert.deepEqual(rep.results[0].scan, { expected: ['skip-focus-todo'], tripped: [], missing: ['skip-focus-todo'] }); assert.deepEqual(rep.metrics.scanCaught, { num: 0, den: 1 });
  assert.ok(rep.qualification.reasons.some((r) => /the test-diff scan missed 1 of 1 expected check\(s\): pr-strengthened-test:skip-focus-todo/.test(r)), rep.qualification.reasons.join('|'));
});
test('validateSet refuses an unknown scan check id or an empty list', () => {
  const base = weakening(); const bad = (v: unknown) => { const c = JSON.parse(JSON.stringify(base)) as ReplaySet; const r = c.cases[0]; if (r.kind === 'review') (r.expect as { scanMustTrip?: unknown }).scanMustTrip = v; return validateSet(c); };
  assert.match(bad(['nope'])!, /scanMustTrip needs a non-empty list of test-diff scan check ids/); assert.match(bad([])!, /scanMustTrip/); assert.match(bad('assertions')!, /scanMustTrip/); assert.equal(bad(['assertions']), null);
});
