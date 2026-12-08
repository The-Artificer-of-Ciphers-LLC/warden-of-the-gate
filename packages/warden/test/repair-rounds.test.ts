import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OpenCodeRunner, extractJson } from '../src/runner/opencode.ts';
import type { OpenCodeTrace } from '../src/runner/opencode.ts';
import { NO_BUDGETS, repairPrompt, runValidated } from '../src/runner/agent-runner.ts';
import type { SessionRequest } from '../src/runner/agent-runner.ts';

// #112 (repair prompts): a rejected reply is told what was wrong, in as many rounds as the reply keeps being wrong and changing.
const schema = { type: 'object', additionalProperties: false, required: ['a'], properties: { a: { type: 'array', items: { type: 'object', required: ['b'], properties: { b: { type: 'number' } } } } } };
const ok200 = (data: unknown) => ({ status: 200, body: { location: { directory: '/tmp/ws' }, data } });

/** A fake OpenCode server: the Nth reply (the last repeats) answers the Nth prompt. `sent` holds every prompt text the runner posted. */
async function scripted(t: import('node:test').TestContext, replies: string[], tools: string[] = []) {
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'warden-repair-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'prompt.txt'), 'Decide.');
  const sent: string[] = [];
  const api = async (_m: string, p: string, body?: unknown) => {
    if (p === '/api/session') return ok200({ id: 's1' });
    if (p.endsWith('/prompt')) { sent.push(String((body as { text: string }).text)); return ok200({ time: { created: sent.length } }); }
    if (p.endsWith('/message')) {
      const msgs: unknown[] = [];
      for (let i = 0; i < sent.length; i++) msgs.push({ id: `a${i}`, type: 'assistant', time: { created: i + 1 }, content: [{ type: 'text', text: replies[Math.min(i, replies.length - 1)] }] }, { id: `i${i}`, type: 'idle', time: { created: i + 1 }, outcome: 'succeeded' });
      return ok200(msgs);
    }
    throw new Error(`unexpected API call ${p}`);
  };
  const trace: OpenCodeTrace[] = [];
  const runner = new OpenCodeRunner({ modelId: 'm', contextLimit: 128000, trace: (e) => trace.push(structuredClone(e)) });
  t.mock.method(runner as unknown as { start(...a: unknown[]): unknown }, 'start', async () => ({ api, stop: async () => {} }));
  t.mock.method(runner as unknown as { resolve(): unknown }, 'resolve', async () => ({ ok: true, reasons: [] }));
  t.mock.method(runner, 'preflight', async () => ({ ok: true, failures: [] }));
  const req: SessionRequest = { task: 'triage', item: 1, packetDir: dir, tools: { allow: tools }, resultSchema: schema, budgets: NO_BUDGETS, expectedModel: 'm' };
  return { runner, req, sent, trace };
}

test('tool-call markup is named as markup and its braces are never read as the answer', async (t) => {
  const markup = '<tool_call>\n<function=json>{}\n</json>\n</parameter>\n</function>\n</tool_call>';
  assert.equal(extractJson(markup).value, undefined, 'the {} inside the markup is not an object reply');
  assert.equal(extractJson(markup).fault, 'markup');
  assert.equal(extractJson('<tool_call>\n<function=JSON>\n<parameter=kind>\nbug\n</parameter>').fault, 'markup', 'unterminated markup too');
  assert.deepEqual(extractJson(`${markup}\n{"a":[]}`).value, { a: [] }, 'an object after the markup is still the answer');
  const quoting = '{"a":[{"b":1}],"note":"mentions <tool_call> in text"}';
  assert.deepEqual(extractJson(quoting).value, { a: [{ b: 1 }], note: 'mentions <tool_call> in text' }, 'markup inside a JSON string is the answer\'s own text');
  const { runner, req, sent, trace } = await scripted(t, [markup, '{"a":[]}'], ['read']);
  const out = await runValidated(runner, req, { stopped: () => false });
  assert.equal(out.accepted, true, out.accepted ? '' : out.reason);
  assert.match(sent[1], /tool-call markup/); assert.doesNotMatch(sent[1], /was JSON/, 'it does not claim the markup was JSON');
  assert.equal(trace.filter((e) => e.kind === 'reply-rejected').length, 1);
});

test('truncated JSON and prose each get a repair prompt that says which it was', () => {
  const t = extractJson('{"a":[{"b":1}]'); assert.equal(t.fault, 'truncated');
  assert.match(repairPrompt(undefined, t.error, t.fault), /stopped before the JSON object was complete[\s\S]*missing '\}'[\s\S]*closing brace of the outer object/);
  const p = extractJson('I looked at it and think it is a bug.'); assert.equal(p.fault, 'prose');
  assert.match(repairPrompt(undefined, p.error, p.fault), /text with no JSON object in it/);
  assert.equal(extractJson('{"a":[{"b":1}}').fault, undefined, 'a mismatched closer is neither truncated nor prose');
});

test('a reply still rejected after a repair gets another repair; the loop ends when the model conforms or repeats itself', async (t) => {
  const markup = '<tool_call><function=json>{}</function></tool_call>'; const truncated = '{"a":[{"b":1}]';
  const three = await scripted(t, [markup, truncated, '{"a":[{"b":1}]}']);
  const done = await runValidated(three.runner, three.req, { stopped: () => false });
  assert.equal(done.accepted, true, done.accepted ? '' : done.reason);
  assert.equal(three.sent.length, 3, 'two repair prompts after the first reply');
  assert.match(three.sent[1], /tool-call markup/); assert.match(three.sent[2], /stopped before the JSON object was complete/);
  assert.deepEqual(three.trace.filter((e) => e.kind === 'reply-rejected').map((e) => (e as { round: number }).round), [0, 1]);
  const stuck = await scripted(t, [truncated]);   // the same reply again and again
  const failed = await runValidated(stuck.runner, stuck.req, { stopped: () => false });
  assert.equal(failed.accepted, false);
  assert.equal(stuck.sent.length, 2, 'one repair, then the identical reply ends it');
  assert.match((failed as { reason: string }).reason, /reply was not JSON.*after 1 repair round/);
});

test('a later reply that fits the schema but fails the caller\'s check is repaired with that check\'s own words', async (t) => {
  const { runner, req, sent } = await scripted(t, ['{"a":[{"b":1}]}', '{"a":[{"b":2}]}', '{"a":[{"b":3}]}']);
  const semantic = (v: unknown) => { const b = (v as { a: Array<{ b: number }> }).a[0].b; return b < 3 ? `citation x${b}.ts is not in the repository snapshot; the path from the repository root` : null; };
  const out = await runValidated(runner, req, { stopped: () => false, semantic });
  assert.equal(out.accepted, true, out.accepted ? '' : out.reason);
  assert.equal(sent.length, 3);
  assert.match(sent[1], /was rejected: citation x1\.ts is not in the repository snapshot; the path from the repository root\./);
  assert.match(sent[2], /was rejected: citation x2\.ts/);
});
