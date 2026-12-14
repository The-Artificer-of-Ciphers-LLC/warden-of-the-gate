import type { CaseResult, CaseTier } from '../replay/replay.ts';
import type { StoredReport } from './pilot.ts';
import { breachesToPause, clusteredInterval, composite, ewma, judgeMetric, lowVolume, pChart } from './scorecard.ts';
import type { Composite, Direction, EwmaPoint, Insufficient, Interval, JudgedMetric, PChartPoint, ScorecardBreach, ScoredItem, WindowVerdict } from './scorecard.ts';
import type { ScorecardConfig } from '../config/defaults.ts';
import { configurationKeyText } from '../config/profile.ts';

/** The model scorecard (W-42, issue 102; ADR 0018 "Model scorecard", decided 2026-11-27). Pure functions over the replay reports an instance already holds: nothing is run, read from disk or submitted here.
 *  One scorecard per configuration (model, harness major, effort, sampling, structured-output method: `configurationKey`) and per set, because the ADR compares only like with like ("Baselines are per configuration").
 *  Each report of that configuration on that set is one trial. As in metrics/scorecard.ts, no number is picked here: the minimum sample and the graduation count are arguments with no default, and an unset one is said in words. */
export interface ReportRecord { file: string; at: number; report: StoredReport }

/** Did the case pass in this report? Triage: accepted and the recorded decision matched. Review: accepted, every known defect found, no false finding, and the mutation check as expected when the case has one.
 *  The same reading `warden metrics` uses for "misses and disagreements". */
export const casePassed = (r: CaseResult): boolean => r.outcome === 'accepted' && (r.kind === 'triage' ? r.matched === true : (r.hits ?? 0) >= (r.expected ?? 0) && (r.falsePositives ?? 0) === 0 && (r.mutation ? r.mutation.matched : true));
/** A case the replay did not run (the run was stopped) is no trial of it. */
const ran = (r: CaseResult) => !r.outcome.startsWith('not-run');

export interface Cost { modelTurns: number; toolCalls: number; wallMs: number }
export interface CaseScore { id: string; kind: 'review' | 'triage'; tier: CaseTier | null; /** Oldest first: whether each trial passed, and the report it came from. */ trials: Array<{ file: string; passed: boolean }>; passes: number;
  /** pass^k (ADR 0018: "every trial must pass"), k being the number of trials; false with no trial. */ passAll: boolean; /** Mean per trial over the trials that recorded session use; absent when none did. */ cost?: Cost }
export interface TierScore { cases: number; /** Fewest and most trials any case of the tier has. */ k: { min: number; max: number }; /** Cases with pass^k. */ passAll: number;
  /** pass^k separately for the cases that decide auto-merge (review) and the others (triage). */ byKind: Record<'review' | 'triage', { cases: number; passAll: number }>;
  /** Share of trials passed, with a 95% interval clustered by case (ADR 0018 "Uncertainty is shown"). */ passRate: Interval | Insufficient }
export type Graduation = { ready: string[]; after: number } | Insufficient;
export interface ModelScore { model: string | null; /** `configurationKey` digest, or null for a report written before it was recorded. */ configuration: string | null; configurationText: string | null; set: string; setSha256: string | null; synthetic: boolean;
  reports: string[]; cases: CaseScore[]; regression: TierScore | null; capability: TierScore | null; /** Cases the set gives no tier: scored, never counted as either set. */ unassigned: TierScore | null;
  /** Regression cases that failed at least one trial (ADR 0018: "any drop is a regression"). */ regressionDrops: Array<{ id: string; kind: 'review' | 'triage'; passes: number; trials: number; failedIn: string[] }>;
  /** Capability cases whose latest `after` trials all passed (ADR 0018: "graduate to the regression set once passed reliably"). The maintainer moves them; nothing here edits a set. */ graduation: Graduation;
  /** ADR 0018: "Retro flags a regression set that has sat at 100%, so new cases get added." True when the set has regression cases and every one passed every trial. */ regressionAtCeiling: boolean }

