import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NO_BUDGETS, runValidated } from '../src/runner/agent-runner.ts';
import type { AgentRunner, SessionRequest, SessionResult } from '../src/runner/agent-runner.ts';
import { readSessions, recordSession, sessionLines, storedSession, withSessionReport } from '../src/runner/session-record.ts';
import type { SessionReport } from '../src/runner/session-record.ts';
import { InstanceStorage } from '../src/storage/instance.ts';

// W-68 (issue 313) item 1: a live run leaves a recorded diagnostic with finish reason and token counts for every session, accepted or not. The 2026-12-10 smoke run found `warden run` kept neither.
const schema = { type: 'object', additionalProperties: false, required: ['a'], properties: { a: { type: 'number' } } };
const req = (): SessionRequest => ({ task: 'retro', item: 0, packetDir: '/tmp/p', tools: { allow: [], servers: [] }, resultSchema: schema, budgets: NO_BUDGETS, expectedModel: 'm' } as unknown as SessionRequest);
const fake = (res: SessionResult, sink?: (s: SessionReport) => void): AgentRunner => ({ name: 'fake', pinnedVersion: '1', preflight: async () => ({ ok: true, failures: [] }) as never, run: async () => res, reportSession: sink });
const usage = { toolCalls: 2, modelTurns: 3, wallMs: 1700, promptChars: 4009, maxInputTokens: 1604, maxOutputTokens: 1166, finishReason: 'stop', tokens: { input: 80, output: 156, reasoning: 141 } };

test('runValidated reports every session it ran to the runner\'s sink: accepted, rejected by the schema, and not completed; a refused preflight ran no session and reports none', async () => {
  const seen: SessionReport[] = []; const sink = (s: SessionReport) => { seen.push(s); };
  const a = await runValidated(fake({ outcome: 'completed', structuredOutput: { a: 1 }, usage }, sink), req(), { stopped: () => false }); assert.equal(a.accepted, true);
  assert.deepEqual(seen[0], { task: 'retro', item: 0, outcome: 'completed', accepted: true, usage });
  const b = await runValidated(fake({ outcome: 'completed', structuredOutput: { a: 'x' }, usage }, sink), req(), { stopped: () => false }); assert.equal(b.accepted, false);
  assert.equal(seen[1].accepted, false); assert.match(seen[1].reason ?? '', /structured output rejected/); assert.equal(seen[1].usage.finishReason, 'stop');
  const c = await runValidated(fake({ outcome: 'failed', reason: 'reply was not JSON: unclosed 1', usage: { ...usage, finishReason: 'length' } }, sink), req(), { stopped: () => false }); assert.equal(c.accepted, false);
  assert.equal(seen[2].outcome, 'failed'); assert.equal(seen[2].usage.finishReason, 'length'); assert.match(seen[2].reason ?? '', /unclosed 1/);
  const refused: AgentRunner = { ...fake({ outcome: 'completed', structuredOutput: { a: 1 }, usage }, sink), preflight: async () => ({ ok: false, failures: ['endpoint down'] }) as never };
  await runValidated(refused, req(), { stopped: () => false }); assert.equal(seen.length, 3, 'no session ran, so none is reported');
  const throwing = fake({ outcome: 'completed', structuredOutput: { a: 1 }, usage }, () => { throw new Error('disk full'); });
  assert.equal((await runValidated(throwing, req(), { stopped: () => false })).accepted, true, 'a sink that fails never fails the item');
  assert.equal((await runValidated(fake({ outcome: 'completed', structuredOutput: { a: 1 }, usage }), req(), { stopped: () => false })).accepted, true, 'no sink: nothing changes');
});

test('a session record keeps numbers and the finish reason, never reply text; a reason holding a secret is withheld; records append to the instance', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'warden-sess-')); t.after(() => rmSync(home, { recursive: true, force: true })); const st = InstanceStorage.open(home, 'acme/widgets', { create: true });
  assert.deepEqual(readSessions(st), [], 'no file yet: no records');
  const s = recordSession(st, { task: 'retro', item: 0, outcome: 'completed', accepted: true, usage }, '2026-12-10T06:41:00.000Z');
  assert.deepEqual(s, { at: '2026-12-10T06:41:00.000Z', task: 'retro', item: 0, outcome: 'completed', accepted: true, modelTurns: 3, toolCalls: 2, wallMs: 1700, promptChars: 4009, maxInputTokens: 1604, maxOutputTokens: 1166, finishReason: 'stop', tokens: { input: 80, output: 156, reasoning: 141 } });
  const bare = storedSession({ task: 'triage', item: 4, outcome: 'failed', accepted: false, reason: 'session failed', usage: { toolCalls: 0, modelTurns: 1, wallMs: 5 } }, 'x');
  assert.deepEqual(bare, { at: 'x', task: 'triage', item: 4, outcome: 'failed', accepted: false, reason: 'session failed', modelTurns: 1, toolCalls: 0, wallMs: 5 }, 'what the harness did not report is absent, never zero');
  const secret = recordSession(st, { task: 'triage', item: 4, outcome: 'failed', accepted: false, reason: 'the token is ghp_' + 'a'.repeat(30), usage: { toolCalls: 0, modelTurns: 1, wallMs: 5 } }, 'y');
  assert.equal(secret.reason, undefined); assert.match(secret.reasonWithheld!, /secret or credential-like/); assert.doesNotMatch(readFileSync(st.path('sessions.jsonl'), 'utf8'), /ghp_/);
  assert.equal(readSessions(st).length, 2);
});

test('a run result gains its sessions only when one ran, with one text line each; the exit code and the result\'s own fields are kept', () => {
  const r = { code: 0, data: { task: 'retro', outcome: 'no-change' }, text: 'task retro: no-change' };
  assert.deepEqual(withSessionReport(r, []), r, 'no session: the result is untouched');
  const one = storedSession({ task: 'retro', item: 0, outcome: 'completed', accepted: true, usage }, 'a'); const two = storedSession({ task: 'retro', item: 0, outcome: 'failed', accepted: false, reason: 'reply was not JSON', usage: { toolCalls: 0, modelTurns: 1, wallMs: 900 } }, 'b');
  const w = withSessionReport(r, [one, two]); assert.equal(w.code, 0); assert.deepEqual((w.data as Record<string, unknown>).sessions, [one, two]); assert.equal((w.data as Record<string, unknown>).outcome, 'no-change');
  const lines = sessionLines([one, two]);
  assert.equal(lines[0], 'session retro #0: completed, accepted; finish reason stop; 3 model turns, 2 tool calls, 1.7 s; largest request 1604 input and 1166 output tokens; last turn 80 input, 156 output, 141 reasoning tokens');
  assert.equal(lines[1], 'session retro #0: failed, not accepted (reply was not JSON); finish reason not reported; 1 model turn, 0 tool calls, 0.9 s; token counts not reported');
  assert.equal(w.text, ['task retro: no-change', ...lines].join('\n'));
});
