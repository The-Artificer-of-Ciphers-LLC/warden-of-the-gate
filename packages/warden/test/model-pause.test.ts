import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { InstanceStorage } from '../src/storage/instance.ts';
import { citationBreach, fileModelPauseKV, liftPause, pauseBlocks, pauseModel, pausedModels, readReplayReports } from '../src/merge/model-pause.ts';
import type { PauseFile, PauseKV, ReplayRecord } from '../src/merge/model-pause.ts';
import { resolveCitations } from '../src/implement/citations.ts';

/** W-40 (#100, ADR 0018 "Out of limits pauses auto-merge" / "The maintainer lifts the pause, after replay passes", decided 2026-11-26): a breach pauses auto-merge for THAT model; its other work is not touched;
 *  only a maintainer lifts it, and only when a qualifying replay of that model is on record from after the pause. A model is identified by the exact model id the verdict provenance and the replay report record. */
const mem = (): PauseKV & { file: PauseFile | null } => { const kv = { file: null as PauseFile | null, read: () => kv.file, write: (f: PauseFile) => { kv.file = JSON.parse(JSON.stringify(f)); } }; return kv; };
const T0 = Date.parse('2026-12-05T10:00:00.000Z'); const MAINT = ['maint1', 'Maint2'];
const replay = (model: string | undefined, atMs: number, qualified = true): ReplayRecord => ({ file: `report-${new Date(atMs).toISOString().replace(/[:.]/g, '-')}.json`, at: atMs, report: { model, qualification: { qualified, reasons: qualified ? [] : ['agreement 0.5 is below 0.9'], thresholds: {} }, synthetic: false, validation: [], rejected: [], metrics: {}, set: 's', curatedBy: 'c', prs: 20, issues: 20, results: [], cases: 40, activation: 'x' } as never });

test('a breach pauses that model: recorded with trigger, reason, time and evidence; pausing again keeps the first record', () => {
  const kv = mem();
  assert.deepEqual(pauseModel(kv, { model: 'm-a', trigger: 'unresolved-citation', reason: 'cited a rule that does not exist', evidence: ['item 7'], now: T0 }), { kind: 'paused' });
  assert.deepEqual(pauseModel(kv, { model: 'm-a', trigger: 'other', reason: 'later', now: T0 + 5000 }), { kind: 'already-paused' });
  assert.deepEqual(pausedModels(kv).map((p) => [p.model, p.trigger, p.at, p.evidence]), [['m-a', 'unresolved-citation', '2026-12-05T10:00:00.000Z', ['item 7']]]);
});

test('a model that cannot be named cannot be paused: unattributed is reported, nothing is written', () => {
  const kv = mem();
  for (const model of ['', 'unknown', '  ']) assert.deepEqual(pauseModel(kv, { model, trigger: 't', reason: 'r', now: T0 }), { kind: 'unattributed' });
  assert.equal(kv.file, null);
});

test('while a model is paused, a verdict it produced cannot make a pull request auto-merge; other models are untouched', () => {
  const kv = mem(); pauseModel(kv, { model: 'm-a', trigger: 't', reason: 'r', now: T0 });
  assert.deepEqual(pauseBlocks(kv, { reviewers: ['m-b'] }), []);
  assert.deepEqual(pauseBlocks(kv, { writer: 'm-b', reviewers: ['m-b', 'm-c'] }), []);
  assert.match(pauseBlocks(kv, { reviewers: ['m-a', 'm-b'] }).join(' '), /paused for m-a/);
  assert.match(pauseBlocks(kv, { writer: 'm-a', reviewers: ['m-b'] }).join(' '), /paused for m-a, which wrote/);
});

test('with a pause in force, a verdict whose model is unknown blocks (unknown is never a pass); with none in force it is not this check\'s business', () => {
  const kv = mem(); assert.deepEqual(pauseBlocks(kv, { reviewers: ['unknown'] }), []);
  pauseModel(kv, { model: 'm-a', trigger: 't', reason: 'r', now: T0 });
  assert.match(pauseBlocks(kv, { reviewers: ['unknown'] }).join(' '), /cannot be attributed/);
});

test('only a maintainer lifts a pause (case-insensitive login match); anyone else is refused and the pause stands', () => {
  const kv = mem(); pauseModel(kv, { model: 'm-a', trigger: 't', reason: 'r', now: T0 });
  const good = [replay('m-a', T0 + 1000)];
  for (const actor of ['random-contributor', 'warden-writer', '', 'maint1-evil']) assert.deepEqual(liftPause(kv, { model: 'm-a', actor, maintainers: MAINT, replays: good, now: T0 + 2000 }), { ok: false, reason: 'not-maintainer', note: 'only a maintainer lifts a model pause' });
  assert.equal(pausedModels(kv).length, 1);
  assert.deepEqual(liftPause(kv, { model: 'm-a', actor: 'MAINT2', maintainers: MAINT, replays: good, now: T0 + 2000 }), { ok: true, lifted: { model: 'm-a' } });
  assert.deepEqual(pausedModels(kv), []);
});

