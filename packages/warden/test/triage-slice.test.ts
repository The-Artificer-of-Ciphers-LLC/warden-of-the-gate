import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FakeWorld } from '../src/github/fake.ts';
import { planTriage, runTriage } from '../src/triage/slice.ts';
import type { TriageKV, TriageRecord } from '../src/triage/slice.ts';
import type { TriageOutput } from '../src/triage/schema.ts';
import type { AgentRunner, PreflightReport, SessionResult, SessionRequest } from '../src/runner/agent-runner.ts';
import type { ProblemReport } from '../src/runner/environment-problem.ts';

const GOOD: PreflightReport = { ok: true, resolvedModel: 'local-default', isolation: 'seatbelt', failures: [] };
const done = (o: unknown): SessionResult => ({ outcome: 'completed', structuredOutput: o, usage: { toolCalls: 0, modelTurns: 1, wallMs: 1 } });
const BUG: TriageOutput = { kind: 'bug', outcome: 'likely-bug', summary: 'Crash on save', severity: 'major', risk: 'low', quickWin: true, evidence: [{ kind: 'reporter-claim', detail: 'App exits with code 1 when saving an empty document.' }] };
const INFO: TriageOutput = { kind: 'question', outcome: 'needs-info', summary: 'Too vague', questions: ['Which version are you running?', 'What are the exact steps?'] };
const FEATURE: TriageOutput = { kind: 'feature', outcome: 'feature-proposal', summary: 'Dark mode', proposal: { scope: 'Theme toggle in settings', acceptance: ['Toggle persists across restarts'], approach: 'CSS variables', affectedAreas: ['settings', 'styles'], interfaces: 'none', migration: 'none', blastRadius: 'UI only', alternatives: ['Follow system theme only'], unresolved: [] } };
class Runner implements AgentRunner {
  readonly name = 'fake'; readonly pinnedVersion = '0'; calls = 0; pf: PreflightReport; script: (n: number) => SessionResult | Promise<SessionResult>;
  constructor(pf: PreflightReport, script: (n: number) => SessionResult | Promise<SessionResult>) { this.pf = pf; this.script = script; }
  async preflight() { return this.pf; }
  async run(_r: SessionRequest) { this.calls++; return this.script(this.calls); }
}
function rig() {
  const world = new FakeWorld(); world.clock = Date.parse('2026-11-18T12:00:00Z'); const n = world.addIssue({ title: 'Saving crashes the app', body: 'Steps: open, save, crash.', author: 'reporter' });
  let rec: TriageRecord | null = null; const kv: TriageKV = { read: () => (rec ? JSON.parse(JSON.stringify(rec)) : null), write: (_i, r) => { rec = JSON.parse(JSON.stringify(r)); } };
  const dir = mkdtempSync(join(tmpdir(), 'warden-triage-')); let stopped = false;
  const cfg = { maxAttempts: 3, budgets: { maxToolCalls: 5, maxModelTurns: 5, wallTimeMs: 1000 }, localModels: ['local-default'], expectedModel: 'local-default', packetRoot: dir };
  const scan = (runner: AgentRunner, o: Partial<Parameters<typeof runTriage>[0]> = {}) => runTriage({ store: world.view('operator'), item: n, runner, kv, cfg, stopped: () => stopped, ...o });
  return { world, n, kv, scan, rec: () => rec, setStopped: (v: boolean) => { stopped = v; }, cleanup: () => rmSync(dir, { recursive: true, force: true }), snap: () => JSON.stringify(world.snapshot()) };
}

test('triage: an accepted result is a local draft card; nothing is posted, labelled or closed; kind/severity/risk/quickWin stay separate facets', async (t) => {
  const r = rig(); t.after(r.cleanup); const before = r.snap();
  const o = await r.scan(new Runner(GOOD, () => done(BUG)));
  assert.equal(o.kind, 'accepted'); assert.equal(o.card?.posted, false); assert.match(o.card!.text, /needs trusted reproduction before it is confirmed/);
  assert.equal(r.snap(), before); const m = r.rec()!.marker!.output; assert.deepEqual([m.kind, m.severity, m.risk, m.quickWin], ['bug', 'major', 'low', true]);
});

