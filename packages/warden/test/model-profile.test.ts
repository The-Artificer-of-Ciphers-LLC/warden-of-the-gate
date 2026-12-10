import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_WARDEN } from '../src/config/defaults.ts';
import { loadWarden } from '../src/config/load.ts';
import type { WardenConfig } from '../src/config/load.ts';
import { validateEffective } from '../src/config/policy.ts';
import { effectiveProfile, profileDigest, profileIdentityDigest } from '../src/config/profile.ts';
import { cleanProvenance, provenanceOf } from '../src/runner/provenance.ts';

/** ADR 0033 d1-d3 (Proposed): one profile per modelPool id; unset keys send nothing; a profile change is a new configuration; provenance records the effective profile. */
const HEAD = 'schemaVersion: 1\nrepository: a/b\nmaintainers: [m]\n';
const load = (runtime: string) => {
  const d = mkdtempSync(join(tmpdir(), 'wp-')); mkdirSync(join(d, '.github')); writeFileSync(join(d, '.github/warden.yml'), `${HEAD}runtime:\n${runtime}`);
  return loadWarden(d);
};
const ok = (runtime: string): WardenConfig => { const r = load(runtime); assert.ok(r.ok, r.errors.join('; ')); return r.value!; };
const Q = `  modelPool: [q]
  profiles:
    q:
      reasoning: {effort: high, sentVia: chat-template-kwarg, kwarg: effort_level}
      structuredOutput: {mode: json-schema, target: response_format, tasks: [retro]}
      window: {context: 65536, output: 8192}
      notes: "template default is high"
  sampling: {q: {temperature: 0.6, topP: 0.95}}
`;

test('defaults are inert: no profiles by default, and no profile means no override', () => {
  assert.deepEqual(DEFAULT_WARDEN.runtime.profiles, {});
  const w = ok('  modelPool: [q]\n');
  assert.deepEqual(w.runtime.profiles, {});
  assert.equal(effectiveProfile(w, 'q'), null);
  assert.equal(effectiveProfile(w, 'not-in-pool'), null);
  assert.deepEqual(provenanceOf({ resolvedModel: 'q' }, 'fake', effectiveProfile(w, 'q')), { tier: 'unknown', endpoint: 'unknown', model: 'q', harness: 'fake' }, 'no profile: provenance keeps its four fields');
});

test('a profile loads for a pool id and unset keys stay unset (nothing is sent for them)', () => {
  const w = ok(Q);
  assert.deepEqual(w.runtime.profiles.q.reasoning, { effort: 'high', sentVia: 'chat-template-kwarg', kwarg: 'effort_level' });
  const only = ok('  modelPool: [q]\n  profiles:\n    q:\n      notes: x\n');
  assert.deepEqual(effectiveProfile(only, 'q'), null, 'notes alone configure nothing, so there is nothing to send or record');
  const eff = effectiveProfile(ok('  modelPool: [q]\n  profiles:\n    q:\n      window: {context: 4096}\n'), 'q')!;
  assert.deepEqual(eff, { window: { context: 4096 } });
  assert.equal('reasoning' in eff, false); assert.equal('sampling' in eff, false);
});

test('unmeasured limits get no defaults: null window values mean unbounded, not a number', () => {
  const eff = effectiveProfile(ok('  modelPool: [q]\n  profiles:\n    q:\n      window: {context: null, output: null}\n      reasoning: {effort: default, sentVia: none}\n'), 'q')!;
  assert.equal(eff.window, undefined, 'null limits are dropped from the effective profile');
  assert.deepEqual(eff.reasoning, { effort: 'default', sentVia: 'none' });
});

test('structured output distinguishes tool-less from tool-carrying requests; unset withTools sends nothing extra and is recorded as written', () => {
  const eff = effectiveProfile(ok('  modelPool: [q]\n  profiles:\n    q: {structuredOutput: {mode: json-schema, target: response_format, withTools: prompt-only, tasks: [retro]}}\n'), 'q')!;
  assert.deepEqual(eff.structuredOutput, { mode: 'json-schema', target: 'response_format', withTools: 'prompt-only', tasks: ['retro'] });
  const unset = effectiveProfile(ok('  modelPool: [q]\n  profiles:\n    q: {structuredOutput: {mode: json-schema, target: response_format}}\n'), 'q')!;
  assert.equal('withTools' in unset.structuredOutput!, false);
  assert.notEqual(profileIdentityDigest(eff), profileIdentityDigest(unset), 'withTools is part of the qualification identity');
});