const tierScore = (cases: readonly CaseScore[], minSample: number | undefined): TierScore | null => {
  if (!cases.length) return null; const ks = cases.map((c) => c.trials.length); const kind = (k: 'review' | 'triage') => { const xs = cases.filter((c) => c.kind === k); return { cases: xs.length, passAll: xs.filter((c) => c.passAll).length }; };
  return { cases: cases.length, k: { min: Math.min(...ks), max: Math.max(...ks) }, passAll: cases.filter((c) => c.passAll).length, byKind: { review: kind('review'), triage: kind('triage') },
    passRate: clusteredInterval(cases.flatMap((c) => c.trials.map((t) => ({ score: t.passed ? 1 : 0, cluster: c.id }))), minSample) };
};
const mean = (xs: number[]) => xs.reduce((a, x) => a + x, 0) / xs.length;

/** The reports grouped into runs that can be compared (ADR 0018: "prior comparable runs (same repository class, model and task contract)"): same configuration key, model, set name and set contents; each group oldest first, groups in order of first report. */
export function comparableRuns(records: readonly ReportRecord[]): ReportRecord[][] {
  const groups = new Map<string, ReportRecord[]>();
  for (const r of [...records].sort((a, b) => a.at - b.at)) {
    const rep = r.report; if (!rep || !Array.isArray(rep.results) || typeof rep.set !== 'string') continue;
    const sha = (rep as { execution?: { setSha256?: unknown } }).execution?.setSha256; const key = JSON.stringify([rep.configurationKey?.digest ?? null, rep.model ?? null, rep.set, typeof sha === 'string' ? sha : null]);
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.values()];
}

/** One scorecard per (configuration, set, set contents), in order of first report. A report with no configuration key is grouped by its model id alone and says so (`configuration: null`). Reports of one set name whose
 *  contents differ (another `setSha256`) are different scorecards: their cases are not the same cases. */
export function modelScorecards(records: readonly ReportRecord[], o: { minSample: number | undefined; graduateAfterPasses: number | undefined }): ModelScore[] {
  return comparableRuns(records).map((rs): ModelScore => {
    const first = rs[0].report; const sha = (first as { execution?: { setSha256?: unknown } }).execution?.setSha256; const byCase = new Map<string, CaseScore & { costs: Cost[] }>();
    for (const r of rs) for (const c of r.report.results) {
      if (!ran(c)) continue; let s = byCase.get(c.id); if (!s) { s = { id: c.id, kind: c.kind, tier: c.tier ?? null, trials: [], passes: 0, passAll: false, costs: [] }; byCase.set(c.id, s); }
      if (c.tier) s.tier = c.tier;   // the newest report's tier stands: a case that graduated is scored as what it is now
      const passed = casePassed(c); s.trials.push({ file: r.file, passed }); if (passed) s.passes++;
      if (c.sessions?.length) s.costs.push({ modelTurns: c.sessions.reduce((a, x) => a + x.modelTurns, 0), toolCalls: c.sessions.reduce((a, x) => a + x.toolCalls, 0), wallMs: c.sessions.reduce((a, x) => a + x.wallMs, 0) });
    }
    const cases = [...byCase.values()].map(({ costs, ...s }): CaseScore => ({ ...s, passAll: s.trials.length > 0 && s.passes === s.trials.length, ...(costs.length ? { cost: { modelTurns: mean(costs.map((x) => x.modelTurns)), toolCalls: mean(costs.map((x) => x.toolCalls)), wallMs: mean(costs.map((x) => x.wallMs)) } } : {}) }));
    const of = (t: CaseTier | null) => cases.filter((c) => c.tier === t); const reg = of('regression'); const cap = of('capability'); const n = o.graduateAfterPasses;
    const graduation: Graduation = n === undefined ? { insufficient: true, reason: 'no graduation count configured (scorecard.graduateAfterPasses)' } : { after: n, ready: cap.filter((c) => c.trials.length >= n && c.trials.slice(-n).every((t) => t.passed)).map((c) => c.id) };
    return { model: first.model ?? null, configuration: first.configurationKey?.digest ?? null, configurationText: first.configurationKey ? configurationKeyText(first.configurationKey) : null, set: first.set, setSha256: typeof sha === 'string' ? sha : null, synthetic: rs.some((r) => r.report.synthetic),
      reports: rs.map((r) => r.file), cases, regression: tierScore(reg, o.minSample), capability: tierScore(cap, o.minSample), unassigned: tierScore(of(null), o.minSample),
      regressionDrops: reg.filter((c) => !c.passAll).map((c) => ({ id: c.id, kind: c.kind, passes: c.passes, trials: c.trials.length, failedIn: c.trials.filter((t) => !t.passed).map((t) => t.file) })), graduation,
      regressionAtCeiling: reg.length > 0 && reg.every((c) => c.passAll) };
  });
}

