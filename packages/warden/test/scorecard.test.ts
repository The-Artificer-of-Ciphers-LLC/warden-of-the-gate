import { test } from 'node:test';
import assert from 'node:assert/strict';
import { median, mad, modifiedZ, pChart, ewma, multiwindowBreach, clusteredInterval, judgeMetric, composite, breachesToPause } from '../src/metrics/scorecard.ts';
import type { Metric, JudgedMetric } from '../src/metrics/scorecard.ts';
import { pauseIntent } from '../src/merge/model-pause.ts';
import { validateWardenSchema } from '../src/config/schemas.ts';
import { DEFAULT_WARDEN } from '../src/config/defaults.ts';

const close = (a: number, b: number, eps = 1e-4) => assert.ok(Math.abs(a - b) < eps, `${a} is not within ${eps} of ${b}`);
const base = { schemaVersion: 1, repository: 'acme/widgets', maintainers: ['maint1'] };
const ok = (o: unknown) => validateWardenSchema({ ...base, ...(o as object) }) === true;

test('median and MAD: odd and even counts; an empty list has none', () => {
  assert.equal(median([1, 2, 3, 4, 100]), 3); assert.equal(median([1, 2, 3, 4]), 2.5); assert.equal(median([]), null);
  assert.equal(mad([1, 2, 3, 4, 100]), 1); assert.equal(mad([]), null);
});

test('modified z: 0.6745 x (x - median) / MAD, outlier above 3.5 in either direction; MAD of 0 is undefined, never Infinity or NaN', () => {
  const r = modifiedZ(100, [1, 2, 3, 4, 100]); assert.equal(r.defined, true); if (r.defined) { close(r.m, 0.6745 * 97); assert.equal(r.outlier, true); }
  const lo = modifiedZ(-10, [1, 2, 3, 4, 5]); assert.equal(lo.defined, true); if (lo.defined) { assert.ok(lo.m < -3.5); assert.equal(lo.outlier, true); }
  const edge = modifiedZ(3, [1, 2, 3, 4, 5]); if (edge.defined) { assert.equal(edge.m, 0); assert.equal(edge.outlier, false); }
  const flat = modifiedZ(9, [5, 5, 5, 9]); assert.equal(flat.defined, false); if (!flat.defined) assert.match(flat.reason, /MAD is 0/);
  assert.equal(modifiedZ(1, []).defined, false);
});

test('p-chart: centre is sum of events over sum of n, limits are 3 sigma for the run size, clamped to [0,1]', () => {
  const w = [{ events: 10, n: 100 }, { events: 20, n: 100 }];
  const r = pChart(w, { events: 30, n: 100 }, 1); assert.ok(!('insufficient' in r)); if (!('insufficient' in r)) { close(r.centre, 0.15); close(r.ucl, 0.25712); close(r.lcl, 0.04288); close(r.rate, 0.3); assert.equal(r.out, true); }
  const inside = pChart(w, { events: 15, n: 100 }, 1); if (!('insufficient' in inside)) assert.equal(inside.out, false);
  const clamped = pChart([{ events: 1, n: 100 }], { events: 0, n: 10 }, 1); if (!('insufficient' in clamped)) { assert.equal(clamped.lcl, 0); assert.equal(clamped.out, false); }
  const high = pChart([{ events: 99, n: 100 }], { events: 10, n: 10 }, 1); if (!('insufficient' in high)) assert.equal(high.ucl, 1);
});