test('triage uses a supplied repository snapshot with read-only tools, and refuses if it cannot be prepared', async (t) => {
  const r = rig(); t.after(r.cleanup); let seen: SessionRequest | undefined;
  const runner: AgentRunner = { name: 'fake', pinnedVersion: '0', async preflight() { return GOOD; }, async run(req) { seen = req; assert.equal(readFileSync(join(req.packetDir, 'repo', 'example.txt'), 'utf8'), 'context'); return done(BUG); } };
  const result = await r.scan(runner, { context: (dest) => { mkdirSync(dest, { recursive: true }); writeFileSync(join(dest, 'example.txt'), 'context'); } });
  assert.equal(result.kind, 'accepted'); assert.equal(seen?.repoContext, true); assert.deepEqual(seen?.tools.allow, ['read', 'glob', 'grep', 'shell', 'subagent']);
  assert.doesNotMatch(readFileSync(join(seen!.packetDir, 'prompt.txt'), 'utf8'), /read, list/);
  const bad = rig(); t.after(bad.cleanup); let calls = 0;
  const unused: AgentRunner = { name: 'fake', pinnedVersion: '0', async preflight() { return GOOD; }, async run() { calls++; return done(BUG); } };
  const failed = await bad.scan(unused, { context: () => { throw new Error('snapshot unavailable'); } });
  assert.equal(failed.reason, 'context-unavailable'); assert.equal(calls, 0);
});

test('triage: incomplete or forbidden results are rejected whole; wontfix and model-side confirmation are not representable', async (t) => {
  const r = rig(); t.after(r.cleanup);
  const bad: unknown[] = [{ ...BUG, evidence: [] }, { ...BUG, severity: undefined }, { ...INFO, questions: [] }, { ...FEATURE, proposal: { ...FEATURE.proposal!, alternatives: [] } },
    { kind: 'other', outcome: 'escalate', summary: 'x' }, { kind: 'bug', outcome: 'wontfix', summary: 'x' }, { kind: 'bug', outcome: 'confirmed-bug', summary: 'x', evidence: [{ kind: 'observation', detail: 'd' }], severity: 'major', risk: 'low' }];
  const runner = new Runner(GOOD, (n) => done(bad[n - 1])); const reasons: string[] = [];
  for (let i = 0; i < 3; i++) { const o = await r.scan(runner); assert.equal(o.kind, 'rejected'); reasons.push(o.reason!); }
  assert.match(reasons[0], /incomplete:a likely bug needs at least one piece of evidence/); assert.match(reasons[1], /severity and risk/); assert.match(reasons[2], /precise question/);
  const exhausted = await r.scan(runner); assert.equal(exhausted.kind, 'blocked'); assert.equal(exhausted.reason, 'attempts-exhausted'); assert.equal(runner.calls, 3);
  const r2 = rig(); t.after(r2.cleanup);
  for (const [i, why] of [[3, /proposal|alternative/], [5, /structured output rejected/], [6, /structured output rejected/]] as const) { const rr = rig(); t.after(rr.cleanup); const o = await rr.scan(new Runner(GOOD, () => done(bad[i]))); assert.equal(o.kind, 'rejected'); assert.match(o.reason!, why); }
  const esc = await r2.scan(new Runner(GOOD, () => done(bad[4]))); assert.match(esc.reason!, /escalate requires a reason/);
});

test('triage: needs-info, feature proposal and escalation produce the right draft cards', async (t) => {
  for (const [out, re] of [[INFO, /2 precise question/], [FEATURE, /nothing is built until scope is approved/], [{ kind: 'other', outcome: 'escalate', summary: 's', escalation: 'touches maintainer policy' }, /maintainer decision \(touches maintainer policy\)/], [{ kind: 'question', outcome: 'not-actionable', summary: 's' }, /remains a maintainer decision/]] as const) {
    const r = rig(); t.after(r.cleanup); const o = await r.scan(new Runner(GOOD, () => done(out))); assert.equal(o.kind, 'accepted'); assert.match(o.card!.text, re);
  }
});

test('triage: unchanged revision is reused with no model call; an edited issue invalidates it; an edit during the run is rejected as stale', async (t) => {
  const r = rig(); t.after(r.cleanup); const runner = new Runner(GOOD, () => done(BUG));
  assert.equal((await r.scan(runner)).kind, 'accepted'); const reuse = await r.scan(runner); assert.equal(reuse.kind, 'reused'); assert.equal(runner.calls, 1);
  r.world.issues.get(r.n)!.body = 'Steps: open, save, crash. Also happens on Linux.';
  const again = await r.scan(runner); assert.equal(again.kind, 'accepted'); assert.match(again.notice, /invalidated: the issue changed since it was triaged/); assert.equal(runner.calls, 2);
  r.world.issues.get(r.n)!.body = 'a different report body';
  const stale = new Runner(GOOD, () => { r.world.issues.get(r.n)!.body = 'edited mid-run'; return done(BUG); });
  const s = await r.scan(stale); assert.equal(s.kind, 'rejected'); assert.equal(s.reason, 'revision-moved');
});

