import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { loadConfigs, openBackend, openStorage } from './common.ts';
import type { Ctx, Result } from './common.ts';
import { latestReplayFile } from '../metrics/pilot.ts';
import type { StoredReport } from '../metrics/pilot.ts';
import { LEDGER_MARK, parseLedger } from '../writer/protocol.ts';
import type { Ledger } from '../state/model.ts';
import { isControlLedger } from '../state/model.ts';
import { redact } from '../util.ts';
import { PROMOTION, promotionMet, readTally } from '../verify/holdout.ts';
import { loopReplayLine, replayLoops } from '../replay/loop.ts';
import type { ImplRecord } from '../implement/slice.ts';
import { disputeLine, readDisputeTrial } from '../implement/dispute-trial.ts';
import { problemMetricLines, problemMetrics, readMarks, readProblems } from '../runner/environment-problem.ts';
import { comparisons, modelScorecardLines, modelScorecards, processScorecardLines, processScorecards, regressionBreaches } from '../metrics/model-scorecard.ts';
import { readReplayReports } from '../merge/model-pause.ts';

/** PRD section 11 (owner ruling 2026-11-27): the on-demand metrics report. `warden status` shows only the pilot gate, the must-be-zero counters and the measured budgets; everything else of the
 *  tracking list is here. Only what Warden actually records is reported; the rest is listed as not tracked, never filled with an estimate. */
export const NOT_TRACKED = ['assignment-to-ready, active execution, review wait, CI wait and fix time separately', 'claim, takeover and extension outcomes', 'auto-merge and human-escalation rates', 'maintainer effort and maintainer decisions per completed item',
  'escapes, reverts and escaped defects after merge', 'duplicate review attempts versus accepted duplicates', 'operation recovery', 'local tokens and resource usage (no source in a session result)', 'code-lookup quality and overhead',
  'time to first response and distinct returning contributors', 'mutation score and survivors, frozen-test violations', 'boundary-change escalations', 'how often review ran on the same model family as the writer', 'live rates per model and task contract (maintainer overrides, findings dismissed or acted on, abstentions, rework loops, reverted merges); the process scorecard is fed replay rates only'];
const days = (ms: number) => Math.round((ms / 86_400_000) * 10) / 10;