/** The breach a model scorecard feeds to W-40 (owner decision 2026-12-06 on issue 102: the existing `model-pause` intent with its own trigger string): the fields `pauseIntent` (merge/model-pause.ts) takes. One breach when a
 *  regression case dropped AND the configuration lists `model-regression` in `scorecard.pauses`; with no `pauses` configured nothing can pause. A scorecard with no named model, or of a synthetic set, never pauses. Nothing is submitted here. */
export const MODEL_REGRESSION = 'model-regression';
export function regressionBreaches(scores: readonly ModelScore[], pauses: readonly string[] | undefined): ScorecardBreach[] {
  if (!pauses?.includes(MODEL_REGRESSION)) return [];
  return scores.filter((s) => s.model && !s.synthetic && s.regressionDrops.length).map((s) => ({ model: s.model as string, trigger: `model-scorecard:${MODEL_REGRESSION}`,
    reason: `${s.regressionDrops.length} regression case(s) of set "${s.set}" failed at least one trial`, evidence: s.regressionDrops.map((d) => `${d.id}: passed ${d.passes} of ${d.trials} trial(s); failed in ${d.failedIn.join(', ')}`) }));
}

/** Two scorecards on the same cases (ADR 0018: "Model comparisons use paired differences on the same cases"; decided 2026-11-28: cost "uses only the cases both passed, and shows how many those were").
 *  `passRate` is the mean over shared cases of (a's share of trials passed minus b's), with a 95% interval clustered by case. Cost is the mean per trial over the cases both passed in every trial. */
export interface Comparison { a: string; b: string; set: string; sharedCases: number; passRate: Interval | Insufficient; cost: { bothPassed: number; a: Cost; b: Cost } | Insufficient }
export function compareScores(a: ModelScore, b: ModelScore, minSample: number | undefined): Comparison | Insufficient {
  if (a.set !== b.set || a.setSha256 === null || a.setSha256 !== b.setSha256) return { insufficient: true, reason: 'the two scorecards are not on the same set contents' };
  const bs = new Map(b.cases.map((c) => [c.id, c])); const pairs = a.cases.flatMap((x) => { const y = bs.get(x.id); return y && x.trials.length && y.trials.length ? [[x, y] as const] : []; });
  const both = pairs.filter(([x, y]) => x.passAll && y.passAll && x.cost && y.cost); const side = (i: 0 | 1): Cost => ({ modelTurns: mean(both.map((p) => p[i].cost!.modelTurns)), toolCalls: mean(both.map((p) => p[i].cost!.toolCalls)), wallMs: mean(both.map((p) => p[i].cost!.wallMs)) });
  const name = (s: ModelScore) => s.configurationText ?? s.model ?? 'model not recorded';
  return { a: name(a), b: name(b), set: a.set, sharedCases: pairs.length, passRate: clusteredInterval(pairs.map(([x, y]) => ({ score: x.passes / x.trials.length - y.passes / y.trials.length, cluster: x.id })), minSample),
    cost: both.length ? { bothPassed: both.length, a: side(0), b: side(1) } : { insufficient: true, reason: 'no case was passed in every trial by both with session use recorded' } };
}
/** Every pair of scorecards that share set contents, in order. */
export function comparisons(scores: readonly ModelScore[], minSample: number | undefined): Comparison[] {
  const out: Comparison[] = []; for (let i = 0; i < scores.length; i++) for (let j = i + 1; j < scores.length; j++) { const c = compareScores(scores[i], scores[j], minSample); if (!('insufficient' in c)) out.push(c); } return out;
}

