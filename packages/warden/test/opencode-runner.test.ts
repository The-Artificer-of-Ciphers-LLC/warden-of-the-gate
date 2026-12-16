import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUILTIN_LOCAL_PROVIDERS, LOCAL_PROVIDER_ID, OpenCodeRunner, PROVIDER_PACKAGES, SESSION_KEY_PLACEHOLDER, SUPPORTED_OPENCODE, classifyBaseURL, extractJson, judgeRouting, openCodeVersionProblem, parseVersion, samplingBody, turnShape } from '../src/runner/opencode.ts';
import type { OpenCodeTrace } from '../src/runner/opencode.ts';
import { BudgetMonitor, NO_BUDGETS } from '../src/runner/agent-runner.ts';
import type { SessionRequest } from '../src/runner/agent-runner.ts';

test('classifyBaseURL accepts only loopback literals and rejects lookalike hosts and userinfo tricks', () => {
  assert.equal(classifyBaseURL('http://127.0.0.1:11234/v1').local, true);
  assert.equal(classifyBaseURL('http://localhost:11234/v1').local, true);
  for (const bad of ['https://api.openai.com/v1', 'http://127.0.0.1.evil.example/v1', 'http://user:pw@127.0.0.1:11234/v1', 'file:///etc/passwd', 'not a url', 'http://192.168.1.5:11234/v1']) assert.equal(classifyBaseURL(bad).local, false, bad);
});

test('extractJson handles fenced and bare JSON and reports garbage instead of guessing', () => {
  assert.deepEqual(extractJson('```json\n{"a":1}\n```').value, { a: 1 });
  assert.deepEqual(extractJson('Sure! {"a":2} done').value, { a: 2 });
  assert.ok(extractJson('no json here').error);
});

test('a tool investigation keeps its final answer separate from intermediate JSON and progress text', async (t) => {
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'warden-final-answer-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'prompt.txt'), 'Investigate the changed function and its callers.');
  const final = { verdict: 'changes needed', findings: [{ id: 'null-input' }] };
  const messages = [
    { id: 'a2', type: 'assistant', time: { created: 2 }, content: [{ type: 'reasoning', text: 'not part of the answer' }, { type: 'text', text: JSON.stringify(final) }] },
    { id: 'a1', type: 'assistant', time: { created: 1 }, content: [{ type: 'text', text: 'I will inspect {"candidate":"null input"} before deciding.' }, { type: 'tool', name: 'read' }] },
    { id: 'idle', type: 'idle', time: { created: 2 }, outcome: 'succeeded' },
  ];
  let prompts = 0;
  const api = async (_method: string, p: string) => {
    if (p === '/api/session') return ok200({ id: 's1' });
    if (p.endsWith('/prompt')) { prompts++; return ok200({ time: { created: 1 } }); }
    if (p.endsWith('/message')) return ok200(prompts === 1 ? messages : [{ id: 'repair-failed', type: 'idle', time: { created: 3 }, outcome: 'failed' }]);
    throw new Error(`unexpected API call ${p}`);
  };
  const trace: OpenCodeTrace[] = [];
  const runner = new OpenCodeRunner({ modelId: 'm', contextLimit: 128000, trace: (event) => trace.push(structuredClone(event)) });
  t.mock.method(runner as unknown as { start(): unknown }, 'start', async () => ({ api, stop: async () => {} }));
  t.mock.method(runner as unknown as { resolve(): unknown }, 'resolve', async () => ({ ok: true, reasons: [] }));
  const ac = new AbortController();
  const request: SessionRequest = { task: 'review', item: 1, packetDir: dir, tools: { allow: ['read'] }, resultSchema: {}, budgets: NO_BUDGETS, expectedModel: 'm', repoContext: true };
  const result = await runner.run(request, ac.signal, new BudgetMonitor(NO_BUDGETS, ac));
  assert.equal(result.outcome, 'completed', result.reason);
  assert.deepEqual(result.structuredOutput, final);
  assert.equal(prompts, 1, 'a correct final answer must not be sent through a format-repair round');
  assert.equal(trace[0].kind, 'prompt');
  assert.ok(trace.some((event) => event.kind === 'messages' && JSON.stringify(event.messages).includes(JSON.stringify(final).replaceAll('"', '\\"'))));
  messages[0].content = [{ type: 'reasoning', text: 'no final answer' }];
  messages[1].content = [{ type: 'text', text: JSON.stringify(final) }];
  prompts = 0;
  const second = new AbortController();
  const missing = await runner.run(request, second.signal, new BudgetMonitor(NO_BUDGETS, second));
  assert.equal(missing.outcome, 'failed', 'a prior intermediate JSON object is not a substitute for a missing final answer');
  assert.ok(trace.some((event) => event.kind === 'prompt' && event.text.includes('Your last reply')));
  const failingTrace = new OpenCodeRunner({ modelId: 'm', contextLimit: 128000, trace: () => { throw new Error('trace storage failed'); } });
  t.mock.method(failingTrace as unknown as { start(): unknown }, 'start', async () => ({ api, stop: async () => {} }));
  t.mock.method(failingTrace as unknown as { resolve(): unknown }, 'resolve', async () => ({ ok: true, reasons: [] }));
  prompts = 0;
  const third = new AbortController();
  const failed = await failingTrace.run(request, third.signal, new BudgetMonitor(NO_BUDGETS, third));
  assert.equal(failed.outcome, 'failed');
  assert.match(failed.reason ?? '', /trace storage failed/);
  assert.equal(prompts, 0, 'a prompt must not be sent if recording it failed');
});

