import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { redact } from '../util.ts';
import { configurationKey, profileForTask } from '../config/profile.ts';
import type { EffectiveProfile } from '../config/profile.ts';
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
/** The configuration a report's session ran under (PRD section 11 [U]: reports are counted per configuration). `key` is the digest of `configurationKey` (config/profile.ts) for the model, the harness and the profile
 *  with the task's effort word; the session's tool surface and skill set are not in it, so they are unset in that key as they are in a replay report's. */
export interface ProblemConfiguration { model: string; effort: string | null; structuredOutput: string; key: string }
export interface StoredProblem { at: string; task: string; item: number; kind: EnvironmentProblemKind; detail: string | null; withheld?: string; /** Absent on a record written before it was kept, and when the caller did not know it. */ configuration?: ProblemConfiguration }
export const PROBLEMS_FILE = 'environment-problems.jsonl';
export function storedProblem(p: ProblemReport, at: string, configuration?: ProblemConfiguration): StoredProblem {
  const secret = redact(p.detail) !== p.detail; return { at, task: p.task, item: p.item, kind: p.kind, detail: secret ? null : p.detail, ...(secret ? { withheld: 'contains a secret or credential-like string' } : {}), ...(configuration ? { configuration } : {}) };
}
export function recordProblem(st: Pick<InstanceStorage, 'path' | 'appendLine'>, p: ProblemReport, at: string, configuration?: ProblemConfiguration): StoredProblem { const stored = storedProblem(p, at, configuration); st.appendLine(st.path(PROBLEMS_FILE), stored); return stored; }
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

/** The configuration of the session that made a report: the one `configurationKey` function, given the model, the harness and the profile as the task was sent it (its per-task effort word, as provenance records it). */
export function problemConfiguration(i: { model: string; harnessName?: string; harnessVersion?: string; profile?: EffectiveProfile | null; task: string }): ProblemConfiguration {
  const k = configurationKey({ model: i.model, harnessName: i.harnessName, harnessVersion: i.harnessVersion, profile: i.profile ? profileForTask(i.profile, i.task) : null });
  return { model: k.model, effort: k.effort.word, structuredOutput: k.structuredOutput.mode, key: k.digest };
}

/** The id a maintainer names a stored report by: derived from the record, so a report written before ids existed has one too. Two records equal in time, task, item, kind and detail share an id and a judgment. */
export const problemId = (p: Pick<StoredProblem, 'at' | 'task' | 'item' | 'kind' | 'detail'>): string => createHash('sha256').update(JSON.stringify([p.at, p.task, p.item, p.kind, p.detail])).digest('hex').slice(0, 12);

/** ADR 0036 d4: a `tool-failure` or `environment` report on a run where the endpoint also failed is counted with the outage (PRD section 9 [R]), not as a separate problem. The other two kinds say something about the packet or the
 *  contract, which an endpoint that stopped answering does not explain, so they stay their own count. */
export const OUTAGE_KINDS: readonly EnvironmentProblemKind[] = ['environment', 'tool-failure'];
export function splitByOutage<T extends { kind: EnvironmentProblemKind }>(list: readonly T[], endpointFailed: boolean): { own: T[]; withOutage: T[] } {
  return { own: list.filter((p) => !endpointFailed || !OUTAGE_KINDS.includes(p.kind)), withOutage: endpointFailed ? list.filter((p) => OUTAGE_KINDS.includes(p.kind)) : [] };
}

/** A replay report's two counts when its endpoint also failed: `own` is what stays in the metrics (absent when nothing stays), `outage` is the outage record with the reports counted with it. With no outage both are
 *  as the replay computed them: `own` is every report and `outage` is undefined. */
export function countedWithOutage<O extends object>(reports: ReadonlyArray<{ kind: EnvironmentProblemKind; detail: string | null }>, outage: O | undefined): { own?: { total: number; byKind: Record<EnvironmentProblemKind, number> }; outage?: O & { environmentReports?: { total: number; byKind: Record<EnvironmentProblemKind, number> } } } {
  const { own, withOutage } = splitByOutage(reports, !!outage); const brief = (l: typeof own) => { const t = tallyProblems(l); return { total: t.total, byKind: t.byKind }; };
  return { ...(own.length ? { own: brief(own) } : {}), ...(outage ? { outage: withOutage.length ? { ...outage, environmentReports: brief(withOutage) } : outage } : {}) };
}

/** What is said about a stored report after it was written; the report's own line is never rewritten. `outage`: the run it came from also had an endpoint outage (the reason as the run reported it).
 *  `real`: the maintainer's judgment of the report (`warden problems judge`); the latest one stands. */
