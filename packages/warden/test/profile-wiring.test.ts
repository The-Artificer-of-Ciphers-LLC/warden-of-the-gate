import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadWarden } from '../src/config/load.ts';
import type { WardenConfig } from '../src/config/load.ts';
import { validateEffective } from '../src/config/policy.ts';
import { configurationKey, configurationKeyText, effectiveProfile, effortFor, unknownEfforts } from '../src/config/profile.ts';
import { cleanProvenance, provenanceOf } from '../src/runner/provenance.ts';
import { OpenCodeRunner, reasoningBody } from '../src/runner/opencode.ts';
import { pilotGateLines, pilotGateOf } from '../src/metrics/pilot.ts';
import type { StoredReport } from '../src/metrics/pilot.ts';
import { replay } from '../src/commands/replay.ts';
import { InstanceStorage } from '../src/storage/instance.ts';

/** WP-3 (MVP restart plan, wave 2). Tests ADR 0033 d1 (profile is the one home for effort, structured output, window, sampling), d3 (provenance records the effective profile)
 *  and ADR 0022 amendment (a qualification is one configuration: model, harness major, effort, sampling, structured-output method). */
const HEAD = 'schemaVersion: 1\nrepository: a/b\nmaintainers: [m]\n';
const load = (runtime: string) => { const d = mkdtempSync(join(tmpdir(), 'wp3-')); mkdirSync(join(d, '.github')); writeFileSync(join(d, '.github/warden.yml'), `${HEAD}runtime:\n${runtime}`); return { d, r: loadWarden(d) }; };
const ok = (runtime: string): WardenConfig => { const { r } = load(runtime); assert.ok(r.ok, r.errors.join('; ')); return r.value!; };
const prof = (p: string, extra = '') => ok(`  modelPool: [q]\n  profiles:\n    q: ${p}\n${extra}`);
const body = (o: ConstructorParameters<typeof OpenCodeRunner>[0], req?: { task: string; tools: { allow: string[] } }) =>
  (new OpenCodeRunner(o) as unknown as { config(r?: unknown): any }).config(req && { ...req, resultSchema: { type: 'object' } }).providers['mlx-serve'].models[o.modelId];
const base = { modelId: 'q', contextLimit: 65536 };
const tools = (allow: string[]) => ({ task: 'retro', tools: { allow, deny: [] } });

test('effort is sent to the server through the channel the profile names; "off" is rendered per channel; "default" and "none" send nothing', () => {
  const sent = (reasoning: object) => reasoningBody(reasoning as any);
  assert.deepEqual(sent({ effort: 'high', sentVia: 'reasoning_effort' }), { reasoning_effort: 'high' });
  assert.deepEqual(sent({ effort: 'off', sentVia: 'reasoning_effort' }), { reasoning_effort: 'none' }, 'the HTTP field takes none, not off (research note, verified 2026-12-04)');
  assert.deepEqual(sent({ effort: 'low', sentVia: 'chat-template-kwarg', kwarg: 'effort_level' }), { chat_template_kwargs: { effort_level: 'low' } }, 'the kwarg name is a profile field, not a model-specific word in code');
  assert.deepEqual(sent({ effort: 'off', sentVia: 'chat-template-kwarg', kwarg: 'effort_level' }), { chat_template_kwargs: { effort_level: 'off' } });
  assert.deepEqual(sent({ effort: 'off', sentVia: 'enable_thinking' }), { enable_thinking: false });
  assert.equal(sent({ effort: 'default', sentVia: 'reasoning_effort' }), undefined);
  assert.equal(sent({ effort: 'high', sentVia: 'none' }), undefined);
  assert.equal(sent({ effort: 'high', sentVia: 'chat-template-kwarg' }), undefined, 'a kwarg channel with no kwarg name sends nothing (policy refuses the config)');
  assert.equal(sent(undefined as any), undefined);
  const w = prof('{reasoning: {effort: high, sentVia: reasoning_effort}, window: {context: 65536}}');
  assert.equal(body({ modelId: 'q', profile: effectiveProfile(w, 'q')! }, tools([])).body.reasoning_effort, 'high', 'the runner puts it in the model entry body');
  assert.deepEqual(body({ ...base }, tools([])).body, { max_completion_tokens: null }, 'no profile: request body unchanged');
});

