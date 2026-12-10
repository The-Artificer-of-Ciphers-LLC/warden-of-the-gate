import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MANDATORY } from '../src/config/defaults.ts';
import { loadWarden } from '../src/config/load.ts';
import type { WardenConfig } from '../src/config/load.ts';
import { validateEffective } from '../src/config/policy.ts';
import { endpointKey, resolveEndpoint } from '../src/config/endpoints.ts';

/** W-4 (#65), MODEL-CONNECTIONS rulings 2026-11-24..29: a `runtime.endpoints` registry (id, API style, exact base URL, tier, key env var, exact model ids,
 *  classification ceiling, standing grant for remote tiers) replaces `provider: local` and bare pool ids. "Approved endpoints only" replaces "local-only". */
const HEAD = 'schemaVersion: 1\nrepository: a/b\nmaintainers: [m]\n';
const load = (runtime: string) => {
  const d = mkdtempSync(join(tmpdir(), 'ep-')); mkdirSync(join(d, '.github')); writeFileSync(join(d, '.github/warden.yml'), `${HEAD}${runtime ? `runtime:\n${runtime}` : ''}`);
  return loadWarden(d);
};
const ok = (runtime: string): WardenConfig => { const r = load(runtime); assert.ok(r.ok, r.errors.join('; ')); return r.value!; };
const codes = (w: WardenConfig) => validateEffective(w, null).filter((f) => f.level === 'error').map((f) => f.code);
const ep = (extra: string) => `  endpoints:\n    - id: e1\n      apiStyle: openai-chat-completions\n      baseUrl: https://models.example.org/v1\n      tier: self-hosted-remote\n${extra}`;
const GRANT = `      keyEnv: E1_KEY\n      models: [m1]\n      classification: internal\n      grant: {model: m1, classification: internal, monthlyCap: 100, perTaskCap: 5}\n`;

test('no endpoints written: the mlx-serve default (127.0.0.1:11234) is registered with no extra config, and the old modelPool still reads', () => {
  const w = ok('');
  assert.equal(w.runtime.endpoints.length, 1);
  const e = w.runtime.endpoints[0];
  assert.deepEqual([e.id, e.apiStyle, e.baseUrl, e.tier], ['mlx-serve', 'openai-chat-completions', 'http://127.0.0.1:11234/v1', 'local']);
  assert.deepEqual(e.models, w.runtime.modelPool);
  assert.equal(w.runtime.defaultEndpoint, 'mlx-serve');
  assert.deepEqual(codes(w), []);
});

test('back-compat read: a legacy `provider: local` file with a custom modelPool loads, registers its pool on the default endpoint, and draws a deprecation warning', () => {
  const w = ok('  provider: local\n  modelPool: [pipenetwork/Inkling]\n');
  assert.deepEqual(w.runtime.endpoints[0].models, ['pipenetwork/Inkling']);
  assert.ok(validateEffective(w, null).some((f) => f.level === 'warning' && f.code === 'runtime.provider-deprecated'));
  assert.deepEqual(codes(w), []);
  assert.equal(load('  provider: remote\n').ok, false);
});

test('the local-only rule and its mandatory entry are gone', () => {
  assert.ok(!(MANDATORY as readonly string[]).includes('runtime.provider=local'));
  assert.ok(MANDATORY.includes('runtime.remoteFallback=false'));
  const w = ok(`${ep(GRANT)}  defaultEndpoint: e1\n  modelPool: [m1]\n`);
  assert.deepEqual(codes(w), []);
  assert.ok(!validateEffective(w, null).some((f) => /local-only/.test(f.message)));
});

test('a registered remote entry with a standing grant loads', () => {
  const w = ok(`${ep(GRANT)}  defaultEndpoint: e1\n  modelPool: [m1]\n`);
  assert.equal(w.runtime.endpoints.length, 1);
  assert.equal(w.runtime.endpoints[0].tier, 'self-hosted-remote');
  assert.equal(w.runtime.endpoints[0].keyEnv, 'E1_KEY');
});

test('validation rejects a non-https base URL unless it is loopback', () => {
  for (const u of ['http://models.example.org/v1', 'ftp://127.0.0.1/v1']) assert.equal(load(`${ep(GRANT).replace('https://models.example.org/v1', u)}  defaultEndpoint: e1\n  modelPool: [m1]\n`).ok, false, u);
  for (const u of ['http://127.0.0.1:11234/v1', 'http://localhost:1234/v1', 'http://[::1]:8080/v1']) {
    const r = load(`  endpoints:\n    - {id: l, apiStyle: openai-chat-completions, baseUrl: "${u}", tier: local, models: [m1]}\n  defaultEndpoint: l\n  modelPool: [m1]\n`); assert.ok(r.ok, `${u}: ${r.errors.join(';')}`);
  }
});

