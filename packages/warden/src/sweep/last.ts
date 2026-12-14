/** What `warden status` shows as the last sweep. Written only by a sweep that ran to completion (not one that was cancelled), so "last successful sweep" means what it says (PRD section 12). */
export interface LastSweep { at: string; clockActions: number; deferred: number; reconciles: number }
export const lastSweepRecord = (o: { now: number; clockActions: number; deferred: number; reconciles: number; aborted: boolean }): LastSweep | null =>
  o.aborted ? null : { at: new Date(o.now).toISOString(), clockActions: o.clockActions, deferred: o.deferred, reconciles: o.reconciles };

/** W-16 (PRD section 5 [R]): "Sweep records each successful run; `warden status` shows the last one, and a missed schedule beyond a configured interval raises an alert rather than silently stopping clocks."
 *  A sweep in GitHub Actions runs on a throwaway runner, so its local record is gone when the job ends: the last sweep is the newer of this host's record and the newest successful run of the sweep workflow
 *  (owner decision 2026-12-11). `missed` when the workflow is disabled or deleted, or when the last sweep is older than `sweep.missedAfterHours` (or there is none). That interval has no default (2026-11-29
 *  limits ruling): unset, the state is `unset` and nothing is called missed for its age. */
export interface SweepHealth { state: 'ok' | 'missed' | 'unset'; last: ({ at: string; source: 'this-host' } & Omit<LastSweep, 'at'>) | { at: string; source: 'actions'; runId: number; event: string; url?: string } | null;
  ageHours: number | null; missedAfterHours: number | null; workflow: { file: string; state: string; reason?: string }; reasons: string[] }
export function sweepHealth(o: { now: number; local: LastSweep | null; file: string; workflow: { state: string; lastSuccess: { at: string; runId: number; event: string; url?: string } | null } | null | { unknown: string }; missedAfterHours?: number }): SweepHealth {
  const wf = o.workflow; const unknown = wf && 'unknown' in wf ? wf.unknown : null; const known = wf && !('unknown' in wf) ? wf : null;
  const workflow = unknown !== null ? { file: o.file, state: 'unknown', reason: unknown } : known ? { file: o.file, state: known.state } : { file: o.file, state: 'not-found' };
  const t = (s?: string) => (s && Number.isFinite(Date.parse(s)) ? Date.parse(s) : -Infinity); const lt = t(o.local?.at); const rt = t(known?.lastSuccess?.at);
  const last: SweepHealth['last'] = lt === -Infinity && rt === -Infinity ? null : rt > lt ? { ...known!.lastSuccess!, source: 'actions' } : { ...o.local!, source: 'this-host' };
  const ageHours = last ? Math.round((o.now - Date.parse(last.at)) / 3600_000 * 10) / 10 : null; const limit = o.missedAfterHours ?? null; const reasons: string[] = [];
  if (known && known.state !== 'active') reasons.push(known.state === 'disabled_inactivity' ? `GitHub disabled the workflow ${o.file} for inactivity (it does this to scheduled workflows in a public repository after 60 days without repository activity)` : `the workflow ${o.file} is ${known.state}`);
  if (limit !== null && !last) reasons.push(`no successful sweep is recorded and sweep.missedAfterHours is ${limit}`);
  if (limit !== null && last && o.now - Date.parse(last.at) > limit * 3600_000) reasons.push(`the last successful sweep was ${ageHours} hour(s) ago, more than sweep.missedAfterHours (${limit})`);
  return { state: reasons.length ? 'missed' : limit === null ? 'unset' : 'ok', last, ageHours, missedAfterHours: limit, workflow, reasons };
}
/** The status lines for a sweep's health; the first always starts `last sweep:`. */
export function sweepHealthLines(h: SweepHealth): string[] {
  const l = h.last; const where = !l ? 'none recorded' : l.source === 'actions' ? `${l.at} (${h.ageHours} hour(s) ago; GitHub Actions run ${l.runId}, ${l.event})` : `${l.at} (${h.ageHours} hour(s) ago; run on this host: ${l.clockActions} clock action(s), ${l.deferred} deferred, ${l.reconciles} reconcile(s))`;
  const wf = h.workflow.state === 'unknown' ? `workflow ${h.workflow.file} could not be read (${h.workflow.reason}), so only this host's record is known` : h.workflow.state === 'not-found' ? `workflow ${h.workflow.file} is not installed in the repository` : `workflow ${h.workflow.file} is ${h.workflow.state}`;
  return [`last sweep: ${where}; ${wf}`, ...(h.state === 'missed' ? h.reasons.map((r) => `SWEEP MISSED: ${r}; clocks are not being enforced`) : h.state === 'unset' ? ['sweep schedule: not checked for a missed run (sweep.missedAfterHours is not set)'] : [`sweep schedule: on time (within sweep.missedAfterHours, ${h.missedAfterHours})`])];
}
