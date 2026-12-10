import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { cliEnv } from './cli-env.ts';
import type { Env } from './cli-env.ts';
import { main } from '../src/cli.ts';
import { loadWarden } from '../src/config/load.ts';
import type { WardenConfig } from '../src/config/load.ts';
import { chooseEndpoint } from '../src/config/endpoints.ts';
import { deprecationNotices, modelUrlFlag, prepareModel } from '../src/commands/model-endpoint.ts';
import { replay } from '../src/commands/replay.ts';

/** WP-6: W-5 (#67) the `--lmstudio-url` alias becomes a deprecated shim and the commands resolve their endpoint through the registry; W-7 (#66) external-endpoint policy per tier.
 *  Nothing here reaches a network: the commands get a fake fetch. */
const cfgWith = (endpoints: object[], extra: Record<string, unknown> = {}): WardenConfig => {
  const base = loadFrom(); return { ...base, runtime: { ...base.runtime, endpoints, defaultEndpoint: (endpoints[0] as { id: string }).id, modelPool: ['m1'], ...extra } } as unknown as WardenConfig;
};
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
function loadFrom(): WardenConfig {
  const d = mkdtempSync(join(tmpdir(), 'me-')); mkdirSync(join(d, '.github')); writeFileSync(join(d, '.github/warden.yml'), 'schemaVersion: 1\nrepository: a/b\nmaintainers: [m]\n');
  return loadWarden(d).value!;
}
const LOCAL = { id: 'e1', apiStyle: 'openai-chat-completions', baseUrl: 'http://127.0.0.1:9999/v1', tier: 'local', models: ['m1'] };
const REMOTE = { id: 'r1', apiStyle: 'openai-chat-completions', baseUrl: 'https://models.example.org/v1', tier: 'self-hosted-remote', keyEnv: 'R1_KEY', models: ['m1'], classification: 'internal', grant: { model: 'm1', classification: 'internal', monthlyCap: 100, perTaskCap: 5 } };

test('W-5: --lmstudio-url draws one deprecation notice naming the replacement, and still supplies the URL; --model-url wins when both are given', () => {
  assert.deepEqual(deprecationNotices({}), []);
  const n = deprecationNotices({ 'lmstudio-url': 'http://127.0.0.1:1/v1' }); assert.equal(n.length, 1); assert.match(n[0], /--lmstudio-url is deprecated.*--model-url/);
  assert.equal(modelUrlFlag({ 'lmstudio-url': 'http://127.0.0.1:1/v1' }), 'http://127.0.0.1:1/v1');
  assert.equal(modelUrlFlag({ 'lmstudio-url': 'http://127.0.0.1:1/v1', 'model-url': 'http://127.0.0.1:2/v1' }), 'http://127.0.0.1:2/v1');
  assert.equal(modelUrlFlag({}), undefined);
});

test('W-5: replay prints the deprecation notice on stderr before anything else and carries on', async () => {
  const seen: string[] = [];
  const r = await replay({ cwd: process.cwd(), env: {}, now: Date.now, err: (s) => seen.push(s), flags: { 'inference-backend': 'other', 'lmstudio-url': 'http://127.0.0.1:1/v1' } });
  assert.match(r.text, /must be mlx-serve or broker/); assert.equal(seen.length, 1); assert.match(seen[0], /--lmstudio-url is deprecated/);
});