test('window comes from the profile; an explicit flag value wins and the override is recorded; no window anywhere stays refused', () => {
  const w = prof('{window: {context: 65536, output: 8192}}');
  const fromProfile = body({ modelId: 'q', profile: effectiveProfile(w, 'q')! });
  assert.deepEqual(fromProfile.limit, { context: 65536, output: 8192 });
  const flagged = effectiveProfile(w, 'q', { contextLimit: 32768 })!;
  assert.deepEqual(flagged.window, { context: 32768, output: 8192, override: ['context'] });
  assert.deepEqual(body({ modelId: 'q', profile: flagged }).limit, { context: 32768, output: 8192 });
  assert.deepEqual(body({ modelId: 'q', contextLimit: 4096, profile: effectiveProfile(w, 'q')! }).limit.context, 4096, 'an explicit option beats the profile');
});

test('structured-output mode is taken from the profile: only for listed tasks, never with tools unless the profile says so', () => {
  const so = (s: string) => ({ modelId: 'q', profile: effectiveProfile(prof(`{structuredOutput: ${s}, window: {context: 65536}}`), 'q')! });
  const rf = (o: ReturnType<typeof so>, req: ReturnType<typeof tools>) => body(o, req).body.response_format?.json_schema?.name;
  const o1 = so('{mode: json-schema, target: response_format, tasks: [retro]}');
  assert.equal(rf(o1, tools([])), 'warden_retro');
  assert.equal(rf(o1, { ...tools([]), task: 'review' }), undefined, 'a task not listed is prompt-only');
  assert.equal(rf(o1, tools(['read'])), undefined, 'a request that carries tools is not constrained by default (ADR 0033 d1/d4)');
  const o2 = so('{mode: json-schema, target: response_format, withTools: json-schema}');
  assert.equal(rf(o2, tools(['read'])), 'warden_retro', 'withTools json-schema is the profile asking for it');
  assert.equal(rf(o2, { ...tools([]), task: 'review' }), 'warden_review', 'no task list means every task');
  assert.equal(rf(so('{mode: prompt-only}'), tools([])), undefined);
});

test('a structured-output target the runner cannot send (sdk-format) fails preflight instead of being ignored', async () => {
  const p = effectiveProfile(prof('{structuredOutput: {mode: json-schema, target: sdk-format}, window: {context: 65536}}'), 'q')!;
  const rep = await new OpenCodeRunner({ modelId: 'q', profile: p, bin: '/nonexistent/opencode' }).preflight();
  assert.equal(rep.ok, false); assert.ok(rep.failures!.some((f) => /sdk-format/.test(f) && /not implemented/.test(f)), rep.failures!.join('; '));
  assert.deepEqual(rep.profile, p, 'the preflight report carries the effective profile for provenance');
});

test('policy: a chat-template-kwarg effort with no kwarg name is an error; a kwarg name on another channel is an error', () => {
  const codes = (cfg: WardenConfig) => validateEffective(cfg, null).filter((f) => f.code.startsWith('profile.')).map((f) => `${f.level}:${f.code}`);
  assert.deepEqual(codes(prof('{reasoning: {effort: high, sentVia: chat-template-kwarg}}')), ['error:profile.kwarg-unnamed']);
  assert.deepEqual(codes(prof('{reasoning: {effort: high, sentVia: chat-template-kwarg, kwarg: effort_level}}')), []);
  assert.deepEqual(codes(prof('{reasoning: {effort: high, sentVia: reasoning_effort, kwarg: effort_level}}')), ['error:profile.kwarg-channel']);
  assert.equal(load('  modelPool: [q]\n  profiles:\n    q: {reasoning: {effort: high, sentVia: chat-template-kwarg, kwarg: ""}}\n').r.ok, false, 'empty kwarg name refused at load');
});

