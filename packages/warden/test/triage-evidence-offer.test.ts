import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FakeWorld } from '../src/github/fake.ts';
import { runTriage } from '../src/triage/slice.ts';
import type { TriageKV, TriageRecord } from '../src/triage/slice.ts';
import { incomplete, triageSchemaFor } from '../src/triage/schema.ts';
import type { TriageOutput } from '../src/triage/schema.ts';
import type { AgentRunner, SessionRequest, SessionResult } from '../src/runner/agent-runner.ts';

// #112: the evidence kind "prior-decision" is offered only when a prior decision is shown; a rejection reason reaches the model through the repair check; unused optional fields may be null or empty.
const done = (o: unknown): SessionResult => ({ outcome: 'completed', structuredOutput: o, usage: { toolCalls: 0, modelTurns: 1, wallMs: 1 } });
const DECISION = { id: 'd1', item: 1, decision: 'denied', action: 'implement', at: '2026-11-01T00:00:00Z', reason: 'out of scope', approvalId: 'a1', trust: 'data' as const };
const CITES: TriageOutput = { kind: 'bug', outcome: 'not-actionable', summary: 'ruled on', evidence: [{ kind: 'prior-decision', detail: 'd1: denied' }] };
interface Seen { schema?: { properties: { evidence: { items: { properties: { kind: { enum: string[] } } } } } }; checks: Array<string | null> }
/** A scripted session that, like the OpenCode adapter, runs the request's check on each reply; the reply it gives is scripted per call. */
function rig(prior: boolean, script: (n: number) => unknown) {
  const world = new FakeWorld(); world.clock = Date.parse('2026-11-18T12:00:00Z'); const n = world.addIssue({ title: 'T', body: 'B', author: 'r' });
  let rec: TriageRecord | null = null; const kv: TriageKV = { read: () => (rec ? JSON.parse(JSON.stringify(rec)) : null), write: (_i, r) => { rec = JSON.parse(JSON.stringify(r)); } };
  const dir = mkdtempSync(join(tmpdir(), 'warden-triage-ev-')); const seen: Seen = { checks: [] }; let calls = 0;
  const runner: AgentRunner = { name: 'fake', pinnedVersion: '0', preflight: async () => ({ ok: true, resolvedModel: 'local-default', isolation: 'seatbelt', failures: [] }),
    run: async (req: SessionRequest) => { calls++; seen.schema = req.resultSchema as Seen['schema']; const reply = script(calls); seen.checks.push(req.check ? req.check(reply) : null); return done(reply); } };
  const cfg = { maxAttempts: 5, budgets: { maxToolCalls: 5, maxModelTurns: 5, wallTimeMs: 1000 }, localModels: ['local-default'], expectedModel: 'local-default', packetRoot: dir, ...(prior ? { prior: () => [DECISION] } : {}) };
  return { seen, rec: () => rec, run: () => runTriage({ store: world.view('operator'), item: n, runner, kv, cfg, stopped: () => false }), cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

test('without a prior decision shown the schema does not offer prior-decision, and a reply citing one fails the check with the validator message', async () => {
  const r = rig(false, () => CITES); try {
    const out = await r.run();
    assert.deepEqual(r.seen.schema!.properties.evidence.items.properties.kind.enum, ['reporter-claim', 'observation'], 'no prior decision shown and no snapshot: neither kind is offered');
    assert.match(r.seen.checks[0] ?? '', /allowed values/, 'the model is told the kind is not one of the offered values');
    assert.equal(out.kind, 'rejected');
  } finally { r.cleanup(); }
});

test('with a prior decision shown the schema still offers prior-decision and a real citation is accepted (#108 not regressed)', async () => {
  const r = rig(true, () => CITES); try {
    const out = await r.run();
    assert.ok(r.seen.schema!.properties.evidence.items.properties.kind.enum.includes('prior-decision'));
    assert.equal(r.seen.checks[0], null); assert.equal(out.kind, 'accepted'); assert.deepEqual(r.rec()!.marker!.output.evidence, CITES.evidence);
  } finally { r.cleanup(); }
});

test('a cited id that was never shown is still rejected when prior decisions exist, and the exact reason reaches the model through the repair check', async () => {
  const bad: TriageOutput = { ...CITES, evidence: [{ kind: 'prior-decision', detail: 'd9: made up' }] };
  const r = rig(true, () => bad); try {
    const out = await r.run(); const why = incomplete(bad, { prior: new Set(['d1']) })!;
    assert.match(why, /"d9", which was not among the decisions shown/);
    assert.equal(r.seen.checks[0], why, 'the model receives exactly the reason that rejects the result');
    assert.equal(out.kind, 'rejected'); assert.equal(out.reason, `incomplete:${why}`);
  } finally { r.cleanup(); }
});

test('an incomplete result (not a schema misfit) puts its reason in front of the model', async () => {
  const bad = { kind: 'bug', outcome: 'needs-info', summary: 'vague' };
  const r = rig(false, () => bad); try {
    await r.run(); assert.equal(r.seen.checks[0], 'needs-info requires at least one precise question');
  } finally { r.cleanup(); }
});

test('an unused escalation (empty string or null) and an unused proposal (null) fit the schema; where the outcome needs them they still reject', async () => {
  const unused = { kind: 'question', outcome: 'needs-info', summary: 'vague', questions: ['Which version?'], escalation: '', proposal: null };
  const a = rig(false, () => unused); try { const out = await a.run(); assert.equal(a.seen.checks[0], null); assert.equal(out.kind, 'accepted'); } finally { a.cleanup(); }
  const b = rig(false, () => ({ ...unused, escalation: null })); try { assert.equal((await b.run()).kind, 'accepted'); } finally { b.cleanup(); }
  assert.equal(incomplete({ kind: 'question', outcome: 'escalate', summary: 's', escalation: '' }), 'escalate requires a reason');
  assert.equal(incomplete({ kind: 'feature', outcome: 'feature-proposal', summary: 's', proposal: null }), 'a feature proposal requires the design/acceptance/migration/alternatives fields');
});

test('#184 part 3(a): with no repository snapshot the schema does not offer citation, a reply that cites fails the check, and the schema builder keeps citation when a snapshot exists', async () => {
  const cites: TriageOutput = { kind: 'bug', outcome: 'likely-bug', summary: 's', severity: 'major', risk: 'low', evidence: [{ kind: 'citation', detail: 'src/a.ts:2 swallows the error' }] };
  const r = rig(false, () => cites); try {
    const out = await r.run();
    assert.ok(!r.seen.schema!.properties.evidence.items.properties.kind.enum.includes('citation'));
    assert.match(r.seen.checks[0] ?? '', /allowed values/, 'the model is told citation is not one of the offered kinds'); assert.equal(out.kind, 'rejected');
  } finally { r.cleanup(); }
  const kinds = (s: object) => (s as Seen['schema'])!.properties.evidence.items.properties.kind.enum;
  assert.deepEqual(kinds(triageSchemaFor(false, true)), ['reporter-claim', 'citation', 'observation']); assert.deepEqual(kinds(triageSchemaFor(true, true)), ['reporter-claim', 'citation', 'observation', 'prior-decision']);
  assert.deepEqual(kinds(triageSchemaFor(true, false)), ['reporter-claim', 'observation', 'prior-decision']); assert.deepEqual(kinds(triageSchemaFor(false, false)), ['reporter-claim', 'observation']);
});
