import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cliEnv } from './cli-env.ts';
import type { Env } from './cli-env.ts';
import { InstanceStorage } from '../src/storage/instance.ts';
import { fileModelPauseKV, pauseModel } from '../src/merge/model-pause.ts';

/** W-40 (#100): `warden model-pause lift` is the only way a pause ends. The maintainer is checked, a passing replay of that model from after the pause must be on record, and the lift is audited. */
const storage = (e: Env) => InstanceStorage.open(e.home, 'acme/widgets', { create: false });
const report = (model: string, qualified: boolean) => ({ model, synthetic: false, qualification: { qualified, reasons: qualified ? [] : ['agreement 0.5 is below 0.9'], thresholds: {} }, validation: [], rejected: [], metrics: {}, set: 's', curatedBy: 'c', prs: 20, issues: 20, results: [], cases: 40, activation: 'x' });
const writeReplay = (e: Env, name: string, r: object) => { const st = storage(e); mkdirSync(st.path('replay'), { recursive: true }); writeFileSync(st.path('replay', `report-${name}.json`), JSON.stringify(r)); };
/** A pause is recorded on the control issue's ledger: seed the retired local file, then migrate it (the same path an upgrade takes) and let the writer apply it. */
const pause = async (e: Env, model: string, now: number) => { pauseModel(fileModelPauseKV(storage(e)), { model, trigger: 'unresolved-citation', reason: 'cited a rule that does not exist', now }); const r = await e.json('model-pause', 'migrate', '--drain'); assert.equal(r.code, 0, r.out); };
const paused = async (e: Env): Promise<string[]> => (await e.json('model-pause', 'list')).data.paused.map((p: { model: string }) => p.model);

test('list shows each paused model with its trigger and reason', async () => {
  const e = await cliEnv(); await pause(e, 'm-bad', Date.parse('2026-12-01T00:00:00Z'));
  const r = await e.json('model-pause', 'list'); assert.equal(r.code, 0); assert.deepEqual(r.data.paused.map((p: { model: string; trigger: string }) => [p.model, p.trigger]), [['m-bad', 'unresolved-citation']]);
});
test('lift is refused for a login that is not a maintainer, with the pause left in force and the refusal audited', async () => {
  const e = await cliEnv(); await pause(e, 'm-bad', Date.parse('2026-12-01T00:00:00Z')); mkReplay(e);
  const r = await e.json('model-pause', 'lift', '--model', 'm-bad', '--as', 'random-contributor'); assert.notEqual(r.code, 0); assert.match(r.out, /only a maintainer lifts a model pause/);
  assert.deepEqual(await paused(e), ['m-bad']); assert.match(readFileSync(storage(e).auditPath, 'utf8'), /model-pause-lift-refused/);
});
function mkReplay(e: Env) { writeReplay(e, '2026-12-02T10-00-00-000Z', report('m-bad', true)); }
test('lift is refused when no passing replay of that model is on record from after the pause, and succeeds once one is', async () => {
  const e = await cliEnv(); await pause(e, 'm-bad', Date.parse('2026-12-01T00:00:00Z'));
  let r = await e.json('model-pause', 'lift', '--model', 'm-bad', '--as', 'maint1'); assert.notEqual(r.code, 0); assert.match(r.out, /no replay of m-bad is on record/);
  writeReplay(e, '2026-12-02T10-00-00-000Z', report('m-bad', false));
  r = await e.json('model-pause', 'lift', '--model', 'm-bad', '--as', 'maint1'); assert.notEqual(r.code, 0); assert.match(r.out, /not qualified/); assert.deepEqual(await paused(e), ['m-bad']);
  mkReplay(e);
  r = await e.json('model-pause', 'lift', '--model', 'm-bad', '--as', 'maint1'); assert.equal(r.code, 0, r.out); assert.deepEqual(await paused(e), ['m-bad'], 'requested, not yet applied: the pause stays in force until a writer applies the lift');
  r = await e.json('writer', 'drain'); assert.equal(r.code, 0, r.out); assert.deepEqual(await paused(e), []);
  assert.match(readFileSync(storage(e).auditPath, 'utf8'), /model-pause-lift-requested/);
});
test('a model that is not paused cannot be "lifted"', async () => {
  const e = await cliEnv(); const r = await e.json('model-pause', 'lift', '--model', 'm-ok', '--as', 'maint1'); assert.notEqual(r.code, 0); assert.match(r.out, /is not paused/);
});

test('migrate moves the retired local file onto the ledger keeping the original time, retires the file, and a writer refuses merges while the file still holds pauses', async () => {
  const e = await cliEnv(); pauseModel(fileModelPauseKV(storage(e)), { model: 'm-old', trigger: 'unresolved-citation', reason: 'r', now: Date.parse('2026-12-01T00:00:00Z') });
  const l = await e.run('model-pause', 'list'); assert.match(l.out, /NOT in force and block every merge/);
  let r = await e.json('model-pause', 'migrate', '--drain'); assert.equal(r.code, 0, r.out); assert.equal(r.data.migrated, 1);
  const list = await e.json('model-pause', 'list'); assert.deepEqual(list.data.paused.map((p: { model: string; at: string }) => [p.model, p.at]), [['m-old', '2026-12-01T00:00:00.000Z']]); assert.deepEqual(list.data.legacy, []);
  const again = await e.run('model-pause', 'migrate'); assert.match(again.out, /no local model-pauses.json entries/);
});
