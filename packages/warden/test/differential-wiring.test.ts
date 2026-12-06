import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FakeWorld } from '../src/github/fake.ts';
import { runReview } from '../src/review/slice.ts';
import type { ReviewConfig, ReviewKV, ReviewRecord } from '../src/review/slice.ts';
import type { AgentRunner, PreflightReport, SessionResult } from '../src/runner/agent-runner.ts';
import type { DifferentialResult, GeneratorReport } from '../src/verify/differential.ts';
import { DEFAULT_WARDEN } from '../src/config/defaults.ts';
import { DEFAULT_DIFFERENTIAL_RUN, differentialCheck } from '../src/verify/differential-run.ts';
import type { DifferentialRunCfg } from '../src/verify/differential-run.ts';
import { git } from '../src/git/workspace.ts';
import { loadWarden } from '../src/config/load.ts';

/** W-37 (#97, ADR 0017): the differential check is called from Review (the seam), only when a repository turned it on, and the executor side runs the base, the head and a planted copy inside the boundary. */
const GOOD: PreflightReport = { ok: true, resolvedModel: 'local-default', isolation: 'seatbelt', failures: [] };
const done = (o: unknown): SessionResult => ({ outcome: 'completed', structuredOutput: o, usage: { toolCalls: 0, modelTurns: 1, wallMs: 1 } });
class Fake implements AgentRunner { readonly name = 'fake'; readonly pinnedVersion = '0'; async preflight() { return GOOD; } async run() { return done({ verdict: 'no findings', findings: [] }); } }
const memKV = (): ReviewKV => { let s: string | null = null; return { read: () => (s ? (JSON.parse(s) as ReviewRecord) : null), write: (_i, r) => { s = JSON.stringify(r); } }; };
function rig(over: Partial<ReviewConfig> = {}) {
  const world = new FakeWorld(); world.clock = Date.parse('2026-11-18T12:00:00Z'); const n = world.addIssue({ isPr: true, title: 'Refactor the parser', author: 'outside' });
  world.issues.get(n)!.pull = { head: 'a1b2c3d4e5f6', base: 'base000000aa', ci: 'passing', files: [{ path: 'src/parse.ts', status: 'modified', patch: '@@ -1 +1 @@\n-a\n+b' }, { path: 'test/parse.test.ts', status: 'modified', patch: '' }] };
  const packetRoot = mkdtempSync(join(tmpdir(), 'warden-diff-')); const cfg: ReviewConfig = { maxAttempts: 3, budgets: { maxToolCalls: 20, maxModelTurns: 10, wallTimeMs: 60_000 }, localModels: ['local-default'], expectedModel: 'local-default', packetRoot, ...over };
  return { run: () => runReview({ store: world.view('operator'), item: n, runner: new Fake(), kv: memKV(), cfg, stopped: () => false }), cleanup: () => rmSync(packetRoot, { recursive: true, force: true }) };
}
const ok = (differences: number, generators: GeneratorReport[] = [{ id: 'g', state: 'used', inputs: 3, plantedCaught: 1, note: 'x' }]): DifferentialResult =>
  ({ status: 'ok', generators, differences: Array.from({ length: differences }, (_, k) => ({ generator: 'g', input: `in${k}`, base: 'a', candidate: 'b' })), note: `${differences} difference(s) from 1 of 1 generator(s) used` });

test('Review without a differential hook says nothing about differential checks and finds nothing (off unless configured)', async (t) => {
  const r = rig(); t.after(r.cleanup); const o = await r.run();
  assert.equal(o.kind, 'accepted'); assert.equal(o.marker?.verdict, 'no findings'); assert.doesNotMatch(o.card!.text, /differential/i);
});
test('a difference between base and head on the same input is a major finding on the source file, recomputed by Warden, and the verdict is changes needed', async (t) => {
  const r = rig({ differentialCheck: async () => ok(1) }); t.after(r.cleanup); const o = await r.run();
  assert.equal(o.marker?.verdict, 'changes needed'); const f = o.marker!.findings.filter((x) => x.id.startsWith('test-scan-differential-')); assert.equal(f.length, 1); assert.equal(f[0].severity, 'major'); assert.equal(f[0].path, 'src/parse.ts');
  assert.match(o.card!.text, /differential: 1 difference\(s\)/);
});
test('a generator that missed its planted defect is reported on the card, is not a pass and is not a finding', async (t) => {
  const r = rig({ differentialCheck: async () => ok(0, [{ id: 'odds', state: 'ineffective', inputs: 3, plantedCaught: 0, note: 'generator odds caught none of the planted defect on 3 input(s): ineffective, not used' }]) }); t.after(r.cleanup); const o = await r.run();
  assert.equal(o.marker?.verdict, 'no findings'); assert.match(o.card!.text, /odds: ineffective, not used/);
});
test('null (not behavior-preserving work) says nothing; a hook that throws is said on the card as unsupported, never silent and never a pass', async (t) => {
  const a = rig({ differentialCheck: async () => null }); t.after(a.cleanup); assert.doesNotMatch((await a.run()).card!.text, /differential/i);
  const b = rig({ differentialCheck: async () => { throw new Error('boundary unavailable'); } }); t.after(b.cleanup); const o = await b.run();
  assert.match(o.card!.text, /differential: unsupported.*boundary unavailable/);
});

// ---- the executor side that needs no boundary ----
const node = process.execPath;
const cfg = (over: Partial<DifferentialRunCfg> = {}): DifferentialRunCfg => ({ ...DEFAULT_DIFFERENTIAL_RUN, enabled: true, command: node, args: ['run.js'], plant: { command: node, args: ['plant.js'] }, generators: [], ...over });

test('differential is off by default in the effective configuration, and a configuration that turns it on loads', () => {
  assert.equal(DEFAULT_WARDEN.verification.differential.enabled, false); assert.deepEqual(DEFAULT_WARDEN.verification.differential.generators, []);
  const d = mkdtempSync(join(tmpdir(), 'warden-diff-cfg-')); try {
    mkdirSync(join(d, '.github')); writeFileSync(join(d, '.github/warden.yml'), 'schemaVersion: 1\nrepository: a/b\nmaintainers: [m]\nverification:\n  differential:\n    enabled: true\n    command: node\n    args: [run.js]\n    generators:\n      - { id: multiples, command: node, args: [multiples.js] }\n');
    const w = loadWarden(d); assert.deepEqual(w.errors, []); assert.equal(w.value!.verification.differential.enabled, true); assert.equal(w.value!.verification.differential.generators[0].id, 'multiples'); assert.deepEqual(w.value!.verification.differential.kinds, DEFAULT_DIFFERENTIAL_RUN.kinds);
    writeFileSync(join(d, '.github/warden.yml'), 'schemaVersion: 1\nrepository: a/b\nmaintainers: [m]\n'); assert.equal(loadWarden(d).value!.verification.differential.enabled, false);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
test('off and not-applicable runs touch no repository: nothing is cloned or executed', async () => {
  const dead = { source: '/nonexistent/source', base: 'b', head: 'h' };
  assert.equal((await differentialCheck({ cfg: { ...cfg(), enabled: false }, workKind: 'refactor', ...dead }))!.status, 'off');
  assert.equal(await differentialCheck({ cfg: cfg(), workKind: 'bug', ...dead }), null); assert.equal(await differentialCheck({ cfg: cfg(), workKind: undefined, ...dead }), null);
  assert.match((await differentialCheck({ cfg: cfg(), workKind: 'refactor', source: undefined, base: 'b', head: 'h' }))!.note, /no --source repository/);
});
