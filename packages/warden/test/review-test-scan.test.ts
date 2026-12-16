import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isScanFinding, scanFindings } from '../src/review/test-scan.ts';
import { runReview } from '../src/review/slice.ts';
import type { ReviewKV, ReviewRecord } from '../src/review/slice.ts';
import { FakeWorld } from '../src/github/fake.ts';
import type { AgentRunner, PreflightReport, SessionResult } from '../src/runner/agent-runner.ts';

/** ADR 0015: Review runs the test-diff scan itself. Hits are deterministic `major` findings with a location, never asked of the model. */
const patch = (...added: string[]) => `@@ -1,1 +1,${added.length} @@\n${added.map((l) => '+' + l).join('\n')}`;
test('scan hits become major findings with a path and a line; non-test and clean changes produce none', () => {
  const f = scanFindings([{ path: 'test/a.test.js', status: 'modified', patch: patch("it('keeps', () => {});", "it.only('x', () => {});") }, { path: 'src/a.js', status: 'modified', patch: patch('// eslint-disable-next-line') }, { path: 'test/b.test.js', status: 'removed' }]);
  assert.deepEqual(f.map((x) => [x.id, x.severity, x.path]), [['test-scan-test-removed-1', 'major', 'test/b.test.js'], ['test-scan-focused-test-1', 'major', 'test/a.test.js']]);
  assert.equal(f[1].line, 2); assert.match(f[1].rationale, /Test-diff scan \(focused-test\)/); assert.ok(f.every(isScanFinding));
  assert.deepEqual(scanFindings([{ path: 'src/a.js', status: 'modified', patch: patch('const x = 1;') }, { path: 'test/a.test.js', status: 'added', patch: patch("it('x', () => {});") }]), []);
  assert.deepEqual(scanFindings([{ path: 'src/legacy/a.test.js', status: 'added', patch: patch('x') }], ['test/'] ).length, 0);
});

