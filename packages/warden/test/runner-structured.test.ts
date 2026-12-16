import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OpenCodeRunner, extractJson } from '../src/runner/opencode.ts';
import type { OpenCodeTrace } from '../src/runner/opencode.ts';
import { NO_BUDGETS, repairPrompt, runValidated } from '../src/runner/agent-runner.ts';
import type { SessionRequest } from '../src/runner/agent-runner.ts';
import { implFixSchema } from '../src/implement/slice.ts';

// ADR 0033 d4 / Qwen4 note "Why the closing brace goes missing": the diagnostics must tell hypotheses apart, and the strict Ajv gate must stay in place.
const schema = { type: 'object', additionalProperties: false, required: ['a'], properties: { a: { type: 'array', items: { type: 'object', required: ['b'], properties: { b: { type: 'number' } } } } } };
const ok200 = (data: unknown) => ({ status: 200, body: { location: { directory: '/tmp/ws' }, data } });

test('a reply missing one closing brace is reported with the unclosed count, and is not completed into valid JSON', () => {
  const r = extractJson('{"a":[{"b":1}]');
  assert.equal(r.value, undefined, 'no brace completion: the schema check stays strict');
  assert.match(r.error ?? '', /unclosed 1/);
  assert.match(r.error ?? '', /missing '\}'/, 'names which closer is missing');
  assert.match(extractJson('{"a":[{"b":1},{"b":2').error ?? '', /unclosed 3/);
  assert.match(extractJson('{"a":"has a } and a { inside","b":{').error ?? '', /unclosed 2/, 'braces inside strings are not counted');
});

test('a mis-nested object is reported as mismatched and is still rejected', () => {
  const r = extractJson('{"a":[{"b":1}}');
  assert.equal(r.value, undefined);
  assert.match(r.error ?? '', /mismatched/);
});

test('valid replies still parse: fenced, bare, with prose around, and a reply with no object says so', () => {
  assert.deepEqual(extractJson('```json\n{"a":[]}\n```').value, { a: [] });
  assert.deepEqual(extractJson('ok {"a":[{"b":1}]} done').value, { a: [{ b: 1 }] });
  assert.match(extractJson('no json here').error ?? '', /no JSON object/);
});

test('a JavaScript fence without an object is diagnosed as prose, not malformed JSON', () => {
  const result = extractJson('Use this change:\n```javascript\nconst fixed = true;\n```');
  assert.equal(result.fault, 'prose');
  assert.match(result.error ?? '', /no JSON object/);
});

test('the repair prompt carries the parse error with its position, whole, and keeps the generic opening', () => {
  const p = repairPrompt(undefined, "Expected ',' or '}' after property value at position 4024; unclosed 1");
  assert.match(p, /did not contain the required JSON object/, 'a parse error of no particular kind keeps the generic opening');
  assert.match(p, /position 4024; unclosed 1/);
  assert.ok(repairPrompt(undefined, 'x'.repeat(5000)).length > 5000);
  assert.match(repairPrompt('/a must be string', 'ignored'), /was rejected: \/a must be string/, 'a schema problem still wins');
});