test('turnShape says what filled a session\'s turns, so a model-turn budget hit in a session with no tools has a visible cause', () => {
  const tool = (name: string, status: string) => ({ type: 'tool', name, state: { status } });
  const asst = [{ content: [{ type: 'reasoning', text: 'x' }, tool('read', 'error')] }, { content: [tool('read', 'error')] }, { content: [{ type: 'reasoning', text: 'y' }] }, { content: [{ type: 'text', text: '{"a":1}' }] }];
  assert.equal(turnShape(asst), '4 assistant turn(s): 1 with text, 1 with only reasoning or nothing; other parts: tool read error x2');
  assert.equal(turnShape([]), '0 assistant turn(s): 0 with text, 0 with only reasoning or nothing; no other parts');
});
test('preflight fails closed when the harness is missing or the endpoint is not loopback; it never reports ok', async () => {
  const missing = await new OpenCodeRunner({ bin: '/nonexistent/opencode', modelId: 'm' }).preflight();
  assert.equal(missing.ok, false); assert.ok(missing.failures.some((f) => /not runnable/.test(f)));
  const remote = await new OpenCodeRunner({ bin: '/nonexistent/opencode', modelId: 'm', baseURL: 'https://api.example.com/v1' }).preflight();
  assert.equal(remote.ok, false); assert.ok(remote.failures.some((f) => /not loopback/.test(f)));
});

test('the endpoint health check has no timeout of its own: a slow answer is waited for, and a hang ends when the caller\'s signal does (2026-11-29 limits ruling)', async (t) => {
  const { createServer } = await import('node:http');
  let delay = 3300; const held = new Set<import('node:http').ServerResponse>();
  const srv = createServer((_q, res) => { if (delay < 0) { held.add(res); return; } setTimeout(() => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ data: [{ id: 'm' }] })); }, delay); });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r)); t.after(() => { for (const r of held) r.destroy(); srv.close(); });
  const baseURL = `http://127.0.0.1:${(srv.address() as import('node:net').AddressInfo).port}/v1`;
  const runner = () => new OpenCodeRunner({ bin: '/nonexistent/opencode', modelId: 'm', contextLimit: 65536, baseURL });
  const slow = await runner().preflight();
  assert.ok(!slow.failures.some((f) => /unreachable|unhealthy/.test(f)), `an answer after ${delay}ms is still an answer: ${slow.failures.join('; ')}`);
  delay = -1; const ac = new AbortController(); setTimeout(() => ac.abort(new Error('wall-time budget 50ms exceeded')), 50);
  const hung = await runner().preflight(ac.signal);
  assert.equal(hung.ok, false); assert.ok(hung.failures.some((f) => /health check ended before the endpoint answered: wall-time budget 50ms exceeded/.test(f)), hung.failures.join('; '));
});

test('parseVersion reads the real `opencode --version` output shape and rejects garbage', () => {
  assert.equal(parseVersion('opencode v2.2.7\n'), '2.2.7'); assert.equal(parseVersion('2.2.7'), '2.2.7'); assert.equal(parseVersion('no version'), undefined);
});

