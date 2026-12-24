import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkConformance, modelIdentityOf } from '../src/runner/conformance.ts';
import type { Endpoint } from '../src/config/endpoints.ts';

/** W-6 (#68): before a scan uses a registered endpoint it is checked against its OWN API style (MC-4/5/6): Chat Completions, Open Responses, Anthropic Messages
 *  (`anthropic-version` 2026-10-21, no sampling). No test here reaches a network: every call goes to the fake fetch below. */
type Call = { method: string; url: string; headers: Record<string, string>; body: any; signal?: AbortSignal | null };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const lower = (h: HeadersInit | undefined) => Object.fromEntries(Object.entries((h ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
function server(route: (c: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    const c: Call = { method: init?.method ?? 'GET', url: String(url), headers: lower(init?.headers), body: init?.body ? JSON.parse(String(init.body)) : undefined, signal: init?.signal };
    calls.push(c); return route(c);
  }) as unknown as typeof fetch;
  return { f, calls };
}
const ep = (apiStyle: Endpoint['apiStyle'], baseUrl = 'http://127.0.0.1:9/v1'): Endpoint => ({ id: 'e1', apiStyle, baseUrl, tier: 'local', models: ['m'] });
const base = { model: 'm', contextLimit: 8192, structured: false };
const msgBase = { ...base, outputLimit: 1024 };

const chat = (over: Partial<Record<'models' | 'plain' | 'tool' | 'schema', () => Response>> = {}) => server((c) => {
  if (c.method === 'GET') return over.models?.() ?? json({ data: [{ id: 'm' }] });
  if (c.body.tools) return over.tool?.() ?? json({ choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: 't', type: 'function', function: { name: 'warden_probe', arguments: '{"value":"x"}' } }] }, finish_reason: 'tool_calls' }] });
  if (c.body.response_format) return over.schema?.() ?? json({ choices: [{ message: { role: 'assistant', content: '{"answer":"ok"}' }, finish_reason: 'stop' }] });
  return over.plain?.() ?? json({ choices: [{ message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }] });
});

test('Chat Completions: a conforming endpoint passes its own style; the report names every check, the endpoint and the style it may be used for', async () => {
  const s = chat(); const r = await checkConformance({ ...base, endpoint: ep('openai-chat-completions'), fetch: s.f, structured: true });
  assert.equal(r.ok, true); assert.equal(r.kind, 'conforming'); assert.deepEqual(r.usableFor, ['openai-chat-completions']);
  assert.deepEqual(r.checks.map((c) => [c.name, c.status]), [['context-window', 'pass'], ['models', 'pass'], ['minimal-request', 'pass'], ['tool-call', 'pass'], ['structured-output', 'pass']]);
  assert.deepEqual(s.calls.map((c) => `${c.method} ${c.url}`), ['GET http://127.0.0.1:9/v1/models', 'POST http://127.0.0.1:9/v1/chat/completions', 'POST http://127.0.0.1:9/v1/chat/completions', 'POST http://127.0.0.1:9/v1/chat/completions']);
  assert.equal(r.endpoint, 'e1'); assert.equal(r.model, 'm'); assert.equal(r.apiStyle, 'openai-chat-completions');
});

test('structured output is probed only when the profile asks for json-schema; otherwise it is recorded as not required, not as a pass', async () => {
  const s = chat(); const r = await checkConformance({ ...base, endpoint: ep('openai-chat-completions'), fetch: s.f });
  assert.equal(r.ok, true); assert.equal(r.checks.find((c) => c.name === 'structured-output')!.status, 'skipped');
  assert.ok(!s.calls.some((c) => c.body?.response_format));
});

test('a model the server does not list is an OUTAGE (unloaded), not a non-conforming endpoint, and nothing else is sent', async () => {
  const s = chat({ models: () => json({ data: [{ id: 'other' }] }) }); const r = await checkConformance({ ...base, endpoint: ep('openai-chat-completions'), fetch: s.f });
  assert.equal(r.ok, false); assert.equal(r.kind, 'outage'); assert.match(r.reason!, /model "m".*not listed/);
  assert.equal(s.calls.length, 1);
});

