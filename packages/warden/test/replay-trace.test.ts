import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runReplay } from '../src/replay/replay.ts';
import type { ReplaySet } from '../src/replay/replay.ts';
import { ReplayTraceRecorder, classifyAttempt, traceSummaryLines } from '../src/replay/trace.ts';
import type { AgentRunner, SessionRequest, SessionResult } from '../src/runner/agent-runner.ts';
import type { OpenCodeTrace } from '../src/runner/opencode.ts';

const set = (): ReplaySet => JSON.parse(readFileSync(new URL('../fixtures/replay/synthetic.json', import.meta.url), 'utf8'));
const triageGood = { kind: 'bug', outcome: 'likely-bug', summary: 'crash', severity: 'major', risk: 'low', quickWin: false, evidence: [{ kind: 'reporter-claim', detail: 'x' }] };
const usage = { toolCalls: 0, modelTurns: 1, wallMs: 1 };
type Reply = { text: string; reason?: 'unparseable' | 'schema' | 'empty'; error?: string; finish?: string };

/** A runner that behaves like OpenCodeRunner toward its trace sink: prompt, messages, replies, then a result. `script` decides per call. */
class Scripted implements AgentRunner {
  readonly name = 'fake'; readonly pinnedVersion = '0'; calls = 0;
  sink: (e: OpenCodeTrace) => void; script: (n: number) => { replies: Reply[]; result: SessionResult };
  constructor(sink: (e: OpenCodeTrace) => void, script: (n: number) => { replies: Reply[]; result: SessionResult }) { this.sink = sink; this.script = script; }
  async preflight() { return { ok: true, resolvedModel: 'local-default', isolation: 'seatbelt', failures: [] }; }
  async run(req: SessionRequest): Promise<SessionResult> {
    const n = ++this.calls; const s = this.script(n);
    this.sink({ kind: 'prompt', text: `PROMPT-${n}:${readFileSync(join(req.packetDir, 'prompt.txt'), 'utf8').slice(0, 20)}` });
    this.sink({ kind: 'messages', messages: [{ type: 'user', n }] });
    s.replies.forEach((r, round) => {
      this.sink({ kind: 'reply', round, chars: r.text.length, text: r.text, ...(r.finish ? { finishReason: r.finish } : {}) });
      if (r.reason) this.sink({ kind: 'reply-rejected', round, reason: r.reason, error: r.error ?? 'e', chars: r.text.length, text: r.text, ...(r.finish ? { finishReason: r.finish } : {}) });
    });
    return s.result;
  }
}
const oneTriage = (): ReplaySet => { const s = set(); s.cases = s.cases.filter((c) => c.kind === 'triage').slice(0, 1); return s; };
const base = (r: AgentRunner) => ({ runner: r, localModels: ['local-default'], budgets: { maxToolCalls: 1, maxModelTurns: 1, wallTimeMs: 1000 } });

test('every case keeps its prompt and final reply in a file linked from the report, and each rejected attempt keeps raw reply, finish reason and reason', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'warden-trace-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const rec = new ReplayTraceRecorder(dir);
  const runner = new Scripted(rec.sink, (n) => n === 1
    ? { replies: [{ text: '{"kind":"bug"', reason: 'unparseable', error: 'Unexpected end', finish: 'length' }, { text: '{"kind":"bug"', reason: 'unparseable', error: 'Unexpected end', finish: 'length' }], result: { outcome: 'failed', reason: 'reply was not JSON: Unexpected end (after one repair round)', usage } }
    : n === 2 ? { replies: [{ text: '{"nope":1}', reason: 'schema', error: 'must have required property kind', finish: 'stop' }, { text: '{"nope":1}', finish: 'stop' }], result: { outcome: 'completed', structuredOutput: { nope: 1 }, usage } }
      : { replies: [{ text: JSON.stringify(triageGood), finish: 'stop' }], result: { outcome: 'completed', structuredOutput: triageGood, usage } });
  const rep = await runReplay(oneTriage(), { ...base(runner), record: rec });
  const res = rep.results[0]; assert.ok(res.trace, 'the case links its trace');
  assert.equal(res.trace.attempts.length, 3);
  assert.deepEqual(res.trace.attempts.map((a) => a.outcome), ['rejected', 'rejected', 'accepted']);
  assert.deepEqual(res.trace.attempts.map((a) => a.reason), ['unparseable', 'schema', undefined]);
  assert.match(res.trace.attempts[1].error!, /required property/);
  const file = JSON.parse(readFileSync(join(dir, res.trace.file), 'utf8'));
  assert.equal(file.attempts.length, 3);
  assert.match(file.attempts[0].prompts[0], /^PROMPT-1:/);
  assert.equal(file.attempts[0].rejectedReplies[0].text, '{"kind":"bug"');
  assert.equal(file.attempts[0].rejectedReplies[0].finishReason, 'length');
  assert.equal(file.attempts[0].rejectedReplies[0].reason, 'unparseable');
  assert.equal(file.attempts[1].rejectedReplies[0].reason, 'schema');
  assert.equal(file.finalReply, JSON.stringify(triageGood));
  assert.deepEqual(file.attempts[2].messages, [{ type: 'user', n: 3 }]);
});