const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;
const rateText = (r: Interval | Insufficient) => ('insufficient' in r ? `pass rate: insufficient data (${r.reason})` : `pass rate ${pct(r.mean)} of ${r.n} trial(s), 95% interval ${pct(r.lo)} to ${pct(r.hi)}`);
const tierText = (name: string, t: TierScore | null) => (t ? `  ${name}: ${t.cases} case(s), ${t.k.min === t.k.max ? `${t.k.min} trial(s) each` : `${t.k.min} to ${t.k.max} trials each`}; every trial passed (pass^k) on ${t.passAll} of ${t.cases}${t.byKind.review.cases ? `; review cases, which decide auto-merge: ${t.byKind.review.passAll} of ${t.byKind.review.cases}` : ''}; ${rateText(t.passRate)}` : `  ${name}: no case`);
const round = (c: Cost) => `${Math.round(c.modelTurns * 10) / 10} model turns, ${Math.round(c.toolCalls * 10) / 10} tool calls, ${Math.round(c.wallMs / 100) / 10} s`;
/** The lines `warden metrics` shows. */
export function modelScorecardLines(scores: readonly ModelScore[], compared: readonly Comparison[], breaches: readonly ScorecardBreach[]): string[] {
  if (!scores.length) return ['model scorecard: no replay report recorded'];
  return ['model scorecard (one per configuration and set; each replay report is one trial):', ...scores.flatMap((s) => [
    ` ${s.configurationText ?? `model ${s.model ?? 'not recorded'} (configuration not recorded)`} on "${s.set}"${s.synthetic ? ' (SYNTHETIC set)' : ''}: ${s.reports.length} report(s)`,
    tierText('regression set', s.regression), tierText('capability set', s.capability), ...(s.unassigned ? [tierText('cases with no tier', s.unassigned)] : []),
    ...(s.regressionDrops.length ? [`  REGRESSION: ${s.regressionDrops.map((d) => `${d.id} passed ${d.passes} of ${d.trials}`).join('; ')}`] : []),
    ...(s.regressionAtCeiling ? ['  the regression set passed every trial: add new cases (ADR 0018)'] : []),
    ...(s.capability ? ['insufficient' in s.graduation ? `  capability cases ready for the regression set: not judged (${s.graduation.reason})` : `  capability cases ready for the regression set (passed the latest ${s.graduation.after} trials): ${s.graduation.ready.join(', ') || 'none'}`] : [])]),
    ...compared.flatMap((c) => [` paired on "${c.set}", ${c.sharedCases} shared case(s): [${c.a}] minus [${c.b}]: ${'insufficient' in c.passRate ? `insufficient data (${c.passRate.reason})` : `pass rate difference ${pct(c.passRate.mean)}, 95% interval ${pct(c.passRate.lo)} to ${pct(c.passRate.hi)}`}`,
      'insufficient' in c.cost ? `  cost: not compared (${c.cost.reason})` : `  cost on the ${c.cost.bothPassed} case(s) both passed in every trial, mean per trial: ${round(c.cost.a)} against ${round(c.cost.b)}`]),
    ...breaches.map((b) => ` would pause ${b.model} (${b.trigger}): ${b.reason}; not submitted by this report (submit with \`warden model-pause raise\`)`)];
}

/** The weighted, robust process scorecard wired to data (W-41, issue 101; ADR 0018 "Weighted, robust scorecard"). The statistics are metrics/scorecard.ts; this feeds them the replay reports, the "synthetic work" the ADR names for low volume.
 *  The rates Warden records per run today are replay rates, so those are the metrics. One scorecard per group of comparable runs; the newest report is the run being judged.
 *  What ADR 0018 leaves to the caller is fixed here and said in the output, never hidden:
 *  - baseline: the values of the `scorecard.baselineRuns` reports before the newest one. Unset: no baseline, and the card says so.
 *  - p-chart: centre from those baseline reports, limits for the newest report's own size.
 *  - the two windows on a configured limit: the pooled rate over the newest `baselineRuns` reports (long) and over the newest `shortWindowRuns` reports (short), each compared with the limit. A limit with either window unset is never breached.
 *  - EWMA: mean and sample standard deviation of the baseline reports' rates; the series is those rates followed by the newest. Needs `scorecard.ewma.lambda` and `L` and two baseline reports.
 *  `scorecard.minSample` counts cases. */