test('an unreachable endpoint and a 5xx are outages, named by the check that met them', async () => {
  const down = (async () => { throw Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:9'), { name: 'TypeError' }); }) as unknown as typeof fetch;
  const a = await checkConformance({ ...base, endpoint: ep('openai-chat-completions'), fetch: down });
  assert.equal(a.kind, 'outage'); assert.match(a.reason!, /models: .*unreachable/); assert.match(a.reason!, /ECONNREFUSED/, 'the outage names its cause');
  const timedOut = (async () => { throw Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('Headers Timeout Error'), { code: 'UND_ERR_HEADERS_TIMEOUT' }) }); }) as unknown as typeof fetch;
  const h = await checkConformance({ ...base, endpoint: ep('openai-chat-completions'), fetch: timedOut });
  assert.match(h.reason!, /TypeError, UND_ERR_HEADERS_TIMEOUT: Headers Timeout Error, after \d+ s/, 'a bare "fetch failed" carries the cause fetch hid and how long it waited');
  const b = await checkConformance({ ...base, endpoint: ep('openai-chat-completions'), fetch: chat({ models: () => json({}, 503) }).f });
  assert.equal(b.kind, 'outage'); assert.match(b.reason!, /models: status 503/);
  const c = await checkConformance({ ...base, endpoint: ep('openai-chat-completions'), fetch: chat({ plain: () => json({}, 502) }).f });
  assert.equal(c.kind, 'outage'); assert.match(c.reason!, /minimal-request: status 502/);
});

test('a malformed reply to the minimal request, a missing tool call and a non-JSON structured reply each stop the scan with that check named', async () => {
  const a = await checkConformance({ ...base, endpoint: ep('openai-chat-completions'), fetch: chat({ plain: () => json({ nope: 1 }) }).f });
  assert.equal(a.kind, 'non-conforming'); assert.match(a.reason!, /minimal-request: .*choices/);
  const b = await checkConformance({ ...base, endpoint: ep('openai-chat-completions'), fetch: chat({ tool: () => json({ choices: [{ message: { role: 'assistant', content: 'I would call it' } }] }) }).f });
  assert.equal(b.kind, 'non-conforming'); assert.match(b.reason!, /tool-call: .*no tool call/);
  const c = await checkConformance({ ...base, endpoint: ep('openai-chat-completions'), structured: true, fetch: chat({ schema: () => json({ choices: [{ message: { role: 'assistant', content: 'not json' } }] }) }).f });
  assert.equal(c.kind, 'non-conforming'); assert.match(c.reason!, /structured-output: .*not a JSON object/);
});

test('a rejected credential is non-conforming (not an outage, not an item failure) and the report never carries the key', async () => {
  const s = server(() => json({ error: 'bad key sekrit-123' }, 401));
  const r = await checkConformance({ ...base, endpoint: { ...ep('openai-chat-completions'), keyEnv: 'K' }, key: 'sekrit-123', fetch: s.f });
  assert.equal(r.kind, 'non-conforming'); assert.match(r.reason!, /status 401/);
  assert.ok(!JSON.stringify(r).includes('sekrit-123'));
  assert.equal(s.calls[0].headers.authorization, 'Bearer sekrit-123');
});

test('the context window must be confirmed (extends PR 50): no value, no network call', async () => {
  const s = chat(); const r = await checkConformance({ ...base, contextLimit: undefined, endpoint: ep('openai-chat-completions'), fetch: s.f });
  assert.equal(r.kind, 'non-conforming'); assert.match(r.reason!, /context-window: context window not confirmed/);
  assert.equal(s.calls.length, 0);
  const t = await checkConformance({ ...base, contextLimit: 8192, outputLimit: 9000, endpoint: ep('openai-chat-completions'), fetch: s.f });
  assert.match(t.reason!, /output limit 9000 must be smaller than the context window 8192/);
});

const responses = (over: Partial<Record<'plain' | 'tool', () => Response>> = {}) => server((c) => {
  if (c.method === 'GET') return json({ data: [{ id: 'm' }] });
  if (c.body.tools) return over.tool?.() ?? json({ object: 'response', status: 'completed', output: [{ type: 'function_call', name: 'warden_probe', call_id: 'c1', arguments: '{"value":"x"}' }] });
  return over.plain?.() ?? json({ object: 'response', status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'ok' }] }] });
});

test('Open Responses: its own endpoints and body shape; requests send store:false; a conforming endpoint is usable for that style only', async () => {
  const s = responses(); const r = await checkConformance({ ...base, endpoint: ep('openai-responses'), fetch: s.f });
  assert.equal(r.ok, true); assert.deepEqual(r.usableFor, ['openai-responses']);
  const posts = s.calls.filter((c) => c.method === 'POST'); assert.ok(posts.length >= 2);
  for (const p of posts) { assert.equal(p.url, 'http://127.0.0.1:9/v1/responses'); assert.equal(p.body.store, false); assert.equal(p.body.messages, undefined); }
});