test('validation rejects credentials in a URL, a missing tier, and any option that could turn TLS verification off', () => {
  const base = (s: string) => `  endpoints:\n    - id: e1\n      apiStyle: openai-chat-completions\n${s}      models: [m1]\n  defaultEndpoint: e1\n  modelPool: [m1]\n`;
  assert.equal(load(base('      baseUrl: https://u:p@models.example.org/v1\n      tier: local\n')).ok, false, 'userinfo');
  assert.equal(load(base('      baseUrl: https://tok@models.example.org/v1\n      tier: local\n')).ok, false, 'userinfo token');
  assert.equal(load(base('      baseUrl: http://127.0.0.1:1/v1\n')).ok, false, 'no tier');
  assert.equal(load(base('      baseUrl: http://127.0.0.1:1/v1\n      tier: local\n      tlsVerify: false\n')).ok, false, 'tls option');
  assert.equal(load(base('      baseUrl: http://127.0.0.1:1/v1\n      tier: local\n      insecure: true\n')).ok, false, 'tls option');
  assert.equal(load(base('      baseUrl: http://127.0.0.1:1/v1\n      tier: nonsense\n')).ok, false, 'unknown tier');
  assert.equal(load(base('      baseUrl: http://127.0.0.1:1/v1\n      tier: local\n      keyEnv: "sk-live-abc"\n')).ok, false, 'a key value is not an env var name');
});

test('ids are unique, the default endpoint must be registered, and every pool model must be listed on it', () => {
  const two = `  endpoints:\n    - {id: a, apiStyle: openai-chat-completions, baseUrl: "http://127.0.0.1:1/v1", tier: local, models: [m1]}\n    - {id: a, apiStyle: openai-chat-completions, baseUrl: "http://127.0.0.1:2/v1", tier: local, models: [m1]}\n`;
  assert.equal(load(`${two}  defaultEndpoint: a\n  modelPool: [m1]\n`).ok, false, 'duplicate id');
  assert.equal(load(`${two.split('\n').slice(0, 2).join('\n')}\n  defaultEndpoint: nope\n  modelPool: [m1]\n`).ok, false, 'unlisted default');
  assert.equal(load(`${two.split('\n').slice(0, 2).join('\n')}\n  defaultEndpoint: a\n  modelPool: [other]\n`).ok, false, 'pool model not on the endpoint');
});

test('tier policy: remote and frontier tiers need a standing grant that names this endpoint model and classification; local needs none', () => {
  const noGrant = ok(`${ep('      keyEnv: E1_KEY\n      models: [m1]\n')}  defaultEndpoint: e1\n  modelPool: [m1]\n`);
  assert.ok(codes(noGrant).includes('endpoint.grant-missing'));
  const wrongModel = ok(`${ep(GRANT.replace('grant: {model: m1', 'grant: {model: other'))}  defaultEndpoint: e1\n  modelPool: [m1]\n`);
  assert.ok(codes(wrongModel).includes('endpoint.grant-model'));
  const wrongClass = ok(`${ep(GRANT.replace('grant: {model: m1, classification: internal', 'grant: {model: m1, classification: public'))}  defaultEndpoint: e1\n  modelPool: [m1]\n`);
  assert.ok(codes(wrongClass).includes('endpoint.grant-classification'));
  const frontier = ok(`${ep(GRANT).replace('self-hosted-remote', 'frontier')}  defaultEndpoint: e1\n  modelPool: [m1]\n`);
  assert.deepEqual(codes(frontier), []);
  assert.deepEqual(codes(ok('')), []);
});

test('a run that names an unlisted endpoint fails before any model call', () => {
  const w = ok('');
  assert.equal(resolveEndpoint(w, 'mlx-serve').baseUrl, 'http://127.0.0.1:11234/v1');
  assert.equal(resolveEndpoint(w).id, 'mlx-serve');
  assert.throws(() => resolveEndpoint(w, 'evil'), /not in runtime\.endpoints/);
});

test('the key is read only from the env var the entry names, and a missing key error names the variable, never a value', () => {
  const w = ok(`${ep(GRANT)}  defaultEndpoint: e1\n  modelPool: [m1]\n`);
  const e = resolveEndpoint(w, 'e1');
  assert.equal(endpointKey(e, { E1_KEY: 'sekrit', OTHER: 'x' }), 'sekrit');
  assert.throws(() => endpointKey(e, { OTHER: 'x' }), (err: Error) => /E1_KEY/.test(err.message) && !/sekrit/.test(err.message));
  assert.equal(endpointKey(resolveEndpoint(ok(''), 'mlx-serve'), {}), undefined, 'no keyEnv: no key');
});

test('W-61 (#121): an endpoint entry may name the key that holds the version or digest and pin its own identity; a non-string or empty field and a non-string pin are refused', () => {
  const tail = '  defaultEndpoint: e1\n  modelPool: [m1]\n';
  const w = ok(`${ep(GRANT + '      identityField: digest\n      pinnedIdentity: {m1: sha256-abc}\n')}${tail}`);
  assert.equal(w.runtime.endpoints[0].identityField, 'digest'); assert.deepEqual(w.runtime.endpoints[0].pinnedIdentity, { m1: 'sha256-abc' });
  ok(`${ep(GRANT)}${tail}`);
  for (const bad of ['identityField: 5', 'identityField: ""', 'pinnedIdentity: {m1: 5}', 'pinnedIdentity: {m1: ""}', 'pinnedIdentity: [m1]']) assert.equal(load(`${ep(GRANT + `      ${bad}\n`)}${tail}`).ok, false, bad);
});