test('the configuration key: one function; model, harness major, effort, sampling and structured-output method are in it; window, notes and harness minor are not', () => {
  const P = (p: string, s = '  sampling: {q: {temperature: 0.6}}\n') => effectiveProfile(prof(p, s), 'q');
  const R = '{reasoning: {effort: high, sentVia: reasoning_effort}, structuredOutput: {mode: json-schema, target: response_format}, window: {context: 65536}, notes: n}';
  const key = (profile = P(R), harnessVersion = '2.2.7', model = 'q') => configurationKey({ model, harnessName: 'opencode', harnessVersion, profile });
  const k = key();
  assert.match(k.digest, /^[0-9a-f]{64}$/); assert.equal(k.harness.major, 2);
  assert.equal(configurationKeyText(k), 'q | opencode 2.x | effort high via reasoning_effort | sampling temperature=0.6 | structured-output json-schema (response_format)');
  assert.equal(key(P(R), '2.9.1').digest, k.digest, 'a harness minor or patch keeps the configuration (ADR 0022 amendment)');
  assert.notEqual(key(P(R), '3.0.0').digest, k.digest, 'a harness major is a new configuration');
  assert.equal(key(P(R.replace('65536', '1024').replace('notes: n', 'notes: other'))).digest, k.digest, 'window and notes are not identity (ADR 0033 d2)');
  for (const [from, to] of [['effort: high', 'effort: low'], ['mode: json-schema, target: response_format', 'mode: prompt-only']]) assert.notEqual(key(P(R.replace(from, to))).digest, k.digest, `${from} -> ${to}`);
  assert.notEqual(key(P(R, '  sampling: {q: {temperature: 0.7}}\n')).digest, k.digest, 'sampling');
  assert.notEqual(key(P(R), '2.2.7', 'other').digest, k.digest, 'model');
  const none = configurationKey({ model: 'q', harnessName: 'opencode', harnessVersion: '2.2.7', profile: null });
  assert.equal(configurationKeyText(none), 'q | opencode 2.x | effort unset | sampling unset | structured-output prompt-only', 'no profile: nothing is invented, unset is said');
  assert.equal(configurationKeyText(configurationKey({ model: 'q', harnessName: 'fake' })), 'q | fake (version not observed) | effort unset | sampling unset | structured-output prompt-only');
});

test('provenance records the configuration key and takes the profile from the preflight report; replay manifest and pilot use the same key', async (t) => {
  const profile = effectiveProfile(prof('{reasoning: {effort: high, sentVia: reasoning_effort}, window: {context: 65536}}'), 'q')!;
  const pf = { resolvedModel: 'q', harnessVersion: '2.2.7', tier: 'local-unverified' as const, endpoint: '127.0.0.1:11234', profile };
  const p = provenanceOf(pf, 'opencode');
  const expected = configurationKey({ model: 'q', harnessName: 'opencode', harnessVersion: '2.2.7', profile });
  assert.equal(p.profile?.key, expected.digest, 'provenance uses the one key function');
  assert.deepEqual(cleanProvenance(JSON.parse(JSON.stringify(p))), p, 'round-trips');
  assert.equal(cleanProvenance({ ...JSON.parse(JSON.stringify(p)), profile: { ...p.profile, key: 'nope' } })?.profile, undefined, 'a malformed key drops the profile, as any malformed profile field does');
  assert.equal(provenanceOf({ ...pf, profile: undefined }, 'opencode').profile, undefined, 'no profile: provenance keeps its four fields');

  // replay manifest
  const cwd = mkdtempSync(join(tmpdir(), 'wp3-replay-')); mkdirSync(join(cwd, '.github'));
  writeFileSync(join(cwd, '.github/warden.yml'), `${HEAD}runtime:\n  modelPool: [q]\n  profiles:\n    q: {reasoning: {effort: high, sentVia: reasoning_effort}, window: {context: 65536, output: 8192}}\n  sampling: {q: {temperature: 0.6}}\n`);
  const home = join(cwd, 'state'); InstanceStorage.open(home, 'a/b', { create: true });
  const file = join(cwd, 'set.json'); writeFileSync(file, readFileSync(new URL('../fixtures/replay/synthetic.json', import.meta.url)));
  const res = await replay({ cwd, env: { WARDEN_HOME: home }, now: Date.now, flags: { set: file, 'context-limit': '32768' } });
  assert.equal(res.code, 0, res.text);
  const rep = JSON.parse(readFileSync(String(res.data.reportFile), 'utf8'));
  assert.deepEqual(rep.execution.profile.window, { context: 32768, output: 8192, override: ['context'] }, 'the manifest records the profile and the flag override');
  assert.deepEqual(rep.execution.profile.reasoning, { effort: 'high', sentVia: 'reasoning_effort' });
  assert.equal(rep.execution.contextLimit, 32768);
  assert.equal(rep.configurationKey.digest, configurationKey({ model: 'q', harnessName: rep.configurationKey.harness.name, profile: rep.execution.profile }).digest, 'the manifest key is the same function over the recorded profile');
  assert.match(res.text, /configuration: q \| .* \| effort high via reasoning_effort \| sampling temperature=0\.6 \| structured-output prompt-only/);

  // pilot
  const g = pilotGateOf(rep as StoredReport, 'report-x.json');
  assert.equal(g.configuration, configurationKeyText(rep.configurationKey));
  assert.ok(pilotGateLines(g).some((l) => l.includes(`configuration: ${g.configuration}`)));
  const old = pilotGateOf({ ...rep, configurationKey: undefined } as StoredReport, 'report-old.json');
  assert.equal(old.configuration, null); assert.ok(pilotGateLines(old).some((l) => /configuration: not recorded/.test(l)), 'an older report says so; nothing is guessed');
  void t;
});