const request = (tools: string[] = []): SessionRequest => ({ task: 'retro', item: 1, packetDir: '', tools: { allow: tools }, resultSchema: schema, budgets: NO_BUDGETS, expectedModel: 'm' });
async function scripted(t: import('node:test').TestContext, replies: Array<{ text: string; finish?: string; tokens?: { input: number; output: number; reasoning: number } }>, tools: string[] = [], opts: Partial<ConstructorParameters<typeof OpenCodeRunner>[0]> = {}) {
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'warden-structured-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'prompt.txt'), 'Decide.');
  const prompts: string[] = []; const startArgs: unknown[][] = [];
  const api = async (_m: string, p: string) => {
    if (p === '/api/session') return ok200({ id: 's1' });
    if (p.endsWith('/prompt')) { prompts.push(''); return ok200({ time: { created: prompts.length } }); }
    if (p.endsWith('/message')) {
      const n = prompts.length; const msgs: unknown[] = [];
      for (let i = 0; i < n; i++) { const r = replies[Math.min(i, replies.length - 1)]; msgs.push({ id: `a${i}`, type: 'assistant', time: { created: i + 1 }, finish: r.finish, tokens: r.tokens, content: [{ type: 'text', text: r.text }] }, { id: `i${i}`, type: 'idle', time: { created: i + 1 }, outcome: 'succeeded' }); }
      return ok200(msgs);
    }
    throw new Error(`unexpected API call ${p}`);
  };
  const sent: string[] = [];
  const realApi = api;
  const wrapped = async (m: string, p: string, body?: unknown) => { if (p.endsWith('/prompt')) sent.push(String((body as { text: string }).text)); return realApi(m, p); };
  const trace: OpenCodeTrace[] = [];
  const runner = new OpenCodeRunner({ modelId: 'm', contextLimit: 128000, trace: (e) => trace.push(structuredClone(e)), ...opts });
  t.mock.method(runner as unknown as { start(...a: unknown[]): unknown }, 'start', async (...a: unknown[]) => { startArgs.push(a); return { api: wrapped, stop: async () => {} }; });
  t.mock.method(runner as unknown as { resolve(): unknown }, 'resolve', async () => ({ ok: true, reasons: [] }));
  t.mock.method(runner, 'preflight', async () => ({ ok: true, failures: [] }));
  const req = { ...request(tools), packetDir: dir };
  return { runner, req, trace, sent, startArgs };
}

test('the repair round receives the actual parse error, the failing reply is kept in the opt-in trace, and the run record carries finish reason and token counts', async (t) => {
  const bad = `{"a":[{"b":1}]${' '.repeat(10)}`.trimEnd(); const good = '{"a":[{"b":1}]}';
  const tokens = { input: 900, output: 40, reasoning: 1200 };
  const { runner, req, trace, sent } = await scripted(t, [{ text: bad, finish: 'stop', tokens }, { text: good, finish: 'stop', tokens }]);
  const out = await runValidated(runner, req, { stopped: () => false });
  assert.equal(out.accepted, true, out.accepted ? '' : out.reason);
  assert.equal(sent.length, 2, 'one repair round');
  assert.match(sent[1], /unclosed 1/); assert.match(sent[1], /stopped before the JSON object was complete/); assert.match(sent[1], /missing '\}'/);
  const rejected = trace.filter((e) => e.kind === 'reply-rejected');
  assert.equal(rejected.length, 1);
  const r = rejected[0] as Extract<OpenCodeTrace, { kind: 'reply-rejected' }>;
  assert.equal(r.round, 0); assert.equal(r.text, bad); assert.match(r.error, /unclosed 1/); assert.equal(r.finishReason, 'stop'); assert.deepEqual(r.tokens, tokens);
  const u = (out as { result: { usage: { finishReason?: string; tokens?: unknown } } }).result.usage;
  assert.equal(u.finishReason, 'stop'); assert.deepEqual(u.tokens, tokens);
});

test('an incomplete fix response is repaired before the implementation pipeline receives it', async (t) => {
  const good = { summary: 'fixed', approach: 'correct the condition', danger: { door: 'two-way', blastRadius: 'the condition', why: 'reversible' } };
  const { runner, req, sent, trace } = await scripted(t, [{ text: '{"summary":"fixed"}' }, { text: JSON.stringify(good) }]);
  const out = await runValidated(runner, { ...req, task: 'implement', resultSchema: implFixSchema }, { stopped: () => false });
  assert.equal(out.accepted, true);
  assert.equal(sent.length, 2, 'missing fix details trigger a repair');
  assert.doesNotMatch(sent[1], /required property 'testDispute'/, 'a normal fix does not require the alternative dispute');
  assert.ok(trace.some((event) => event.kind === 'reply-rejected' && event.reason === 'schema'));
  if (out.accepted) assert.deepEqual(out.output, good);
});

test('implementation sessions pass trusted dependency roots to the contained runner', async (t) => {
  const { runner, req, startArgs } = await scripted(t, [{ text: '{"a":[]}' }], ['shell']);
  req.workspace = { dir: req.packetDir, writable: true, readonlyPaths: [req.packetDir] };
  await runValidated(runner, req, { stopped: () => false });
  assert.deepEqual(startArgs[0][5], [req.packetDir]);
});