test('OpenCode is accepted as a 2.x range from 2.2.7 (owner ruling 2026-11-27, ADR 0004): 2.4.1 runs, 1.x, 3.x and anything below 2.2.7 are refused', () => {
  assert.equal(SUPPORTED_OPENCODE, '>=2.2.7 <3.0.0');
  for (const ok of ['2.2.7', '2.2.8', '2.4.1', '2.10.0', '2.99.99']) assert.equal(openCodeVersionProblem(ok), undefined, ok);
  for (const bad of ['1.9.9', '1.0.0', '3.0.0', '3.1.4', '10.0.0']) assert.match(String(openCodeVersionProblem(bad)), /outside the supported range >=2\.2\.7 <3\.0\.0/, bad);
  for (const old of ['2.2.6', '2.1.9', '2.0.0']) assert.match(String(openCodeVersionProblem(old)), /older than 2\.2\.7/, old);
  assert.match(String(openCodeVersionProblem('2.4')), /not a version number/);
});

test('preflight records the OpenCode version it observed and refuses only versions outside 2.x', async (t) => {
  const { chmodSync, mkdtempSync, rmSync, writeFileSync } = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  const dir = mkdtempSync(path.join(os.tmpdir(), 'warden-oc-ver-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fake = (v: string) => { const bin = path.join(dir, `opencode-${v}`); writeFileSync(bin, `#!/bin/sh\necho "opencode v${v}"\n`); chmodSync(bin, 0o755); return bin; };
  const versionFailure = (f: string[]) => f.filter((x) => /opencode \d+\.\d+\.\d+ is (outside|older)/.test(x));
  const r241 = new OpenCodeRunner({ bin: fake('2.4.1'), modelId: 'm', contextLimit: 65536, baseURL: 'https://api.example.com/v1' }); const p241 = await r241.preflight();
  assert.equal(p241.harnessVersion, '2.4.1'); assert.equal(r241.observedVersion, '2.4.1', 'the run records the version it actually used'); assert.deepEqual(versionFailure(p241.failures), []);
  assert.equal(r241.pinnedVersion, '>=2.2.7 <3.0.0');
  for (const v of ['1.14.0', '3.0.0']) {
    const r = new OpenCodeRunner({ bin: fake(v), modelId: 'm', contextLimit: 65536, baseURL: 'https://api.example.com/v1' }); const p = await r.preflight();
    assert.equal(p.ok, false); assert.equal(r.observedVersion, v); assert.equal(versionFailure(p.failures).length, 1, p.failures.join('; '));
  }
});

test('the context window is never guessed: preflight refuses without a confirmed window and names the flag', async () => {
  const none = await new OpenCodeRunner({ bin: '/nonexistent/opencode', modelId: 'm' }).preflight();
  assert.equal(none.ok, false); assert.ok(none.failures.some((f) => /context window not confirmed: pass --context-limit/.test(f)), none.failures.join('; '));
  const bad = (o: { contextLimit?: number; outputLimit?: number }) => (new OpenCodeRunner({ modelId: 'm', ...o }) as unknown as { windowProblem(): string | undefined }).windowProblem();
  assert.match(String(bad({ contextLimit: Number.NaN })), /not a positive whole number/);
  assert.equal(bad({ contextLimit: 2048 }), undefined, 'no floor: the model defines its window');
  assert.match(String(bad({ contextLimit: 32768, outputLimit: 32768 })), /must be smaller than the context window/);
  assert.match(String(bad({ contextLimit: 65536, outputLimit: 0 })), /output limit 0 is not a positive whole number/);
  assert.equal(bad({ contextLimit: 65536 }), undefined, 'a configured window needs no output cap');
  const ok = await new OpenCodeRunner({ bin: '/nonexistent/opencode', modelId: 'm', contextLimit: 65536 }).preflight();
  assert.ok(!ok.failures.some((f) => /context window|output limit/.test(f)), 'a confirmed window raises no window failure');
});

test('a session without a confirmed window is refused before any model server is started or queried', async () => {
  const { createServer } = await import('node:http'); let hits = 0;
  const srv = createServer((_req, res) => { hits++; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ object: 'list', data: [{ id: 'm1', context_length: 262144 }] })); });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r())); const port = (srv.address() as { port: number }).port;
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  const dir = mkdtempSync(path.join(os.tmpdir(), 'warden-oc-win-')); writeFileSync(path.join(dir, 'prompt.txt'), 'task');
  try {
    const r = new OpenCodeRunner({ bin: '/nonexistent/opencode', modelId: 'm1', baseURL: `http://127.0.0.1:${port}/v1` });
    const res = await r.run({ packetDir: dir, tools: { allow: [] } } as never, new AbortController().signal, { toolCalls: 0, modelTurns: 0, observe() {}, exceeded: undefined } as never);
    assert.equal(res.outcome, 'failed'); assert.match(String(res.reason), /context window not confirmed/);
    assert.equal(hits, 0, 'server-specific window fields are not read: the window is configuration, not discovery');
  } finally { srv.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('the prompt a session is sent states the budgets that are set and the loaded window the runner holds, and the runner exposes both for the sink and the window', async (t) => {
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'warden-limits-')); t.after(() => rmSync(dir, { recursive: true, force: true })); writeFileSync(join(dir, 'prompt.txt'), 'Do the task.');
  const api = async (_m: string, p: string) => { if (p === '/api/session') return ok200({ id: 's1' }); if (p.endsWith('/prompt')) return ok200({ time: { created: 1 } }); if (p.endsWith('/message')) return ok200([{ id: 'a', type: 'assistant', time: { created: 1 }, content: [{ type: 'text', text: '{}' }] }, { id: 'i', type: 'idle', time: { created: 2 }, outcome: 'succeeded' }]); throw new Error(`unexpected API call ${p}`); };
  const sent: string[] = []; const seen: unknown[] = []; const runner = new OpenCodeRunner({ modelId: 'm', contextLimit: 4096, trace: (e) => { if (e.kind === 'prompt') sent.push(e.text); }, onProblem: (p) => { seen.push(p); } });
  t.mock.method(runner as unknown as { start(): unknown }, 'start', async () => ({ api, stop: async () => {} })); t.mock.method(runner as unknown as { resolve(): unknown }, 'resolve', async () => ({ ok: true, reasons: [] }));
  assert.equal(runner.contextWindow, 4096); assert.equal(new OpenCodeRunner({ modelId: 'm' }).contextWindow, undefined, 'no confirmed window: none to state'); runner.reportProblem?.({ task: 't', item: 1, kind: 'environment', detail: 'd' }); assert.deepEqual(seen, [{ task: 't', item: 1, kind: 'environment', detail: 'd' }]);
  const budgets = { maxToolCalls: Infinity, maxModelTurns: 12, wallTimeMs: 300_000 }; const ac = new AbortController();
  await runner.run({ task: 'review', item: 1, packetDir: dir, tools: { allow: [] }, resultSchema: {}, budgets, expectedModel: 'm' }, ac.signal, new BudgetMonitor(budgets, ac));
  assert.match(sent[0], /at most 12 model turns, at most 300000 ms of wall time/); assert.match(sent[0], /context window is 4096 tokens/); assert.doesNotMatch(sent[0], /tool calls/, 'the unset tool-call budget is not stated');
  sent.length = 0; const ac2 = new AbortController(); await runner.run({ task: 'review', item: 1, packetDir: dir, tools: { allow: [] }, resultSchema: {}, budgets: NO_BUDGETS, expectedModel: 'm' }, ac2.signal, new BudgetMonitor(NO_BUDGETS, ac2));
  assert.doesNotMatch(sent[0], /at most|Warden ends the session/); assert.match(sent[0], /context window is 4096 tokens/, 'the window is a limit in force even when no budget is set');
});