test('Open Responses: a reply that is not a response object, or has no function_call item for the forced tool, is non-conforming', async () => {
  const a = await checkConformance({ ...base, endpoint: ep('openai-responses'), fetch: responses({ plain: () => json({ choices: [] }) }).f });
  assert.equal(a.kind, 'non-conforming'); assert.match(a.reason!, /minimal-request: .*response object/);
  const b = await checkConformance({ ...base, endpoint: ep('openai-responses'), fetch: responses({ tool: () => json({ object: 'response', status: 'completed', output: [] }) }).f });
  assert.equal(b.kind, 'non-conforming'); assert.match(b.reason!, /tool-call: .*function_call/);
});

const messages = (over: Partial<Record<'models' | 'plain' | 'tool', () => Response>> = {}) => server((c) => {
  if (c.method === 'GET') return over.models?.() ?? json({ data: [{ id: 'm' }] });
  if (c.body.tools) return over.tool?.() ?? json({ type: 'message', role: 'assistant', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'tu', name: 'warden_probe', input: { value: 'x' } }] });
  return over.plain?.() ?? json({ type: 'message', role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }] });
});

test('Anthropic Messages: sends anthropic-version 2026-10-21 and x-api-key on every call, and no sampling parameters', async () => {
  const s = messages(); const r = await checkConformance({ ...msgBase, endpoint: { ...ep('anthropic-messages'), keyEnv: 'K' }, key: 'k1', fetch: s.f });
  assert.equal(r.ok, true); assert.deepEqual(r.usableFor, ['anthropic-messages']);
  for (const c of s.calls) { assert.equal(c.headers['anthropic-version'], '2026-10-21'); assert.equal(c.headers['x-api-key'], 'k1'); assert.equal(c.headers.authorization, undefined); }
  for (const p of s.calls.filter((x) => x.method === 'POST')) { assert.equal(p.url, 'http://127.0.0.1:9/v1/messages'); for (const k of ['temperature', 'top_p', 'top_k']) assert.equal(k in p.body, false); assert.ok(Number.isInteger(p.body.max_tokens)); }
});

test('Anthropic Messages: an endpoint that rejects 2026-10-21 is non-conforming and the reason names the version; a missing tool_use block is non-conforming', async () => {
  const a = await checkConformance({ ...msgBase, endpoint: ep('anthropic-messages'), fetch: messages({ plain: () => json({ type: 'error', error: { type: 'invalid_request_error' } }, 400) }).f });
  assert.equal(a.kind, 'non-conforming'); assert.match(a.reason!, /minimal-request: status 400.*anthropic-version 2026-10-21/);
  const b = await checkConformance({ ...msgBase, endpoint: ep('anthropic-messages'), fetch: messages({ tool: () => json({ type: 'message', role: 'assistant', content: [{ type: 'text', text: 'no' }] }) }).f });
  assert.equal(b.kind, 'non-conforming'); assert.match(b.reason!, /tool-call: .*tool_use/);
});

test('each style is judged by its own check: a Chat Completions server registered as Messages fails, and the other way round', async () => {
  const a = await checkConformance({ ...msgBase, endpoint: ep('anthropic-messages'), fetch: chat().f });
  assert.equal(a.ok, false); assert.equal(a.kind, 'non-conforming'); assert.deepEqual(a.usableFor, []);
  const b = await checkConformance({ ...base, endpoint: ep('openai-chat-completions'), fetch: messages().f });
  assert.equal(b.ok, false); assert.deepEqual(b.usableFor, []);
});

// Owner rule: no limit exists unless the model in use defines it.
test('no output cap is sent unless the profile sets an output limit; when it does, that value is sent (Chat Completions and Open Responses)', async () => {
  for (const [style, mk, field] of [['openai-chat-completions', chat, 'max_tokens'], ['openai-responses', responses, 'max_output_tokens']] as const) {
    const s = mk(); await checkConformance({ ...base, structured: true, endpoint: ep(style), fetch: s.f });
    for (const p of s.calls.filter((c) => c.method === 'POST')) { assert.equal(p.body[field], undefined, style); assert.equal(p.body.max_completion_tokens, undefined); }
    const t = mk(); await checkConformance({ ...base, outputLimit: 777, endpoint: ep(style), fetch: t.f });
    for (const p of t.calls.filter((c) => c.method === 'POST')) assert.equal(p.body[field], 777, style);
  }
});