test('an attempt that fails with no reply is recorded as other with the pipeline reason', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'warden-trace-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const rec = new ReplayTraceRecorder(dir);
  const runner = new Scripted(rec.sink, (n) => n === 1 ? { replies: [], result: { outcome: 'failed', reason: 'prompt 500', usage } } : { replies: [{ text: JSON.stringify(triageGood) }], result: { outcome: 'completed', structuredOutput: triageGood, usage } });
  const rep = await runReplay(oneTriage(), { ...base(runner), record: rec });
  assert.deepEqual(rep.results[0].trace!.attempts.map((a) => [a.outcome, a.reason]), [['rejected', 'other'], ['accepted', undefined]]);
  assert.match(rep.results[0].trace!.attempts[0].error!, /prompt 500/);
});

test('classifyAttempt: the validator error is the schema reason, an empty reply is empty, a parse failure is unparseable, anything else is other', () => {
  assert.deepEqual(classifyAttempt([], 'structured output rejected: must have required property kind'), { reason: 'schema', error: 'must have required property kind' });
  assert.equal(classifyAttempt([{ round: 1, chars: 0, text: '', rejected: { reason: 'empty', error: 'no JSON' } }], 'session failed: x').reason, 'empty');
  assert.equal(classifyAttempt([], 'session failed: reply was not JSON: Unexpected token').reason, 'unparseable');
  assert.equal(classifyAttempt([], 'incomplete:x').reason, 'other');
});

test('the summary lists attempts and each attempt reason without any reply text, and a report from before this change still summarises', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'warden-trace-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const rec = new ReplayTraceRecorder(dir);
  const runner = new Scripted(rec.sink, (n) => n === 1 ? { replies: [{ text: 'SECRET issue text', reason: 'unparseable', error: 'bad', finish: 'stop' }], result: { outcome: 'failed', reason: 'reply was not JSON: bad', usage } } : { replies: [{ text: JSON.stringify(triageGood) }], result: { outcome: 'completed', structuredOutput: triageGood, usage } });
  const rep = await runReplay(oneTriage(), { ...base(runner), record: rec });
  const lines = traceSummaryLines(rep.results).join('\n');
  assert.match(lines, new RegExp(`${rep.results[0].id}: 2 attempt\\(s\\): unparseable \\(finish stop\\), accepted`));
  assert.ok(!lines.includes('SECRET'));
  const old = JSON.parse(JSON.stringify(rep)) as typeof rep; for (const r of old.results) delete r.trace;
  assert.deepEqual(traceSummaryLines(old.results), []);
  assert.equal(readdirSync(dir).length, 1, 'one file per case');
});

test('replay without a recorder is unchanged: no trace field', async () => {
  const runner: AgentRunner = { name: 'fake', pinnedVersion: '0', preflight: async () => ({ ok: true, resolvedModel: 'local-default', isolation: 'seatbelt', failures: [] }), run: async () => ({ outcome: 'completed', structuredOutput: triageGood, usage }) };
  const rep = await runReplay(oneTriage(), base(runner));
  assert.equal(rep.results[0].trace, undefined);
});