test('sampling stays in runtime.sampling and is read through the profile accessor, not duplicated', () => {
  const eff = effectiveProfile(ok(Q), 'q')!;
  assert.deepEqual(eff.sampling, { temperature: 0.6, topP: 0.95 });
  const samplingOnly = effectiveProfile(ok('  modelPool: [q]\n  sampling: {q: {temperature: 1}}\n'), 'q')!;
  assert.deepEqual(samplingOnly, { sampling: { temperature: 1 } });
  assert.equal(load(Q.replace('      notes:', '      sampling: {temperature: 1}\n      notes:')).ok, false, 'sampling is not accepted inside a profile (one home)');
});

test('schema validation: id not in the pool, unknown keys, bad words and bad numbers are refused at load', () => {
  const bad: Record<string, string> = {
    'id not in pool': '  modelPool: [q]\n  profiles:\n    other: {notes: x}\n',
    'unknown profile key': '  modelPool: [q]\n  profiles:\n    q: {temperature: 1}\n',
    'bad sentVia': '  modelPool: [q]\n  profiles:\n    q: {reasoning: {effort: high, sentVia: header}}\n',
    'empty effort': '  modelPool: [q]\n  profiles:\n    q: {reasoning: {effort: "", sentVia: none}}\n',
    'unknown effort word (a server would accept it silently)': '  modelPool: [q]\n  profiles:\n    q: {reasoning: {effort: extreme, sentVia: reasoning_effort}}\n',
    'none is a rendering of off, not an effort word': '  modelPool: [q]\n  profiles:\n    q: {reasoning: {effort: none, sentVia: reasoning_effort}}\n',
    'bad withTools': '  modelPool: [q]\n  profiles:\n    q: {structuredOutput: {mode: prompt-only, withTools: grammar}}\n',
    'numeric effort': '  modelPool: [q]\n  profiles:\n    q: {reasoning: {effort: 3, sentVia: none}}\n',
    'bad structured mode': '  modelPool: [q]\n  profiles:\n    q: {structuredOutput: {mode: grammar}}\n',
    'json-schema without target': '  modelPool: [q]\n  profiles:\n    q: {structuredOutput: {mode: json-schema}}\n',
    'zero context': '  modelPool: [q]\n  profiles:\n    q: {window: {context: 0}}\n',
    'fractional output': '  modelPool: [q]\n  profiles:\n    q: {window: {output: 1.5}}\n',
    'unknown window key': '  modelPool: [q]\n  profiles:\n    q: {window: {contextTokens: 5}}\n',
  };
  for (const [name, y] of Object.entries(bad)) assert.equal(load(y).ok, false, name);
  const stray = load(bad['id not in pool']); assert.match(stray.errors.join('\n'), /\/runtime\/profiles has an entry for other, which is not in runtime\.modelPool/);
});

test('policy: an effort word that is never sent is an error; the word itself is not hard-coded to any model', () => {
  const codes = (cfg: WardenConfig) => validateEffective(cfg, null).filter((f) => f.code.startsWith('profile.')).map((f) => `${f.level}:${f.code}`);
  assert.deepEqual(codes(ok(Q)), []);
  for (const [e, v] of [['off', 'reasoning_effort'], ['off', 'chat-template-kwarg'], ['off', 'enable_thinking'], ['low', 'reasoning_effort'], ['xhigh', 'chat-template-kwarg']]) assert.deepEqual(codes(ok(`  modelPool: [q]\n  profiles:\n    q: {reasoning: {effort: ${e}, sentVia: ${v}${v === 'chat-template-kwarg' ? ', kwarg: effort_level' : ''}}}\n`)), [], `${e} via ${v}`);
  assert.deepEqual(codes(ok('  modelPool: [q]\n  profiles:\n    q: {reasoning: {effort: high, sentVia: enable_thinking}}\n')), ['error:profile.effort-channel'], 'enable_thinking only switches thinking off');
  assert.deepEqual(codes(ok('  modelPool: [q]\n  profiles:\n    q: {structuredOutput: {mode: json-schema, target: response_format, withTools: json-schema}}\n')), ['warning:profile.schema-with-tools']);
  assert.deepEqual(codes(ok('  modelPool: [q]\n  profiles:\n    q: {reasoning: {effort: high}}\n')), ['error:profile.effort-unsent']);
  assert.deepEqual(codes(ok('  modelPool: [q]\n  profiles:\n    q: {reasoning: {effort: high, sentVia: none}}\n')), ['error:profile.effort-unsent']);
  assert.deepEqual(codes(ok('  modelPool: [q]\n  profiles:\n    q: {reasoning: {effort: default, sentVia: none}}\n')), []);
});