test('W-5: run prints the notice too (also on a dry run), and the source has no other use of the old name outside the shim (#67 acceptance)', async (t) => {
  const e = await cliEnv(); t.after(() => rmSync(e.dir, { recursive: true, force: true }));
  const r = await e.run('run', '--task', 'review', '--dry-run', '--lmstudio-url', 'http://127.0.0.1:1/v1');
  assert.equal(r.code, 0); assert.match(r.err, /--lmstudio-url is deprecated/);
  assert.doesNotMatch((await e.run('run', '--task', 'review', '--dry-run', '--model-url', 'http://127.0.0.1:1/v1')).err, /deprecated/);
  const hits: string[] = [];
  const walk = (dir: string) => { for (const f of readdirSync(dir, { withFileTypes: true })) { const p = join(dir, f.name); if (f.isDirectory()) walk(p); else if (/\.ts$/.test(f.name) && /lmstudio/i.test(readFileSync(p, 'utf8'))) hits.push(p.replace(/.*\/src\//, 'src/')); } };
  walk(join(import.meta.dirname, '..', 'src'));
  assert.deepEqual(hits.sort(), ['src/commands/model-endpoint.ts']);
});

test('W-5/W-7: with no flag the run uses the registered default endpoint (not a hard-coded URL); --endpoint picks another; an unlisted id fails before any model call', () => {
  const w = cfgWith([LOCAL, { ...LOCAL, id: 'e2', baseUrl: 'http://127.0.0.1:8888/v1' }]);
  const a = chooseEndpoint(w, { modelId: 'm1', env: {} }); assert.ok(a.ok); assert.equal(a.endpoint.id, 'e1'); assert.equal(a.baseUrl, 'http://127.0.0.1:9999/v1');
  const b = chooseEndpoint(w, { endpointId: 'e2', modelId: 'm1', env: {} }); assert.ok(b.ok); assert.equal(b.baseUrl, 'http://127.0.0.1:8888/v1');
  const c = chooseEndpoint(w, { endpointId: 'nope', modelId: 'm1', env: {} }); assert.ok(!c.ok); assert.equal(c.code, 'endpoint-unregistered'); assert.match(c.reason, /nope.*registered: e1, e2/);
});

test('W-7: --model-url must be a registered endpoint URL; the one exception is a loopback URL over a local-tier endpoint, recorded as an override', () => {
  const w = cfgWith([LOCAL, REMOTE]);
  const reg = chooseEndpoint(w, { modelUrl: 'http://127.0.0.1:9999/v1/', modelId: 'm1', env: {} }); assert.ok(reg.ok); assert.equal(reg.endpoint.id, 'e1'); assert.equal(reg.override, undefined);
  const lo = chooseEndpoint(w, { modelUrl: 'http://127.0.0.1:1234/v1', modelId: 'm1', env: {} }); assert.ok(lo.ok); assert.equal(lo.endpoint.id, 'e1'); assert.equal(lo.baseUrl, 'http://127.0.0.1:1234/v1'); assert.equal(lo.override, 'model-url');
  const ext = chooseEndpoint(w, { modelUrl: 'https://unlisted.example.org/v1', modelId: 'm1', env: {} }); assert.ok(!ext.ok); assert.equal(ext.code, 'url-not-registered');
  const over = chooseEndpoint(w, { endpointId: 'r1', modelUrl: 'https://other.example.org/v1', modelId: 'm1', env: { R1_KEY: 'k' } }); assert.ok(!over.ok); assert.equal(over.code, 'url-not-registered', 'a remote tier is never re-pointed by a flag');
});

test('W-7: the model must be listed by the chosen endpoint', () => {
  const r = chooseEndpoint(cfgWith([LOCAL]), { modelId: 'other', env: {} }); assert.ok(!r.ok); assert.equal(r.code, 'model-not-listed'); assert.match(r.reason, /e1.*other/);
});

test('W-7: a remote entry listed with a grant and a key passes; without the grant, with a grant for another model, or without its key it is refused with a named reason', () => {
  const ok = chooseEndpoint(cfgWith([REMOTE]), { modelId: 'm1', env: { R1_KEY: 'sekrit' } }); assert.ok(ok.ok); assert.equal(ok.endpoint.tier, 'self-hosted-remote');
  const { grant: _g, ...noGrant } = REMOTE;
  const a = chooseEndpoint(cfgWith([noGrant]), { modelId: 'm1', env: { R1_KEY: 'k' } }); assert.ok(!a.ok); assert.equal(a.code, 'grant-missing');
  const b = chooseEndpoint(cfgWith([{ ...REMOTE, models: ['m1', 'm2'], grant: { ...REMOTE.grant, model: 'm2' } }]), { modelId: 'm1', env: { R1_KEY: 'k' } }); assert.ok(!b.ok); assert.equal(b.code, 'grant-model');
  const c = chooseEndpoint(cfgWith([{ ...REMOTE, grant: { ...REMOTE.grant, classification: 'public' } }]), { modelId: 'm1', env: { R1_KEY: 'k' } }); assert.ok(!c.ok); assert.equal(c.code, 'grant-classification');
  const d = chooseEndpoint(cfgWith([REMOTE]), { modelId: 'm1', env: {} }); assert.ok(!d.ok); assert.equal(d.code, 'key-missing'); assert.match(d.reason, /R1_KEY/);
});

// --- command level: the gate runs once, before any item work, through the registered endpoint (fake fetch, no network) ---
async function envWith(endpoints: object[], poolModel = 'm1'): Promise<Env> {
  const e = await cliEnv(); const cfg = loadWarden(e.repo).value!;
  e.write('.github/warden.yml', stringify({ ...cfg, runtime: { ...cfg.runtime, endpoints, defaultEndpoint: (endpoints[0] as { id: string }).id, modelPool: [poolModel] } }));
  return e;
}
const runMain = async (e: Env, fetch: typeof globalThis.fetch, ...a: string[]) => {
  let out = ''; let err = '';
  const code = await main([...a, '--repo-dir', e.repo, '--home', e.home, '--backend', `sim:${e.world}`, '--json'], { cwd: e.dir, env: { ...e.envVars } as NodeJS.ProcessEnv, out: (s) => (out += s + '\n'), err: (s) => (err += s + '\n'), now: () => e.clock.now, fetch });
  let data: any = null; try { data = JSON.parse(out); } catch { /* text */ } return { code, data, err };
};
const J = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const goodChat = (urls: string[]) => (async (u: string | URL | Request, init?: RequestInit) => {
  urls.push(`${init?.method ?? 'GET'} ${String(u)}`); const b = init?.body ? JSON.parse(String(init.body)) : undefined;
  if (!b) return J({ data: [{ id: 'm1' }] });
  if (b.tools) return J({ choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ function: { name: 'warden_probe', arguments: '{"value":"x"}' } }] } }] });
  return J({ choices: [{ message: { role: 'assistant', content: 'ok' } }] });
}) as typeof fetch;

