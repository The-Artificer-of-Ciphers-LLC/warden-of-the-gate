import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FakeWorld } from '../src/github/fake.ts';
import { buildTriagePrompt, runTriage } from '../src/triage/slice.ts';
import type { TriageKV, TriageRecord } from '../src/triage/slice.ts';
import { incomplete } from '../src/triage/schema.ts';
import type { TriageOutput } from '../src/triage/schema.ts';
import { runReplay, validateSet } from '../src/replay/replay.ts';
import type { ReplaySet } from '../src/replay/replay.ts';
import type { AgentRunner, SessionRequest, SessionResult } from '../src/runner/agent-runner.ts';

// #112: severity, risk and quickWin may come as null where the outcome does not use them; and replay shows the model the same packet fields live triage does (labels, conversation).
const done = (o: unknown): SessionResult => ({ outcome: 'completed', structuredOutput: o, usage: { toolCalls: 0, modelTurns: 1, wallMs: 1 } });
const NEEDS: unknown = { kind: 'question', outcome: 'needs-info', summary: 'vague', questions: ['Which version?'], severity: null, risk: null, quickWin: null };

function rig(reply: unknown) {
  const world = new FakeWorld(); world.clock = Date.parse('2026-11-18T12:00:00Z'); const n = world.addIssue({ title: 'T', body: 'B', author: 'r' });
  let rec: TriageRecord | null = null; const kv: TriageKV = { read: () => (rec ? JSON.parse(JSON.stringify(rec)) : null), write: (_i, r) => { rec = JSON.parse(JSON.stringify(r)); } };
  const dir = mkdtempSync(join(tmpdir(), 'warden-triage-pk-')); const checks: Array<string | null> = [];
  const runner: AgentRunner = { name: 'fake', pinnedVersion: '0', preflight: async () => ({ ok: true, resolvedModel: 'local-default', isolation: 'seatbelt', failures: [] }),
    run: async (req: SessionRequest) => { checks.push(req.check ? req.check(reply) : null); return done(reply); } };
  const cfg = { maxAttempts: 5, budgets: { maxToolCalls: 5, maxModelTurns: 5, wallTimeMs: 1000 }, localModels: ['local-default'], expectedModel: 'local-default', packetRoot: dir };
  return { checks, rec: () => rec, run: () => runTriage({ store: world.view('operator'), item: n, runner, kv, cfg, stopped: () => false }), cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

test('an unused severity, risk and quickWin (null) fit the schema where the outcome does not use them', async () => {
  const r = rig(NEEDS); try { const out = await r.run(); assert.equal(r.checks[0], null); assert.equal(out.kind, 'accepted'); } finally { r.cleanup(); }
  const s = rig({ kind: 'question', outcome: 'not-actionable', summary: 'dup', severity: null, risk: 'low' }); try { assert.equal((await s.run()).kind, 'accepted'); } finally { s.cleanup(); }
});

test('where the outcome requires severity and risk, null still rejects the whole result', async () => {
  const bug = { kind: 'bug', outcome: 'likely-bug', summary: 's', evidence: [{ kind: 'reporter-claim', detail: 'x' }] };
  for (const extra of [{ severity: null, risk: 'low' }, { severity: 'major', risk: null }, { severity: null, risk: null }]) {
    assert.equal(incomplete({ ...bug, ...extra } as unknown as TriageOutput), 'a likely bug needs severity and risk, assessed separately');
    const r = rig({ ...bug, ...extra }); try { const out = await r.run(); assert.equal(r.checks[0], 'a likely bug needs severity and risk, assessed separately', 'the schema accepts the shape; the outcome rule rejects it'); assert.equal(out.kind, 'rejected'); } finally { r.cleanup(); }
  }
  assert.equal(incomplete({ ...bug, severity: 'major', risk: 'low', quickWin: null } as unknown as TriageOutput), null);
});

test('a value outside the allowed set is still a schema error', async () => {
  const r = rig({ ...(NEEDS as object), severity: 'huge' }); try { await r.run(); assert.match(r.checks[0] ?? '', /severity/); } finally { r.cleanup(); }
});

const comment = (author: string, body: string, createdAt: string) => ({ author, body, createdAt });
const caseOf = (extra: object) => ({ id: 'issue-1', kind: 'triage', title: 'Saving fails', body: 'It fails.', expect: { kind: 'bug', outcome: 'needs-info' }, ...extra });
async function replayPrompts(c: object): Promise<string[]> {
  const seen: string[] = [];
  const runner: AgentRunner = { name: 'fake', pinnedVersion: '0', preflight: async () => ({ ok: true, resolvedModel: 'local-default', isolation: 'seatbelt', failures: [] }),
    run: async (req: SessionRequest) => { seen.push(readFileSync(join(req.packetDir, 'prompt.txt'), 'utf8')); return done({ kind: 'bug', outcome: 'needs-info', summary: 's', questions: ['q?'] }); } };
  await runReplay({ name: 'x', curatedBy: 't', cases: [c] } as unknown as ReplaySet, { runner, localModels: ['local-default'], maxAttempts: 1, budgets: { maxToolCalls: 1, maxModelTurns: 1, wallTimeMs: 1000 } });
  return seen;
}

test('replay shows a case\'s labels and conversation: the prompt is exactly what the live builder renders for the same issue', async () => {
  const labels = ['needs-info']; const comments = [comment('maintainer1', 'Which version?', '2026-01-02T00:00:00.000Z'), comment('reporter', 'Version 1.2.3 on macOS.', '2026-01-03T00:00:00.000Z')];
  const [prompt] = await replayPrompts(caseOf({ labels, comments }));
  const it = { number: 1, assignees: [], labels, state: 'open' as const, title: 'Saving fails', body: 'It fails.', author: 'reporter', isPr: false, createdAt: '', updatedAt: '' };
  const live = buildTriagePrompt(it, comments.map((c, i) => ({ id: i + 1, body: c.body, author: c.author, createdAt: c.createdAt, updatedAt: c.createdAt })), { snapshot: false });   // this replay case has no repository snapshot (#184 part 3(a))
  assert.equal(prompt, live);
  assert.match(prompt!, /labels: needs-info/); assert.match(prompt!, /--- comment by reporter at 2026-01-03T00:00:00.000Z ---\nVersion 1\.2\.3 on macOS\./);
  assert.ok(prompt!.indexOf('maintainer1') < prompt!.indexOf('--- comment by reporter'), 'conversation order kept');
});

test('a case without labels or comments is replayed as before', async () => {
  const [prompt] = await replayPrompts(caseOf({})); assert.match(prompt!, /labels: \(none\)/); assert.match(prompt!, /CONVERSATION: \(none\)/);
});

test('validateSet rejects malformed labels or comments on a triage case', () => {
  const ok = { name: 'x', curatedBy: 't', cases: [caseOf({ labels: ['a'], comments: [comment('u', 'b', '2026-01-01T00:00:00Z')] })] };
  assert.equal(validateSet(ok), null);
  for (const bad of [{ labels: 'a' }, { labels: [1] }, { comments: {} }, { comments: [{ author: 'u', body: 'b' }] }, { comments: [comment('u', 'b', 'not a date')] }]) assert.ok(validateSet({ ...ok, cases: [caseOf(bad)] }), JSON.stringify(bad));
});