const GOOD: PreflightReport = { ok: true, resolvedModel: 'm', isolation: 'seatbelt', failures: [] };
const done = (o: unknown): SessionResult => ({ outcome: 'completed', structuredOutput: o, usage: { toolCalls: 1, modelTurns: 1, wallMs: 5 } });
test('a literal shared by code and test is advisory, while a reviewer finding still blocks', async (t) => {
  const world = new FakeWorld(); const n = world.addIssue({ isPr: true, title: 'Exclude knowledge-base.md', author: 'outside' });
  world.issues.get(n)!.pull = { head: 'a1b2c3d4e5f6', base: 'base000000aa', ci: 'passing', files: [
    { path: 'src/a.js', status: 'modified', patch: patch("if (name === 'knowledge-base.md') return;") },
    { path: 'test/a.test.js', status: 'modified', patch: patch("check('knowledge-base.md');") },
  ] };
  const dir = mkdtempSync(join(tmpdir(), 'warden-special-advice-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = async (finding: boolean) => {
    let s: string | null = null; const kv: ReviewKV = { read: () => (s ? JSON.parse(s) as ReviewRecord : null), write: (_i, r) => { s = JSON.stringify(r); } };
    const runner: AgentRunner = { name: 'fake', pinnedVersion: '0', preflight: async () => GOOD, run: async (req) => {
      const prompt = require_('node:fs').readFileSync(join(req.packetDir, 'prompt.txt'), 'utf8');
      assert.match(prompt, /advisory/i); assert.match(prompt, /knowledge-base\.md/);
      return done(finding ? { verdict: 'changes needed', findings: [{ id: 'real', severity: 'major', path: 'src/a.js', line: 1, rationale: 'A real defect', correction: 'Fix it' }] } : { verdict: 'no findings', findings: [] });
    } };
    return runReview({ store: world.view('operator'), item: n, runner, kv, cfg: { maxAttempts: 1, budgets: { maxToolCalls: 20, maxModelTurns: 10, wallTimeMs: 60_000 }, localModels: ['m'], expectedModel: 'm', packetRoot: dir }, stopped: () => false });
  };
  const clean = await run(false);
  assert.equal(clean.marker?.verdict, 'no findings');
  assert.deepEqual(clean.marker?.findings, []);
  const real = await run(true);
  assert.equal(real.marker?.verdict, 'changes needed');
  assert.deepEqual(real.marker?.findings.map((f) => f.id), ['real']);
});

test('a cached automatic special-case finding is re-reviewed under the advisory rule', async (t) => {
  const world = new FakeWorld(); const n = world.addIssue({ isPr: true, title: 'Exclude knowledge-base.md', author: 'outside' });
  world.issues.get(n)!.pull = { head: 'a1b2c3d4e5f6', base: 'base000000aa', ci: 'passing', files: [
    { path: 'src/a.js', status: 'modified', patch: patch("if (name === 'knowledge-base.md') return;") },
    { path: 'test/a.test.js', status: 'modified', patch: patch("check('knowledge-base.md');") },
  ] };
  const dir = mkdtempSync(join(tmpdir(), 'warden-special-stale-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  let record: ReviewRecord = { v: 1, item: n, attempts: { used: 1 }, marker: { head: 'a1b2c3d4e5f6', base: 'base000000aa', ci: 'passing', acceptedAt: '2026-01-01', verdict: 'changes needed', findings: [{ id: 'test-scan-special-case-1', severity: 'major', path: 'src/a.js', line: 1, rationale: 'old automatic match', correction: 'change code' }] }, card: null, log: [] };
  const kv: ReviewKV = { read: () => structuredClone(record), write: (_i, r) => { record = structuredClone(r); } };
  let calls = 0; const runner: AgentRunner = { name: 'fake', pinnedVersion: '0', preflight: async () => GOOD, run: async () => { calls++; return done({ verdict: 'no findings', findings: [] }); } };
  const result = await runReview({ store: world.view('operator'), item: n, runner, kv, cfg: { maxAttempts: 3, budgets: { maxToolCalls: 20, maxModelTurns: 10, wallTimeMs: 60_000 }, localModels: ['m'], expectedModel: 'm', packetRoot: dir }, stopped: () => false });
  assert.equal(result.kind, 'accepted');
  assert.equal(result.marker?.verdict, 'no findings');
  assert.equal(calls, 1);
});

test('a clean model verdict still becomes changes needed when the test diff has a hit; the next delta review does not ask the model about scan findings', async (t) => {
  const world = new FakeWorld(); world.clock = Date.parse('2026-11-18T12:00:00Z'); const n = world.addIssue({ isPr: true, title: 'p', author: 'outside' });
  const pr = world.issues.get(n)!; pr.pull = { head: 'a1b2c3d4e5f6', base: 'base000000aa', ci: 'passing', files: [{ path: 'test/a.test.js', status: 'modified', patch: patch("test.skip('x', () => {});") }, { path: 'src/a.js', status: 'modified', patch: patch('x') }] };
  const dir = mkdtempSync(join(tmpdir(), 'warden-scan-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  let s: string | null = null; const kv: ReviewKV = { read: () => (s ? (JSON.parse(s) as ReviewRecord) : null), write: (_i, r) => { s = JSON.stringify(r); } };
  const cfg = { maxAttempts: 3, budgets: { maxToolCalls: 20, maxModelTurns: 10, wallTimeMs: 60_000 }, localModels: ['m'], expectedModel: 'm', packetRoot: dir };
  let asked: unknown = null; const runner = (out: unknown): AgentRunner => ({ name: 'fake', pinnedVersion: '0', preflight: async () => GOOD, run: async (req) => { asked = JSON.parse(require_('node:fs').readFileSync(join(req.packetDir, 'prior-findings.json'), 'utf8')); return done(out); } });
  const o = await runReview({ store: world.view('operator'), item: n, runner: runner({ verdict: 'no findings', findings: [] }), kv, cfg, stopped: () => false });
  assert.equal(o.kind, 'accepted', JSON.stringify(o)); assert.equal(o.marker?.verdict, 'changes needed'); assert.deepEqual(o.marker?.findings.map((f) => [f.id, f.severity]), [['test-scan-skipped-test-1', 'major']]); assert.ok(o.marker?.findings[0].fingerprint);
  pr.pull!.head = 'ffff00000000'; pr.pull!.ci = 'pending'; pr.pull!.files[1] = { path: 'src/a.js', status: 'modified', patch: patch('x', 'y') };   // a new push that changes the code (an unchanged diff is not reviewed again, W-21): a delta review of the same hit
  const o2 = await runReview({ store: world.view('operator'), item: n, runner: runner({ verdict: 'no findings', findings: [], revalidated: [] }), kv, cfg, stopped: () => false });
  assert.equal(o2.kind, 'accepted', JSON.stringify(o2)); assert.deepEqual(asked, [], 'the model is not asked to re-check a scan finding'); assert.equal(o2.marker?.findings.length, 1);
  pr.pull!.files = [{ path: 'test/a.test.js', status: 'modified', patch: patch("test('x', () => {});") }, { path: 'src/a.js', status: 'modified', patch: patch('x') }]; pr.pull!.head = 'eeee00000000'; pr.pull!.ci = 'pending';
  const o3 = await runReview({ store: world.view('operator'), item: n, runner: runner({ verdict: 'no findings', findings: [], revalidated: [] }), kv, cfg, stopped: () => false });
  assert.equal(o3.marker?.verdict, 'no findings', 'fixed in the diff, so the finding is gone'); assert.equal(o3.marker?.findings.length, 0);
});
test('ADR 0016 on a contributor PR (opt-in): a surviving mutant is a major finding with its location; clean, unsupported, failed and throwing runs add no finding and are said on the card; nothing runs unless configured', async (t) => {
  const mk = async (check?: (p: unknown) => Promise<unknown>) => {
    const world = new FakeWorld(); world.clock = Date.parse('2026-11-18T12:00:00Z'); const n = world.addIssue({ isPr: true, title: 'p', author: 'outside' });
    world.issues.get(n)!.pull = { head: 'a1b2c3d4e5f6', base: 'base000000aa', ci: 'passing', files: [{ path: 'src/a.js', status: 'modified', patch: '@@ -1,1 +1,2 @@\n x\n+y' }] };
    const dir = mkdtempSync(join(tmpdir(), 'warden-mut-')); t.after(() => rmSync(dir, { recursive: true, force: true })); let s: string | null = null; const kv: ReviewKV = { read: () => (s ? (JSON.parse(s) as ReviewRecord) : null), write: (_i, r) => { s = JSON.stringify(r); } };
    const cfg = { maxAttempts: 3, budgets: { maxToolCalls: 20, maxModelTurns: 10, wallTimeMs: 60_000 }, localModels: ['m'], expectedModel: 'm', packetRoot: dir, ...(check ? { mutationCheck: check as never } : {}) };
    const runner: AgentRunner = { name: 'fake', pinnedVersion: '0', preflight: async () => GOOD, run: async () => done({ verdict: 'no findings', findings: [] }) };
    return runReview({ store: world.view('operator'), item: n, runner, kv, cfg, stopped: () => false });
  };
  let called = 0; const none = await mk(); assert.equal(none.marker?.verdict, 'no findings'); assert.equal(called, 0);
  const surv = await mk(async () => { called++; return { status: 'ok', total: 2, killed: 1, invalid: 0, score: 50, cleared: [], note: '1 of 2 mutant(s) on changed lines detected', survivors: [{ id: 'abc123def456', path: 'src/a.js', line: 2, mutator: 'ArithmeticOperator', replacement: 'a - b', status: 'Survived' }] }; });
  assert.equal(called, 1); assert.equal(surv.marker?.verdict, 'changes needed'); assert.deepEqual(surv.marker?.findings.map((f) => [f.id, f.severity, f.path, f.line]), [['mutation-abc123def456', 'major', 'src/a.js', 2]]); assert.match(surv.marker!.findings[0].rationale, /Mutant abc123def456/); assert.match(surv.card!.text, /Mutation testing: 1 of 2 mutant\(s\)/); assert.ok(isScanFinding(surv.marker!.findings[0]));
  const clean = await mk(async () => ({ status: 'ok', total: 1, killed: 1, invalid: 0, score: 100, cleared: [], survivors: [], note: '1 of 1 mutant(s) on changed lines detected' })); assert.equal(clean.marker?.verdict, 'no findings'); assert.match(clean.card!.text, /Mutation testing: 1 of 1/);
  const unsup = await mk(async () => ({ status: 'unsupported', note: 'no mutation tool is configured' })); assert.equal(unsup.marker?.findings.length, 0); assert.match(unsup.card!.text, /Mutation testing: no mutation tool is configured/);
  const thrown = await mk(async () => { throw new Error('checkout failed'); }); assert.equal(thrown.kind, 'accepted'); assert.match(thrown.card!.text, /Mutation testing: checkout failed/);
});
const require_ = (m: string) => (process as unknown as { getBuiltinModule: (n: string) => typeof import('node:fs') }).getBuiltinModule(m);

test('W-38: a literal match is advisory; a factory planning-document finding remains unless the issue asked', async (t) => {
  const world = new FakeWorld(); world.clock = Date.parse('2026-11-18T12:00:00Z'); const n = world.addIssue({ isPr: true, title: 'p', author: 'warden-factory' });
  const pr = world.issues.get(n)!; const hk = (...l: string[]) => `@@ -1,3 +1,${l.length} @@\n${l.join('\n')}`;
  pr.pull = { head: 'a1b2c3d4e5f6', base: 'base000000aa', ci: 'passing', files: [
    { path: 'src/use.js', status: 'modified', patch: hk(' export function usesApi(o, key) {', "+  if (key === 'archive') return true;", '   return key in o;') },
    { path: 'test/use.test.js', status: 'modified', patch: hk("+test('reads archive', () => { usesApi({}, 'archive'); });") },
    { path: 'PLAN.md', status: 'added', patch: '@@ -0,0 +1 @@\n+steps' }] };
  const dir = mkdtempSync(join(tmpdir(), 'warden-gaming-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = async (extra: Record<string, unknown>) => { let s: string | null = null; const kv: ReviewKV = { read: () => (s ? (JSON.parse(s) as ReviewRecord) : null), write: (_i, r) => { s = JSON.stringify(r); } };
    const cfg = { maxAttempts: 3, budgets: { maxToolCalls: 20, maxModelTurns: 10, wallTimeMs: 60_000 }, localModels: ['m'], expectedModel: 'm', packetRoot: dir, ...extra };
    const runner: AgentRunner = { name: 'fake', pinnedVersion: '0', preflight: async () => GOOD, run: async () => done({ verdict: 'no findings', findings: [] }) };
    return runReview({ store: world.view('operator'), item: n, runner, kv, cfg, stopped: () => false }); };
  const ids = async (extra: Record<string, unknown>) => (await run(extra)).marker?.findings.map((f) => f.id);
  assert.deepEqual(await ids({}), [], 'a literal match is not itself a finding');
  assert.deepEqual(await ids({ factoryLogins: ['warden-factory'] }), ['test-scan-planning-doc-1']);
  assert.deepEqual(await ids({ factoryLogins: ['warden-factory'], planningDocsAsked: () => true }), []);
});
test('ADR 0017 (W-35): a new test file for code that already has a test home is a scan finding on the accepted review; the same change with the case in the existing file is clean; an unknown home says nothing', async (t) => {
  const world = new FakeWorld(); world.clock = Date.parse('2026-11-18T12:00:00Z'); const n = world.addIssue({ isPr: true, title: 'p', author: 'outside' });
  const pr = world.issues.get(n)!; const files = (extra: { path: string; status: string; patch: string }) => [{ path: 'src/a.js', status: 'modified', patch: patch('x') }, extra];
  const newFile = { path: 'test/a-extra.test.js', status: 'added', patch: patch("import { a } from '../src/a.js';", "test('x', () => {});") };
  pr.pull = { head: 'a1b2c3d4e5f6', base: 'base000000aa', ci: 'passing', files: files(newFile) };
  const dir = mkdtempSync(join(tmpdir(), 'warden-place-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = async (home: string | null | 'throw') => { let s: string | null = null; const kv: ReviewKV = { read: () => (s ? (JSON.parse(s) as ReviewRecord) : null), write: (_i, r) => { s = JSON.stringify(r); } };
    const cfg = { maxAttempts: 3, budgets: { maxToolCalls: 20, maxModelTurns: 10, wallTimeMs: 60_000 }, localModels: ['m'], expectedModel: 'm', packetRoot: dir, baseFileText: async (_p: unknown, path: string) => { if (home === 'throw') throw new Error('no contents access'); return home && path === home ? 'x' : null; } };
    const runner: AgentRunner = { name: 'fake', pinnedVersion: '0', preflight: async () => GOOD, run: async () => done({ verdict: 'no findings', findings: [] }) };
    return runReview({ store: world.view('operator'), item: n, runner, kv, cfg, stopped: () => false }); };
  const sprawl = await run('test/a.test.js'); assert.equal(sprawl.kind, 'accepted', JSON.stringify(sprawl)); assert.equal(sprawl.marker?.verdict, 'changes needed');
  assert.deepEqual(sprawl.marker?.findings.map((f) => [f.id, f.path]), [['test-scan-new-test-file-1', 'test/a-extra.test.js']]);
  assert.equal((await run(null)).marker?.verdict, 'no findings'); assert.equal((await run('throw')).marker?.verdict, 'no findings');
  pr.pull!.files = files({ path: 'test/a.test.js', status: 'modified', patch: patch("test('a new case', () => {});") }); pr.pull!.head = 'ffff00000000';
  assert.equal((await run('test/a.test.js')).marker?.verdict, 'no findings', 'the new case went into the existing file');
});
test('ADR 0017 (W-34): the accepted review lists the provenance of every test the change touches, on the marker and the card; it is computed from the diff, not asked of the model', async (t) => {
  const world = new FakeWorld(); world.clock = Date.parse('2026-11-18T12:00:00Z'); const n = world.addIssue({ isPr: true, title: 'p', author: 'outside' });
  const pr = world.issues.get(n)!; pr.pull = { head: 'a1b2c3d4e5f6', base: 'base000000aa', ci: 'passing', files: [{ path: 'src/a.js', status: 'modified', patch: patch('x') }, { path: 'test/a.test.js', status: 'modified', patch: `@@ -1,3 +1,5 @@\n test('keeps', () => {});\n test('edited', () => {\n-  a();\n+  b();\n });\n+test('fresh', () => {});` }] };
  const dir = mkdtempSync(join(tmpdir(), 'warden-prov-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  let s: string | null = null; const kv: ReviewKV = { read: () => (s ? (JSON.parse(s) as ReviewRecord) : null), write: (_i, r) => { s = JSON.stringify(r); } };
  const cfg = { maxAttempts: 3, budgets: { maxToolCalls: 20, maxModelTurns: 10, wallTimeMs: 60_000 }, localModels: ['m'], expectedModel: 'm', packetRoot: dir };
  const runner: AgentRunner = { name: 'fake', pinnedVersion: '0', preflight: async () => GOOD, run: async () => done({ verdict: 'no findings', findings: [] }) };
  const o = await runReview({ store: world.view('operator'), item: n, runner, kv, cfg, stopped: () => false });
  assert.equal(o.kind, 'accepted', JSON.stringify(o));
  assert.deepEqual(o.marker?.testProvenance?.map((e) => `${e.label}:${e.test}`), ['preexisting:keeps', 'modified:edited', 'added:fresh']);
  assert.match(o.card!.text, /Test provenance \(computed by Warden from the diff/); assert.match(o.card!.text, /modified test\/a\.test\.js: edited/);
});