test('EWMA: z0 is the baseline mean, limits widen with t, lambda and L are required and checked', () => {
  const r = ewma([11, 12], { mu: 10, sigma: 1, lambda: 0.2, L: 3, baselineN: 5, minSample: 1 }); assert.ok(!('insufficient' in r));
  if (!('insufficient' in r)) { close(r.points[0].z, 10.2); close(r.points[1].z, 10.56); close(r.points[0].ucl, 10.6); close(r.points[0].lcl, 9.4); close(r.points[1].ucl, 10 + 3 * 0.25612, 1e-3); assert.equal(r.points[1].out, false); }
  const spike = ewma([14], { mu: 10, sigma: 1, lambda: 0.2, L: 3, baselineN: 5, minSample: 1 }); if (!('insufficient' in spike)) assert.equal(spike.points[0].out, true);
  assert.throws(() => ewma([1], { mu: 0, sigma: 1, lambda: 0, L: 3, baselineN: 5, minSample: 1 }), RangeError);
  assert.throws(() => ewma([1], { mu: 0, sigma: 1, lambda: 1.1, L: 3, baselineN: 5, minSample: 1 }), RangeError);
  assert.throws(() => ewma([1], { mu: 0, sigma: 1, lambda: 0.2, L: 0, baselineN: 5, minSample: 1 }), RangeError);
});

test('multiwindow: breached only when the long and the short window both show it; an insufficient window is never a breach', () => {
  assert.equal(multiwindowBreach({ out: true }, { out: true }).breached, true);
  assert.equal(multiwindowBreach({ out: true }, { out: false }).breached, false);
  assert.equal(multiwindowBreach({ out: false }, { out: true }).breached, false);
  const i = multiwindowBreach({ out: true }, { insufficient: true, reason: 'n of 5 needed' }); assert.equal(i.breached, false); assert.match(i.reason, /n of 5 needed/);
});

test('clustered interval: SE = sqrt(sum over clusters of (sum of deviations)^2) / n; 1.96 SE either side; one item per cluster equals the ordinary form', () => {
  const r = clusteredInterval([{ score: 1, cluster: 'a' }, { score: 0, cluster: 'a' }, { score: 1, cluster: 'b' }, { score: 1, cluster: 'c' }], 1);
  assert.ok(!('insufficient' in r)); if (!('insufficient' in r)) { close(r.mean, 0.75); close(r.se, Math.sqrt(0.375) / 4); close(r.lo, 0.75 - 1.96 * r.se); close(r.hi, 0.75 + 1.96 * r.se); assert.equal(r.n, 4); }
  const xs = [3, 5, 9, 1, 7]; const m = xs.reduce((a, b) => a + b, 0) / xs.length; const plain = Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0)) / xs.length;
  const one = clusteredInterval(xs.map((s, i) => ({ score: s, cluster: 'c' + i })), 1); if (!('insufficient' in one)) close(one.se, plain, 1e-12);
});

test('low volume: no minimum configured and n below the minimum are both said in words, never a number', () => {
  const items = [{ score: 1, cluster: 'a' }, { score: 0, cluster: 'b' }];
  assert.deepEqual(clusteredInterval(items, undefined), { insufficient: true, reason: 'no minimum sample configured' });
  assert.deepEqual(clusteredInterval(items, 5), { insufficient: true, reason: '2 of 5 needed' });
  assert.deepEqual(pChart([{ events: 1, n: 3 }], { events: 1, n: 3 }, undefined), { insufficient: true, reason: 'no minimum sample configured' });
  assert.deepEqual(pChart([{ events: 1, n: 3 }], { events: 1, n: 3 }, 10), { insufficient: true, reason: '3 of 10 needed' });
  assert.deepEqual(ewma([1], { mu: 0, sigma: 1, lambda: 0.2, L: 3, baselineN: 2, minSample: undefined }), { insufficient: true, reason: 'no minimum sample configured' });
});

const lower: Metric = { id: 'override-rate', direction: 'lower-better', weight: 3, limit: 0.2 };
const higher: Metric = { id: 'agreement', direction: 'higher-better', weight: 1, limit: 0.8 };
const items = (xs: number[]) => xs.map((score, i) => ({ score, cluster: 'c' + i }));