export type ProblemMark = { at: string; id: string; outage: string } | { at: string; id: string; real: boolean };
export const MARKS_FILE = 'environment-problem-marks.jsonl';
export function recordMark(st: Pick<InstanceStorage, 'path' | 'appendLine'>, m: ProblemMark): void { st.appendLine(st.path(MARKS_FILE), m); }
export function readMarks(st: Pick<InstanceStorage, 'path'>): ProblemMark[] {
  const f = st.path(MARKS_FILE); return existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as ProblemMark) : [];
}
export function marksById(marks: readonly ProblemMark[]): Map<string, { outage?: string; real?: boolean }> {
  const by = new Map<string, { outage?: string; real?: boolean }>();
  for (const m of marks) { const cur = by.get(m.id) ?? {}; by.set(m.id, 'outage' in m ? { ...cur, outage: m.outage } : { ...cur, real: m.real }); }
  return by;
}

/** PRD section 11 [U] metrics line: reports per kind and per configuration, with how many the maintainer judged real. A report counted with an outage is in `countedWithOutage` only. A report with no recorded
 *  configuration is its own group (`configuration: null`), never assigned to one by guess. Groups come in order of first report. */
export interface ProblemCounts { total: number; byKind: Record<EnvironmentProblemKind, number>; judgedReal: number; judgedNotReal: number; notJudged: number }
export interface ProblemMetrics extends ProblemCounts { countedWithOutage: number; byConfiguration: Array<{ configuration: ProblemConfiguration | null } & ProblemCounts> }
export function problemMetrics(list: readonly StoredProblem[], marks: readonly ProblemMark[]): ProblemMetrics {
  const by = marksById(marks); const zero = (): ProblemCounts => ({ total: 0, byKind: Object.fromEntries(ENVIRONMENT_PROBLEM_KINDS.map((k) => [k, 0])) as Record<EnvironmentProblemKind, number>, judgedReal: 0, judgedNotReal: 0, notJudged: 0 });
  const all = zero(); const groups = new Map<string, { configuration: ProblemConfiguration | null } & ProblemCounts>(); let countedWithOutage = 0;
  for (const p of list) {
    const m = by.get(problemId(p)); if (m?.outage !== undefined) { countedWithOutage++; continue; }
    const key = p.configuration?.key ?? ''; let g = groups.get(key); if (!g) { g = { configuration: p.configuration ?? null, ...zero() }; groups.set(key, g); }
    for (const c of [all, g]) { c.total++; c.byKind[p.kind]++; if (m?.real === true) c.judgedReal++; else if (m?.real === false) c.judgedNotReal++; else c.notJudged++; }
  }
  return { ...all, countedWithOutage, byConfiguration: [...groups.values()] };
}
const kindsText = (byKind: Record<EnvironmentProblemKind, number>) => ENVIRONMENT_PROBLEM_KINDS.filter((k) => byKind[k]).map((k) => `${k} ${byKind[k]}`).join(', ');
const judgedText = (c: ProblemCounts) => `judged real ${c.judgedReal}, judged not real ${c.judgedNotReal}, not judged ${c.notJudged}`;
/** The lines `warden metrics` shows. With no report at all, one line that says so. */
export function problemMetricLines(m: ProblemMetrics): string[] {
  if (!m.total && !m.countedWithOutage) return ['environment problem reports: none recorded'];
  return [`environment problem reports: ${m.total}${m.total ? ` (${kindsText(m.byKind)}); ${judgedText(m)}` : ''}${m.countedWithOutage ? `; ${m.countedWithOutage} more counted with an endpoint outage, not as a separate problem` : ''}`,
    ...m.byConfiguration.map((g) => `  ${g.configuration ? `${g.configuration.model}, effort ${g.configuration.effort ?? 'unset'}, structured output ${g.configuration.structuredOutput} (configuration ${g.configuration.key.slice(0, 12)})` : 'configuration not recorded'}: ${g.total} (${kindsText(g.byKind)}); ${judgedText(g)}`)];
}

/** A run's result with this run's reports added to its data and text. Untouched when there were none; the exit code is never changed. The caller passes the reports that are the run's own: those counted with an
 *  endpoint outage go to `withOutageReport` (runner/forwarder.ts) instead. */
export function withProblemReport<R extends { code: number; data: Record<string, unknown>; text: string }>(r: R, seen: ReadonlyArray<{ kind: EnvironmentProblemKind; detail: string | null }>): R {
  if (!seen.length) return r; const t = tallyProblems(seen); return { ...r, data: { ...r.data, environmentProblems: t }, text: [r.text, ...problemLines(t)].join('\n') };
}
