/** The statistics core of the weighted, robust process scorecard (W-41, issue 101; ADR 0018 "Weighted, robust scorecard", decided 2026-11-27). Pure functions: no I/O, nothing is read or submitted here. Every limit, window length and minimum sample is an argument
 *  with no default (owner ruling 2026-12-05: no limit unless the ADR states the number); an unset one is said in words ("no minimum sample configured"), never replaced by a number picked here. The only numbers in this file are the ones the sources fix: 0.6745 and 3.5 (Iglewicz and Hoaglin), 3 sigma (NIST p-chart), 1.96 (95% interval). */
export type Insufficient = { insufficient: true; reason: string };
export type Direction = 'higher-better' | 'lower-better';
const NO_MIN = 'no minimum sample configured';
/** ADR 0018 "Low volume is said, not hidden": below the configured minimum sample there is a label and no verdict. Null when `n` meets the minimum; an unset minimum is itself insufficient. */
export const lowVolume = (n: number, minSample: number | undefined): Insufficient | null => (minSample === undefined ? { insufficient: true, reason: NO_MIN } : n < minSample ? { insufficient: true, reason: `${n} of ${minSample} needed` } : null);

/** The middle value (the mean of the two middle values for an even count), or null for no data. Robust baseline centre (ADR 0018; Iglewicz and Hoaglin via NIST/SEMATECH e-Handbook 1.3.5.17). */
export function median(xs: readonly number[]): number | null { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; }
/** Median absolute deviation from the median (ADR 0018 baseline spread; NIST 1.3.5.17), or null for no data. */
export function mad(xs: readonly number[]): number | null { const m = median(xs); return m === null ? null : median(xs.map((x) => Math.abs(x - m))); }
export type ModifiedZ = { defined: true; m: number; outlier: boolean } | { defined: false; reason: string };
/** Modified z-score M = 0.6745 x (x - median) / MAD; |M| > 3.5 marks an outlier for review (Iglewicz and Hoaglin's cut-off, ADR 0018 "Baselines use medians"). A MAD of 0 (or no baseline) makes the score undefined and says so: no Infinity or NaN is passed off as a number. */
export function modifiedZ(x: number, xs: readonly number[]): ModifiedZ {
  const m = median(xs); const d = mad(xs); if (m === null || d === null) return { defined: false, reason: 'no baseline runs' };
  if (d === 0) return { defined: false, reason: 'MAD is 0: the baseline has no spread, so the modified z-score is undefined' };
  const z = (0.6745 * (x - m)) / d; return { defined: true, m: z, outlier: Math.abs(z) > 3.5 };
}

export interface RunCount { events: number; n: number }
export interface PChartPoint { centre: number; lcl: number; ucl: number; rate: number; out: boolean; n: number }
/** p-chart for a rate (ADR 0018 "Rates ... use a p-chart on a long window"; NIST/SEMATECH e-Handbook 6.3.3.1): centre p-bar = sum(events) / sum(n) over `window`, limits p-bar +/- 3 sqrt(p-bar (1 - p-bar) / n) for the run's own size, clamped to [0,1]; `out` when the run's rate lies outside. The caller decides whether `run` is part of `window`. The sample is the window's total n. */
export function pChart(window: readonly RunCount[], run: RunCount, minSample: number | undefined): PChartPoint | Insufficient {
  const total = window.reduce((a, r) => a + r.n, 0); const low = lowVolume(total, minSample); if (low) return low; if (total <= 0 || run.n <= 0) return { insufficient: true, reason: 'a run or window of size 0 has no rate' };
  const centre = window.reduce((a, r) => a + r.events, 0) / total; const w = 3 * Math.sqrt((centre * (1 - centre)) / run.n); const lcl = Math.max(0, centre - w); const ucl = Math.min(1, centre + w); const rate = run.events / run.n;
  return { centre, lcl, ucl, rate, out: rate < lcl || rate > ucl, n: total };
}

