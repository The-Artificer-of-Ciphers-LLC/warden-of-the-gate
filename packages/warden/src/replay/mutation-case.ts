import { parsePatch } from '../review/context.ts';
import { changedLines, evaluateReport } from '../verify/mutation.ts';
import type { MutationResult } from '../verify/mutation.ts';
import type { Change } from '../git/workspace.ts';

/** W-32 (issue 92): a replay case may carry a RECORDED mutation report (mutation-testing-elements JSON, as Stryker writes it) for the change under review. Warden judges it with the same
 *  `evaluateReport` the live check uses, on the case's changed lines, and no model is involved: the expectation is whether the mutation check FAILS (a mutant survives on a changed line, so the
 *  tests do not catch it) or PASSES. `cleared` lists mutant ids a maintainer cleared, so a case can show a clearance working. */
export interface MutationCase { report: unknown; cleared?: string[] }
export type MutationVerdict = 'fails' | 'passes' | 'unsupported' | 'failed-to-run';
export const MUTATION_EXPECTATIONS = ['fails', 'passes'] as const;

const statusOf = (s: string): Change['status'] => (s === 'removed' ? 'D' : s === 'added' ? 'A' : 'M');

/** Pure: the mutation check's result for a case, from its recorded report and its changed lines. A line's text for the mutant id comes from the case's own patch. */
export function judgeMutationCase(files: ReadonlyArray<{ path: string; status: string; patch: string }>, m: MutationCase, testGlobs?: readonly string[]): MutationResult {
  const changes: Change[] = files.map((f) => ({ path: f.path, status: statusOf(f.status), patch: f.patch }));
  const text = new Map(files.map((f) => [f.path, parsePatch(f.patch).added] as const));
  const cleared = Object.fromEntries((m.cleared ?? []).map((id) => [id, { by: 'replay-case' }]));
  return evaluateReport(m.report, changedLines(changes, testGlobs), (p, line) => text.get(p)?.get(line) ?? '', cleared);
}
/** A survivor on a changed line fails the check; an unsupported or failed run is never a pass. */
export const mutationVerdict = (r: MutationResult): MutationVerdict => (r.status !== 'ok' ? r.status : r.survivors.length ? 'fails' : 'passes');
