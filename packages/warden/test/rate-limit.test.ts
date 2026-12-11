import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { HttpStore } from '../src/github/http.ts';
import { GITHUB_MUTATION_PAUSE_MS, GITHUB_NO_HEADER_WAIT_MS, RateLimited, pauseBeforeMutation, rateLimitOf, resetPacer } from '../src/github/rate-limit.ts';
import { DEFAULT_WARDEN } from '../src/config/defaults.ts';
import { validateWardenSchema } from '../src/config/schemas.ts';

// W-14 (issue 75; PRD section 4 [R]): "Pace mutations to respect GitHub's secondary rate limits; honor `retry-after` and back off, leaving the remaining operations visibly pending rather than dropping them."
// This file tests the unit (github/rate-limit.ts) and the HTTP store's use of it. The writer's halt is in writer.test.ts and the CLI and `warden status` in e2e.test.ts.

const hdr = (h: Record<string, string>) => (n: string) => h[n] ?? null;
const NOW = Date.parse('2026-12-11T12:00:00Z');

test('rateLimitOf reads a response as GitHub documents it: retry-after first, then the reset time when the allowance is spent, then the documented minimum', () => {
  assert.deepEqual(rateLimitOf(403, hdr({ 'retry-after': '30' }), '', NOW), { kind: 'secondary', waitMs: 30_000, from: 'retry-after' });
  assert.deepEqual(rateLimitOf(429, hdr({ 'retry-after': '0' }), 'You have exceeded a secondary rate limit', NOW), { kind: 'secondary', waitMs: 0, from: 'retry-after' });
  assert.deepEqual(rateLimitOf(403, hdr({ 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(NOW / 1000 + 90) }), 'API rate limit exceeded', NOW), { kind: 'primary', waitMs: 90_000, from: 'x-ratelimit-reset' });
  assert.deepEqual(rateLimitOf(403, hdr({ 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(NOW / 1000 - 5) }), '', NOW), { kind: 'primary', waitMs: 0, from: 'x-ratelimit-reset' }, 'a reset time already past is no wait, never a negative one');
  assert.deepEqual(rateLimitOf(403, hdr({ 'retry-after': '12', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(NOW / 1000 + 90) }), '', NOW), { kind: 'primary', waitMs: 12_000, from: 'retry-after' }, 'retry-after is read first');
  assert.deepEqual(rateLimitOf(403, hdr({}), '{"message":"You have exceeded a secondary rate limit."}', NOW), { kind: 'secondary', waitMs: GITHUB_NO_HEADER_WAIT_MS, from: 'documented-minimum' });
  assert.deepEqual(rateLimitOf(403, hdr({}), 'secondary rate limit', NOW, 5_000), { kind: 'secondary', waitMs: 5_000, from: 'documented-minimum' }, 'the configured wait replaces the documented one');
  assert.deepEqual(rateLimitOf(403, hdr({ 'retry-after': 'soon' }), 'secondary rate limit', NOW), { kind: 'secondary', waitMs: GITHUB_NO_HEADER_WAIT_MS, from: 'documented-minimum' }, 'a retry-after that is not a number is not guessed at');
});

test('rateLimitOf: a refusal that is not a rate limit is not one', () => {
  assert.equal(rateLimitOf(403, hdr({ 'x-ratelimit-remaining': '4999' }), '{"message":"Resource not accessible by integration"}', NOW), null);
  assert.equal(rateLimitOf(429, hdr({}), '', NOW), null, 'a 429 with no header and no message is left to the ordinary error path');
  assert.equal(rateLimitOf(500, hdr({ 'retry-after': '3' }), 'secondary rate limit', NOW), null); assert.equal(rateLimitOf(200, hdr({ 'x-ratelimit-remaining': '0' }), '', NOW), null);
});

test('the shipped numbers are GitHub\'s documented ones (owner ruling 2026-12-11), and both are warden.yml keys', () => {
  assert.equal(GITHUB_MUTATION_PAUSE_MS, 1000); assert.equal(GITHUB_NO_HEADER_WAIT_MS, 60_000);
  assert.deepEqual(DEFAULT_WARDEN.github, { mutationPauseMs: 1000, rateLimitWaitMs: 60_000 });
  const ok = (o: unknown) => validateWardenSchema({ schemaVersion: 1, repository: 'a/b', maintainers: ['m'], ...(o as object) }) === true;
  assert.equal(ok({ github: { mutationPauseMs: 0, rateLimitWaitMs: 120_000 } }), true); assert.equal(ok({ github: { mutationPauseMs: -1 } }), false); assert.equal(ok({ github: { rateLimitWaitMs: 1.5 } }), false); assert.equal(ok({ github: { retries: 3 } }), false);
});

test('pauseBeforeMutation: the first mutation is not held; the next one waits out what is left of the pause; a pause of 0 never waits', async () => {
  const slept: number[] = []; const sleep = async (ms: number) => { slept.push(ms); };
  resetPacer(); await pauseBeforeMutation({ mutationPauseMs: 5000, sleep }); assert.deepEqual(slept, []);
  await pauseBeforeMutation({ mutationPauseMs: 5000, sleep }); assert.equal(slept.length, 1); assert.ok(slept[0] > 4000 && slept[0] <= 5000, `waited ${slept[0]}`);
  await pauseBeforeMutation({ mutationPauseMs: 0, sleep }); assert.equal(slept.length, 1);
});

