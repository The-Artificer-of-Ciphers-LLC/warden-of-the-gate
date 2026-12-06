import type { ImplRecord, LoopTurn } from '../implement/slice.ts';

/** Replay of the Implement verify-and-continue loop (ADR 0016) from what Warden recorded, with no model and no repository: for each attempt, how many executor evaluations ran,
 *  the configured limit, whether the loop stopped because it reached that limit, and the named outcome. It reads `ImplRecord.turns`, written by the slice as it ran, so what it
 *  shows is what happened, and `consistent` is false when the record contradicts the loop's rules (a turn after the limit, turns out of order, a stop with no named outcome). */
export interface LoopReplay { attempt: number; evaluations: number; fixSessions: number; limit: number | null; passed: boolean; stoppedAtLimit: boolean; outcome: string | null; consistent: boolean; problems: string[] }

export function replayLoops(rec: Pick<ImplRecord, 'turns'>): LoopReplay[] {
  const by = new Map<number, LoopTurn[]>();
  for (const t of rec.turns ?? []) by.set(t.attempt, [...(by.get(t.attempt) ?? []), t]);
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([attempt, ts]) => {
    const problems: string[] = []; const last = ts[ts.length - 1]; const limit = last.limit;
    ts.forEach((t, i) => {
      if (t.turn !== i + 1) problems.push(`evaluation ${i + 1} is recorded as turn ${t.turn}`);
      if (t.limit !== limit) problems.push(`turn ${t.turn} recorded limit ${t.limit ?? 'none'} but the attempt ended with ${limit ?? 'none'}`);
      if (limit !== null && t.turn > limit) problems.push(`turn ${t.turn} ran past the limit of ${limit}`);
      if (t.limitReached !== (limit !== null && t.turn >= limit)) problems.push(`turn ${t.turn} limitReached disagrees with limit ${limit ?? 'none'}`);
      if (i < ts.length - 1 && t.failing.length === 0) problems.push(`turn ${t.turn} passed but the loop went on`);
    });
    const passed = last.failing.length === 0; const stoppedAtLimit = !passed && last.limitReached;
    if (stoppedAtLimit && last.outcome === undefined) problems.push('the loop stopped at its limit with no named outcome');
    return { attempt, evaluations: ts.length, fixSessions: ts.length, limit, passed, stoppedAtLimit, outcome: last.outcome ?? null, consistent: problems.length === 0, problems };
  });
}

export const loopReplayLine = (r: LoopReplay) => `attempt ${r.attempt}: ${r.fixSessions} fix session(s), limit ${r.limit ?? 'none'}, ${r.passed ? 'checks passed' : r.stoppedAtLimit ? 'stopped at the limit' : 'ended before the limit'}, outcome ${r.outcome ?? 'not recorded'}${r.consistent ? '' : `; INCONSISTENT: ${r.problems.join('; ')}`}`;