export async function metrics(c: Ctx): Promise<Result> {
  const cfgs = loadConfigs(c); if (!('warden' in cfgs)) return { code: 1, data: { errors: cfgs.errors }, text: 'metrics: configuration invalid:\n' + cfgs.errors.join('\n') };
  const cfg = cfgs.warden; const now = c.now(); let st; try { st = openStorage(c, cfg.repository); } catch (e) { return { code: 1, data: { error: String(e) }, text: `metrics: ${(e as Error).message}` }; }
  const out: Record<string, unknown> = { repository: cfg.repository, at: new Date(now).toISOString() }; const lines = [`warden metrics for ${cfg.repository} (${out.at})`];
  const file = latestReplayFile(st.path('replay')); let rep: StoredReport | null = null; if (file) { try { rep = JSON.parse(readFileSync(file, 'utf8')) as StoredReport; } catch { rep = null; } }
  if (rep) {
    const m = rep.metrics; const misses = rep.results.filter((r) => (r.kind === 'review' && ((r.expected ?? 0) > (r.hits ?? 0) || (r.falsePositives ?? 0) > 0 || r.outcome !== 'accepted')) || (r.kind === 'triage' && !r.matched)).map((r) => ({ id: r.id, kind: r.kind, outcome: r.outcome, ...(r.reason ? { reason: r.reason } : {}) }));
    out.replay = { file, set: rep.set, model: rep.model ?? null, acceptedRate: m.acceptedRate, recall: m.recall, falsePositiveRate: m.falsePositiveRate, triageAccuracy: m.triageAccuracy, misses };
    lines.push(`replay "${rep.set}" (model ${rep.model ?? 'not recorded'}): accepted ${Math.round(m.acceptedRate * 100)}%; recall ${m.recall === null ? 'n/a' : Math.round(m.recall * 100) + '%'}; false-finding rate ${m.falsePositiveRate === null ? 'n/a' : Math.round(m.falsePositiveRate * 100) + '%'}; triage accuracy ${m.triageAccuracy === null ? 'n/a' : Math.round(m.triageAccuracy * 100) + '%'}`, `  misses and disagreements: ${misses.length ? misses.map((x) => `${x.id} (${x.outcome})`).join(', ') : 'none'}`);
  } else { out.replay = null; lines.push('replay: no report recorded yet'); }
  const be = openBackend(c, cfg); const store = be.open('operator');
  if (!store) { out.remote = { reachable: false, reason: be.unavailable }; lines.push(`remote: unreachable (${be.unavailable}); state counts and review provenance are unknown`); }
  else try {
    const states: Record<string, { n: number; oldestDays: number }> = {}; const byModel: Record<string, number> = {}; let reviewed = 0; let unrecorded = 0;
    for (const it of await store.listIssues({ state: 'open' })) {
      if ([cfg.inbox.inboxIssue, cfg.inbox.controlIssue].includes(it.number)) continue;
      const lc = (await store.listComments(it.number)).find((x) => x.body.startsWith(LEDGER_MARK)); const l = lc ? (parseLedger(lc.body) as Ledger | null) : null; if (!l || isControlLedger(l)) continue;
      const key = `${l.kind}:${l.state}`; const age = days(now - Date.parse(it.createdAt ?? new Date(now).toISOString())); const s = states[key] ?? { n: 0, oldestDays: 0 }; s.n++; s.oldestDays = Math.max(s.oldestDays, age); states[key] = s;
      if (l.review) { reviewed++; const p = l.review.provenance; if (p) { const k = `${p.model} @ ${p.tier}`; byModel[k] = (byModel[k] ?? 0) + 1; } else unrecorded++; }
    }
    out.remote = { reachable: true, states, reviewsByModelAndTier: byModel, reviewsWithoutProvenance: unrecorded, reviewsRecorded: reviewed };
    lines.push(`open items by state (count, oldest in days): ${Object.entries(states).map(([k, v]) => `${k} ${v.n} (${v.oldestDays}d)`).join('; ') || 'none'}`, `accepted reviews recorded on open items: ${reviewed}; by model and tier: ${Object.entries(byModel).map(([k, v]) => `${k} ${v}`).join('; ') || 'none'}${unrecorded ? `; ${unrecorded} without provenance (recorded before it existed)` : ''}`);
  } catch (e) { out.remote = { reachable: false, reason: redact(String((e as Error).message)) }; lines.push('remote: unreachable; state counts and review provenance are unknown'); }
  // The hidden-checks pilot (ADR 0016): runs from the local tally, verdicts from the PR ledgers. Promotion to a gate is the owner's call; this only shows the evidence against the bar he ruled.
  const runs = readTally(st.path('holdouts', 'pilot.json')); let catches = 0; let wrong = 0; let unjudged = 0; let verdictSource = 'not read (the remote is unreachable)';
  if (store) try { verdictSource = 'every pull request ledger'; for (const it of await store.listIssues({ state: 'all' })) { if (!it.isPr) continue; const lc = (await store.listComments(it.number)).find((x) => x.body.startsWith(LEDGER_MARK)); const l = lc ? (parseLedger(lc.body) as Ledger | null) : null; if (!l?.holdout) continue; for (const r of l.holdout.results) { if (r.pass) continue; const v = l.holdout.verdicts?.[r.id]?.verdict; if (v === 'defect') catches++; else if (v === 'wrong-check') wrong++; else unjudged++; } } } catch { verdictSource = 'not read (the remote could not be queried)'; }
  const met = promotionMet({ catches, runs: runs.length, wrongChecks: wrong });
  // Cost per item (W-33): the executor's wall time per run and per check, from runs that recorded it. Session tokens have no source, so they are said to be not measured.
  const timed = runs.filter((r) => typeof r.ms === 'number'); const timedChecks = timed.reduce((t, r) => t + r.total, 0); const timedMs = timed.reduce((t, r) => t + (r.ms as number), 0);
  const wrote = runs.flatMap((r) => (r.author ? [r.author] : [])); const mean = (xs: number[]) => (xs.length ? Math.round(xs.reduce((t, x) => t + x, 0) / xs.length) : null); const maxOf = (xs: Array<number | undefined>) => { const k = xs.filter((x): x is number => typeof x === 'number'); return k.length ? Math.max(...k) : null; };
  const cost = { timedRuns: timed.length, meanMsPerRun: timed.length ? Math.round(timedMs / timed.length) : null, meanMsPerCheck: timedChecks ? Math.round(timedMs / timedChecks) : null,
    authoring: { sessions: wrote.length, meanWallMs: mean(wrote.map((a) => a.wallMs)), meanModelTurns: mean(wrote.map((a) => a.modelTurns)), largestTurnInputTokens: maxOf(wrote.map((a) => a.maxInputTokens)), largestTurnOutputTokens: maxOf(wrote.map((a) => a.maxOutputTokens)) },
    tokens: 'session totals not measured: the runner reports the largest single-turn counts only' as const };
  out.holdoutPilot = { runs: runs.length, failedChecksRun: runs.reduce((t, r) => t + r.failed, 0), confirmedDefects: catches, wrongChecks: wrong, unjudgedFailures: unjudged, verdictSource, bar: PROMOTION, barMet: met, cost };
  lines.push(`hidden-checks pilot: ${runs.length} run(s); failed checks judged a real defect ${catches}, a wrong check ${wrong}, awaiting a verdict ${unjudged} (from ${verdictSource}); bar for a gate: ${PROMOTION.minCatches} confirmed catches and ${PROMOTION.minRuns} runs with no wrong check: ${met ? 'MET (the owner decides whether to promote it)' : 'not met'}. Whether the frozen tests, mutation and review also missed a confirmed defect is not tracked`);
  const sec = (ms: number | null) => (ms === null ? 'n/a' : `${Math.round(ms / 100) / 10}s`);
  lines.push(`hidden-checks pilot cost per run: ${cost.timedRuns ? `${sec(cost.meanMsPerRun)} over ${cost.timedRuns} timed run(s), ${sec(cost.meanMsPerCheck)} per check` : 'no timed run recorded yet'}; checks-writing session: ${cost.authoring.sessions ? `${cost.authoring.sessions} session(s), mean ${sec(cost.authoring.meanWallMs)} and ${cost.authoring.meanModelTurns} model turn(s), largest single turn ${cost.authoring.largestTurnInputTokens ?? 'unreported'} input and ${cost.authoring.largestTurnOutputTokens ?? 'unreported'} output tokens` : 'none recorded yet'}; session token totals not measured`);
  // Verify-and-continue turns per attempt (ADR 0016), replayed from each Implement record's own turn log; a record written before turns were kept has none and is counted as such.
  const implDir = st.path('implement'); const loopAttempts: Array<{ item: number } & ReturnType<typeof replayLoops>[number]> = []; let noTurnLog = 0;
  if (existsSync(implDir)) for (const f of readdirSync(implDir).filter((x) => /^\d+\.json$/.test(x)).sort((a, b) => Number(a.slice(0, -5)) - Number(b.slice(0, -5)))) { const r = st.readJson<ImplRecord>(st.path('implement', f)); if (!r) continue; const rs = replayLoops(r); if (!rs.length) noTurnLog++; for (const x of rs) loopAttempts.push({ item: r.item, ...x }); }
  const atLimit = loopAttempts.filter((x) => x.stoppedAtLimit).length; const bad = loopAttempts.filter((x) => !x.consistent).length;
  out.verifyLoop = { attempts: loopAttempts.length, stoppedAtLimit: atLimit, inconsistent: bad, recordsWithoutTurnLog: noTurnLog, perAttempt: loopAttempts };
  lines.push(`verify-and-continue loop: ${loopAttempts.length} attempt(s) with a turn log${loopAttempts.length ? `, fix sessions per attempt ${loopAttempts.map((x) => `#${x.item}.${x.attempt}=${x.fixSessions}`).join(' ')}; ${atLimit} stopped at the limit; ${bad} inconsistent` : ''}${noTurnLog ? `; ${noTurnLog} record(s) predate the turn log` : ''}`, ...loopAttempts.map((x) => `  #${x.item} ${loopReplayLine(x)}`));
  const trial = readDisputeTrial(st); out.testDisputeTrial = trial; lines.push(disputeLine(trial));
  // ADR 0018 model scorecard (W-42): every replay report on record, one scorecard per configuration and set. A report, never a gate: a breach is shown and not submitted here.
  const reports = readReplayReports(st.path('replay'));
  // ADR 0018 weighted, robust scorecard (W-41): the replay rates of the newest report against earlier comparable ones. Every number carries its interval or says "insufficient data".
  const process = processScorecards(reports, cfg.scorecard); out.processScorecard = process; lines.push(...processScorecardLines(process));
  const scores = modelScorecards(reports, { minSample: cfg.scorecard.minSample, graduateAfterPasses: cfg.scorecard.graduateAfterPasses }); const compared = comparisons(scores, cfg.scorecard.minSample); const breaches = regressionBreaches(scores, cfg.scorecard.pauses);
  out.modelScorecard = { scores, comparisons: compared, breaches }; lines.push(...modelScorecardLines(scores, compared, breaches));
  // PRD section 11 [U]: `environmentProblem` reports per kind and per configuration, with how many the maintainer judged real (`warden problems judge`). Reports from live runs only: a replay's are in its own report.
  const envProblems = problemMetrics(readProblems(st), readMarks(st)); out.environmentProblems = envProblems; lines.push(...problemMetricLines(envProblems));
  out.notTracked = NOT_TRACKED; lines.push('not tracked yet (no instrumentation, so no number is shown):', ...NOT_TRACKED.map((x) => `  - ${x}`));
  return { code: 0, data: out, text: lines.join('\n') };
}