export const PROCESS_METRICS: ReadonlyArray<{ id: string; direction: Direction; what: string; of: (r: CaseResult) => boolean; hit: (r: CaseResult) => boolean }> = [
  { id: 'replay-accepted', direction: 'higher-better', what: 'cases whose result was accepted', of: () => true, hit: (r) => r.outcome === 'accepted' },
  { id: 'replay-triage-agreement', direction: 'higher-better', what: 'triage cases accepted and matched', of: (r) => r.kind === 'triage', hit: casePassed },
  { id: 'replay-review-pass', direction: 'higher-better', what: 'review cases accepted with every known defect found and no false finding', of: (r) => r.kind === 'review', hit: casePassed }];
export interface ProcessMetric extends JudgedMetric { what: string; runs: number; baselineRuns: number; chart: PChartPoint | Insufficient; drift: EwmaPoint | Insufficient; windows: { long: WindowVerdict; short: WindowVerdict } | null }
export interface ProcessScore { model: string | null; configuration: string | null; configurationText: string | null; set: string; synthetic: boolean; reports: string[]; judged: string; metrics: ProcessMetric[]; /** A summary, never a gate (ADR 0018). */ composite: Composite | Insufficient; breaches: ScorecardBreach[] }

export function processScorecards(records: readonly ReportRecord[], cfg: ScorecardConfig): ProcessScore[] {
  const why = (reason: string): Insufficient => ({ insufficient: true, reason });
  return comparableRuns(records).map((rs): ProcessScore => {
    const first = rs[0].report; const model = first.model ?? null; const synthetic = rs.some((r) => r.report.synthetic);
    const metrics = PROCESS_METRICS.flatMap((m): ProcessMetric[] => {
      const runs = rs.map((r) => { const cs = r.report.results.filter((c) => ran(c) && m.of(c)); const items: ScoredItem[] = cs.map((c) => ({ score: m.hit(c) ? 1 : 0, cluster: c.id })); return { items, n: items.length, events: items.filter((i) => i.score === 1).length }; }).filter((r) => r.n > 0);
      if (!runs.length) return [];
      const rate = (r: { events: number; n: number }) => r.events / r.n; const cur = runs[runs.length - 1]; const prior = runs.slice(0, -1); const base = cfg.baselineRuns === undefined ? [] : prior.slice(-cfg.baselineRuns);
      const noBase = cfg.baselineRuns === undefined ? 'no baseline window configured (scorecard.baselineRuns)' : 'no earlier comparable run';
      const limit = cfg.limits?.[m.id]; const pooled = (xs: typeof runs): WindowVerdict => { const n = xs.reduce((a, r) => a + r.n, 0); const p = xs.reduce((a, r) => a + r.events, 0) / n; return lowVolume(n, cfg.minSample) ?? { out: m.direction === 'higher-better' ? p < (limit as number) : p > (limit as number) }; };
      const windows = limit === undefined ? null : cfg.baselineRuns === undefined || cfg.shortWindowRuns === undefined ? { long: why('no long window configured (scorecard.baselineRuns)'), short: why('no short window configured (scorecard.shortWindowRuns)') } : { long: pooled(runs.slice(-cfg.baselineRuns)), short: pooled(runs.slice(-cfg.shortWindowRuns)) };
      const judged = judgeMetric({ id: m.id, direction: m.direction, weight: cfg.weights?.[m.id], limit }, { current: cur.items, baseline: base.map(rate), previous: prior.length ? rate(prior[prior.length - 1]) : undefined, ...(windows ? { windows } : {}), minSample: cfg.minSample });
      const chart = base.length ? pChart(base, cur, cfg.minSample) : why(noBase);
      const rates = base.map(rate); const mu = rates.reduce((a, x) => a + x, 0) / (rates.length || 1); const lam = cfg.ewma?.lambda; const L = cfg.ewma?.L;
      const series = lam === undefined || L === undefined ? why('EWMA not configured (scorecard.ewma.lambda and scorecard.ewma.L)') : rates.length < 2 ? why(base.length ? 'fewer than 2 baseline runs' : noBase)
        : ewma([...rates, rate(cur)], { mu, sigma: Math.sqrt(rates.reduce((a, x) => a + (x - mu) ** 2, 0) / (rates.length - 1)), lambda: lam, L, baselineN: base.reduce((a, r) => a + r.n, 0), minSample: cfg.minSample });
      return [{ ...judged, what: m.what, runs: runs.length, baselineRuns: base.length, chart, drift: 'insufficient' in series ? series : series.points[series.points.length - 1], windows }];
    });
    return { model, configuration: first.configurationKey?.digest ?? null, configurationText: first.configurationKey ? configurationKeyText(first.configurationKey) : null, set: first.set, synthetic, reports: rs.map((r) => r.file), judged: rs[rs.length - 1].file, metrics, composite: composite(metrics),
      breaches: model && !synthetic ? breachesToPause(metrics, { model, pauses: cfg.pauses }) : [] };
  });
}