test('triage and dry-run invalidate decisions with missing or changed rule provenance', async (t) => {
  const r = rig(); t.after(r.cleanup); const runner = new Runner(GOOD, () => done(INFO));
  assert.equal((await r.scan(runner)).kind, 'accepted');
  for (const digest of [undefined, 'old-rules']) {
    const saved = r.rec()!; saved.marker!.rulesDigest = digest; r.kv.write(r.n, saved);
    const plan = await planTriage(r.world.view('operator'), r.n, r.kv, 3);
    assert.equal(plan.action, 'run'); assert.match(plan.why, /triage rules changed or were not recorded/);
    const result = await r.scan(runner);
    assert.equal(result.kind, 'accepted'); assert.match(result.notice, /triage rules changed or were not recorded/);
  }
  assert.equal(runner.calls, 3);
  assert.equal((await planTriage(r.world.view('operator'), r.n, r.kv, 3)).action, 'reuse');
});

test('a stale rule-bound result is not returned as current when re-triage fails', async (t) => {
  const r = rig(); t.after(r.cleanup);
  assert.equal((await r.scan(new Runner(GOOD, () => done(INFO)))).kind, 'accepted');
  const old = r.rec()!; delete old.marker!.rulesDigest; r.kv.write(r.n, old);
  const result = await r.scan(new Runner({ ok: false, failures: ['unavailable'] }, () => done(INFO)));
  assert.equal(result.kind, 'blocked');
  assert.equal(result.marker, null); assert.equal(result.card, null);
  assert.equal(r.rec()!.marker, null); assert.equal(r.rec()!.card, null);
  assert.deepEqual(r.rec()!.invalidated?.[0].marker, old.marker);
  assert.match(r.rec()!.invalidated?.[0].reason ?? '', /triage rules changed or were not recorded/);
});

test('triage: PRs, stop, remote routing and missing isolation are refused before any attempt; a changed policy invalidates the accepted triage', async (t) => {
  const r = rig(); t.after(r.cleanup); const pr = r.world.addIssue({ isPr: true, title: 'a pr' });
  assert.equal((await r.scan(new Runner(GOOD, () => done(BUG)), { item: pr })).reason, 'is-pull-request');
  r.setStopped(true); assert.equal((await r.scan(new Runner(GOOD, () => done(BUG)))).reason, 'stopped'); r.setStopped(false);
  assert.match((await r.scan(new Runner({ ok: true, resolvedModel: 'hosted-x', isolation: 'seatbelt', failures: [] }, () => done(BUG)))).notice, /not a configured local model/);
  assert.match((await r.scan(new Runner({ ok: true, resolvedModel: 'local-default', failures: [] }, () => done(BUG)))).notice, /isolation/i);
  assert.equal(r.rec()!.attempts.used, 0);
  const runner = new Runner(GOOD, () => done(BUG)); await r.scan(runner, { policyDigest: 'aaaaaaaaaa' });
  const p = await r.scan(runner, { policyDigest: 'bbbbbbbbbb' }); assert.equal(p.kind, 'accepted'); assert.match(p.notice, /approved policy changed/); assert.equal(runner.calls, 2);
});

const snapshot = (dest: string) => { mkdirSync(join(dest, 'src'), { recursive: true }); writeFileSync(join(dest, 'src', 'a.ts'), 'one\ntwo\nthree\n'); writeFileSync(join(dest, 'README.md'), '# Demo\n## Usage\n'); writeFileSync(join(dest, 'AGENTS.md'), 'rules'); };
const cited = (detail: string): TriageOutput => ({ ...BUG, evidence: [{ kind: 'citation', detail }] });