test('judgeMetric: value, interval, baseline median and MAD, modified z, previous run column; breached only in the bad direction', () => {
  const j = judgeMetric(lower, { current: items([0.4, 0.4, 0.4]), baseline: [0.1, 0.12, 0.1, 0.11, 0.13], previous: 0.1, minSample: 3 });
  close(j.value as number, 0.4); assert.ok(!('insufficient' in j.reading)); assert.equal(j.baseline?.median, 0.11); close(j.baseline!.mad, 0.01); assert.equal(j.z.defined, true); assert.equal(j.previous, 0.1); assert.equal(j.breached, true);
  assert.equal(judgeMetric(lower, { current: items([0.05, 0.05, 0.05]), baseline: [0.1, 0.12], minSample: 3 }).breached, false, 'a good-side crossing is not a breach');
  assert.equal(judgeMetric(higher, { current: items([0.5, 0.5, 0.5]), baseline: [0.9, 0.95], minSample: 3 }).breached, true);
  assert.equal(judgeMetric(higher, { current: items([0.99, 0.99, 0.99]), baseline: [0.9, 0.95], minSample: 3 }).breached, false);
  assert.equal(judgeMetric({ id: 'x', direction: 'lower-better', weight: 1 }, { current: items([9, 9, 9]), baseline: [], minSample: 3 }).breached, false, 'no limit configured: no breach');
});

test('judgeMetric: with windows, the limit crossing must be shown by both; a thin sample is insufficient and never a breach', () => {
  const cur = { current: items([0.4, 0.4, 0.4]), baseline: [0.1, 0.12], minSample: 3 };
  assert.equal(judgeMetric(lower, { ...cur, windows: { long: { out: true }, short: { out: true } } }).breached, true);
  assert.equal(judgeMetric(lower, { ...cur, windows: { long: { out: true }, short: { out: false } } }).breached, false);
  const thin = judgeMetric(lower, { current: items([0.9]), baseline: [0.1], minSample: 3 }); assert.deepEqual(thin.reading, { insufficient: true, reason: '1 of 3 needed' }); assert.equal(thin.value, null); assert.equal(thin.breached, false);
  const unset = judgeMetric(lower, { current: items([0.9, 0.9]), baseline: [0.1], minSample: undefined }); assert.deepEqual(unset.reading, { insufficient: true, reason: 'no minimum sample configured' }); assert.equal(unset.breached, false);
});

const jm = (m: Metric, value: number | null, previous?: number): JudgedMetric => ({ id: m.id, direction: m.direction, weight: m.weight, limit: m.limit, value, reading: value === null ? { insufficient: true, reason: 'x' } : { n: 3, mean: value, se: 0, lo: value, hi: value }, baseline: null, z: { defined: false, reason: 'MAD is 0' }, previous, breached: false });

test('composite: weighted sum of direction-signed values over metrics with data, always with its breakdown; equal-weights twin and ordering flag', () => {
  const c = composite([jm(lower, 0.2, 0.1), jm(higher, 0.7, 0.5)]); assert.ok(!('insufficient' in c)); if ('insufficient' in c) return;
  assert.equal(c.terms.length, 2); close(c.value, 3 * -0.2 + 1 * 0.7); close(c.equalWeights.value, -0.2 + 0.7); assert.deepEqual(c.terms.map((t) => t.id), ['override-rate', 'agreement']); assert.equal(c.terms[0].weight, 3);
  assert.equal(c.verdict, 'worse'); assert.equal(c.equalWeightsVerdict, 'better'); assert.equal(c.orderingChangesUnderEqualWeights, true);
  const same = composite([jm(lower, 0.1, 0.3), jm(higher, 0.9, 0.8)]); if (!('insufficient' in same)) { assert.equal(same.verdict, 'better'); assert.equal(same.orderingChangesUnderEqualWeights, false); }
});

test('composite: a metric with no data is left out and named; no weights configured is said in words', () => {
  const c = composite([jm(lower, null), jm(higher, 0.9)]); if (!('insufficient' in c)) { assert.equal(c.terms.length, 1); assert.deepEqual(c.withoutData, ['override-rate']); }
  const none = composite([jm({ ...higher, weight: undefined }, 0.9)]); assert.deepEqual(none, { insufficient: true, reason: 'no weights configured' });
});

