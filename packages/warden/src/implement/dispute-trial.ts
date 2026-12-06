import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** ADR 0014 owner ruling ("For now, yes, will need to test"): no maintainer looks at a bug reproducer before the fix session by default, and the trial must show how often a reproducer later proved wrong.
 *  The measure here is how often a session disputes a frozen test (`test-dispute`), counted from the event logs Implement and Rework already keep, with its denominator beside it.
 *  Nothing here sets a threshold: whether the number is acceptable is the owner's judgement. */
export interface LogRecord { log?: ReadonlyArray<{ event: string }> }
export interface DisputePart {
  /** Records read (one per issue or pull request that has run). */ records: number;
  /** Attempts started; and, for Implement, the attempts that reached a freeze (the ones a dispute can happen in). Rework has no separate freeze step: its denominator is `attempts`. */ attempts: number; frozenAttempts: number | null;
  /** Attempts in which at least one dispute was raised, and the disputes in all (a second dispute in one attempt counts in the second number only). */ disputedAttempts: number; disputes: number }
export interface DisputeTrial { implement: DisputePart; rework: DisputePart }

function part(records: readonly LogRecord[], tracksFreeze: boolean): DisputePart {
  let attempts = 0; let frozen = 0; let disputed = 0; let disputes = 0;
  for (const r of records) {
    let inAttempt = false; let sawFreeze = false; let sawDispute = false;
    const close = () => { if (!inAttempt) return; if (sawFreeze) frozen++; if (sawDispute) disputed++; };
    for (const e of r.log ?? []) {
      if (e.event === 'attempt-started') { close(); inAttempt = true; sawFreeze = false; sawDispute = false; attempts++; }
      else if (e.event === 'tests-frozen') sawFreeze = true;
      else if (e.event === 'test-dispute') { disputes++; sawDispute = true; }
    }
    close();
  }
  return { records: records.length, attempts, frozenAttempts: tracksFreeze ? frozen : null, disputedAttempts: disputed, disputes };
}
export const disputeTrial = (o: { implement: readonly LogRecord[]; rework: readonly LogRecord[] }): DisputeTrial => ({ implement: part(o.implement, true), rework: part(o.rework, false) });

const readDir = (dir: string, readJson: <T>(f: string) => T | null): LogRecord[] => (existsSync(dir) ? readdirSync(dir).filter((f) => /^\d+\.json$/.test(f)).sort().flatMap((f) => { const r = readJson<LogRecord>(join(dir, f)); return r && typeof r === 'object' ? [r] : []; }) : []);
/** The trial as recorded in an instance's `implement/` and `rework/` directories. */
export const readDisputeTrial = (st: { path(...p: string[]): string; readJson<T>(f: string): T | null }): DisputeTrial =>
  disputeTrial({ implement: readDir(st.path('implement'), (f) => st.readJson(f)), rework: readDir(st.path('rework'), (f) => st.readJson(f)) });

const ratio = (num: number, den: number | null) => (den === null ? `${num} (no denominator)` : `${num} of ${den}`);
/** One line in words, with the denominators. */
export function disputeLine(t: DisputeTrial): string {
  const i = t.implement; const r = t.rework;
  if (!i.attempts && !r.attempts) return 'test-dispute trial: no Implement or Rework attempt is on record yet';
  return `test-dispute trial: Implement ${ratio(i.disputedAttempts, i.frozenAttempts)} attempt(s) that froze tests ended in a dispute (${i.disputes} dispute(s) over ${i.attempts} attempt(s) started); Rework ${ratio(r.disputedAttempts, r.attempts)} attempt(s) (${r.disputes} dispute(s)). No threshold is applied: the owner judges the number`;
}