test('W-6: a scan checks the registered endpoint once, at its own URL, and records the result in the run record', async (t) => {
  const e = await envWith([LOCAL]); t.after(() => rmSync(e.dir, { recursive: true, force: true }));
  const urls: string[] = [];
  const r = await runMain(e, goodChat(urls), 'run', '--task', 'triage', '--runner', 'opencode', '--context-limit', '8192');
  assert.equal(r.code, 0, JSON.stringify(r.data)); assert.equal(r.data.conformance.ok, true); assert.equal(r.data.conformance.endpoint, 'e1');
  assert.deepEqual(urls, ['GET http://127.0.0.1:9999/v1/models', 'POST http://127.0.0.1:9999/v1/chat/completions', 'POST http://127.0.0.1:9999/v1/chat/completions'], 'one pass of checks for the whole scan, at the registry URL');
  const rec = JSON.parse(readFileSync(r.data.reportFile, 'utf8')); assert.equal(rec.conformance.ok, true); assert.equal(rec.conformance.apiStyle, 'openai-chat-completions');
});

test('W-6: a non-conforming endpoint stops the run before any item work, with the check named; a down endpoint is an outage, not an item failure', async (t) => {
  const e = await envWith([LOCAL]); t.after(() => rmSync(e.dir, { recursive: true, force: true }));
  const bad = (async (_u: unknown, init?: RequestInit) => (init?.body ? J({ nope: true }) : J({ data: [{ id: 'm1' }] }))) as unknown as typeof fetch;
  const a = await runMain(e, bad, 'run', '--task', 'triage', '--item', '3', '--runner', 'opencode', '--context-limit', '8192');
  assert.equal(a.code, 4); assert.equal(a.data.outcome, 'blocked'); assert.equal(a.data.reason, 'endpoint-nonconforming'); assert.match(a.data.detail, /minimal-request/); assert.equal(a.data.conformance.ok, false);
  const down = (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch;
  const b = await runMain(e, down, 'run', '--task', 'review', '--runner', 'opencode', '--context-limit', '8192');
  assert.equal(b.code, 4); assert.equal(b.data.reason, 'endpoint-outage'); assert.equal(b.data.conformance.kind, 'outage');
});

const msgs = (async (_u: unknown, init?: RequestInit) => { const b = init?.body ? JSON.parse(String(init.body)) : undefined; return !b ? J({ data: [{ id: 'm1' }] }) : b.tools ? J({ type: 'message', role: 'assistant', content: [{ type: 'tool_use', name: 'warden_probe', input: { value: 'x' } }] }) : J({ type: 'message', role: 'assistant', content: [{ type: 'text', text: 'ok' }] }); }) as unknown as typeof fetch;
const prep = (w: WardenConfig, fetch: typeof globalThis.fetch, env: Record<string, string> = {}, flags: Record<string, string> = {}) =>
  prepareModel({ cwd: process.cwd(), env, now: Date.now, flags: { 'context-limit': '8192', 'output-limit': '1024', ...flags }, fetch } as unknown as Parameters<typeof prepareModel>[0], w, 'triage');

test('W-67: every API style that passes its own check is prepared to run; a loopback endpoint with no key is reached directly, and an unlisted --endpoint is still refused by name', async (t) => {
  const a = await prep(cfgWith([{ ...LOCAL, apiStyle: 'anthropic-messages' }]), msgs); if (a.ok) t.after(() => a.forwarder?.stop());
  assert.ok(a.ok, JSON.stringify(a)); assert.equal(a.apiStyle, 'anthropic-messages'); assert.ok(a.forwarder, 'W-9 (MC-6): Messages goes through the forwarder even on loopback with no key'); assert.equal(a.baseURL, a.forwarder.baseURL); assert.notEqual(a.baseURL, 'http://127.0.0.1:9999/v1');
  assert.deepEqual(a.endpoint, { id: 'e1', tier: 'local', host: '127.0.0.1:9999' }); assert.equal(a.conformance.ok, true);
  const c = await prep(cfgWith([LOCAL]), goodChat([])); assert.ok(c.ok); assert.equal(c.apiStyle, 'openai-chat-completions'); assert.equal(c.forwarder, undefined);
  const u = await prep(cfgWith([LOCAL]), goodChat([]), {}, { endpoint: 'nope' }); assert.ok(!u.ok); assert.equal(u.result.code, 4); assert.equal(u.result.data.reason, 'endpoint-unregistered');
});

test('W-67: a remote endpoint with its grant and key passes policy and its own style check, then runs behind a loopback forwarder: the session gets a loopback URL and never the key', async (t) => {
  const urls: string[] = [];
  const r = await prep(cfgWith([REMOTE]), goodChat(urls), { R1_KEY: 'sekrit' });
  assert.ok(r.ok, JSON.stringify(r)); t.after(() => r.forwarder?.stop());
  assert.deepEqual(urls, ['GET https://models.example.org/v1/models', 'POST https://models.example.org/v1/chat/completions', 'POST https://models.example.org/v1/chat/completions']);
  assert.ok(r.forwarder); assert.equal(r.baseURL, r.forwarder.baseURL); assert.match(r.baseURL, /^http:\/\/127\.0\.0\.1:\d+\/v1$/);
  assert.deepEqual(r.endpoint, { id: 'r1', tier: 'self-hosted-remote', host: 'models.example.org' });
  const { forwarder: _f, ...rest } = r; assert.ok(!JSON.stringify(rest).includes('sekrit'), 'the key is in nothing the session or the record is built from');
  const k = await prep(cfgWith([REMOTE]), goodChat(urls)); assert.ok(!k.ok); assert.equal(k.result.data.reason, 'key-missing'); assert.match(String(k.result.data.detail), /R1_KEY/);
  const keyedLocal = await prep(cfgWith([{ ...LOCAL, keyEnv: 'L_KEY' }]), goodChat([]), { L_KEY: 'lk' }); assert.ok(keyedLocal.ok); t.after(() => keyedLocal.forwarder?.stop());
  assert.ok(keyedLocal.forwarder, 'a keyed loopback endpoint also goes through the forwarder, so the key stays outside the sandbox'); assert.equal(keyedLocal.endpoint.host, '127.0.0.1:9999');
});

// ---- W-61 (#121, ADR 0022): the run records the identity the endpoint reports, once, and flags an endpoint that reports none
const withDigest = (digest?: string) => (async (u: string | URL | Request, init?: RequestInit) => {
  const b = init?.body ? JSON.parse(String(init.body)) : undefined;
  if (!b) return J({ data: [{ id: 'm1', ...(digest ? { digest } : {}) }] });
  if (b.tools) return J({ choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ function: { name: 'warden_probe', arguments: '{"value":"x"}' } }] } }] });
  return J({ choices: [{ message: { role: 'assistant', content: 'ok' } }] });
}) as typeof fetch;
const runText = async (e: Env, fetch: typeof globalThis.fetch, ...a: string[]) => { let out = ''; const code = await main([...a, '--repo-dir', e.repo, '--home', e.home, '--backend', `sim:${e.world}`], { cwd: e.dir, env: { ...e.envVars } as NodeJS.ProcessEnv, out: (s) => (out += s + '\n'), err: () => {}, now: () => e.clock.now, fetch }); return { code, out }; };
const SCAN = ['run', '--task', 'triage', '--runner', 'opencode', '--context-limit', '8192', '--drain'];
const pausesOf = async (e: Env) => (await e.json('model-pause', 'list')).data.paused as Array<{ model: string; trigger: string; reason: string }>;
test('W-61: a run with a reported identity submits it once: the model is paused as new, the result carries the identity, nothing is flagged; the same identity again pauses nothing more', async (t) => {
  const e = await envWith([{ ...LOCAL, identityField: 'digest' }]); t.after(() => rmSync(e.dir, { recursive: true, force: true }));
  const r = await runMain(e, withDigest('sha256:aaa'), ...SCAN); assert.equal(r.code, 0, JSON.stringify(r.data));
  assert.deepEqual(r.data.modelIdentity, { endpointId: 'e1', endpoint: '127.0.0.1:9999', model: 'm1', version: 'sha256:aaa', source: 'reported' });
  const p = await pausesOf(e); assert.deepEqual(p.map((x) => [x.model, x.trigger]), [['m1', 'new-identity']]); assert.match(p[0].reason, /sha256:aaa/);
  const t1 = await runText(e, withDigest('sha256:aaa'), ...SCAN); assert.doesNotMatch(t1.out, /model identity:/); assert.equal((await pausesOf(e)).length, 1);
  const again = await runMain(e, withDigest('sha256:bbb'), ...SCAN); assert.equal(again.data.modelIdentity.version, 'sha256:bbb'); assert.equal((await pausesOf(e))[0].trigger, 'new-identity', 'the existing pause keeps its first record');
});
test('W-61: an endpoint that reports no version or digest and has no pin is flagged to the maintainer in the result text and data; a pin is used and not flagged; a dry run records nothing', async (t) => {
  const e = await envWith([LOCAL]); t.after(() => rmSync(e.dir, { recursive: true, force: true }));
  const r = await runText(e, withDigest('sha256:aaa'), ...SCAN); assert.equal(r.code, 0, r.out);
  assert.match(r.out, /model identity: endpoint e1 reports no version or digest for m1 and none is pinned; a swap of the weights under this name cannot be detected \(set identityField or pinnedIdentity on the endpoint entry\)/);
  const j = await runMain(e, withDigest('sha256:aaa'), ...SCAN); assert.deepEqual(j.data.modelIdentity, { endpointId: 'e1', endpoint: '127.0.0.1:9999', model: 'm1', source: 'none' });
  assert.match((await pausesOf(e))[0].reason, /no version or digest reported/);
  const f = await envWith([{ ...LOCAL, pinnedIdentity: { m1: 'pin-1' } }]); t.after(() => rmSync(f.dir, { recursive: true, force: true }));
  const q = await runText(f, withDigest(), ...SCAN); assert.doesNotMatch(q.out, /model identity:/); assert.deepEqual((await runMain(f, withDigest(), ...SCAN)).data.modelIdentity, { endpointId: 'e1', endpoint: '127.0.0.1:9999', model: 'm1', version: 'pin-1', source: 'pinned' });
  const g = await envWith([LOCAL]); t.after(() => rmSync(g.dir, { recursive: true, force: true }));
  const d = await runMain(g, withDigest(), 'run', '--task', 'triage', '--item', '3', '--runner', 'opencode', '--context-limit', '8192', '--dry-run', '--drain'); assert.equal(d.data.modelIdentity, undefined); assert.deepEqual(await pausesOf(g), []);
});
