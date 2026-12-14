import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { cliEnv } from './cli-env.ts';
import { InstanceStorage } from '../src/storage/instance.ts';
import { casePassed, compareScores, comparisons, modelScorecardLines, modelScorecards, processScorecardLines, processScorecards, regressionBreaches, MODEL_REGRESSION } from '../src/metrics/model-scorecard.ts';
import type { ReportRecord } from '../src/metrics/model-scorecard.ts';
import type { StoredReport } from '../src/metrics/pilot.ts';
import type { CaseResult } from '../src/replay/replay.ts';
import { configurationKey } from '../src/config/profile.ts';
import { pauseIntent } from '../src/merge/model-pause.ts';

// ADR 0018 "Model scorecard" (decided 2026-11-27). Each replay report of one configuration on one set is one trial.
const KEY = (effort: 'high' | 'low') => configurationKey({ model: 'm1', harnessName: 'opencode', harnessVersion: '2.4.1', profile: { reasoning: { effort, sentVia: 'reasoning_effort' } } });
const tri = (id: string, matched: boolean, tier?: 'regression' | 'capability', turns = 10): CaseResult => ({ id, kind: 'triage', outcome: 'accepted', matched, ...(tier ? { tier } : {}), sessions: [{ modelTurns: turns, toolCalls: turns * 2, wallMs: turns * 1000, outcome: 'completed' }] });
const rev = (id: string, hits: number, expected: number, falsePositives: number, tier?: 'regression' | 'capability'): CaseResult => ({ id, kind: 'review', outcome: 'accepted', hits, expected, findings: hits + falsePositives, falsePositives, ...(tier ? { tier } : {}) });
const REPORT = (results: CaseResult[], over: Partial<StoredReport> & { sha?: string } = {}): StoredReport => ({ set: 'curated-1', curatedBy: 'agent-decided', synthetic: false, cases: results.length, prs: results.filter((r) => r.kind === 'review').length, issues: results.filter((r) => r.kind === 'triage').length, model: 'm1', configurationKey: KEY('high'), results,
  metrics: { acceptedRate: 1, recall: null, falsePositiveRate: null, triageAccuracy: 1, blockingAgreement: null, triageAgreement: { num: 1, den: 1 }, blockingFindingsAssessed: 0, criticalDetected: { num: 0, den: 0, missed: [] } },
  qualification: { qualified: false, reasons: ['too few cases'], thresholds: { minPrs: 20, minIssues: 20, minBlockingAgreement: 0.9, minTriageAgreement: 0.9, minBlockingFindings: 10, minAcceptedRate: 0.9 } }, activation: 'not performed: a separate, explicit owner step', ...({ execution: { setSha256: over.sha ?? 'sha-a' } } as object), ...over });
const rec = (i: number, report: StoredReport): ReportRecord => ({ file: `report-${i}.json`, at: i, report });
const NONE = { minSample: undefined, graduateAfterPasses: undefined };

test('a case passes when its result was accepted and right: triage matched; review found every known defect with no false finding and the mutation check as expected', () => {
  assert.equal(casePassed(tri('t', true)), true); assert.equal(casePassed(tri('t', false)), false); assert.equal(casePassed({ ...tri('t', true), outcome: 'rejected' }), false);
  assert.equal(casePassed(rev('r', 2, 2, 0)), true); assert.equal(casePassed(rev('r', 1, 2, 0)), false, 'a known defect missed'); assert.equal(casePassed(rev('r', 2, 2, 1)), false, 'a false finding'); assert.equal(casePassed(rev('r', 0, 0, 0)), true, 'a clean case with no finding');
  assert.equal(casePassed({ ...rev('r', 0, 0, 0), mutation: { expected: 'fails', got: 'passes' as never, matched: false, survivors: [], note: '' } }), false);
});