test('composite can never gate: its type carries no breached, gate or pause field, and a breaching metric does not change it', () => {
  const c = composite([jm(lower, 0.3, 0.1), jm(higher, 0.9, 0.8)]); if ('insufficient' in c) return;
  for (const k of Object.keys(c)) assert.doesNotMatch(k, /breach|gate|pause|block/i);
  for (const t of c.terms) for (const k of Object.keys(t)) assert.doesNotMatch(k, /breach|gate|pause|block/i);
});

test('breachesToPause: one object per breached metric the config lets pause, in the shape pauseIntent takes; offsetting good scores do not hide it', () => {
  const bad: JudgedMetric = { ...jm(lower, 0.4, 0.1), breached: true }; const good = jm(higher, 0.99, 0.5); const other: JudgedMetric = { ...jm({ id: 'throughput', direction: 'higher-better', weight: 1, limit: 5 }, 1), breached: true };
  const out = breachesToPause([bad, good, other], { model: 'qwen-4', pauses: ['override-rate'] }); assert.equal(out.length, 1);
  assert.equal(out[0].model, 'qwen-4'); assert.equal(out[0].trigger, 'scorecard:override-rate'); assert.match(out[0].reason, /override-rate/); assert.ok(out[0].evidence.length > 0);
  const intent = pauseIntent({ repo: 'a/b', controlIssue: 2, now: 0, ...out[0] }); assert.equal(intent.kind, 'model-pause'); assert.deepEqual(intent.payload, { model: 'qwen-4', trigger: 'scorecard:override-rate', reason: out[0].reason, evidence: out[0].evidence });
  assert.deepEqual(breachesToPause([bad], { model: 'qwen-4', pauses: undefined }), [], 'no pauses configured: none can pause');
  assert.deepEqual(breachesToPause([jm(lower, 0.4)], { model: 'qwen-4', pauses: ['override-rate'] }), [], 'not breached: nothing');
});

test('config: the scorecard block validates in full; a zero weight, a lambda of 0 or above 1, and unknown keys are refused; nothing is defaulted', () => {
  const full = { scorecard: { weights: { 'override-rate': 3, agreement: 1 }, minSample: 20, baselineRuns: 8, shortWindowRuns: 2, ewma: { lambda: 0.25, L: 3 }, limits: { 'override-rate': 0.2 }, pauses: ['override-rate'] } };
  assert.equal(ok(full), true); assert.equal(ok({}), true);
  assert.equal(ok({ scorecard: { weights: { a: 0 } } }), false); assert.equal(ok({ scorecard: { weights: { a: -1 } } }), false);
  assert.equal(ok({ scorecard: { ewma: { lambda: 0, L: 3 } } }), false); assert.equal(ok({ scorecard: { ewma: { lambda: 1.01, L: 3 } } }), false); assert.equal(ok({ scorecard: { ewma: { lambda: 1, L: 3 } } }), true); assert.equal(ok({ scorecard: { ewma: { lambda: 0.2, L: 0 } } }), false);
  assert.equal(ok({ scorecard: { minSample: 0 } }), false); assert.equal(ok({ scorecard: { baselineRuns: 1 } }), false); assert.equal(ok({ scorecard: { baselineRuns: 2 } }), true); assert.equal(ok({ scorecard: { shortWindowRuns: 0 } }), false); assert.equal(ok({ scorecard: { surprise: 1 } }), false);
  assert.deepEqual(DEFAULT_WARDEN.scorecard, {}, 'every key absent by default');
});

test('scorecard.graduateAfterPasses is an optional positive integer with no default (W-42)', () => {
  assert.ok(ok({ scorecard: { graduateAfterPasses: 3 } })); assert.ok(!ok({ scorecard: { graduateAfterPasses: 0 } })); assert.ok(!ok({ scorecard: { graduateAfterPasses: 1.5 } }));
  assert.equal('graduateAfterPasses' in (DEFAULT_WARDEN.scorecard as object), false);
});