export interface EwmaOpts { /** The baseline mean (z0). */ mu: number; /** The baseline standard deviation the limits scale with; the caller states how it was estimated. */ sigma: number; /** Required, no default (the ADR says only "about 0.2 to 0.3"). */ lambda: number; /** Required, no default. */ L: number; baselineN: number; minSample: number | undefined }
export interface EwmaPoint { t: number; x: number; z: number; lcl: number; ucl: number; out: boolean }
/** EWMA chart for slow drift (ADR 0018; NIST/SEMATECH e-Handbook 6.3.2.4): z_t = lambda x_t + (1 - lambda) z_(t-1), z_0 = mu, limits mu +/- L sigma sqrt(lambda / (2 - lambda) (1 - (1 - lambda)^(2t))). lambda in (0,1] and L > 0 are required; anything else throws. */
export function ewma(xs: readonly number[], o: EwmaOpts): { points: EwmaPoint[] } | Insufficient {
  if (!(o.lambda > 0 && o.lambda <= 1)) throw new RangeError('ewma: lambda must be in (0, 1]'); if (!(o.L > 0)) throw new RangeError('ewma: L must be greater than 0'); if (!(o.sigma >= 0)) throw new RangeError('ewma: sigma must be 0 or more');
  const low = lowVolume(o.baselineN, o.minSample); if (low) return low;
  let z = o.mu; const points = xs.map((x, i): EwmaPoint => { const t = i + 1; z = o.lambda * x + (1 - o.lambda) * z; const w = o.L * o.sigma * Math.sqrt((o.lambda / (2 - o.lambda)) * (1 - (1 - o.lambda) ** (2 * t))); return { t, x, z, lcl: o.mu - w, ucl: o.mu + w, out: z < o.mu - w || z > o.mu + w }; });
  return { points };
}

export type WindowVerdict = { out: boolean } | Insufficient;
/** Multiwindow breach (ADR 0018; Google SRE Workbook, "Alerting on SLOs"): a limit is breached only when the long window AND the short recent window both show it. A window with too little data is never a breach, and the reason is returned. */
export function multiwindowBreach(long: WindowVerdict, short: WindowVerdict): { breached: boolean; reason: string } {
  if ('insufficient' in long) return { breached: false, reason: `long window: ${long.reason}` }; if ('insufficient' in short) return { breached: false, reason: `short window: ${short.reason}` };
  return { breached: long.out && short.out, reason: long.out && short.out ? 'both windows show the limit crossed' : long.out ? 'only the long window shows it' : short.out ? 'only the short window shows it' : 'neither window shows it' };
}

export interface ScoredItem { score: number; cluster: string }
export interface Interval { n: number; mean: number; se: number; lo: number; hi: number }
/** 95% interval with a clustered standard error (ADR 0018 "Uncertainty is shown", clustered by repository or PR; Miller 2024, "Adding Error Bars to Evals"): SE = sqrt( (1/n^2) sum over clusters c of (sum over i in c of (s_i - mean))^2 ), interval mean +/- 1.96 SE. One item per cluster gives the ordinary sqrt(sum (s_i - mean)^2) / n. */
export function clusteredInterval(items: readonly ScoredItem[], minSample: number | undefined): Interval | Insufficient {
  const n = items.length; const low = lowVolume(n, minSample); if (low) return low; if (n === 0) return { insufficient: true, reason: 'no data' };
  const mean = items.reduce((a, i) => a + i.score, 0) / n; const sums = new Map<string, number>(); for (const i of items) sums.set(i.cluster, (sums.get(i.cluster) ?? 0) + (i.score - mean));
  const se = Math.sqrt([...sums.values()].reduce((a, s) => a + s * s, 0)) / n; return { n, mean, se, lo: mean - 1.96 * se, hi: mean + 1.96 * se };
}

/** ADR 0018 "Each metric is judged on its own first": a direction, a weight (config `scorecard.weights`; absent means none configured) and its own limit (config `scorecard.limits`; absent means none). */
export interface Metric { id: string; direction: Direction; weight?: number; limit?: number }
export interface JudgeInput { /** This run's scored items, with the repository or PR each belongs to. */ current: readonly ScoredItem[]; /** The values of the prior comparable runs in the rolling window (the caller picks the window). */ baseline: readonly number[]; /** The last comparable run's value: one column, never the baseline (ADR 0018). */ previous?: number; /** The long and short window verdicts on the limit; when given, a crossing counts only if both show it. */ windows?: { long: WindowVerdict; short: WindowVerdict }; minSample: number | undefined }
export interface JudgedMetric { id: string; direction: Direction; weight?: number; limit?: number; value: number | null; reading: Interval | Insufficient; baseline: { median: number; mad: number } | null; z: ModifiedZ; previous?: number; breached: boolean }
/** A metric judged on its own (ADR 0018). `breached` is the limit crossed in the bad direction (below it for higher-better, above it for lower-better; equal is not crossed) and, when windows are given, shown by both windows. No data, no limit, or a thin sample is never a breach. */
export function judgeMetric(m: Metric, i: JudgeInput): JudgedMetric {
  const reading = clusteredInterval(i.current, i.minSample); const value = 'insufficient' in reading ? null : reading.mean; const bm = median(i.baseline); const bd = mad(i.baseline);
  const z: ModifiedZ = value === null ? { defined: false, reason: 'insufficient data' } : modifiedZ(value, i.baseline);
  const crossed = value !== null && m.limit !== undefined && (m.direction === 'higher-better' ? value < m.limit : value > m.limit);
  const breached = crossed && (!i.windows || multiwindowBreach(i.windows.long, i.windows.short).breached);
  return { id: m.id, direction: m.direction, weight: m.weight, limit: m.limit, value, reading, baseline: bm === null || bd === null ? null : { median: bm, mad: bd }, z, previous: i.previous, breached };
}