test('pass^k: a case counts only when every trial passed; regression drops are named; a regression set at 100% is flagged; cases with no tier are scored apart', () => {
  const trial = (r1: boolean, c1: boolean, c2: boolean, rr: number) => REPORT([tri('reg-1', r1, 'regression'), tri('reg-2', true, 'regression'), rev('reg-r', rr, 1, 0, 'regression'), tri('cap-1', c1, 'capability'), tri('cap-2', c2, 'capability'), tri('none-1', true)]);
  const [s] = modelScorecards([rec(1, trial(true, false, true, 1)), rec(2, trial(false, true, true, 1)), rec(3, trial(true, true, true, 1))], NONE);
  assert.equal(s.model, 'm1'); assert.equal(s.configuration, KEY('high').digest); assert.match(s.configurationText!, /effort high/); assert.deepEqual(s.reports, ['report-1.json', 'report-2.json', 'report-3.json']); assert.equal(s.setSha256, 'sha-a');
  assert.deepEqual({ cases: s.regression!.cases, k: s.regression!.k, passAll: s.regression!.passAll, byKind: s.regression!.byKind }, { cases: 3, k: { min: 3, max: 3 }, passAll: 2, byKind: { review: { cases: 1, passAll: 1 }, triage: { cases: 2, passAll: 1 } } });
  assert.deepEqual(s.regressionDrops, [{ id: 'reg-1', kind: 'triage', passes: 2, trials: 3, failedIn: ['report-2.json'] }]); assert.equal(s.regressionAtCeiling, false);
  assert.equal(s.capability!.passAll, 1); assert.equal(s.unassigned!.cases, 1); assert.equal(s.unassigned!.passAll, 1);
  assert.deepEqual(s.regression!.passRate, { insufficient: true, reason: 'no minimum sample configured' }, 'no minimum sample is picked here'); assert.deepEqual(s.graduation, { insufficient: true, reason: 'no graduation count configured (scorecard.graduateAfterPasses)' });
  const [t] = modelScorecards([rec(1, trial(true, false, true, 1)), rec(2, trial(false, true, true, 1)), rec(3, trial(true, true, true, 1))], { minSample: 5, graduateAfterPasses: 2 });
  const pr = t.regression!.passRate as { n: number; mean: number; lo: number; hi: number }; assert.equal(pr.n, 9); assert.ok(Math.abs(pr.mean - 8 / 9) < 1e-9); assert.ok(pr.lo < pr.mean && pr.hi > pr.mean);
  assert.deepEqual(t.graduation, { after: 2, ready: ['cap-1', 'cap-2'] }, 'cap-1 failed the first trial and passed the latest two');
  assert.deepEqual(modelScorecards([rec(1, trial(true, false, true, 1))], { minSample: 5, graduateAfterPasses: 2 })[0].graduation, { after: 2, ready: [] }, 'fewer trials than the count: not ready');
  const [c] = modelScorecards([rec(1, trial(true, true, true, 1)), rec(2, trial(true, true, true, 1))], NONE); assert.equal(c.regressionAtCeiling, true); assert.deepEqual(c.regressionDrops, []);
  const lines = modelScorecardLines([s], [], []).join('\n'); assert.match(lines, /regression set: 3 case\(s\), 3 trial\(s\) each; every trial passed \(pass\^k\) on 2 of 3; review cases, which decide auto-merge: 1 of 1; pass rate: insufficient data/); assert.match(lines, /REGRESSION: reg-1 passed 2 of 3/); assert.match(lines, /not judged \(no graduation count configured/);
  assert.match(modelScorecardLines([c], [], []).join('\n'), /the regression set passed every trial: add new cases/); assert.deepEqual(modelScorecardLines([], [], []), ['model scorecard: no replay report recorded']);
});

test('one scorecard per configuration and per set contents; a stopped case is no trial; a report with no configuration key is grouped by model and says so', () => {
  const a = REPORT([tri('x', true, 'regression')]); const low = REPORT([tri('x', true, 'regression')], { configurationKey: KEY('low') }); const other = REPORT([tri('x', false, 'regression')], { sha: 'sha-b' });
  const old = REPORT([tri('x', true)], { configurationKey: undefined }); const stopped = REPORT([{ id: 'x', kind: 'triage', outcome: 'not-run: stopped', matched: false, tier: 'regression' }]);
  const scores = modelScorecards([rec(5, stopped), rec(1, a), rec(2, low), rec(3, other), rec(4, old)], NONE); assert.equal(scores.length, 4);
  assert.deepEqual(scores[0].reports, ['report-1.json', 'report-5.json'], 'oldest first, whatever order they were given in'); assert.equal(scores[0].cases[0].trials.length, 1, 'the stopped run is not a trial of the case'); assert.equal(scores[0].regressionDrops.length, 0);
  assert.equal(scores[1].configuration, KEY('low').digest); assert.equal(scores[2].setSha256, 'sha-b'); assert.equal(scores[3].configuration, null); assert.match(modelScorecardLines([scores[3]], [], [])[1], /model m1 \(configuration not recorded\)/);
});

test('two configurations are compared by paired differences on shared cases, and on cost only over the cases both passed in every trial, with that count shown', () => {
  const hi = [rec(1, REPORT([tri('a', true, undefined, 10), tri('b', true, undefined, 20), tri('c', false, undefined, 2)])), rec(2, REPORT([tri('a', true, undefined, 14), tri('b', false, undefined, 20), tri('c', false, undefined, 2)]))];
  const lo = [rec(3, REPORT([tri('a', true, undefined, 6), tri('b', true, undefined, 8), tri('c', true, undefined, 30)], { configurationKey: KEY('low') }))];
  const scores = modelScorecards([...hi, ...lo], { minSample: 3, graduateAfterPasses: undefined }); const [c] = comparisons(scores, 3); assert.equal(c.sharedCases, 3);
  const pr = c.passRate as { n: number; mean: number }; assert.equal(pr.n, 3); assert.ok(Math.abs(pr.mean - (0 + -0.5 + -1) / 3) < 1e-9, 'a: 1, 0.5, 0; b: 1, 1, 1');
  assert.deepEqual(c.cost, { bothPassed: 1, a: { modelTurns: 12, toolCalls: 24, wallMs: 12000 }, b: { modelTurns: 6, toolCalls: 12, wallMs: 6000 } }, 'only case a was passed in every trial by both; c, cheap because it failed, is left out');
  assert.match(modelScorecardLines(scores, [c], []).join('\n'), /cost on the 1 case\(s\) both passed in every trial, mean per trial: 12 model turns, 24 tool calls, 12 s against 6 model turns, 12 tool calls, 6 s/);
  assert.deepEqual(comparisons(scores, undefined)[0].passRate, { insufficient: true, reason: 'no minimum sample configured' });
  const elsewhere = modelScorecards([rec(9, REPORT([tri('a', true)], { sha: 'sha-b', configurationKey: KEY('low') }))], NONE)[0]; assert.deepEqual(compareScores(scores[0], elsewhere, 3), { insufficient: true, reason: 'the two scorecards are not on the same set contents' });
});

test('a regression drop becomes a model-pause request only when the configuration lists model-regression in scorecard.pauses; a synthetic set never pauses; nothing is submitted', () => {
  const drop = modelScorecards([rec(1, REPORT([tri('reg-1', false, 'regression')]))], NONE); const synth = modelScorecards([rec(1, REPORT([tri('reg-1', false, 'regression')], { synthetic: true }))], NONE); const fine = modelScorecards([rec(1, REPORT([tri('reg-1', true, 'regression')]))], NONE);
  assert.deepEqual(regressionBreaches(drop, undefined), []); assert.deepEqual(regressionBreaches(drop, ['reverted-merges']), []); assert.deepEqual(regressionBreaches(synth, [MODEL_REGRESSION]), []); assert.deepEqual(regressionBreaches(fine, [MODEL_REGRESSION]), []);
  const [b] = regressionBreaches(drop, [MODEL_REGRESSION]); assert.equal(b.model, 'm1'); assert.equal(b.trigger, 'model-scorecard:model-regression'); assert.match(b.reason, /1 regression case\(s\) of set "curated-1" failed at least one trial/); assert.deepEqual(b.evidence, ['reg-1: passed 0 of 1 trial(s); failed in report-1.json']);
  const intent = pauseIntent({ repo: 'acme/widgets', controlIssue: 2, model: b.model, trigger: b.trigger, reason: b.reason, evidence: b.evidence, now: Date.parse('2026-12-11T00:00:00Z') }); assert.equal(intent.kind, 'model-pause', 'the breach has the fields the existing model-pause intent takes (owner decision 2026-12-06)');
  assert.match(modelScorecardLines(drop, [], [b]).join('\n'), /would pause m1 \(model-scorecard:model-regression\).*not submitted by this report/);
});

test('warden metrics shows the model scorecard from every replay report on record', async () => {
  const e = await cliEnv(); assert.match((await e.run('metrics')).out, /model scorecard: no replay report recorded/);
  const st = InstanceStorage.open(e.home, 'acme/widgets', { create: false }); mkdirSync(st.path('replay'), { recursive: true });
  writeFileSync(st.path('replay', 'report-2026-12-10T10-00-00-000Z.json'), JSON.stringify(REPORT([tri('reg-1', true, 'regression'), tri('cap-1', false, 'capability')])));
  writeFileSync(st.path('replay', 'report-2026-12-10T11-00-00-000Z.json'), JSON.stringify(REPORT([tri('reg-1', false, 'regression'), tri('cap-1', true, 'capability')])));
  const m = await e.json('metrics'); assert.equal(m.code, 0, m.out); const ms = m.data.modelScorecard; assert.equal(ms.scores.length, 1); assert.equal(ms.scores[0].regression.passAll, 0); assert.deepEqual(ms.scores[0].regressionDrops.map((d: { id: string }) => d.id), ['reg-1']); assert.deepEqual(ms.breaches, [], 'no pauses configured: nothing can pause');
  const text = (await e.run('metrics')).out; assert.match(text, /on "curated-1": 2 report\(s\)/); assert.match(text, /REGRESSION: reg-1 passed 1 of 2/); assert.match(text, /live rates per model and task contract/);
});

// W-41 (issue 101; ADR 0018 "Weighted, robust scorecard"): the statistics of metrics/scorecard.ts fed with replay rates. Acceptance: "Every number shown has its interval or an 'insufficient data' label."
const run = (i: number, triageRight: number, of = 10) => rec(i, REPORT(Array.from({ length: of }, (_, k) => tri(`t${k}`, k < triageRight))));
test('with nothing configured the process scorecard shows no number without a label: every reading, baseline, chart and the composite say what is missing', () => {
  const [s] = processScorecards([run(1, 8), run(2, 7)], {}); assert.equal(s.judged, 'report-2.json'); assert.deepEqual(s.metrics.map((m) => m.id), ['replay-accepted', 'replay-triage-agreement'], 'a metric with no case of its kind is left out');
  const m = s.metrics[1]; assert.deepEqual(m.reading, { insufficient: true, reason: 'no minimum sample configured' }); assert.equal(m.value, null); assert.equal(m.baseline, null); assert.equal(m.previous, 0.8); assert.equal(m.breached, false); assert.equal(m.windows, null);
  assert.deepEqual(m.chart, { insufficient: true, reason: 'no baseline window configured (scorecard.baselineRuns)' }); assert.deepEqual(m.drift, { insufficient: true, reason: 'EWMA not configured (scorecard.ewma.lambda and scorecard.ewma.L)' });
  assert.deepEqual(s.composite, { insufficient: true, reason: 'no metric has data' }); assert.deepEqual(s.breaches, []);
  const text = processScorecardLines([s]).join('\n'); assert.match(text, /replay-triage-agreement .*: insufficient data \(no minimum sample configured\); previous run 80%; weight not configured; limit not configured/); assert.match(text, /composite: not shown \(no metric has data\)/);
  assert.deepEqual(processScorecardLines([]), ['process scorecard: no replay report recorded']);
});

test('configured, the newest report is judged against the baseline reports before it: interval, median and MAD, modified z, p-chart, EWMA and a composite with its equal-weights twin', () => {
  const cfg = { minSample: 10, baselineRuns: 3, shortWindowRuns: 1, ewma: { lambda: 0.25, L: 3 }, weights: { 'replay-triage-agreement': 2 } };
  const [s] = processScorecards([run(1, 9), run(2, 9), run(3, 8), run(4, 7), run(5, 2)], cfg); const m = s.metrics.find((x) => x.id === 'replay-triage-agreement')!;
  const r = m.reading as { n: number; mean: number; lo: number; hi: number }; assert.equal(r.n, 10); assert.ok(Math.abs(r.mean - 0.2) < 1e-9); assert.ok(r.lo < 0.2 && r.hi > 0.2);
  assert.equal(m.baselineRuns, 3, 'the three reports before the newest; the first is outside the window'); assert.ok(Math.abs(m.baseline!.median - 0.8) < 1e-9); assert.ok(Math.abs(m.baseline!.mad - 0.1) < 1e-9); assert.ok(m.z.defined && m.z.outlier && m.z.m < -3.5, 'a fall from 80% to 20% is an outlier');
  const c = m.chart as { centre: number; lcl: number; out: boolean; n: number }; assert.ok(Math.abs(c.centre - 24 / 30) < 1e-9); assert.equal(c.n, 30); assert.equal(c.out, true); assert.ok(c.lcl > 0.2);
  const d = m.drift as { t: number; z: number; out: boolean }; assert.equal(d.t, 4, 'three baseline rates then the newest'); assert.equal(d.out, true); assert.equal(m.previous, 0.7); assert.equal(m.breached, false, 'no limit configured: never a breach');
  const comp = s.composite as { verdict: string; equalWeightsVerdict: string; unweighted: string[]; terms: Array<{ id: string }> }; assert.equal(comp.verdict, 'worse'); assert.equal(comp.equalWeightsVerdict, 'worse'); assert.deepEqual(comp.unweighted, ['replay-accepted']); assert.deepEqual(comp.terms.map((t) => t.id), ['replay-triage-agreement']);
  const text = processScorecardLines([s]).join('\n'); assert.match(text, /20% of 10, 95% interval .*; previous run 70%; weight 2; limit not configured/); assert.match(text, /baseline: median 80%, MAD 10% over 3 run\(s\); modified z -[\d.]+ \(OUTLIER, beyond 3\.5\); p-chart: centre 80%, limits .*: OUTSIDE; EWMA: .*: OUTSIDE/); assert.match(text, /no weight configured for replay-accepted/);
  assert.deepEqual((processScorecards([run(1, 9)], cfg)[0].metrics[1].chart), { insufficient: true, reason: 'no earlier comparable run' });
});

test('a configured limit is breached only when the long and the short window both show it, and a breach pauses only for a metric listed in scorecard.pauses', () => {
  const base = { minSample: 10, baselineRuns: 4, limits: { 'replay-triage-agreement': 0.6 } }; const triage = (s: ReturnType<typeof processScorecards>) => s[0].metrics.find((x) => x.id === 'replay-triage-agreement')!;
  const noShort = triage(processScorecards([run(1, 2), run(2, 2)], base)); assert.equal(noShort.breached, false, 'a limit with a window unset is never breached'); assert.deepEqual(noShort.windows!.short, { insufficient: true, reason: 'no short window configured (scorecard.shortWindowRuns)' });
  assert.match(processScorecardLines(processScorecards([run(1, 2), run(2, 2)], base)).join('\n'), /limit 0\.6: not judged \(no long window configured/);
  const cfg = { ...base, shortWindowRuns: 1 };
  assert.equal(triage(processScorecards([run(1, 9), run(2, 9), run(3, 9), run(4, 2)], cfg)).breached, false, 'one bad run: the short window shows it, the long window (29 of 40) does not');
  assert.equal(triage(processScorecards([run(1, 2), run(2, 2), run(3, 2), run(4, 9)], cfg)).breached, false, 'recovered: the long window still shows it, the short one does not');
  const bad = [run(1, 2), run(2, 2), run(3, 2), run(4, 2)]; assert.equal(triage(processScorecards(bad, cfg)).breached, true); assert.deepEqual(processScorecards(bad, cfg)[0].breaches, [], 'not listed in scorecard.pauses');
  const [b] = processScorecards(bad, { ...cfg, pauses: ['replay-triage-agreement'] })[0].breaches; assert.equal(b.model, 'm1'); assert.equal(b.trigger, 'scorecard:replay-triage-agreement');
  assert.deepEqual(processScorecards(bad.map((r) => ({ ...r, report: { ...r.report, synthetic: true } })), { ...cfg, pauses: ['replay-triage-agreement'] })[0].breaches, [], 'a synthetic set never pauses');
  assert.equal(triage(processScorecards([run(1, 2, 4), run(2, 2, 4)], cfg)).breached, false, 'below the minimum sample there is no verdict');
});

test('warden metrics shows the process scorecard, and warden model-pause raise submits a pause for each breach, once (issue 101: "A limit breach feeds W-40")', async () => {
  const e = await cliEnv(); const st = InstanceStorage.open(e.home, 'acme/widgets', { create: false }); mkdirSync(st.path('replay'), { recursive: true });
  const bad = REPORT([...Array.from({ length: 10 }, (_, k) => tri(`t${k}`, false)), tri('reg-1', false, 'regression')]);
  writeFileSync(st.path('replay', 'report-2026-12-10T10-00-00-000Z.json'), JSON.stringify(bad)); writeFileSync(st.path('replay', 'report-2026-12-10T11-00-00-000Z.json'), JSON.stringify(bad));
  let r = await e.json('model-pause', 'raise'); assert.equal(r.code, 0, r.out); assert.deepEqual(r.data.raised, []); assert.match((await e.run('model-pause', 'raise')).out, /no metric is listed in scorecard\.pauses, so nothing can pause/);
  e.write('.github/warden.yml', e.read('.github/warden.yml') + '\nscorecard:\n  minSample: 10\n  baselineRuns: 2\n  shortWindowRuns: 1\n  limits:\n    replay-triage-agreement: 0.9\n  pauses:\n    - replay-triage-agreement\n    - model-regression\n');
  const m = await e.json('metrics'); assert.equal(m.code, 0, m.out); assert.equal(m.data.processScorecard[0].breaches.length, 1); assert.match((await e.run('metrics')).out, /replay-triage-agreement .*limit 0\.9: BREACHED in both windows/);
  r = await e.json('model-pause', 'raise', '--drain'); assert.equal(r.code, 0, r.out); assert.deepEqual(r.data.raised.map((b: { model: string; trigger: string }) => [b.model, b.trigger]), [['m1', 'scorecard:replay-triage-agreement']]); assert.match(r.data.skipped[0], /model-scorecard:model-regression.*requested by this command for another breach/);
  const listed = await e.json('model-pause', 'list'); assert.deepEqual(listed.data.paused.map((p: { model: string; trigger: string }) => [p.model, p.trigger]), [['m1', 'scorecard:replay-triage-agreement']]);
  r = await e.json('model-pause', 'raise'); assert.deepEqual(r.data.raised, []); assert.equal(r.data.skipped.length, 2); assert.match(r.data.skipped[0], /already paused/);
});