test('an unset output limit does not impose an output token cap', () => {
  const config = (o: { outputLimit?: number }) => (new OpenCodeRunner({ modelId: 'm', contextLimit: 65536, ...o }) as unknown as { config(): any }).config().providers['mlx-serve'].models.m;
  const unlimited = config({});
  assert.equal(unlimited.limit.output, undefined);
  assert.equal(unlimited.body.max_completion_tokens, null);
  const limited = config({ outputLimit: 16384 });
  assert.equal(limited.limit.output, 16384);
  assert.equal(limited.body?.max_completion_tokens, undefined);
});

// Replies as OpenCode 2.4.1 gave them on the owner's Mac (2026-11-28 probe), cut to the fields Warden reads. 2.2.7 answers in the same `{ data }` shape.
const MODEL = 'beamster/Qwen3.8-Flash-Next-Sushi-2bpw'; const LOCAL = 'http://127.0.0.1:11234/v1';
const ok200 = (data: unknown) => ({ status: 200, body: { location: { directory: '/tmp/ws' }, data } });
const provider = (id = LOCAL_PROVIDER_ID, baseURL = LOCAL) => ({ id, integrationID: id, activation: 'enabled', package: '@opencode/ai/providers/openai-compatible', settings: { baseURL, provider: id } });
const model = (id = MODEL, providerID = LOCAL_PROVIDER_ID, baseURL = LOCAL) => ({ id, modelID: id, providerID, settings: { baseURL, provider: providerID }, enabled: true, limit: { context: 1048576, output: 32768 } });