export type Verdict = 'better' | 'worse' | 'unchanged' | 'no previous run';
export interface CompositeTerm { id: string; weight: number; direction: Direction; value: number; /** weight x (+1 higher-better, -1 lower-better) x value */ contribution: number }
/** A summary for the trend line, never a gate (ADR 0018 "The composite is a summary, never a gate"): this type deliberately has no breached, gate or pause field. */
export interface Composite { value: number; terms: CompositeTerm[]; withoutData: string[]; unweighted: string[]; verdict: Verdict; equalWeights: { value: number; terms: CompositeTerm[] }; equalWeightsVerdict: Verdict; orderingChangesUnderEqualWeights: boolean }
const sign = (d: Direction) => (d === 'higher-better' ? 1 : -1);
const termOf = (j: JudgedMetric, w: number): CompositeTerm => ({ id: j.id, weight: w, direction: j.direction, value: j.value as number, contribution: w * sign(j.direction) * (j.value as number) });
const verdictOf = (delta: number | null): Verdict => (delta === null ? 'no previous run' : delta > 0 ? 'better' : delta < 0 ? 'worse' : 'unchanged');
/** Weighted sum over the metrics that have data, with its per-metric breakdown always attached (ADR 0018, OECD/JRC "back to the data"), plus the same sum under equal weights and whether the better/worse verdict against the previous run differs between the two (ADR 0018 "Weights are explicit, owned and tested"). Each value enters signed by its direction. The verdict compares only the metrics that have both a value and a previous value. A metric with no configured weight is left out of the weighted sum (named in `unweighted`) and counted at 1 in the equal-weights twin. */
export function composite(judged: readonly JudgedMetric[]): Composite | Insufficient {
  const have = judged.filter((j) => j.value !== null); const withoutData = judged.filter((j) => j.value === null).map((j) => j.id); if (!have.length) return { insufficient: true, reason: 'no metric has data' };
  const weighted = have.filter((j) => j.weight !== undefined); if (!weighted.length) return { insufficient: true, reason: 'no weights configured' };
  const terms = weighted.map((j) => termOf(j, j.weight as number)); const eq = have.map((j) => termOf(j, 1)); const sum = (ts: CompositeTerm[]) => ts.reduce((a, t) => a + t.contribution, 0);
  const delta = (js: JudgedMetric[], w: (j: JudgedMetric) => number): number | null => { const m = js.filter((j) => j.previous !== undefined); return m.length ? m.reduce((a, j) => a + w(j) * sign(j.direction) * ((j.value as number) - (j.previous as number)), 0) : null; };
  const verdict = verdictOf(delta(weighted, (j) => j.weight as number)); const equalWeightsVerdict = verdictOf(delta(have, () => 1));
  return { value: sum(terms), terms, withoutData, unweighted: have.filter((j) => j.weight === undefined).map((j) => j.id), verdict, equalWeights: { value: sum(eq), terms: eq }, equalWeightsVerdict, orderingChangesUnderEqualWeights: verdict !== equalWeightsVerdict };
}

/** The breach a scorecard feeds to W-40 (issue 101 acceptance "A limit breach feeds W-40"; ADR 0018 "Out of limits pauses auto-merge"): the fields `pauseIntent` (merge/model-pause.ts) takes. Nothing is submitted here. */
export interface ScorecardBreach { model: string; trigger: string; reason: string; evidence: string[] }
/** One breach per metric that is breached AND that the config lists in `scorecard.pauses`; the pause is per metric, so no other score can offset it and the composite is never consulted (ADR 0018). With no `pauses` configured nothing can pause. */
export function breachesToPause(judged: readonly JudgedMetric[], ctx: { model: string; pauses: readonly string[] | undefined }): ScorecardBreach[] {
  return judged.filter((j) => j.breached && ctx.pauses?.includes(j.id)).map((j) => ({ model: ctx.model, trigger: `scorecard:${j.id}`, reason: `${j.id} crossed its limit of ${j.limit} in the bad direction (${j.direction}) at ${j.value}`,
    evidence: [`value ${j.value}`, `limit ${j.limit}`, `direction ${j.direction}`, ...(j.baseline ? [`baseline median ${j.baseline.median}, MAD ${j.baseline.mad}`] : []), ...(j.z.defined ? [`modified z ${j.z.m}`] : [`modified z undefined: ${j.z.reason}`]), ...(j.previous !== undefined ? [`previous run ${j.previous}`] : [])] }));
}