test('triage: a citation must resolve in the snapshot, else the whole result is rejected (ADR 0028 proposal 3)', async (t) => {
  const bad = rig(); t.after(bad.cleanup);
  const o = await bad.scan(new Runner(GOOD, () => done(cited('src/ghost.ts:9 swallows the error'))), { context: snapshot });
  assert.equal(o.kind, 'rejected'); assert.match(o.reason!, /^incomplete:.*src\/ghost\.ts is not in the repository snapshot/); assert.equal(bad.rec()!.marker, null);
  const late = rig(); t.after(late.cleanup);
  assert.match((await late.scan(new Runner(GOOD, () => done(cited('src/a.ts:4'))), { context: snapshot })).reason!, /past the end of the file/);
  const ok = rig(); t.after(ok.cleanup);
  assert.equal((await ok.scan(new Runner(GOOD, () => done(cited('src/a.ts:2 returns early'))), { context: snapshot })).kind, 'accepted');
  const none = rig(); t.after(none.cleanup);   // no snapshot supplied: nothing a citation could resolve against, so the kind is not offered and a reply that uses it is rejected (#184 part 3(a))
  assert.equal((await none.scan(new Runner(GOOD, () => done(cited('src/ghost.ts:9'))))).kind, 'rejected');
});

test('triage: the prompt states the citation rule only when a snapshot exists', async (t) => {
  const prompts: string[] = [];
  for (const context of [snapshot, undefined]) {
    const r = rig(); t.after(r.cleanup);
    const runner: AgentRunner = { name: 'fake', pinnedVersion: '0', async preflight() { return GOOD; }, async run(req) { prompts.push(readFileSync(join(req.packetDir, 'prompt.txt'), 'utf8')); return done(BUG); } };
    await r.scan(runner, { context });
  }
  assert.match(prompts[0], /citation.*path.*snapshot/i); assert.doesNotMatch(prompts[1], /in the repository snapshot/);
});

test('triage orientation (ladder arm B) is off by default and, when on, is built from the snapshot and added to the prompt', async (t) => {
  const prompts: string[] = [];
  for (const orientation of [undefined, true]) {
    const r = rig(); t.after(r.cleanup);
    const runner: AgentRunner = { name: 'fake', pinnedVersion: '0', async preflight() { return GOOD; }, async run(req) { prompts.push(readFileSync(join(req.packetDir, 'prompt.txt'), 'utf8')); return done(BUG); } };
    await r.scan(runner, { context: snapshot, orientation });
  }
  assert.doesNotMatch(prompts[0], /REPOSITORY ORIENTATION/);
  assert.match(prompts[1], /REPOSITORY ORIENTATION/); assert.match(prompts[1], /src\/\n/); assert.match(prompts[1], /## Usage/); assert.match(prompts[1], /AGENTS\.md/);
  const r = rig(); t.after(r.cleanup);   // orientation without a snapshot has nothing to describe: it is not invented
  let seen = '';
  const runner: AgentRunner = { name: 'fake', pinnedVersion: '0', async preflight() { return GOOD; }, async run(req) { seen = readFileSync(join(req.packetDir, 'prompt.txt'), 'utf8'); return done(BUG); } };
  await r.scan(runner, { orientation: true }); assert.doesNotMatch(seen, /REPOSITORY ORIENTATION/);
});

// ADR 0036 d4: a report rides on a result that is judged as usual; it is not a failure, it uses no attempt beyond the one the session ran, and it reaches the runner's sink.
test('triage: an environmentProblem on an accepted result changes nothing about the verdict or the attempts, and is reported once with its task and item', async (t) => {
  const plain = rig(); t.after(plain.cleanup); const a = await plain.scan(new Runner(GOOD, () => done(BUG)));
  const r = rig(); t.after(r.cleanup); const sent: ProblemReport[] = []; const runner = new Runner(GOOD, () => done({ ...BUG, environmentProblem: { kind: 'contract-ambiguous', detail: 'the schema says severity is required for a likely bug and the packet says it is optional' } }));
  (runner as AgentRunner).reportProblem = (p) => { sent.push(p); };
  const b = await r.scan(runner); assert.equal(b.kind, a.kind); assert.equal(b.kind, 'accepted'); assert.deepEqual(b.attempts, a.attempts, 'the same attempts as the same result without a report'); assert.equal(runner.calls, 1);
  assert.deepEqual(sent, [{ task: 'triage', item: r.n, kind: 'contract-ambiguous', detail: 'the schema says severity is required for a likely bug and the packet says it is optional' }]);
  const rejected = rig(); t.after(rejected.cleanup); const none: ProblemReport[] = []; const rr = new Runner(GOOD, () => done({ ...BUG, kind: 'nonsense', environmentProblem: { kind: 'environment', detail: 'x' } })); (rr as AgentRunner).reportProblem = (p) => { none.push(p); };
  const c = await rejected.scan(rr); assert.equal(c.kind, 'rejected'); assert.deepEqual(none, [], 'a rejected result reports nothing');
});