test('judgeRouting: 2.4.1 answers with no providers and a null default just after "listening"; that reads as still loading, not as a pass', () => {
  const early = judgeRouting(ok200([]), ok200(null), MODEL);
  assert.equal(early.loading, true); assert.match(early.reasons.join(';'), /no resolved default model \(status 200\)/);
  const loaded = judgeRouting(ok200([provider()]), ok200(model()), MODEL);
  assert.deepEqual(loaded, { loading: false, resolvedModel: MODEL, reasons: [] }, 'the reply 2.4.1 gave once loaded (and 2.2.7 gives at once) passes');
});

test('judgeRouting still fails closed at once on non-local routing, a substituted model or a model from another provider', () => {
  const remoteProvider = judgeRouting(ok200([provider(LOCAL_PROVIDER_ID, 'https://api.example.com/v1')]), ok200(null), MODEL);
  assert.equal(remoteProvider.loading, false, 'a non-local provider is never waited out'); assert.match(remoteProvider.reasons.join(';'), /enabled provider "mlx-serve" is non-local/);
  const remoteModel = judgeRouting(ok200([provider()]), ok200(model(MODEL, LOCAL_PROVIDER_ID, 'https://api.example.com/v1')), MODEL);
  assert.match(remoteModel.reasons.join(';'), /routes to a non-local endpoint/);
  const swapped = judgeRouting(ok200([provider()]), ok200(model('openai/gpt-oss-20b')), MODEL);
  assert.equal(swapped.loading, false); assert.match(swapped.reasons.join(';'), /resolved model openai\/gpt-oss-20b != expected .* \(silent substitution\)/);
  const otherProvider = judgeRouting(ok200([provider(), provider('other-local')]), ok200(model(MODEL, 'other-local')), MODEL);
  assert.match(otherProvider.reasons.join(';'), /comes from provider "other-local", not Warden's "mlx-serve"/);
  assert.equal(judgeRouting({ status: 500, body: 'boom' }, { status: 500, body: 'boom' }, MODEL).loading, false, 'an error reply is a failure, not a wait');
});

test('judgeRouting allowlists the configured provider: any other enabled provider is refused, even one on a loopback address, and a disabled one is ignored', () => {
  const extra = judgeRouting(ok200([provider(), provider('other-local')]), ok200(model()), MODEL);
  assert.match(extra.reasons.join(';'), /enabled provider "other-local" is not Warden's "mlx-serve"/); assert.equal(extra.reasons.length, 1, 'loopback alone does not pass it');
  const disabled = judgeRouting(ok200([provider(), { ...provider('other-local'), activation: 'disabled' }]), ok200(model()), MODEL);
  assert.deepEqual(disabled.reasons, []);
});

test('broker routing requires the selected provider, exact loopback endpoint and model', () => {
  const broker = 'replay-broker'; const url = 'http://127.0.0.1:17777/v1';
  const check = (d: unknown) => judgeRouting(ok200([provider(broker, url)]), ok200(d), MODEL, broker, url).reasons;
  assert.deepEqual(check(model(MODEL, broker, url)), []);
  assert.match(check(model(MODEL, broker, 'http://127.0.0.1:17778/v1')).join(';'), /endpoint does not match/);
  assert.match(check(model(MODEL, LOCAL_PROVIDER_ID, url)).join(';'), /silent substitution/);
  assert.match(check(model('different-model', broker, url)).join(';'), /silent substitution/);
  const missing = { ...model(MODEL, broker, url), providerID: undefined };
  assert.match(check(missing).join(';'), /silent substitution/);
});

test('resolve asks again while OpenCode is still loading, and refuses when it never loads within startupMs', async () => {
  type Reply = { status: number; body: unknown };
  const stub = (replies: (n: number) => [Reply, Reply]) => { let n = 0; let pending: Reply | undefined;
    return { calls: () => n, api: async (_m: string, p: string) => { if (p === '/api/provider') { const [a, b] = replies(n++); pending = b; return a; } return pending!; } }; };
  const resolveOf = (r: OpenCodeRunner) => (r as unknown as { resolve(s: unknown): Promise<{ ok: boolean; resolvedModel?: string; reasons: string[] }> }).resolve.bind(r);
  const late = stub((n) => (n < 3 ? [ok200([]), ok200(null)] : [ok200([provider()]), ok200(model())]));
  const r1 = await resolveOf(new OpenCodeRunner({ modelId: MODEL, startupMs: 10_000 }))(late);
  assert.deepEqual(r1, { ok: true, resolvedModel: MODEL, reasons: [] }); assert.equal(late.calls(), 4, 'three loading readings, then the loaded one');
  const never = stub(() => [ok200([]), ok200(null)]);
  const r2 = await resolveOf(new OpenCodeRunner({ modelId: MODEL, startupMs: 600 }))(never);
  assert.equal(r2.ok, false); assert.match(r2.reasons.join(';'), /no resolved default model .*OpenCode had not loaded its providers after \d+s/);
  const wrong = stub(() => [ok200([provider()]), ok200(model('qwen/qwen3-coder-30b'))]);
  const r3 = await resolveOf(new OpenCodeRunner({ modelId: MODEL, startupMs: 10_000 }))(wrong);
  assert.equal(r3.ok, false); assert.equal(wrong.calls(), 1, 'a substitution fails on the first reading, without waiting');
});

test('default startup waits for a provider even after a minute', async (t) => {
  let timeCalls = 0; t.mock.method(Date, 'now', () => timeCalls++ === 0 ? 0 : 61_000);
  let calls = 0;
  const server = { api: async (_method: string, p: string) => {
    if (p === '/api/provider') return ++calls === 1 ? ok200([]) : ok200([provider()]);
    return calls === 1 ? ok200(null) : ok200(model());
  } };
  const runner = new OpenCodeRunner({ modelId: MODEL });
  const resolve = (runner as unknown as { resolve(s: unknown): Promise<{ ok: boolean }> }).resolve.bind(runner);
  assert.equal((await resolve(server)).ok, true);
  assert.equal(calls, 2);
});

test('the generated OpenCode config registers only Warden\'s mlx-serve provider and denies OpenCode\'s own Ollama provider', () => {
  const cfg = (new OpenCodeRunner({ modelId: MODEL, contextLimit: 1048576 }) as unknown as { config(): any }).config();
  assert.equal(LOCAL_PROVIDER_ID, 'mlx-serve'); assert.equal(cfg.model, `mlx-serve/${MODEL}`);
  assert.deepEqual(Object.keys(cfg.providers), ['mlx-serve'], 'only the configured provider is registered (owner, 2026-11-28: "we are only using mlx-serve")');
  assert.equal(cfg.providers['mlx-serve'].package, '@ai-sdk/openai-compatible', 'still the plain OpenAI-compatible endpoint, whatever serves it');
  assert.deepEqual(cfg.providers['mlx-serve'].settings, { baseURL: LOCAL });
  const denied = cfg.policies.filter((x: any) => x.action === 'provider.use' && x.effect === 'deny').map((x: any) => x.resource);
  assert.deepEqual(denied, ['opencode', ...BUILTIN_LOCAL_PROVIDERS]); assert.deepEqual([...BUILTIN_LOCAL_PROVIDERS], ['ollama']);
  assert.deepEqual(cfg.providers['mlx-serve'].models[MODEL].body, { max_completion_tokens: null }, 'unset output limit overrides the harness default');
  const sampled = (new OpenCodeRunner({ modelId: MODEL, contextLimit: 1048576, sampling: { temperature: 1, topP: 0.95, topK: 20, minP: 0 } }) as unknown as { config(): any }).config();
  assert.deepEqual(sampled.providers['mlx-serve'].models[MODEL].body, { max_completion_tokens: null, temperature: 1, top_p: 0.95, top_k: 20, min_p: 0 }, 'sampling goes in the model entry\'s request body, in the OpenAI field names; a zero is sent, a key left out is not');
  assert.equal(samplingBody({}), undefined); assert.equal(samplingBody(undefined), undefined);
});

test('W-67: each API style gets its own OpenCode provider package, a placeholder credential where the package demands one, and the body field that removes OpenCode\'s output cap', () => {
  const cfgOf = (apiStyle: 'openai-chat-completions' | 'openai-responses' | 'anthropic-messages', extra: object = {}) => (new OpenCodeRunner({ modelId: MODEL, contextLimit: 1048576, apiStyle, ...extra }) as unknown as { config(): any }).config().providers['mlx-serve'];
  assert.deepEqual(PROVIDER_PACKAGES, { 'openai-chat-completions': '@ai-sdk/openai-compatible', 'openai-responses': '@opencode/ai/providers/openai-compatible/responses', 'anthropic-messages': '@opencode/ai/providers/anthropic-compatible' });
  const chat = cfgOf('openai-chat-completions'); assert.equal(chat.package, PROVIDER_PACKAGES['openai-chat-completions']); assert.deepEqual(chat.settings, { baseURL: LOCAL }); assert.deepEqual(chat.models[MODEL].body, { max_completion_tokens: null });
  const resp = cfgOf('openai-responses'); assert.equal(resp.package, PROVIDER_PACKAGES['openai-responses']); assert.deepEqual(resp.settings, { baseURL: LOCAL, apiKey: SESSION_KEY_PLACEHOLDER }); assert.deepEqual(resp.models[MODEL].body, { max_output_tokens: null });
  const msg = cfgOf('anthropic-messages'); assert.equal(msg.package, PROVIDER_PACKAGES['anthropic-messages']); assert.deepEqual(msg.settings, { baseURL: LOCAL, apiKey: SESSION_KEY_PLACEHOLDER });
  assert.ok(!('max_tokens' in (msg.models[MODEL].body ?? {})), 'Messages requires max_tokens, so nothing nulls it');
  assert.equal(SESSION_KEY_PLACEHOLDER, 'warden-session', 'a fixed word, not a secret');
  // W-9 (MC-6, ruled 2026-11-29): `anthropic-version: 2026-10-21` with no sampling parameters. A configured sampling block is never written into a Messages request; the OpenAI styles keep it.
  const s = { temperature: 1, topP: 0.95, topK: 20, minP: 0 };
  const sm = cfgOf('anthropic-messages', { sampling: s }).models[MODEL].body ?? {}; for (const k of ['temperature', 'top_p', 'top_k', 'min_p', 'presence_penalty', 'repetition_penalty']) assert.equal(k in sm, false, k);
  assert.equal(cfgOf('openai-responses', { sampling: s }).models[MODEL].body.temperature, 1); assert.equal(cfgOf('openai-chat-completions', { sampling: s }).models[MODEL].body.top_k, 20);
});

test('W-67: preflight records a registered endpoint as itself (id, style, real host, registry tier), not as the loopback port the session was given', async () => {
  const behind = await new OpenCodeRunner({ bin: '/nonexistent/opencode', modelId: 'm', contextLimit: 65536, baseURL: 'http://127.0.0.1:45123/v1', apiStyle: 'anthropic-messages', endpoint: { id: 'r1', tier: 'self-hosted-remote', host: 'models.example.org' } }).preflight();
  assert.equal(behind.tier, 'self-hosted-remote'); assert.equal(behind.endpoint, 'models.example.org'); assert.equal(behind.endpointId, 'r1'); assert.equal(behind.apiStyle, 'anthropic-messages');
  const local = await new OpenCodeRunner({ bin: '/nonexistent/opencode', modelId: 'm', contextLimit: 65536, endpoint: { id: 'e1', tier: 'local', host: '127.0.0.1:11234' } }).preflight();
  assert.equal(local.tier, 'local-unverified', 'a local tier stays unverified: nothing here enforces the server\'s egress'); assert.equal(local.endpointId, 'e1'); assert.equal(local.apiStyle, 'openai-chat-completions');
  const bare = await new OpenCodeRunner({ bin: '/nonexistent/opencode', modelId: 'm', contextLimit: 65536 }).preflight();
  assert.equal(bare.tier, 'local-unverified'); assert.equal('endpointId' in bare, false); assert.equal('apiStyle' in bare, false);
});
