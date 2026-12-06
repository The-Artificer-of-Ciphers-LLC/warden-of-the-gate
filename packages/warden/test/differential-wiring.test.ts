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

// ---- the executor side, against a real git repository and the real boundary ----
const RUN = "const n = Number(process.argv[2]); process.stdout.write(String(n % 3 === 0 ? n * 2 : n + 1));\n";
function repo(head: string) {
  const root = mkdtempSync(join(tmpdir(), 'warden-diff-repo-')); const src = join(root, 'src'); mkdirSync(src); git(null, ['init', '-q', '-b', 'main', src]);
  const id = { GIT_AUTHOR_NAME: 's', GIT_AUTHOR_EMAIL: 's@x.io', GIT_COMMITTER_NAME: 's', GIT_COMMITTER_EMAIL: 's@x.io' };
  writeFileSync(join(src, 'run.js'), RUN); writeFileSync(join(src, 'plant.js'), "const fs = require('fs'); fs.writeFileSync('run.js', fs.readFileSync('run.js', 'utf8').replace('n * 2', 'n * 2 + 1'));\n");
  writeFileSync(join(src, 'multiples.js'), "console.log(['3', '6', '9'].join('\\n'));\n"); writeFileSync(join(src, 'others.js'), "console.log(['1', '2', '4'].join('\\n'));\n"); writeFileSync(join(src, 'broken.js'), 'process.exit(3);\n');
  git(src, ['add', '-A']); git(src, ['commit', '-q', '-m', 'base'], { env: id }); const base = git(src, ['rev-parse', 'HEAD']).trim();
  writeFileSync(join(src, 'run.js'), head); git(src, ['commit', '-qam', 'head'], { env: id }); return { root, src, base, head: git(src, ['rev-parse', 'HEAD']).trim(), done: () => rmSync(root, { recursive: true, force: true }) };
}
const node = process.execPath;
const must = <T>(v: T | null): T => { assert.ok(v, 'a result was expected'); return v; };
const cfg = (over: Partial<DifferentialRunCfg> = {}): DifferentialRunCfg => ({ ...DEFAULT_DIFFERENTIAL_RUN, enabled: true, command: node, args: ['run.js'], plant: { command: node, args: ['plant.js'] }, generators: [], ...over });
const CHANGED = RUN.replace('n + 1', 'n + 2');   // changes the behavior for every input that is not a multiple of 3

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
test('a generator that reaches the planted defect is used and the behavior change is found; one that misses it is ineffective, not used, and finds nothing even though the head differs', async (t) => {
  const r = repo(CHANGED); t.after(r.done);
  const res = must(await differentialCheck({ cfg: cfg({ generators: [{ id: 'multiples', command: node, args: ['multiples.js'] }, { id: 'others', command: node, args: ['others.js'] }] }), workKind: 'refactor', source: r.src, base: r.base, head: r.head }));
  assert.equal(res.status, 'ok'); if (res.status !== 'ok') return;
  // `multiples` (3, 6, 9) reaches the planted defect (n * 2 + 1) but the head does not change those inputs; `others` (1, 2, 4) misses the planted defect, though the head changes them.
  assert.deepEqual(res.generators.map((g) => [g.id, g.state]), [['multiples', 'used'], ['others', 'ineffective']]); assert.equal(res.differences.length, 0);
});
test('a used generator that reaches both the planted defect and the head change reports the differences; a recorded generator needs no planted proof', async (t) => {
  const r = repo(RUN.replace('n * 2', 'n * 3')); t.after(r.done);   // the head changes the multiples of 3, which the planted defect also reaches
  const res = must(await differentialCheck({ cfg: cfg({ generators: [{ id: 'multiples', command: node, args: ['multiples.js'] }] }), workKind: 'refactor', source: r.src, base: r.base, head: r.head }));
  assert.equal(res.status, 'ok'); if (res.status !== 'ok') return; assert.equal(res.differences.length, 3); assert.deepEqual(res.differences.map((d) => d.input), ['3', '6', '9']);
  const rec = must(await differentialCheck({ cfg: cfg({ plant: { command: '', args: [] }, generators: [{ id: 'fixtures', kind: 'recorded', command: node, args: ['multiples.js'] }, { id: 'unproven', command: node, args: ['multiples.js'] }] }), workKind: 'refactor', source: r.src, base: r.base, head: r.head }));
  if (rec.status !== 'ok') return assert.fail(rec.note); assert.deepEqual(rec.generators.map((g) => [g.id, g.state]), [['fixtures', 'used'], ['unproven', 'ineffective']]); assert.equal(rec.differences.length, 3, 'only the recorded generator is used');
});
test('a generator whose command fails is reported as failed, and with no generators the result is unsupported, never a pass', async (t) => {
  const r = repo(CHANGED); t.after(r.done);
  const res = must(await differentialCheck({ cfg: cfg({ generators: [{ id: 'broken', command: node, args: ['broken.js'] }] }), workKind: 'refactor', source: r.src, base: r.base, head: r.head }));
  if (res.status !== 'ok') return assert.fail(res.note); assert.equal(res.generators[0].state, 'failed'); assert.match(res.generators[0].note, /exited 3/);
  assert.equal((await differentialCheck({ cfg: cfg(), workKind: 'refactor', source: r.src, base: r.base, head: r.head }))!.status, 'unsupported');
});