const num = (x: number) => String(Math.round(x * 1000) / 1000);
/** The lines `warden metrics` shows. Every number has its interval or an "insufficient data" label (issue 101 acceptance). */
export function processScorecardLines(scores: readonly ProcessScore[]): string[] {
  if (!scores.length) return ['process scorecard: no replay report recorded'];
  return ['process scorecard (replay rates of the newest report against earlier comparable ones; the composite is a summary, never a gate):', ...scores.flatMap((s) => [
    ` ${s.configurationText ?? `model ${s.model ?? 'not recorded'} (configuration not recorded)`} on "${s.set}"${s.synthetic ? ' (SYNTHETIC set)' : ''}: judging ${s.judged}, ${s.reports.length} report(s) on record`,
    ...s.metrics.flatMap((m) => [
      `  ${m.id} (${m.what}; higher is better): ${'insufficient' in m.reading ? `insufficient data (${m.reading.reason})` : `${pct(m.reading.mean)} of ${m.reading.n}, 95% interval ${pct(m.reading.lo)} to ${pct(m.reading.hi)}`}${m.previous === undefined ? '; no previous run' : `; previous run ${pct(m.previous)}`}; weight ${m.weight ?? 'not configured'}; limit ${m.limit === undefined ? 'not configured' : `${num(m.limit)}: ${m.breached ? 'BREACHED in both windows' : m.windows && 'insufficient' in m.windows.long ? `not judged (${m.windows.long.reason})` : m.windows && 'insufficient' in m.windows.short ? `not judged (${m.windows.short.reason})` : 'not breached'}`}`,
      `   baseline: ${m.baseline ? `median ${pct(m.baseline.median)}, MAD ${pct(m.baseline.mad)} over ${m.baselineRuns} run(s); modified z ${m.z.defined ? `${num(m.z.m)}${m.z.outlier ? ' (OUTLIER, beyond 3.5)' : ''}` : `undefined (${m.z.reason})`}` : `none (${'insufficient' in m.chart ? m.chart.reason : 'no earlier comparable run'})`}; p-chart: ${'insufficient' in m.chart ? `insufficient data (${m.chart.reason})` : `centre ${pct(m.chart.centre)}, limits ${pct(m.chart.lcl)} to ${pct(m.chart.ucl)}: ${m.chart.out ? 'OUTSIDE' : 'inside'}`}; EWMA: ${'insufficient' in m.drift ? `insufficient data (${m.drift.reason})` : `${pct(m.drift.z)}, limits ${pct(m.drift.lcl)} to ${pct(m.drift.ucl)}: ${m.drift.out ? 'OUTSIDE' : 'inside'}`}`]),
    `  composite: ${'insufficient' in s.composite ? `not shown (${s.composite.reason})` : `${num(s.composite.value)} from ${s.composite.terms.map((t) => `${t.id} ${num(t.weight)} x ${num(t.value)}`).join(', ')}; against the previous run: ${s.composite.verdict}; under equal weights: ${s.composite.equalWeightsVerdict}${s.composite.orderingChangesUnderEqualWeights ? ' (the verdict CHANGES under equal weights)' : ''}${s.composite.unweighted.length ? `; no weight configured for ${s.composite.unweighted.join(', ')}` : ''}`}`,
    ...s.breaches.map((b) => `  would pause ${b.model} (${b.trigger}): ${b.reason}; submit with \`warden model-pause raise\``)])];
}