test('a fix with an invalid danger door receives the permitted values in its repair', async (t) => {
  const fix = { summary: 'fixed', approach: 'correct the condition', danger: { door: 'none', blastRadius: 'the condition', why: 'reversible' } };
  const good = { ...fix, danger: { ...fix.danger, door: 'two-way' } };
  const { runner, req, sent } = await scripted(t, [{ text: JSON.stringify(fix) }, { text: JSON.stringify(good) }]);
  const out = await runValidated(runner, { ...req, task: 'implement', resultSchema: implFixSchema }, { stopped: () => false });
  assert.equal(out.accepted, true);
  assert.match(sent[1], /two-way/);
  assert.match(sent[1], /one-way/);
});

test('without a trace sink nothing about the failing reply is recorded or reported beyond the error and char count', async (t) => {
  const bad = '{"a":[{"b":1} SECRET-TAIL';
  const { runner, req } = await scripted(t, [{ text: '{"a":[{"b":1}]', finish: 'length' }, { text: bad }], [], { trace: undefined });
  const out = await runValidated(runner, req, { stopped: () => false });
  assert.equal(out.accepted, false);
  assert.doesNotMatch((out as { reason: string }).reason, /SECRET-TAIL/);
  assert.match((out as { reason: string }).reason, /reply was not JSON/);
  assert.equal((out as { result: { usage: { finishReason?: string } } }).result.usage.finishReason, undefined, 'finish reason of the last reply, here none was given');
});

test('a reply cut off by the output cap shows finish_reason length in the run record (hypothesis 3)', async (t) => {
  const { runner, req } = await scripted(t, [{ text: '{"a":[{"b":1}]', finish: 'length', tokens: { input: 1, output: 0, reasoning: 65536 } }]);
  const out = await runValidated(runner, req, { stopped: () => false });
  assert.equal(out.accepted, false);
  assert.equal((out as { result: { usage: { finishReason?: string } } }).result.usage.finishReason, 'length');
});

test('structuredOutput json-schema puts response_format in the request body only for a task without tools; prompt-only is the default', () => {
  const cfg = (o: object, req?: SessionRequest) => (new OpenCodeRunner({ modelId: 'm', contextLimit: 65536, ...o }) as unknown as { config(r?: SessionRequest): any }).config(req).providers['mlx-serve'].models.m.body;
  const on = { structuredOutput: 'json-schema' as const };
  assert.deepEqual(cfg(on, request([])).response_format, { type: 'json_schema', json_schema: { name: 'warden_retro', schema } });
  assert.equal(cfg(on, request(['read'])).response_format, undefined, 'tools present: never constrained');
  assert.equal(cfg(on).response_format, undefined, 'no request, no schema (preflight)');
  assert.equal(cfg({}, request([])).response_format, undefined, 'default is prompt-only');
  assert.equal(cfg({ structuredOutput: 'prompt-only' }, request([])).response_format, undefined);
  assert.equal(cfg(on, request([])).max_completion_tokens, null, 'the rest of the body is unchanged');
});

test('run hands the session request to the server start only when json-schema is enabled', async (t) => {
  const good = '{"a":[]}';
  const off = await scripted(t, [{ text: good }]);
  await off.runner.run(off.req, new AbortController().signal, new (await import('../src/runner/agent-runner.ts')).BudgetMonitor(NO_BUDGETS, new AbortController()));
  assert.equal(off.startArgs[0][4], undefined);
  const on = await scripted(t, [{ text: good }], [], { structuredOutput: 'json-schema' });
  await on.runner.run(on.req, new AbortController().signal, new (await import('../src/runner/agent-runner.ts')).BudgetMonitor(NO_BUDGETS, new AbortController()));
  assert.equal((on.startArgs[0][4] as SessionRequest).resultSchema, schema);
  const withTools = await scripted(t, [{ text: good }], ['read'], { structuredOutput: 'json-schema' });
  await withTools.runner.run(withTools.req, new AbortController().signal, new (await import('../src/runner/agent-runner.ts')).BudgetMonitor(NO_BUDGETS, new AbortController()));
  assert.equal(withTools.startArgs[0][4], undefined, 'a request that carries tools is never constrained');
});