test('the profile digest is stable under key reordering and changes when the profile is edited', () => {
  const a = effectiveProfile(ok(Q), 'q')!;
  const reordered = ok(`  profiles:
    q:
      notes: "template default is high"
      window: {output: 8192, context: 65536}
      structuredOutput: {tasks: [retro], target: response_format, mode: json-schema}
      reasoning: {sentVia: chat-template-kwarg, effort: high, kwarg: effort_level}
  sampling: {q: {topP: 0.95, temperature: 0.6}}
  modelPool: [q]
`);
  const b = effectiveProfile(reordered, 'q')!;
  assert.equal(profileDigest(a), profileDigest(b)); assert.equal(profileIdentityDigest(a), profileIdentityDigest(b));
  assert.match(profileDigest(a), /^[0-9a-f]{64}$/);
  const edit = (from: string, to: string) => effectiveProfile(ok(Q.replace(from, to)), 'q')!;
  for (const [from, to] of [['effort: high', 'effort: low'], ['sentVia: chat-template-kwarg', 'sentVia: reasoning_effort'], ['mode: json-schema, target: response_format', 'mode: prompt-only'], ['temperature: 0.6', 'temperature: 0.7'], ['context: 65536', 'context: 32768']])
    assert.notEqual(profileDigest(edit(from, to)), profileDigest(a), `${from} -> ${to}`);
});

test('ADR 0033 d2: effort, structured output and sampling are the qualification identity; window and notes are not', () => {
  const base = effectiveProfile(ok(Q), 'q')!;
  const same = (from: string, to: string) => profileIdentityDigest(effectiveProfile(ok(Q.replace(from, to)), 'q')!) === profileIdentityDigest(base);
  assert.equal(same('context: 65536', 'context: 1024'), true, 'window is not identity');
  assert.equal(same('template default is high', 'something else'), true, 'notes are not identity');
  assert.equal(same('effort: high', 'effort: low'), false);
  assert.equal(same('temperature: 0.6', 'temperature: 0.5'), false);
  assert.equal(same('mode: json-schema, target: response_format, tasks: [retro]', 'mode: prompt-only'), false);
});

test('a flag override of the window is recorded as an override, and it changes the digest but not the identity', () => {
  const w = ok(Q); const plain = effectiveProfile(w, 'q')!;
  assert.equal(plain.window?.override, undefined);
  const over = effectiveProfile(w, 'q', { contextLimit: 32768 })!;
  assert.deepEqual(over.window, { context: 32768, output: 8192, override: ['context'] });
  assert.notEqual(profileDigest(over), profileDigest(plain)); assert.equal(profileIdentityDigest(over), profileIdentityDigest(plain));
  const both = effectiveProfile(w, 'q', { contextLimit: 1, outputLimit: 2 })!; assert.deepEqual(both.window?.override, ['context', 'output']);
  const same = effectiveProfile(w, 'q', { contextLimit: 65536 })!; assert.equal(same.window?.override, undefined, 'a flag equal to the profile is not an override');
  const noProfileWindow = effectiveProfile(ok('  modelPool: [q]\n  sampling: {q: {temperature: 1}}\n'), 'q', { outputLimit: 512 })!;
  assert.deepEqual(noProfileWindow.window, { output: 512, override: ['output'] }, 'a flag with no profile window is still recorded');
  assert.equal(effectiveProfile(ok('  modelPool: [q]\n'), 'q', { contextLimit: 100 })!.window?.context, 100, 'a flag alone makes a recorded profile');
  assert.equal(effectiveProfile(w, 'q', { contextLimit: Number.NaN })!.window?.context, 65536, 'a non-number flag never reaches the record');
});

test('provenance round-trips with a profile, and one without profile fields still parses', () => {
  const prof = effectiveProfile(ok(Q), 'q');
  const pf = { resolvedModel: 'q', harnessVersion: '2.2.7', tier: 'local-unverified' as const, endpoint: '127.0.0.1:11234' };
  const withP = provenanceOf(pf, 'opencode', prof);
  assert.equal(withP.profile?.digest, profileDigest(prof!)); assert.equal(withP.profile?.identity, profileIdentityDigest(prof!));
  assert.deepEqual(withP.profile?.reasoning, { effort: 'high', sentVia: 'chat-template-kwarg', kwarg: 'effort_level' });
  assert.deepEqual(cleanProvenance(JSON.parse(JSON.stringify(withP))), withP, 'survives the intent payload round trip');
  const old = { tier: 'local-unverified', endpoint: '127.0.0.1:11234', model: 'q', harness: 'opencode 2.2.7' };
  assert.deepEqual(cleanProvenance(old), old, 'a record written before profiles parses and gains no profile key');
  assert.equal('profile' in cleanProvenance(old)!, false);
  assert.deepEqual(provenanceOf(pf, 'opencode'), old);
  assert.deepEqual(provenanceOf(pf, 'opencode', null), old);
});