test('the lift checks that a passing replay of that model is on record from after the pause: none, an older one, another model\'s, a failed one, or a synthetic one is not enough', () => {
  const lift = (replays: ReplayRecord[]) => { const kv = mem(); pauseModel(kv, { model: 'm-a', trigger: 't', reason: 'r', now: T0 }); const r = liftPause(kv, { model: 'm-a', actor: 'maint1', maintainers: MAINT, replays, now: T0 + 9000 }); return { r, left: pausedModels(kv).length }; };
  const refused = (replays: ReplayRecord[]) => { const x = lift(replays); assert.equal(x.r.ok, false); assert.equal((x.r as { reason: string }).reason, 'no-passing-replay'); assert.equal(x.left, 1); return (x.r as { note: string }).note; };
  refused([]);
  refused([replay('m-a', T0 - 1000)]);
  refused([replay('m-b', T0 + 1000)]);
  refused([replay(undefined, T0 + 1000)]);
  assert.match(refused([replay('m-a', T0 + 1000, false)]), /not qualified|below 0\.9/);
  const synth = replay('m-a', T0 + 1000); (synth.report as { synthetic: boolean }).synthetic = true; refused([synth]);
  const old = replay('m-a', T0 + 1000); delete (old.report as { validation?: unknown }).validation; refused([old]);   // case-validation evidence absent: the pilot gate does not count it either
  assert.equal(lift([replay('m-a', T0 - 5000, false), replay('m-a', T0 + 1000)]).r.ok, true, 'any one qualifying replay after the pause is enough');
});

test('lifting a model that is not paused says so; the lift is audited when a sink is given', () => {
  const kv = mem(); assert.equal((liftPause(kv, { model: 'm-a', actor: 'maint1', maintainers: MAINT, replays: [], now: T0 }) as { reason: string }).reason, 'not-paused');
  pauseModel(kv, { model: 'm-a', trigger: 't', reason: 'r', now: T0 }); const seen: unknown[] = [];
  liftPause(kv, { model: 'm-a', actor: 'maint1', maintainers: MAINT, replays: [replay('m-a', T0 + 1)], now: T0 + 2, audit: (e, d) => seen.push([e, d]) });
  assert.deepEqual(seen, [['model-pause-lifted', { model: 'm-a', actor: 'maint1', replay: replay('m-a', T0 + 1).file }]]);
});

test('the pauses persist in the instance directory and survive a restart; replay reports are read back from the replay directory with the time in their file name', () => {
  const home = mkdtempSync(join(tmpdir(), 'warden-pause-')); const st = InstanceStorage.open(home, 'acme/widgets', { create: true });
  pauseModel(fileModelPauseKV(st), { model: 'm-a', trigger: 't', reason: 'r', now: T0 });
  assert.equal(pausedModels(fileModelPauseKV(InstanceStorage.open(home, 'acme/widgets', { create: false }))).length, 1);
  const dir = st.path('replay'); mkdirSync(dir, { recursive: true });
  const rec = replay('m-a', T0 + 1000); writeFileSync(join(dir, rec.file), JSON.stringify(rec.report)); writeFileSync(join(dir, 'report-garbage.json'), '{not json'); writeFileSync(join(dir, 'notes.txt'), 'x');
  const got = readReplayReports(dir); assert.deepEqual(got.map((r) => [r.file, r.at]), [[rec.file, T0 + 1000]]);
  assert.deepEqual(readReplayReports(join(home, 'nowhere')), []);
});

test('the first trigger (W-39): an unresolved citation is a breach by the model that wrote it; resolved citations are not', () => {
  const bad = resolveCitations([{ kind: 'config', ref: 'no.such.key' }], { orders: null, config: {}, spec: [] });
  const b = citationBreach(bad, { model: 'm-a', item: 7 }); assert.ok(b);
  assert.deepEqual([b.model, b.trigger, b.evidence], ['m-a', 'unresolved-citation', ['item 7']]); assert.match(b.reason, /no\.such\.key/);
  assert.equal(citationBreach(resolveCitations([], { orders: null, config: {}, spec: [] }), { model: 'm-a', item: 7 }), null);
});