test('Messages requires max_tokens: it is the configured output limit; with none configured the check refuses by name and sends no request body, rather than invent a number', async () => {
  const s = messages(); const r = await checkConformance({ ...base, endpoint: ep('anthropic-messages'), fetch: s.f });
  assert.equal(r.kind, 'non-conforming'); assert.match(r.reason!, /minimal-request: .*requires max_tokens.*output limit/);
  assert.equal(s.calls.filter((c) => c.method === 'POST').length, 0);
  const t = messages(); await checkConformance({ ...base, outputLimit: 1024, endpoint: ep('anthropic-messages'), fetch: t.f });
  for (const p of t.calls.filter((c) => c.method === 'POST')) assert.equal(p.body.max_tokens, 1024);
});

test('no timeout unless the caller supplies one', async () => {
  const s = chat(); await checkConformance({ ...base, endpoint: ep('openai-chat-completions'), fetch: s.f });
  assert.ok(s.calls.every((c) => !c.signal));
  const t = chat(); await checkConformance({ ...base, timeoutMs: 5000, endpoint: ep('openai-chat-completions'), fetch: t.f });
  assert.ok(t.calls.every((c) => c.signal));
});

test('the model defines its window: any positive whole number is accepted, zero/fractions/NaN are not a window', async () => {
  const ok = await checkConformance({ ...base, contextLimit: 2048, endpoint: ep('openai-chat-completions'), fetch: chat().f }); assert.equal(ok.ok, true);
  const nan = await checkConformance({ ...base, contextLimit: Number.NaN, endpoint: ep('openai-chat-completions'), fetch: chat().f }); assert.match(nan.reason!, /not a positive whole number/);
});

// ---- W-61 (#121, ADR 0022): the identity the endpoint reports for the model, read from the key the maintainer named
const withId = (extra: Partial<Endpoint>): Endpoint => ({ ...ep('openai-chat-completions'), ...extra });
test('W-61 modelIdentityOf: a string or a number under the named key is the reported version; a named key that is absent falls to the maintainer\'s pin, then to none', () => {
  assert.deepEqual(modelIdentityOf({ id: 'm', digest: 'sha256:abc' }, withId({ identityField: 'digest' }), 'm'), { version: 'sha256:abc', source: 'reported' });
  assert.deepEqual(modelIdentityOf({ id: 'm', revision: 7 }, withId({ identityField: 'revision' }), 'm'), { version: '7', source: 'reported' });
  assert.deepEqual(modelIdentityOf({ id: 'm' }, withId({ identityField: 'digest', pinnedIdentity: { m: 'pin-1' } }), 'm'), { version: 'pin-1', source: 'pinned' }, 'field named but absent: the pin');
  assert.deepEqual(modelIdentityOf({ id: 'm', digest: '' }, withId({ identityField: 'digest' }), 'm'), { source: 'none' }, 'an empty string is nothing');
  assert.deepEqual(modelIdentityOf({ id: 'm', digest: { a: 1 } }, withId({ identityField: 'digest' }), 'm'), { source: 'none' }, 'an object is not a version');
  assert.deepEqual(modelIdentityOf({ id: 'm', digest: 'sha256:abc' }, withId({ pinnedIdentity: { m: 'pin-1' } }), 'm'), { version: 'pin-1', source: 'pinned' }, 'no field named: Warden does not guess one');
  assert.deepEqual(modelIdentityOf({ id: 'm', digest: 'sha256:abc' }, withId({ pinnedIdentity: { other: 'x' } }), 'm'), { source: 'none' });
  assert.deepEqual(modelIdentityOf({ id: 'm', digest: 'sha256:abc', version: '1' }, withId({}), 'm'), { source: 'none' });
});

test('W-61: the models check puts the identity in the report, from the listing entry whose id is the model; a failed models check carries none', async () => {
  const s = chat({ models: () => json({ data: [{ id: 'other', digest: 'zzz' }, { id: 'm', digest: 'sha256:abc' }] }) });
  const r = await checkConformance({ ...base, endpoint: withId({ identityField: 'digest' }), fetch: s.f });
  assert.equal(r.ok, true); assert.deepEqual(r.identity, { version: 'sha256:abc', source: 'reported' });
  const none = await checkConformance({ ...base, endpoint: ep('openai-chat-completions'), fetch: chat().f }); assert.deepEqual(none.identity, { source: 'none' });
  const pinned = await checkConformance({ ...base, endpoint: withId({ pinnedIdentity: { m: 'pin-1' } }), fetch: chat().f }); assert.deepEqual(pinned.identity, { version: 'pin-1', source: 'pinned' });
  const gone = await checkConformance({ ...base, endpoint: withId({ identityField: 'digest' }), fetch: chat({ models: () => json({ data: [{ id: 'other' }] }) }).f }); assert.equal(gone.ok, false); assert.equal(gone.identity, undefined);
});