test('a malformed profile in a payload is dropped without losing the provenance', () => {
  const good = provenanceOf({ resolvedModel: 'q' }, 'fake', effectiveProfile(ok(Q), 'q'));
  const core = { tier: good.tier, endpoint: good.endpoint, model: good.model, harness: good.harness };
  for (const bad of [{ ...good, profile: { digest: 'xyz', identity: good.profile!.identity } }, { ...good, profile: 'x' }, { ...good, profile: { ...good.profile, reasoning: { effort: 'extreme', sentVia: 'none' } } }, { ...good, profile: { ...good.profile, reasoning: { effort: 'off', sentVia: 'header' } } }, { ...good, profile: { ...good.profile, structuredOutput: { mode: 'json-schema', withTools: 'x' } } }, { ...good, profile: { ...good.profile, window: { context: -1 } } }, { ...good, profile: { ...good.profile, sampling: { temperature: 'hot' } } }])
    assert.deepEqual(cleanProvenance(bad), core, JSON.stringify(bad).slice(0, 80));
});

test('ADR 0033 d7: effort off on a model whose profile says thinking cannot be turned off is refused at load, with the reason; per-task words are checked the same way', () => {
  const p = (reasoning: string) => load(`  modelPool: [q]\n  profiles:\n    q: {reasoning: ${reasoning}}\n`);
  const off = p('{effort: off, sentVia: reasoning_effort, canTurnOff: false}');
  assert.equal(off.ok, false); assert.match(off.errors.join('; '), /\/runtime\/profiles\/q\/reasoning\/effort is off, but canTurnOff is false: the profile says this model cannot turn thinking off/);
  const task = p('{effort: high, sentVia: reasoning_effort, canTurnOff: false, perTask: {triage: off}}');
  assert.equal(task.ok, false); assert.match(task.errors.join('; '), /\/runtime\/profiles\/q\/reasoning\/perTask\/triage is off, but canTurnOff is false/);
  assert.equal(p('{effort: off, sentVia: reasoning_effort}').ok, true, 'nothing declared about the model: off loads, as before');
  assert.equal(p('{effort: off, sentVia: reasoning_effort, canTurnOff: true}').ok, true);
  assert.equal(p('{effort: high, sentVia: reasoning_effort, canTurnOff: false}').ok, true);
  assert.equal(p('{effort: high, sentVia: reasoning_effort, perTask: {triage: extreme}}').ok, false, 'a per-task word is from the same closed set');
  assert.equal(effectiveProfile(ok('  modelPool: [q]\n  profiles:\n    q: {reasoning: {effort: high, sentVia: reasoning_effort, canTurnOff: false}}\n'), 'q')!.reasoning && 'canTurnOff' in effectiveProfile(ok('  modelPool: [q]\n  profiles:\n    q: {reasoning: {effort: high, sentVia: reasoning_effort, canTurnOff: false}}\n'), 'q')!.reasoning!, false, 'a fact about the model, not part of the request: it is in no digest');
  const codes = (cfg: WardenConfig) => validateEffective(cfg, null).filter((f) => f.code.startsWith('profile.')).map((f) => `${f.level}:${f.code}`);
  assert.deepEqual(codes(ok('  modelPool: [q]\n  profiles:\n    q: {reasoning: {sentVia: enable_thinking, perTask: {review: high}}}\n')), ['error:profile.effort-channel'], 'a per-task word its channel cannot carry is a policy error, like the profile\'s own');
  assert.deepEqual(codes(ok('  modelPool: [q]\n  profiles:\n    q: {reasoning: {perTask: {review: high}}}\n')), ['error:profile.effort-unsent']);
});

test('W-67: provenance carries the endpoint id and API style when the run came through the registry, survives the round trip, and drops a half or malformed pair', () => {
  const pf = { resolvedModel: 'q', tier: 'self-hosted-remote', endpoint: 'models.example.org', endpointId: 'r1', apiStyle: 'openai-responses' };
  const p = provenanceOf(pf, 'opencode'); assert.equal(p.endpointId, 'r1'); assert.equal(p.apiStyle, 'openai-responses'); assert.equal(p.tier, 'self-hosted-remote'); assert.equal(p.endpoint, 'models.example.org');
  assert.deepEqual(cleanProvenance(JSON.parse(JSON.stringify(p))), p);
  const { endpointId: _i, apiStyle: _s, ...core } = p;
  assert.deepEqual(provenanceOf({ ...pf, apiStyle: 'made-up' }, 'opencode'), core); assert.deepEqual(provenanceOf({ ...pf, endpointId: undefined }, 'opencode'), core);
  for (const bad of [{ ...p, apiStyle: 'made-up' }, { ...core, endpointId: 'r1' }, { ...core, apiStyle: 'openai-responses' }, { ...p, endpointId: 'a b\nc' }, { ...p, endpointId: 7 }]) assert.deepEqual(cleanProvenance(bad), core, JSON.stringify(bad));
});