// #112: every final reply reaches the opt-in trace with its finish reason; a rejected one carries the reason class (unparseable, schema, empty) and the parser's or validator's own error.
test('the trace records every final reply and classifies each rejection as unparseable, schema or empty', async (t) => {
  const good = '{"a":[{"b":1}]}'; const tokens = { input: 1, output: 2, reasoning: 3 };
  const run = async (first: string) => { const { runner, req, trace } = await scripted(t, [{ text: first, finish: 'length', tokens }, { text: good, finish: 'stop', tokens }]); await runValidated(runner, req, { stopped: () => false }); return trace; };
  const replies = (tr: OpenCodeTrace[]) => tr.filter((e): e is Extract<OpenCodeTrace, { kind: 'reply' }> => e.kind === 'reply');
  const rejected = (tr: OpenCodeTrace[]) => tr.filter((e): e is Extract<OpenCodeTrace, { kind: 'reply-rejected' }> => e.kind === 'reply-rejected');
  const unparse = await run('{"a":[{"b":1}]');
  assert.deepEqual(replies(unparse).map((r) => [r.round, r.text === good, r.finishReason]), [[0, false, 'length'], [1, true, 'stop']]);
  assert.equal(rejected(unparse)[0].reason, 'unparseable');
  const misfit = await run('{"a":"nope"}');
  assert.equal(rejected(misfit)[0].reason, 'schema'); assert.match(rejected(misfit)[0].error, /a/);
  const empty = await run('');
  assert.equal(rejected(empty)[0].reason, 'empty'); assert.equal(rejected(empty)[0].chars, 0);
  assert.equal(rejected(await run(good)).length, 0, 'an accepted reply is not a rejection');
});

test('a constrained reply that fails the schema is still rejected by Ajv', async (t) => {
  const { runner, req } = await scripted(t, [{ text: '{"a":[{"b":"not a number"}]}' }], [], { structuredOutput: 'json-schema' });
  const out = await runValidated(runner, req, { stopped: () => false });
  assert.equal(out.accepted, false);
  assert.match((out as { reason: string }).reason, /structured output rejected/);
});

test('a preflight that hangs ends through the run\'s own wall-time budget or the caller\'s signal, and says which; with neither it has no deadline of its own', async () => {
  const hangs = (seen: { signal?: AbortSignal }) => ({ name: 'fake', pinnedVersion: '0', preflight: (signal?: AbortSignal) => new Promise<never>((_r, rej) => { seen.signal = signal; signal?.addEventListener('abort', () => rej(signal.reason), { once: true }); }), run: async () => { throw new Error('a session must not start after a failed preflight'); } });
  const req = (wallTimeMs: number): SessionRequest => ({ task: 'triage', packetDir: '/nonexistent', resultSchema: schema, tools: { allow: [] }, budgets: { ...NO_BUDGETS, wallTimeMs } } as unknown as SessionRequest);
  const a = { signal: undefined as AbortSignal | undefined }; const budget = await runValidated(hangs(a) as never, req(40), { stopped: () => false });
  assert.equal(budget.accepted, false); assert.equal((budget as { reason: string }).reason, 'wall-time budget 40ms exceeded during preflight'); assert.equal((budget as { result?: { outcome: string } }).result?.outcome, 'timed-out', 'W-15: the run\'s wall-time budget ending the preflight is a timed-out outcome, not a failed preflight');
  const b = { signal: undefined as AbortSignal | undefined }; const ac = new AbortController(); setTimeout(() => ac.abort(new Error('operator interrupt')), 20);
  const stopped = await runValidated(hangs(b) as never, req(Infinity), { stopped: () => false, signal: ac.signal });
  assert.equal(stopped.accepted, false); assert.match((stopped as { reason: string }).reason, /^preflight failed: .*operator interrupt/);
  assert.ok(b.signal, 'the runner is handed the run\'s signal');
});