type Reply = { status: number; headers?: Record<string, string>; json: unknown };
const serve = async (replies: Reply[], pace: ConstructorParameters<typeof HttpStore>[5] = {}) => {
  const seen: string[] = []; const srv = createServer((req, res) => {
    seen.push(`${req.method} ${String(req.url).split('?')[0]}`); const r = replies[Math.min(seen.length, replies.length) - 1];
    res.statusCode = r.status; res.setHeader('content-type', 'application/json'); for (const [k, v] of Object.entries(r.headers ?? {})) res.setHeader(k, v); res.end(JSON.stringify(r.json));
  });
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok)); const port = (srv.address() as { port: number }).port;
  const slept: number[] = [];
  const store = new HttpStore('acme/widgets', { token: async () => 't', status: () => [] }, { operation: 'write', repository: 'acme/widgets', permissions: { issues: 'write' } }, 'warden', `http://127.0.0.1:${port}`, { mutationPauseMs: 0, sleep: async (ms) => { slept.push(ms); }, ...pace });
  return { store, seen, slept, close: () => srv.close() };
};
const COMMENT = { id: 9, body: 'x', user: { login: 'warden', id: 1 }, created_at: '2026-12-11T12:00:00Z', updated_at: '2026-12-11T12:00:00Z' };
const SECONDARY = { message: 'You have exceeded a secondary rate limit. Please wait a few minutes before you try again.' };

test('HttpStore: a rate-limited mutation is sent once and throws RateLimited with the time GitHub gave; it is not retried and nothing waits in the process', async () => {
  const s = await serve([{ status: 403, headers: { 'retry-after': '30' }, json: SECONDARY }, { status: 201, json: COMMENT }]);
  try {
    const before = Date.now();
    const err = await s.store.createComment(1, 'hello').then(() => null, (e: unknown) => e);
    assert.ok(err instanceof RateLimited, String(err)); assert.deepEqual(err.info, { kind: 'secondary', waitMs: 30_000, from: 'retry-after' }); assert.equal(err.request, 'POST /issues/1/comments');
    assert.ok(Math.abs(err.notBefore - (before + 30_000)) < 5_000, 'no retry before now plus retry-after'); assert.match(err.message, /secondary rate limit on POST \/issues\/1\/comments: no retry before .* \(30 s, from retry-after\)/);
    assert.deepEqual(s.seen, ['POST /repos/acme/widgets/issues/1/comments'], 'one request, no retry'); assert.deepEqual(s.slept, []);
  } finally { s.close(); }
});

test('HttpStore: a rate limit with no wait header on a mutation carries the configured wait (GitHub\'s documented minute by default)', async () => {
  const a = await serve([{ status: 403, json: SECONDARY }]);
  try { const e = await a.store.updateComment(9, 'y').then(() => null, (x: unknown) => x); assert.ok(e instanceof RateLimited); assert.deepEqual(e.info, { kind: 'secondary', waitMs: 60_000, from: 'documented-minimum' }); assert.equal(a.seen.length, 1); } finally { a.close(); }
  const b = await serve([{ status: 429, json: SECONDARY }], { noHeaderWaitMs: 90_000 });
  try { const e = await b.store.deleteComment(9).then(() => null, (x: unknown) => x); assert.ok(e instanceof RateLimited); assert.equal(e.info.waitMs, 90_000); } finally { b.close(); }
});

test('HttpStore: a rate-limited read waits the time GitHub gave and is sent again; a 403 that is not a rate limit stays an ordinary error', async () => {
  const s = await serve([{ status: 403, headers: { 'retry-after': '2' }, json: SECONDARY }, { status: 200, json: COMMENT }]);
  try { assert.equal((await s.store.getComment(9)).id, 9); assert.deepEqual(s.slept, [2000]); assert.equal(s.seen.length, 2); } finally { s.close(); }
  const p = await serve([{ status: 403, headers: { 'x-ratelimit-remaining': '4000' }, json: { message: 'Resource not accessible by integration' } }]);
  try { const e = await p.store.createComment(1, 'x').then(() => null, (x: unknown) => x) as Error & { status?: number }; assert.ok(!(e instanceof RateLimited)); assert.equal(e.status, 403); } finally { p.close(); }
});

test('HttpStore: mutating requests are paced, reads are not', async () => {
  const s = await serve([{ status: 201, json: COMMENT }], { mutationPauseMs: 5000 });
  try {
    resetPacer(); await s.store.createComment(1, 'a'); assert.deepEqual(s.slept, [], 'the first mutation is not held');
    await s.store.getComment(9); assert.deepEqual(s.slept, [], 'a read is not paced');
    await s.store.createComment(1, 'b'); assert.equal(s.slept.length, 1); assert.ok(s.slept[0] > 4000 && s.slept[0] <= 5000, `waited ${s.slept[0]}`);
  } finally { s.close(); }
});