test('loop monitor: a per-session effort override reaches the request body for that session only, through the profile\'s channel; only a channel that can carry a word supports an override', () => {
  const p = (r: object) => ({ ...base, profile: { reasoning: r } as any });
  const withEffort = (o: ConstructorParameters<typeof OpenCodeRunner>[0], effort?: string) => body(o, { ...tools([]), ...(effort ? { effort } : {}) } as any);
  assert.equal(withEffort(p({ effort: 'low', sentVia: 'reasoning_effort' }), 'medium').body.reasoning_effort, 'medium', 'the override replaces the profile word in this session');
  assert.equal(withEffort(p({ effort: 'low', sentVia: 'reasoning_effort' })).body.reasoning_effort, 'low', 'no override: the profile word, unchanged');
  assert.deepEqual(withEffort(p({ effort: 'low', sentVia: 'chat-template-kwarg', kwarg: 'effort_level' }), 'high').body.chat_template_kwargs, { effort_level: 'high' });
  const supports = (r?: object) => new OpenCodeRunner(r ? p(r) : { ...base }).supportsEffortOverride;
  assert.equal(supports({ effort: 'low', sentVia: 'reasoning_effort' }), true);
  assert.equal(supports({ effort: 'low', sentVia: 'chat-template-kwarg', kwarg: 'effort_level' }), true);
  assert.equal(supports({ effort: 'low', sentVia: 'chat-template-kwarg' }), false, 'a kwarg channel with no kwarg name sends nothing');
  assert.equal(supports({ effort: 'off', sentVia: 'enable_thinking' }), false, 'enable_thinking can only switch thinking off');
  assert.equal(supports({ effort: 'high', sentVia: 'none' }), false);
  assert.equal(supports(), false, 'no profile: nothing to override');
});

test('ADR 0033 d8: a per-task starting effort is sent for that task, other tasks keep the profile\'s word, and a per-session override still wins', () => {
  const w = prof('{reasoning: {effort: medium, sentVia: reasoning_effort, perTask: {triage: low, implement: high}}, window: {context: 65536}}');
  const profile = effectiveProfile(w, 'q')!; const o = { modelId: 'q', profile };
  assert.deepEqual(profile.reasoning, { effort: 'medium', sentVia: 'reasoning_effort', perTask: { triage: 'low', implement: 'high' } });
  const sent = (task: string, effort?: string) => body(o, { task, tools: { allow: [] }, ...(effort ? { effort } : {}) } as any).body.reasoning_effort;
  assert.equal(sent('triage'), 'low'); assert.equal(sent('implement'), 'high'); assert.equal(sent('review'), 'medium', 'a task with no entry keeps the profile\'s one value');
  assert.equal(sent('implement', 'xhigh'), 'xhigh', 'the loop monitor\'s override is for one session and beats the task\'s starting word');
  assert.equal(effortFor(profile.reasoning, 'triage'), 'low'); assert.equal(effortFor(profile.reasoning, 'retro'), 'medium'); assert.equal(effortFor(profile.reasoning), 'medium'); assert.equal(effortFor(undefined, 'triage'), undefined);
  assert.equal(effortFor({ sentVia: 'reasoning_effort', perTask: { triage: 'low' } }, 'review'), undefined, 'no word for the task and none for the profile: nothing is invented');
});

