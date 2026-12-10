import { existsSync, readFileSync } from 'node:fs';
import { redact } from '../util.ts';
import type { InstanceStorage } from '../storage/instance.ts';

/** ADR 0036 d4: every task result may carry one optional `environmentProblem`, the outlet for a session that cannot do its task because something around it is broken (a missing file,
 *  a credential that fails, a tool that fails without an error, a contract that contradicts itself). It rides on a result that is judged as usual: a report never replaces the verdict,
 *  is never an item failure and uses no attempt. It is recorded where the maintainer already reads (the run report and `warden status`), grouped by kind and identical detail. */
export const ENVIRONMENT_PROBLEM_KINDS = ['environment', 'missing-input', 'tool-failure', 'contract-ambiguous'] as const;
export type EnvironmentProblemKind = (typeof ENVIRONMENT_PROBLEM_KINDS)[number];
export interface EnvironmentProblem { kind: EnvironmentProblemKind; detail: string }
/** A report as the runner hands it on: the task and item of the session that made it. */
export interface ProblemReport extends EnvironmentProblem { task: string; item: number }

/** The property every task result schema carries. The model reads the descriptions; the closed set and the shape are what the validator enforces. No length cap: the runner caps nothing. */
export const environmentProblemSchema = { type: 'object', additionalProperties: false, required: ['kind', 'detail'],
  description: 'Optional. Add it only when something around you is broken and stops you from doing the task: a file or input the task names is not there, a credential fails, a tool fails without an error, or the instructions contradict themselves. Still give your normal answer; this report does not replace it.',
  properties: { kind: { enum: [...ENVIRONMENT_PROBLEM_KINDS] }, detail: { type: 'string', minLength: 1, description: 'What is broken, in a sentence. Never a secret, a credential or file contents.' } } } as const;

/** The one reply a session gets to a report, the same text every time (ADR 0036 d4): nothing in a report changes what Warden does on the item. */
export const ENVIRONMENT_PROBLEM_ACK = 'Your environment report was recorded for the maintainer. Nothing in it changes what Warden does with this item.';

/** The report on a validated result, or nothing. Shape only: the schema has already checked the whole result. */
export function problemOf(output: unknown): EnvironmentProblem | undefined {
  const p = (output as { environmentProblem?: unknown } | null | undefined)?.environmentProblem; if (!p || typeof p !== 'object') return undefined;
  const { kind, detail } = p as Record<string, unknown>;
  return (ENVIRONMENT_PROBLEM_KINDS as readonly unknown[]).includes(kind) && typeof detail === 'string' && detail ? { kind: kind as EnvironmentProblemKind, detail } : undefined;
}

/** What is kept of a report. A detail that holds a secret or credential-like string fails the same test the writer applies to outgoing text (`checkOutgoingText`, writer/outgoing.ts): it is not stored, and the record says why. */
export interface StoredProblem { at: string; task: string; item: number; kind: EnvironmentProblemKind; detail: string | null; withheld?: string }
export const PROBLEMS_FILE = 'environment-problems.jsonl';
export function storedProblem(p: ProblemReport, at: string): StoredProblem {
  const secret = redact(p.detail) !== p.detail; return { at, task: p.task, item: p.item, kind: p.kind, detail: secret ? null : p.detail, ...(secret ? { withheld: 'contains a secret or credential-like string' } : {}) };
}
export function recordProblem(st: Pick<InstanceStorage, 'path' | 'appendLine'>, p: ProblemReport, at: string): StoredProblem { const stored = storedProblem(p, at); st.appendLine(st.path(PROBLEMS_FILE), stored); return stored; }
export function readProblems(st: Pick<InstanceStorage, 'path'>): StoredProblem[] {
  const f = st.path(PROBLEMS_FILE); return existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as StoredProblem) : [];
}

export interface ProblemTally { total: number; byKind: Record<EnvironmentProblemKind, number>; groups: Array<{ kind: EnvironmentProblemKind; detail: string | null; count: number }> }
/** Counts by kind, and by kind plus identical detail (a withheld detail groups with the other withheld ones of its kind). Groups come in order of first report. */
export function tallyProblems(list: ReadonlyArray<{ kind: EnvironmentProblemKind; detail: string | null }>): ProblemTally {
  const byKind = Object.fromEntries(ENVIRONMENT_PROBLEM_KINDS.map((k) => [k, 0])) as Record<EnvironmentProblemKind, number>; const groups = new Map<string, ProblemTally['groups'][number]>();
  for (const p of list) { byKind[p.kind]++; const key = JSON.stringify([p.kind, p.detail]); const g = groups.get(key); if (g) g.count++; else groups.set(key, { kind: p.kind, detail: p.detail, count: 1 }); }
  return { total: list.length, byKind, groups: [...groups.values()] };
}
/** The lines `warden status` and a run's text show; none when nothing was reported. */
export function problemLines(t: ProblemTally): string[] {
  if (!t.total) return [];
  return [`${t.total} environment problem report(s): ${ENVIRONMENT_PROBLEM_KINDS.filter((k) => t.byKind[k]).map((k) => `${k} ${t.byKind[k]}`).join(', ')} (a report is not an item failure and uses no attempt)`,
    ...t.groups.map((g) => `  ${g.count}x ${g.kind}: ${g.detail ?? '(detail withheld: it held a secret or credential-like string)'}`)];
}

/** A run's result with this run's reports added to its data and text. Untouched when there were none; the exit code is never changed. */
export function withProblemReport<R extends { code: number; data: Record<string, unknown>; text: string }>(r: R, seen: ReadonlyArray<{ kind: EnvironmentProblemKind; detail: string | null }>): R {
  if (!seen.length) return r; const t = tallyProblems(seen); return { ...r, data: { ...r.data, environmentProblems: t }, text: [r.text, ...problemLines(t)].join('\n') };
}
