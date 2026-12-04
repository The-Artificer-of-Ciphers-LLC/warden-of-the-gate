import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { rmSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FakeWorld } from '../src/github/fake.ts';
import { planTriage, runTriage } from '../src/triage/slice.ts';
import type { TriageKV, TriageRecord } from '../src/triage/slice.ts';
import type { TriageOutput } from '../src/triage/schema.ts';
import type { AgentRunner, PreflightReport, SessionResult, SessionRequest } from '../src/runner/agent-runner.ts';

const GOOD: PreflightReport = { ok: true, resolvedModel: 'local-default', isolation: 'seatbelt', failures: [] };
const done = (o: unknown): SessionResult => ({ outcome: 'completed', structuredOutput: o, usage: { toolCalls: 0, modelTurns: 1, wallMs: 1 } });
const BUG: TriageOutput = { kind: 'bug', outcome: 'likely-bug', summary: 'Crash on save', severity: 'major', risk: 'low', quickWin: true, evidence: [{ kind: 'reporter-claim', detail: 'App exits with code 1 when saving an empty document.' }] };
const INFO: TriageOutput = { kind: 'question', outcome: 'needs-info', summary: 'Too vague', questions: ['Which version are you running?', 'What are the exact steps?'] };
const FEATURE: TriageOutput = { kind: 'feature', outcome: 'feature-proposal', summary: 'Dark mode', proposal: { scope: 'Theme toggle in settings', acceptance: ['Toggle persists across restarts'], approach: 'CSS variables', affectedAreas: ['settings', 'styles'], interfaces: 'none', migration: 'none', blastRadius: 'UI only', alternatives: ['Follow system theme only'], unresolved: [] } };
const UNKNOWN = { status: 'unknown', detail: 'Not established', citations: [] };
const DEFECT = { diagnosis: { currentBehavior: 'Crash on save', expectedBehavior: 'Save succeeds', cause: UNKNOWN, blastRadius: UNKNOWN, limitations: ['Not reproduced'] }, agentBrief: { summary: 'Save works', currentBehavior: 'Crash', desiredBehavior: 'Save succeeds', interfaces: ['save'], acceptance: ['Saving works'], outOfScope: ['Other operations'] } };
const REQUEST = { priorDenial: UNKNOWN, shippedBehavior: UNKNOWN, integration: UNKNOWN, blastRadius: UNKNOWN, limitations: ['Not established'] };
class Runner implements AgentRunner {
  readonly name = 'fake'; readonly pinnedVersion = '0'; calls = 0; pf: PreflightReport; script: (n: number) => SessionResult | Promise<SessionResult>;
  private next?: SessionResult;
  constructor(pf: PreflightReport, script: (n: number) => SessionResult | Promise<SessionResult>) { this.pf = pf; this.script = script; }
  async preflight() { return this.pf; }
  async run(r: SessionRequest) {
    if (r.task === 'triage-classify') {
      this.calls++; this.next = await this.script(this.calls);
      const kind = (this.next.structuredOutput as TriageOutput)?.kind ?? 'other';
      return done({ kind, rationale: 'Issue classification' });
    }
    if (r.task === 'triage-investigate-defect') return done(DEFECT);
    if (r.task === 'triage-investigate-request') return done(REQUEST);
    return this.next!;
  }
}
function rig() {
  const world = new FakeWorld(); world.clock = Date.parse('2026-11-18T12:00:00Z'); const n = world.addIssue({ title: 'Saving crashes the app', body: 'Steps: open, save, crash.', author: 'reporter' });
  let rec: TriageRecord | null = null; const kv: TriageKV = { read: () => (rec ? JSON.parse(JSON.stringify(rec)) : null), write: (_i, r) => { rec = JSON.parse(JSON.stringify(r)); } };
  const dir = join(process.cwd(), `.warden-triage-test-${randomUUID()}`); mkdirSync(dir); let stopped = false;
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
  const base = new Runner(GOOD, () => done(BUG));
  const runner: AgentRunner = { name: 'fake', pinnedVersion: '0', async preflight() { return GOOD; }, async run(req) { seen = req; assert.equal(readFileSync(join(req.packetDir, 'repo', 'example.txt'), 'utf8'), 'context'); return base.run(req); } };
  const result = await r.scan(runner, { context: (dest) => { mkdirSync(dest, { recursive: true }); writeFileSync(join(dest, 'example.txt'), 'context'); } });
  assert.equal(result.kind, 'accepted'); assert.equal(seen?.repoContext, true); assert.deepEqual(seen?.tools.allow, ['read', 'glob', 'grep']);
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

test('defect classification precedes source-only diagnosis and behavioral handoff, with private durable stage records', async (t) => {
  const r = rig(); t.after(r.cleanup); const before = r.snap(); const tasks: string[] = [];
  const diagnosis = { ...DEFECT, diagnosis: { ...DEFECT.diagnosis, cause: { status: 'found', detail: 'The save path returns early', citations: ['example.txt:1'] } } };
  const runner: AgentRunner = { name: 'fake', pinnedVersion: '1', async preflight() { return GOOD; }, async run(req) {
    tasks.push(req.task); assert.deepEqual(req.tools.allow, ['read', 'glob', 'grep']);
    const prompt = readFileSync(join(req.packetDir, 'prompt.txt'), 'utf8');
    if (req.task === 'triage-classify') return done({ kind: 'bug', rationale: 'Crash reported' });
    if (req.task === 'triage-investigate-defect') { assert.match(prompt, /Source-only defect investigation/); return done(diagnosis); }
    assert.match(prompt, /example\.txt:1/); assert.match(prompt, /HANDOFF/); return done(BUG);
  } };
  const result = await r.scan(runner, { context: (dest) => { mkdirSync(dest); writeFileSync(join(dest, 'example.txt'), 'return early\n'); } });
  assert.equal(result.kind, 'accepted'); assert.equal(r.snap(), before);
  assert.deepEqual(tasks, ['triage-classify', 'triage-investigate-defect', 'triage']);
  assert.deepEqual(result.marker?.workflow?.investigation, diagnosis);
  assert.match(result.marker!.workflow!.limitations.join(' '), /not reproduced/);
  const attempt = r.rec()!.attempts.history![0];
  assert.deepEqual(attempt.stages.map((s) => s.name), tasks);
  for (const stage of attempt.stages) {
    assert.ok(stage.result?.accepted); assert.equal(stage.provenance.model, 'local-default');
    assert.equal(readFileSync(join(attempt.packetDir, `${stage.name}-prompt.txt`), 'utf8'), stage.prompt);
    assert.deepEqual(JSON.parse(readFileSync(join(attempt.packetDir, `${stage.name}-result.json`), 'utf8')), stage.result);
  }
});

test('request lanes retain unknown evidence and the maintainer decision; fabricated citations or mismatched classification are rejected', async (t) => {
  for (const kind of ['enhancement', 'feature'] as const) {
    const r = rig(); t.after(r.cleanup); const tasks: string[] = [];
    const output = { ...FEATURE, kind };
    const runner: AgentRunner = { name: 'fake', pinnedVersion: '1', async preflight() { return GOOD; }, async run(req) {
      tasks.push(req.task);
      if (req.task === 'triage-classify') return done({ kind, rationale: 'Request' });
      if (req.task === 'triage-investigate-request') { assert.deepEqual(req.tools.allow, []); return done(REQUEST); }
      assert.match(readFileSync(join(req.packetDir, 'prompt.txt'), 'utf8'), /"status":"unknown"/); return done(output);
    } };
    const result = await r.scan(runner);
    assert.equal(result.kind, 'accepted'); assert.deepEqual(tasks, ['triage-classify', 'triage-investigate-request', 'triage']);
    assert.deepEqual(result.marker?.workflow?.investigation, REQUEST);
    assert.match(result.marker!.workflow!.limitations.join(' '), /Closed issue prior-denial history/);
    assert.match(result.card!.text, /nothing is built until scope is approved/);
    assert.match(result.marker!.output.proposal!.blastRadius, /Unknown/);
    assert.match(result.marker!.output.proposal!.interfaces, /Unknown/);
    assert.deepEqual(result.marker!.output.proposal!.affectedAreas, []);
  }
  const r = rig(); t.after(r.cleanup); const tasks: string[] = [];
  const runner: AgentRunner = { name: 'fake', pinnedVersion: '1', async preflight() { return GOOD; }, async run(req) {
    tasks.push(req.task);
    if (req.task === 'triage-classify') return done({ kind: 'bug', rationale: 'Defect' });
    return done({ ...DEFECT, diagnosis: { ...DEFECT.diagnosis, cause: { status: 'found', detail: 'Invented', citations: ['fake.ts:1'] } } });
  } };
  const result = await r.scan(runner);
  assert.match(result.reason!, /source finding requires available repository context/);
  assert.deepEqual(tasks, ['triage-classify', 'triage-investigate-defect']);
  assert.equal(result.marker, null);
  const mismatch = rig(); t.after(mismatch.cleanup);
  const bad: AgentRunner = { name: 'fake', pinnedVersion: '1', async preflight() { return GOOD; }, async run(req) {
    if (req.task === 'triage-classify') return done({ kind: 'feature', rationale: 'Request' });
    if (req.task === 'triage-investigate-request') return done(REQUEST);
    return done(BUG);
  } };
  assert.equal((await mismatch.scan(bad)).reason, 'classification-mismatch');
});

test('defect source citations must exist within the snapshot, and a failed investigation is persisted without a final stage', async (t) => {
  const r = rig(); t.after(r.cleanup); const tasks: string[] = [];
  const runner: AgentRunner = { name: 'fake', pinnedVersion: '1', async preflight() { return GOOD; }, async run(req) {
    tasks.push(req.task);
    if (req.task === 'triage-classify') return done({ kind: 'bug', rationale: 'Defect' });
    return done({ ...DEFECT, diagnosis: { ...DEFECT.diagnosis, cause: { status: 'found', detail: 'Claim', citations: ['example.txt:99'] } } });
  } };
  const result = await r.scan(runner, { context: (dest) => { mkdirSync(dest); writeFileSync(join(dest, 'example.txt'), 'one line'); } });
  assert.match(result.reason!, /line range/);
  assert.deepEqual(tasks, ['triage-classify', 'triage-investigate-defect']);
  assert.equal(r.rec()!.attempts.history![0].stages.length, 2);
});

test('a provisional defect can be reclassified and routed through the request investigation before final triage', async (t) => {
  const r = rig(); t.after(r.cleanup); const tasks: string[] = [];
  const runner: AgentRunner = { name: 'fake', pinnedVersion: '1', async preflight() { return GOOD; }, async run(req) {
    tasks.push(req.task);
    if (req.task === 'triage-classify') return done({ kind: 'bug', rationale: 'Ambiguous' });
    if (req.task === 'triage-investigate-defect') return done({ ...DEFECT, reclassification: { kind: 'feature', rationale: 'Net-new capability requested' } });
    if (req.task === 'triage-investigate-request') return done(REQUEST);
    return done(FEATURE);
  } };
  const result = await r.scan(runner);
  assert.equal(result.kind, 'accepted');
  assert.deepEqual(tasks, ['triage-classify', 'triage-investigate-defect', 'triage-investigate-request', 'triage']);
  assert.equal(result.marker?.workflow?.effectiveClassification?.kind, 'feature');
  assert.deepEqual(result.marker?.workflow?.requestInvestigation, REQUEST);
  assert.match(result.card!.text, /nothing is built until scope is approved/);
});

test('conversation and labels are revision-bound, and a mid-stage conversation edit rejects the result', async (t) => {
  const r = rig(); t.after(r.cleanup); const writer = r.world.view('reporter');
  await writer.createComment(r.n, 'Additional steps: save twice.');
  const base = new Runner(GOOD, () => done(BUG)); const prompts: string[] = [];
  const runner: AgentRunner = { name: 'fake', pinnedVersion: '0', async preflight() { return GOOD; }, async run(req) {
    prompts.push(readFileSync(join(req.packetDir, 'prompt.txt'), 'utf8')); return base.run(req);
  } };
  assert.equal((await r.scan(runner)).kind, 'accepted');
  assert.ok(prompts.every((p) => p.includes('Additional steps: save twice.')));
  r.world.issues.get(r.n)!.labels.push('enhancement');
  assert.equal((await r.scan(runner)).kind, 'accepted'); assert.equal(base.calls, 2);
  r.world.issues.get(r.n)!.body = 'changed for a fresh attempt';
  const lateBase = new Runner(GOOD, () => done(BUG));
  const late: AgentRunner = { name: 'fake', pinnedVersion: '0', async preflight() { return GOOD; }, async run(req) {
    if (req.task === 'triage-investigate-defect') await writer.createComment(r.n, 'New evidence');
    return lateBase.run(req);
  } };
  assert.equal((await r.scan(late)).reason, 'revision-moved');
});