test('ADR 0033 d5: provenance records the effort word the session\'s task was sent, the key shows per-task words, and both survive the payload round trip', () => {
  const profile = effectiveProfile(prof('{reasoning: {effort: medium, sentVia: reasoning_effort, perTask: {triage: low}}, window: {context: 65536}}'), 'q')!;
  const pf = { resolvedModel: 'q', harnessVersion: '2.2.7', tier: 'local-unverified' as const, endpoint: '127.0.0.1:11234', profile };
  const tri = provenanceOf(pf, 'opencode', undefined, undefined, undefined, undefined, undefined, 'triage'); const rev = provenanceOf(pf, 'opencode', undefined, undefined, undefined, undefined, undefined, 'review');
  assert.deepEqual(tri.profile?.reasoning, { effort: 'low', sentVia: 'reasoning_effort' }, 'the record of a triage session shows the word triage was sent');
  assert.deepEqual(rev.profile?.reasoning, { effort: 'medium', sentVia: 'reasoning_effort' });
  assert.notEqual(tri.profile?.identity, rev.profile?.identity, 'a different effort is a different qualification identity (ADR 0022 amendment)');
  assert.equal(rev.profile?.identity, provenanceOf({ ...pf, profile: effectiveProfile(prof('{reasoning: {effort: medium, sentVia: reasoning_effort}, window: {context: 65536}}'), 'q')! }, 'opencode').profile?.identity, 'the same word sent the same way is the same identity, whichever field named it');
  assert.deepEqual(cleanProvenance(JSON.parse(JSON.stringify(tri))), tri);
  const whole = provenanceOf(pf, 'opencode'); assert.deepEqual(whole.profile?.reasoning?.perTask, { triage: 'low' }, 'no task given: the whole profile is recorded');
  assert.deepEqual(cleanProvenance(JSON.parse(JSON.stringify(whole))), whole, 'per-task words survive the round trip');
  assert.equal(cleanProvenance({ ...JSON.parse(JSON.stringify(whole)), profile: { ...whole.profile, reasoning: { ...whole.profile!.reasoning, perTask: { triage: 'extreme' } } } })?.profile, undefined, 'a per-task word outside the closed set drops the profile');
  const key = configurationKey({ model: 'q', harnessName: 'opencode', harnessVersion: '2.2.7', profile });
  assert.equal(configurationKeyText(key), 'q | opencode 2.x | effort medium via reasoning_effort (triage low) | sampling unset | structured-output prompt-only');
  assert.notEqual(key.digest, configurationKey({ model: 'q', harnessName: 'opencode', harnessVersion: '2.2.7', profile: { ...profile, reasoning: { effort: 'medium', sentVia: 'reasoning_effort' } } }).digest, 'per-task words are part of the configuration');
  const plain = { reasoning: { effort: 'high' as const, sentVia: 'reasoning_effort' as const } };
  assert.equal('perTask' in configurationKey({ model: 'q', profile: plain }).effort, false, 'a profile with no per-task word keeps the key it had');
});

test('ADR 0033 d5: a pool model with no named effort is reported as running on an unknown effort, per model and per task', () => {
  const none = unknownEfforts(ok('  modelPool: [q, r]\n  profiles:\n    q: {reasoning: {effort: high, sentVia: reasoning_effort}}\n'));
  assert.deepEqual(none, [{ model: 'r', reason: 'no effort is named in runtime.profiles' }]);
  assert.deepEqual(unknownEfforts(prof('{reasoning: {effort: default, sentVia: reasoning_effort}}')), [{ model: 'q', reason: 'runtime.profiles names effort default, which sends nothing' }]);
  assert.deepEqual(unknownEfforts(prof('{reasoning: {effort: high, sentVia: reasoning_effort, perTask: {triage: default}}}')), [{ model: 'q', task: 'triage', reason: 'runtime.profiles names effort default, which sends nothing' }]);
  assert.deepEqual(unknownEfforts(prof('{reasoning: {sentVia: reasoning_effort, perTask: {triage: low}}}')), [{ model: 'q', reason: 'no effort is named in runtime.profiles' }], 'a word for one task leaves every other task unnamed');
  assert.deepEqual(unknownEfforts(prof('{reasoning: {effort: off, sentVia: enable_thinking}}')), []);
});
