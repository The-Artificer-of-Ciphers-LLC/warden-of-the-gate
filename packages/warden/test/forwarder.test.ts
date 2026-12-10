import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { forwardHeaders, needsForwarder, startForwarder, withOutageReport } from '../src/runner/forwarder.ts';
import type { Forwarder } from '../src/runner/forwarder.ts';

/** W-67 (#312): the loopback forwarder between a contained session and one registered endpoint. Every test here uses a fake fetch or a server on a loopback port of its own; nothing leaves the machine. */
type Seen = { url: string; method: string; headers: Record<string, string>; body: string; redirect?: string };
const fakeFetch = (seen: Seen[], answer: (s: Seen) => Response | Promise<Response>) => (async (u: string | URL | Request, init?: RequestInit) => {
  const s: Seen = { url: String(u), method: init?.method ?? 'GET', headers: init?.headers as Record<string, string>, body: init?.body ? Buffer.from(init.body as Uint8Array).toString() : '', redirect: init?.redirect };
  seen.push(s); return answer(s);
}) as typeof fetch;
const started = async (t: { after(f: () => unknown): void }, o: Parameters<typeof startForwarder>[0]): Promise<Forwarder> => { const f = await startForwarder(o); t.after(() => f.stop()); return f; };

test('W-67: a request goes to the registered endpoint and nowhere else: same scheme, host, port and path, the body unchanged, the answer passed back', async (t) => {
  const seen: Seen[] = [];
  const f = await started(t, { upstream: 'https://models.example.org:8443/v1/', apiStyle: 'openai-chat-completions', key: 'real-key', fetch: fakeFetch(seen, () => new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json', 'x-request-id': 'r1' } })) });
  assert.match(f.baseURL, /^http:\/\/127\.0\.0\.1:\d+\/v1$/, 'the session is given a loopback origin with the endpoint\'s own base path');
  const r = await fetch(`${f.baseURL}/chat/completions?stream=1`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer warden-session', host: 'evil.example.net' }, body: '{"model":"m1"}' });
  assert.equal(r.status, 200); assert.equal(await r.text(), '{"ok":true}'); assert.equal(r.headers.get('x-request-id'), 'r1');
  assert.equal(seen.length, 1); assert.equal(seen[0].url, 'https://models.example.org:8443/v1/chat/completions?stream=1'); assert.equal(seen[0].method, 'POST'); assert.equal(seen[0].body, '{"model":"m1"}');
  assert.equal(seen[0].redirect, 'manual', 'a redirect is never followed');
  assert.equal(seen[0].headers.authorization, 'Bearer real-key', 'the endpoint key is added outside the sandbox; the session\'s placeholder is dropped');
  assert.equal(seen[0].headers.host, undefined, 'the session cannot name another host');
  assert.deepEqual(f.stats(), { requests: 1, failures: 0, refused: 0 });
});

test('W-67: a path outside the endpoint\'s base path is refused and sent nowhere', async (t) => {
  const seen: Seen[] = [];
  const f = await started(t, { upstream: 'https://models.example.org/v1', apiStyle: 'openai-responses', fetch: fakeFetch(seen, () => new Response('x')) });
  for (const p of ['/', '/v2/responses', '/v1beta/responses', '/admin']) { const r = await fetch(`http://127.0.0.1:${f.port}${p}`); assert.equal(r.status, 404, p); assert.equal((await r.json()).error.type, 'warden_forwarder'); }
  assert.equal(seen.length, 0); assert.deepEqual(f.stats(), { requests: 0, failures: 0, refused: 4 });
  assert.equal((await fetch(`${f.baseURL}/responses`, { method: 'POST', body: '{}' })).status, 200); assert.equal(seen[0].url, 'https://models.example.org/v1/responses');
});

test('W-67: the headers per API style: Messages gets x-api-key and the ruled anthropic-version, the OpenAI styles get a bearer key, and with no key nothing is added', () => {
  const inc = { 'content-type': 'application/json', authorization: 'Bearer warden-session', 'x-api-key': 'warden-session', 'anthropic-version': '2023-06-01', 'anthropic-beta': 'b', connection: 'keep-alive', 'content-length': '2' };
  assert.deepEqual(forwardHeaders(inc, { apiStyle: 'anthropic-messages', key: 'k' }), { 'content-type': 'application/json', 'anthropic-version': '2026-10-21', 'anthropic-beta': 'b', 'x-api-key': 'k' });
  assert.deepEqual(forwardHeaders(inc, { apiStyle: 'openai-responses', key: 'k' }), { 'content-type': 'application/json', 'anthropic-version': '2023-06-01', 'anthropic-beta': 'b', authorization: 'Bearer k' });
  assert.deepEqual(forwardHeaders(inc, { apiStyle: 'openai-chat-completions' }), { 'content-type': 'application/json', 'anthropic-version': '2023-06-01', 'anthropic-beta': 'b' });
  assert.deepEqual(forwardHeaders(inc, { apiStyle: 'anthropic-messages' }), { 'content-type': 'application/json', 'anthropic-version': '2026-10-21', 'anthropic-beta': 'b' });
});

test('W-67: a redirect from the endpoint is not followed: the session gets a 502 naming why, and the failure is counted', async (t) => {
  const seen: Seen[] = [];
  const f = await started(t, { upstream: 'https://models.example.org/v1', apiStyle: 'openai-chat-completions', key: 'real-key', fetch: fakeFetch(seen, () => new Response(null, { status: 302, headers: { location: 'https://elsewhere.example.net/v1/chat/completions' } })) });
  const r = await fetch(`${f.baseURL}/chat/completions`, { method: 'POST', body: '{}' });
  assert.equal(r.status, 502); const b = await r.json(); assert.equal(b.error.type, 'warden_forwarder'); assert.match(b.error.message, /redirect \(status 302\), which is not followed/);
  assert.equal(seen.length, 1, 'one request, to the registered host only'); assert.ok(!JSON.stringify(b).includes('real-key'));
  assert.deepEqual(f.stats(), { requests: 1, failures: 1, refused: 0, lastFailure: 'the endpoint answered with a redirect (status 302), which is not followed' });
});

test('W-67: an endpoint that stops answering mid-run is a counted failure with no retry and no other endpoint, and the command result reports the outage', async (t) => {
  const up = http.createServer((_q, s) => { s.writeHead(200, { 'content-type': 'application/json' }); s.end('{"up":1}'); });
  await new Promise<void>((ok) => up.listen(0, '127.0.0.1', () => ok())); const port = (up.address() as AddressInfo).port;
  const f = await started(t, { upstream: `http://127.0.0.1:${port}/v1`, apiStyle: 'openai-chat-completions', key: 'real-key' });
  assert.equal(await (await fetch(`${f.baseURL}/models`)).text(), '{"up":1}', 'the real fetch path works end to end');
  await new Promise<void>((ok) => { up.close(() => ok()); up.closeAllConnections(); });
  const r = await fetch(`${f.baseURL}/chat/completions`, { method: 'POST', body: '{}' });
  assert.equal(r.status, 502); assert.match((await r.json()).error.message, /could not be reached/);
  const st = f.stats(); assert.equal(st.requests, 2); assert.equal(st.failures, 1); assert.match(String(st.lastFailure), /^the endpoint could not be reached \(\w+\)$/, 'the reason is an error name, never a header or a body');
  const base: { code: number; data: Record<string, unknown>; text: string } = { code: 0, data: { task: 'review' }, text: 'review done' };
  const out = withOutageReport(base, [f]);
  assert.equal(out.code, 0, 'the exit code is the command\'s own'); assert.deepEqual(out.data.endpointOutage, { failures: 1, requests: 2, reason: st.lastFailure });
  assert.match(out.text, /endpoint outage: 1 of 2 request\(s\) could not be passed to the registered endpoint .*no fallback/);
  const clean = await started(t, { upstream: 'https://models.example.org/v1', apiStyle: 'openai-chat-completions', fetch: fakeFetch([], () => new Response('x')) });
  assert.equal(withOutageReport(base, [clean]), base, 'no failure: the result is untouched'); assert.equal(withOutageReport(base, []), base);
});

test('W-67: a loopback endpoint with no key is reached directly; a key or a non-loopback host puts the forwarder in front', () => {
  assert.equal(needsForwarder(true, undefined, 'openai-chat-completions'), false); assert.equal(needsForwarder(true, 'k', 'openai-chat-completions'), true); assert.equal(needsForwarder(false, undefined, 'openai-responses'), true); assert.equal(needsForwarder(false, 'k', 'openai-responses'), true);
  assert.equal(needsForwarder(true, undefined, 'openai-responses'), false);
});

test('W-9 (MC-6): a Messages endpoint always goes through the forwarder, loopback and keyless included, so every request carries the ruled anthropic-version', () => {
  assert.equal(needsForwarder(true, undefined, 'anthropic-messages'), true); assert.equal(needsForwarder(true, 'k', 'anthropic-messages'), true); assert.equal(needsForwarder(false, undefined, 'anthropic-messages'), true);
});
