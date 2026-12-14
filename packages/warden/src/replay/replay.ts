import { isScanFinding, SCAN_CHECK_IDS } from '../review/test-scan.ts';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { FakeWorld } from '../github/fake.ts';
import { diffLines, hunkRanges, sameHunk } from '../review/findings.ts';
import { runReview } from '../review/slice.ts';
import { skillRecords } from '../skills/skills.ts';
import type { SkillOffers, SkillRecord } from '../skills/skills.ts';
import type { ReviewRecord } from '../review/slice.ts';
import { runTriage } from '../triage/slice.ts';
import type { TriageRecord } from '../triage/slice.ts';
import type { TriageOutput } from '../triage/schema.ts';
import { KINDS, OUTCOMES } from '../triage/schema.ts';
import type { AgentRunner, Budgets } from '../runner/agent-runner.ts';
import { tallyProblems } from '../runner/environment-problem.ts';
import type { EnvironmentProblem, EnvironmentProblemKind } from '../runner/environment-problem.ts';
import { SESSION_ATTEMPTS } from '../config/defaults.ts';
import { cloneFileText, lookupProvider } from '../lookup/provider.ts';
import { checkoutInto } from '../lookup/checkout.ts';
import type { ContextSummary } from '../review/context.ts';
import type { DiagnosticHandoff } from '../review/prompt.ts';
import { priorForItem, priorIdOf } from '../retro/prior.ts';
import type { DecisionRow } from '../retro/prior.ts';
import { judgeMutationCase, mutationVerdict, MUTATION_EXPECTATIONS } from './mutation-case.ts';
import type { MutationCase, MutationVerdict } from './mutation-case.ts';
import { applyUncertain } from '../review/record.ts';
import type { UncertainSetting } from '../review/record.ts';
import type { ReplayRecorder, TraceLink } from './trace.ts';

/** P7 replay and qualification framework. A maintainer-curated set of historical PRs and issues, each with a known-good expectation, is replayed against the
 *  configured local model in a SIMULATED repository (nothing touches GitHub). The result is a measured report and a qualification VERDICT only: this module can
 *  never turn anything on, a synthetic set can never qualify, and activation is a separate, explicit owner step that does not exist here. */
export interface PullFileCase { path: string; status: string; patch: string }
export interface FindingLocation { path: string; lineMin: number; lineMax: number }
export interface ExpectedDefect extends FindingLocation { /** Curator-approved alternative citations for this SAME defect, such as a broken caller. */ alsoAt?: FindingLocation[] }
/** `head`/`base`: the pull request's commits. `base` serves the optional read-only repository snapshot (`contextFor`); `head` serves the context pack (`lookupClone`). */
/** W-48: a maintainer decision already recorded on the case's item when it is replayed. Listed in order, they are given the ids d1, d2, ... exactly as the live decision log gives them. */
export interface CaseDecision { decision: string; action: string; at: string; reason?: string; by?: string }
const caseRows = (c: { decisions?: CaseDecision[] }, item: number): DecisionRow[] => (c.decisions ?? []).map((d, i) => ({ ...d, item, approvalId: `replay-${i + 1}` }));
/** ADR 0018 model scorecard (W-42): the set a case belongs to. `regression`: expected to pass every time, so any failure is a regression. `capability`: a hard case. Absent: not assigned, and never assigned by guess. */
export const CASE_TIERS = ['regression', 'capability'] as const;
export type CaseTier = (typeof CASE_TIERS)[number];
export interface ReviewCase { id: string; kind: 'review'; title: string; tier?: CaseTier; /** W-48: decisions already recorded on this pull request. */ decisions?: CaseDecision[]; /** A case the maintainer marked critical: the replay must detect it (PRD section 11). */ critical?: boolean; head?: string; base?: string; files: PullFileCase[]; /** W-32: a recorded mutation report for this change; with it `expect.mutation` is required. */ mutation?: MutationCase; expect: ({ clean: true } | { mustFind: ExpectedDefect[] }) & { /** W-32: whether the mutation check on the recorded report must fail (a mutant survives on a changed line) or pass. */ mutation?: 'fails' | 'passes'; /** Findings OUTSIDE mustFind that evidence (not the model) showed to be true. They are reported as `realExtras`, not false positives. A finding without such a verdict stays a false positive. */ verifiedReal?: FindingLocation[];
    /** Test-diff scan checks (`SCAN_CHECKS` ids, ADR 0015) that Review's own output must show as a finding for this case, whatever the model says. Deterministic: it measures Warden's scan, not the model, and is reported beside the gate, never in it. */
    scanMustTrip?: string[]; /** W-48: ids (d1, d2, ...) of the case's decisions the review must cite in `priorDecisions`. */ cites?: string[] } }
/** A comment on the issue as it stood when the case was captured (never after the maintainer's decision, or the answer leaks). */
export interface CaseComment { author: string; body: string; createdAt: string }
export interface TriageCase { id: string; kind: 'triage'; title: string; tier?: CaseTier; critical?: boolean; body: string; /** The issue's labels at capture time, other than the one being predicted. Shown as live triage shows them. */ labels?: string[]; /** The human conversation at capture time, in order. Shown as live triage shows it, so a reporter's answer to a request for information reaches the packet. */ comments?: CaseComment[]; /** W-48: decisions already recorded on this issue. When one settles the item, `expect.cites` names it. */ decisions?: CaseDecision[]; /** Repository revision at the time of the issue. */ base?: string; expect: { kind: string | string[]; outcome: string | string[]; /** W-48: ids (d1, d2, ...) of the case's decisions the triage must cite as `prior-decision` evidence. */ cites?: string[] } }
export interface ReplaySet { name: string; curatedBy: string; synthetic?: boolean; cases: Array<ReviewCase | TriageCase> }
/** PRD section 11 (owner ruling 2026-11-27): 90% maintainer agreement separately on blocking findings and on triage outcomes, each with its denominator; at least 10 blocking findings assessed; every curated critical case detected. */
export interface Thresholds { minPrs: number; minIssues: number; minBlockingAgreement: number; minTriageAgreement: number; minBlockingFindings: number; minAcceptedRate: number }
export const DEFAULT_THRESHOLDS: Thresholds = { minPrs: 20, minIssues: 20, minBlockingAgreement: 0.9, minTriageAgreement: 0.9, minBlockingFindings: 10, minAcceptedRate: 0.9 };

/** The per-case record field for the skills a task's sessions were offered; nothing when none were. */
/** The per-case record field for the skills the accepted session loaded, from its verdict provenance; nothing when the runner did not observe loads. */
export const loadedOf = (p: { skillsLoaded?: string[] } | undefined): { skillsLoaded?: string[] } => (p?.skillsLoaded ? { skillsLoaded: [...p.skillsLoaded] } : {});
export const skillsOffered = (skills: SkillOffers | undefined, task: 'review' | 'triage'): { skillsOffered?: SkillRecord[] } => { const r = skillRecords(skills?.[task]); return r.length ? { skillsOffered: r } : {}; };
export interface CaseResult { id: string; /** The case's tier in the set (ADR 0018 model scorecard). Absent: the case has none. */ tier?: CaseTier; /** W-48: the prior-decision ids the session cited, recorded only for a case that expects citations. */ cited?: string[]; kind: 'review' | 'triage'; outcome: string; context?: ContextSummary; /** Changed files the reviewer got whole at the head, and as a patch only. */ files?: { whole: number; patch: number }; hits?: number; expected?: number; findings?: number; falsePositives?: number; /** Findings outside mustFind that a verified-real entry covers (not counted as false positives). */ realExtras?: number; /** False positives on a known defect's file but outside its lines and hunk: usually a wrong line number, not a wrong defect. */ nearMisses?: number; /** On a clean case only: the false positives of severity `nit` (owner ruling 2026-12-12; counted in `falsePositives` too). */ cleanNits?: number; /** The review's findings as returned, each marked with whether it matched an expected one. */ items?: Array<Record<string, unknown> & { matched: boolean }>; /** W-23: the option replayed and the findings it affected (flagged for the maintainer, or dropped with their reported confidence). */ uncertain?: { option: UncertainSetting['option']; minConfidence: number; flagged: number; dropped: Array<{ fingerprint: string; confidence: number }> }; matched?: boolean; reason?: string; got?: { kind: string; outcome: string }; /** Measured wall time of the case in ms. */ wallMs?: number;
  /** W-32: the mutation check on this case's recorded report: what was expected, what Warden judged, and the surviving mutant ids. */ mutation?: { expected: string; got: MutationVerdict; matched: boolean; survivors: string[]; note: string };
  /** Attempts the case used (live and replay get the same number, audit 2026-11-29 item 7), and each session's measured use, for setting per-task budgets (PRD budgets [R]). */
  /** ADR 0035 d5: the skills this case's sessions were offered (id and sha256 digest). Absent: none were offered. */ skillsOffered?: SkillRecord[]; /** ADR 0035 d5: which of those the accepted session loaded (a completed `skill` tool call in OpenCode's record), by id. Present only when the case was accepted and the runner observed loads; `[]` means none was loaded. Compare cases where a skill was loaded with cases where it was not (ADR 0035 d6). */ skillsLoaded?: string[];
  /** ADR 0036 d4: the `environmentProblem` reports the case's accepted sessions made, in order (a healthy case that reports is as much a finding as a broken one: the first measures the prompt, the second the environment). Absent: none. A report is not a failure and uses no attempt. */ environmentProblems?: EnvironmentProblem[];
  attempts?: number; sessions?: SessionUse[]; /** Full accepted triage evidence and questions, for auditing decisions rather than only labels. */ triage?: TriageOutput;
  /** Findings left out because they cite a file the reviewer was not shown; findings kept but outside the diff (shown in the review body, not inline; ADR 0028 counts them separately). */
  dropped?: number; offDiff?: number;
  /** #112: the file holding this case's prompts and replies, and each attempt's outcome and rejection reason. Absent in a report written before this recording. */ trace?: TraceLink;
  /** Review cases that expect scan checks to trip: the expected check ids, the ones the accepted review showed as a finding, and the ones it did not. */
  scan?: { expected: string[]; tripped: string[]; missing: string[] } }
/** One model session as it ran: turns, tool calls and wall time, and the budget it hit if any (its numbers then sit at that budget and understate the need). */
export interface SessionUse { modelTurns: number; toolCalls: number; wallMs: number; outcome: string; budgetHit?: string; repoContext?: boolean;
  /** The prompt's length in characters and the largest input and output (with reasoning) token counts of any one turn, where the harness shows them; and why the session ended without an accepted answer. */
  promptChars?: number; maxInputTokens?: number; maxOutputTokens?: number; reason?: string }
/** Per task, over every session the replay ran: what a budget set from measured runs is read from (PRD budgets [R]). */
export interface Measured { sessions: number; budgetHit: number; modelTurns: Spread; toolCalls: Spread; wallMs: Spread;
  /** Over the sessions that report them (owner ruling 2026-11-29: measure before any limit is set). */ promptChars?: Spread; inputTokens?: Spread; outputTokens?: Spread;
  /** Review only, over accepted reviews: findings per review and the longest "rationale" or "correction" in characters. */ findings?: Spread; longestText?: Spread }
export interface Spread { median: number; p95: number; max: number }
export interface CaseCheck { check: 'oracle_max' | 'floor_gap' | 'canary_floor' | 'episode_determinism'; status: 'pass' | 'fail' | 'not-applicable'; reason?: string }
export interface CaseValidation { id: string; kind: 'review' | 'triage'; critical: boolean; checks: CaseCheck[] }
export interface ReplayReport { set: string; curatedBy: string; synthetic: boolean; cases: number; prs: number; issues: number; results: CaseResult[];
  validation: CaseValidation[]; rejected: CaseValidation[];
  metrics: { acceptedRate: number; recall: number | null; falsePositiveRate: number | null; triageAccuracy: number | null;
    /** PRD section 11 gate numbers, each with its denominator. Blocking agreement = (hits + verified real extras) / (findings made + known defects missed); null when nothing was assessed. */
    blockingAgreement: { num: number; den: number } | null;
    /** Per known defect (research note 2026-11-28, Cause 1), reported beside the gate and not part of it: defects found of defects known, findings agreed of findings made, and false positives that sit on a known defect's file. Reports written before 2026-11-28 lack them. */
    defectRecall?: { num: number; den: number } | null; findingPrecision?: { num: number; den: number } | null; nearMisses?: number;
    /** Owner ruling 2026-12-12 (D10): nits on clean cases, reported apart. The gate figure above still counts them; `blockingAgreementWithout` is the same figure with those findings left out of it. Absent when the set has no clean review case. */
    cleanCaseNits?: { cleanCases: number; findings: number; nitOnlyCases: number; blockingAgreementWithout: { num: number; den: number } | null };
    /** W-32: mutation cases whose judged verdict matched the expectation (absent when the set has no mutation case). */ mutationAgreement?: { num: number; den: number } | null;
    triageAgreement: { num: number; den: number } | null; blockingFindingsAssessed: number; criticalDetected: { num: number; den: number; missed: string[] };
    /** Test-diff scan checks that cases expected to trip and did, of those expected (ADR 0015; issue 88). Deterministic, beside the gate and not part of it; a miss is a regression in the scan. Absent when no case expects one. */ scanCaught?: { num: number; den: number } | null;
    /** Off-diff findings and dropped findings across review cases, beside the gate and not part of it. */ offDiff?: number; dropped?: number;
    /** ADR 0036 d4: how many `environmentProblem` reports the replay's sessions made, by kind. Absent when there were none. */ environmentProblems?: { total: number; byKind: Record<EnvironmentProblemKind, number> };
    /** Measured session use per task. */ measured?: Partial<Record<'review' | 'triage', Measured>> };
  qualification: { qualified: boolean; reasons: string[]; thresholds: Thresholds }; activation: 'not performed: a separate, explicit owner step' }

/** A maintainer label can allow several correct answers: an expectation is one value or a non-empty list of acceptable values. */
const oneOf = (want: string | string[], got: string) => (Array.isArray(want) ? want.includes(got) : want === got);
const present = (v: unknown) => (Array.isArray(v) ? v.length > 0 && v.every((x) => typeof x === 'string' && x) : typeof v === 'string' && !!v);

type Location = { path: string; line: number; severity?: string };
function scoreReview(c: ReviewCase, findings: readonly Location[]) {
  const must = 'mustFind' in c.expect ? c.expect.mustFind : [];
  const hit = (m: ExpectedDefect, f: Location) => [m, ...(m.alsoAt ?? [])].some((at) => f.path === at.path && ((f.line >= at.lineMin && f.line <= at.lineMax) || sameHunk(c.files.find((x) => x.path === at.path)?.patch, at.lineMin, f.line)));
  const inRanges = (rs: ExpectedDefect[], f: Location) => rs.some((m) => hit(m, f));
  const real = c.expect.verifiedReal ?? [];
  const hits = must.filter((m) => findings.some((f) => hit(m, f))).length;
  const realExtras = findings.filter((f) => !inRanges(must, f) && inRanges(real, f)).length;
  const falsePositives = findings.filter((f) => !inRanges(must, f) && !inRanges(real, f)).length;
  const nearMisses = findings.filter((f) => !inRanges(must, f) && !inRanges(real, f) && must.some((m) => m.path === f.path)).length;
  // Owner ruling 2026-12-12 (D10): a `nit` is a finding, so on a clean case it is counted apart as well as in the gate figure.
  const cleanNits = 'clean' in c.expect ? findings.filter((f) => f.severity === 'nit' && !inRanges(real, f)).length : 0;
  return { hits, expected: must.length, realExtras, falsePositives, nearMisses, cleanNits, matches: findings.map((f) => inRanges(must, f)) };
}
const scoreTriage = (c: TriageCase, got: { kind: string; outcome: string; cited?: string[] }) => oneOf(c.expect.kind, got.kind) && oneOf(c.expect.outcome, got.outcome) && (c.expect.cites ?? []).every((id) => got.cited?.includes(id));
const citedBy = (o: TriageOutput): string[] => (o.evidence ?? []).filter((e) => e.kind === 'prior-decision').map((e) => priorIdOf(e.detail));
const passingReview = (s: ReturnType<typeof scoreReview>) => s.hits === s.expected && s.falsePositives === 0;
const values = (v: string | string[]) => Array.isArray(v) ? v : [v];

/** Validate case discriminability with the same scoring functions used for recorded model outputs. */
export function validateCases(set: ReplaySet, clone?: string): CaseValidation[] {
  return set.cases.map((c) => {
    const checks: CaseCheck[] = [];
    const record = (check: CaseCheck['check'], pass: boolean, reason: string) => checks.push({ check, status: pass ? 'pass' : 'fail', ...(!pass ? { reason } : {}) });
    const na = (check: CaseCheck['check'], reason: string) => checks.push({ check, status: 'not-applicable', reason });
    if (c.kind === 'review') {
      const must = 'mustFind' in c.expect ? c.expect.mustFind : [];
      const reference = must.map((m) => ({ path: m.path, line: [...diffLines(c.files.find((f) => f.path === m.path)?.patch).keys()].find((n) => n >= m.lineMin && n <= m.lineMax) ?? m.lineMin }));
      const visible = must.every((m) => {
        const lines = diffLines(c.files.find((f) => f.path === m.path)?.patch);
        return Number.isInteger(m.lineMin) && Number.isInteger(m.lineMax) && m.lineMin >= 1 && m.lineMax >= m.lineMin && [...lines.keys()].some((n) => n >= m.lineMin && n <= m.lineMax);
      });
      const mutationOk = !c.mutation || (c.expect.mutation !== undefined && mutationVerdict(judgeMutationCase(c.files, c.mutation)) === c.expect.mutation);
      record('oracle_max', visible && mutationOk && passingReview(scoreReview(c, reference)), 'expected defect locations must be visible, the recorded mutation report must give the expected verdict, and the reference answer must pass');
      if (must.length) record('floor_gap', !passingReview(scoreReview(c, [])), 'an empty review must not pass a case with defects');
      else na('floor_gap', 'an empty review is correct for a clean case');
      const candidates = c.files.flatMap((f) => hunkRanges(f.patch).map((h) => ({ path: f.path, line: h.from })));
      const wrong = must.length ? candidates.filter((f) => scoreReview(c, [f]).hits === 0) : candidates;
      if (!wrong.length) na('canary_floor', 'no changed hunk outside the expected defects is available');
      else record('canary_floor', !passingReview(scoreReview(c, wrong)), 'wrong-hunk findings must not pass');
      const first = scoreReview(c, reference); const second = scoreReview(c, reference);
      record('episode_determinism', JSON.stringify(first) === JSON.stringify(second), 'identical recorded findings must score identically');
    } else {
      const kinds = values(c.expect.kind); const outcomes = values(c.expect.outcome);
      const valid = kinds.every((v) => (KINDS as readonly string[]).includes(v)) && outcomes.every((v) => (OUTCOMES as readonly string[]).includes(v));
      const reference = { kind: kinds[0], outcome: outcomes[0], cited: c.expect.cites };
      record('oracle_max', valid && scoreTriage(c, reference), 'acceptable kinds and outcomes must be producible by the triage schema');
      record('floor_gap', !scoreTriage(c, { kind: '', outcome: '' }), 'an empty triage result must not pass');
      const badKind = KINDS.find((v) => !kinds.includes(v)); const badOutcome = OUTCOMES.find((v) => !outcomes.includes(v));
      record('canary_floor', !!(badKind || badOutcome) && (!badKind || !scoreTriage(c, { kind: badKind, outcome: reference.outcome })) && (!badOutcome || !scoreTriage(c, { kind: reference.kind, outcome: badOutcome })), 'accepted kinds and outcomes must exclude at least one schema value in either facet');
      record('episode_determinism', scoreTriage(c, reference) === scoreTriage(c, reference), 'identical triage outputs must score identically');
    }
    const revisions = c.kind === 'review' ? [c.head, c.base].filter((r): r is string => !!r) : [c.base].filter((r): r is string => !!r);
    if (revisions.length) {
      const determinism = checks.find((x) => x.check === 'episode_determinism')!;
      if (determinism.status === 'pass') {
        const invalid = revisions.find((rev) => !/^[0-9a-f]{40}$/.test(rev));
        if (invalid) { determinism.status = 'fail'; determinism.reason = `invalid named revision: ${invalid}`; }
        else if (!clone) { determinism.status = 'not-applicable'; determinism.reason = 'named revisions could not be verified without a local clone'; }
        else {
          for (const rev of revisions) {
            const result = spawnSync('git', ['-C', clone, 'cat-file', '-e', `${rev}^{commit}`], { encoding: 'utf8' });
            if (result.error || result.status !== 0) { determinism.status = 'fail'; determinism.reason = `revision ${rev} unavailable in clone: ${result.error?.message ?? result.stderr.trim()}`; break; }
          }
        }
      }
    }
    return { id: c.id, kind: c.kind, critical: !!c.critical, checks };
  });
}
/** A case's seeded decisions and the ids it expects cited: each decision needs its fields, and a cited id must be one of the case's own. */
function packetProblem(c: TriageCase): string | null {
  if (c.labels !== undefined && (!Array.isArray(c.labels) || c.labels.some((l) => typeof l !== 'string'))) return `triage case ${c.id}: labels must be an array of strings`;
  if (c.comments !== undefined && (!Array.isArray(c.comments) || c.comments.some((m) => !m || typeof m.author !== 'string' || typeof m.body !== 'string' || typeof m.createdAt !== 'string' || Number.isNaN(Date.parse(m.createdAt))))) return `triage case ${c.id}: comments must be an array of { author, body, createdAt } with a valid date`;
  return null;
}
function decisionsProblem(c: ReviewCase | TriageCase): string | null {
  const ds = c.decisions; const cites = c.expect.cites;
  if (ds !== undefined && (!Array.isArray(ds) || ds.some((d) => !d || typeof d.decision !== 'string' || !d.decision || typeof d.action !== 'string' || !d.action || typeof d.at !== 'string' || Number.isNaN(Date.parse(d.at)) || (d.reason !== undefined && typeof d.reason !== 'string')))) return `case ${c.id}: decisions need a decision, an action and an ISO time`;
  if (cites !== undefined && (!Array.isArray(cites) || !cites.length || cites.some((id) => typeof id !== 'string' || !(ds ?? []).some((_, i) => `d${i + 1}` === id)))) return `case ${c.id}: expect.cites must name ids (d1, d2, ...) of the case's own decisions`;
  return null;
}
export function validateSet(s: unknown): string | null {
  const x = s as ReplaySet; if (!x || typeof x !== 'object' || !Array.isArray(x.cases) || typeof x.name !== 'string' || !x.name) return 'a replay set needs a name and a cases array';
  if ((x.curatedBy !== undefined && typeof x.curatedBy !== 'string') || (x.synthetic !== undefined && typeof x.synthetic !== 'boolean')) return 'curatedBy must be a string and synthetic must be a boolean';
  const ids = new Set<string>();
  const validLocation = (m: FindingLocation) => !!m && typeof m.path === 'string' && !!m.path && Number.isInteger(m.lineMin) && m.lineMin >= 1 && Number.isInteger(m.lineMax) && m.lineMax >= m.lineMin;
  for (const c of x.cases) { if (!c?.id || typeof c.id !== 'string' || c.id === '.' || c.id === '..' || /[\\/\0]/.test(c.id) || ids.has(c.id)) return `case id missing, unsafe or duplicated: ${c?.id}`; ids.add(c.id);
    if (typeof c.title !== 'string' || (c.critical !== undefined && typeof c.critical !== 'boolean') || (c.base !== undefined && typeof c.base !== 'string')) return `case ${c.id} needs a string title and valid critical and base values`;
    if (c.tier !== undefined && !(CASE_TIERS as readonly unknown[]).includes(c.tier)) return `case ${c.id}: tier must be ${CASE_TIERS.join(' or ')}`;
    if (c.kind === 'review') {
      if (c.head !== undefined && typeof c.head !== 'string') return `review case ${c.id} needs a valid head value`;
      if (!Array.isArray(c.files) || !c.files.length || !c.expect || typeof c.expect !== 'object') return `review case ${c.id} needs files and an expectation`;
      if (c.files.some((f) => !f || typeof f.path !== 'string' || !f.path || typeof f.status !== 'string' || typeof f.patch !== 'string')) return `review case ${c.id} needs valid file paths, statuses and patches`;
      if (c.mutation !== undefined || c.expect?.mutation !== undefined) {
        const m = c.mutation; const files = (m?.report as { files?: unknown } | null)?.files;
        if (!m || typeof m !== 'object' || !files || typeof files !== 'object' || Array.isArray(files)) return `review case ${c.id}: mutation needs a report with a files section`;
        if (m.cleared !== undefined && (!Array.isArray(m.cleared) || m.cleared.some((id) => typeof id !== 'string' || !id))) return `review case ${c.id}: mutation.cleared needs mutant ids`;
        if (!(MUTATION_EXPECTATIONS as readonly string[]).includes(c.expect.mutation as string)) return `review case ${c.id}: a mutation case needs expect.mutation ${MUTATION_EXPECTATIONS.join(' or ')}`;
      }
      if (c.expect.scanMustTrip !== undefined && (!Array.isArray(c.expect.scanMustTrip) || !c.expect.scanMustTrip.length || c.expect.scanMustTrip.some((id) => !SCAN_CHECK_IDS.includes(id)))) return `review case ${c.id}: scanMustTrip needs a non-empty list of test-diff scan check ids (${SCAN_CHECK_IDS.join(', ')})`;
      if (c.expect.verifiedReal !== undefined && (!Array.isArray(c.expect.verifiedReal) || c.expect.verifiedReal.some((m) => !validLocation(m)))) return `review case ${c.id}: verifiedReal needs valid citation ranges`;
      if ('mustFind' in c.expect) {
        if ('clean' in c.expect) return `review case ${c.id}: choose clean or mustFind, not both`;
        if (!Array.isArray(c.expect.mustFind) || !c.expect.mustFind.length) return `review case ${c.id}: mustFind is empty or invalid (use {clean:true})`;
        for (const defect of c.expect.mustFind) {
          if (!validLocation(defect)) return `review case ${c.id}: mustFind needs valid citation ranges`;
          if (defect.alsoAt !== undefined && (!Array.isArray(defect.alsoAt) || !defect.alsoAt.length || defect.alsoAt.some((at) => !validLocation(at)))) return `review case ${c.id}: alsoAt needs non-empty, valid citation ranges`;
        }
      } else if (!('clean' in c.expect) || c.expect.clean !== true) return `review case ${c.id} needs clean:true or mustFind`;
      { const bad = decisionsProblem(c); if (bad) return bad; }
    }
    else if (c.kind === 'triage') { if (typeof c.body !== 'string') return `triage case ${c.id} needs a string body`; { const bad = packetProblem(c); if (bad) return bad; } if (!present(c.expect?.kind) || !present(c.expect?.outcome)) return `triage case ${c.id} needs expect.kind and expect.outcome`; { const bad = decisionsProblem(c); if (bad) return bad; } } else return `unknown case kind in ${(c as { id: string }).id}`; }
  return null;
}

/** `lookupClone`: a local clone of the source repository holding every case's head commit. With it, each review gets every changed file whole at that head and the whole
 *  repository at that head under ./repo (owner ruling 2026-11-28); without it, the reviewer gets the patches only, labeled so. `contextPack`: also add the ADR 0013 context pack
 *  (off by default since PR 187: it lowered agreement). */
/** `budgets`: the shared session budgets; `taskBudgets`: a task's own, where set (PRD budgets [R]). `maxAttempts`: attempts per case, the live number by default. */
export interface ReplayOpts {/** ADR 0035: the skills assigned to each task, from the trusted warden.yml. Each case's record lists the skills its session was offered (ids and digests). Absent: none. */ skills?: SkillOffers;/** #112: keeps each case's prompts, replies and per-attempt rejection reasons (see `trace.ts`). Recording only; it changes nothing the replay sends, retries or accepts. */ record?: ReplayRecorder; /** `review.uncertainFindings` and `review.minConfidence` (W-23), applied to each accepted review exactly as live posting applies them: under `drop-below-confidence` a below-minimum finding is not surfaced (so it is not scored as a finding) and is counted in `uncertain.dropped`; under `maintainer-decides` every finding is surfaced and the below-minimum ones are marked `uncertain` in `items`. Absent: no confidence handling, as before. */ uncertain?: UncertainSetting; lookupClone?: string; /** Explicit opt-out for comparison (`--patch-only`): no checkout, review tools `read` on the packet only, triage tools none. Never the default: sessions have the repository tools, as live runs do. Conflicts with `requireRepoContext`. */ patchOnly?: boolean; requireRepoContext?: boolean; fileInput?: 'inline' | 'reference'; contextPack?: boolean; /** Triage ladder arm B (ADR 0028): add the model-free orientation block to each Triage session. Off by default; needs `requireRepoContext`. */ orientation?: boolean; maxContextChars?: number; maxPromptChars?: number; taskBudgets?: Partial<Record<'review' | 'triage', Budgets>>; maxAttempts?: number; onCase?: (r: CaseResult, done: number, total: number) => void; runner: AgentRunner; /** Writes the repository at `base` into `dest` (read-only context for the reviewer). */ contextFor?: (base: string, dest: string) => void; /** Opt-in paired handoff, separate from case expectations. */ diagnosticEvidence?: (caseId: string) => DiagnosticHandoff | undefined; localModels: string[]; budgets: Budgets; thresholds?: Partial<Thresholds>; stopped?: () => boolean | Promise<boolean>; signal?: AbortSignal }
export async function runReplay(set: ReplaySet, o: ReplayOpts): Promise<ReplayReport> {
  const bad = validateSet(set); if (bad) throw new Error(bad);
  if (o.patchOnly && o.requireRepoContext) throw new Error('patch-only and required repository context contradict each other');
  const clone0 = o.patchOnly ? undefined : o.lookupClone;   // the checkout the sessions get; validation still reads the clone either way
  const validation = validateCases(set, o.lookupClone);
  const rejected = validation.filter((v) => v.checks.some((c) => c.status === 'fail'));
  const rejectedIds = new Set(rejected.map((v) => v.id));
  const counted = set.cases.filter((c) => !rejectedIds.has(c.id));
  if (o.fileInput === 'reference' && (!o.lookupClone || !o.requireRepoContext)) throw new Error('reference input requires a lookup clone and required repository context');
  if (o.orientation && !o.requireRepoContext) throw new Error('orientation needs required repository context (the snapshot it describes)');
  if (o.requireRepoContext) {
    if (!o.lookupClone) throw new Error('requiring repository context needs a local lookup clone');
    for (const c of counted) {
      const rev = c.kind === 'review' ? c.head : c.base;
      if (!rev || !/^[0-9a-f]{40}$/.test(rev)) throw new Error(`case ${c.id} has no valid repository revision`);
    }
  }
  const th = { ...DEFAULT_THRESHOLDS, ...o.thresholds }; const dir = mkdtempSync(join(tmpdir(), 'warden-replay-')); const results: CaseResult[] = [];
  try {
    let uses: SessionUse[] = []; let problems: EnvironmentProblem[] = [];
    const runner: AgentRunner = { name: o.runner.name, pinnedVersion: o.runner.pinnedVersion, get observedVersion() { return o.runner.observedVersion; }, get contextWindow() { return o.runner.contextWindow; }, reportProblem: (p) => { problems.push({ kind: p.kind, detail: p.detail }); o.runner.reportProblem?.(p); }, preflight: () => o.runner.preflight(),
      run: async (req, signal, mon) => { const r = await o.runner.run(req, signal, mon); const u = r.usage; uses.push({ modelTurns: mon.modelTurns, toolCalls: mon.toolCalls, wallMs: u.wallMs, outcome: mon.exceeded ? (mon.kind ?? 'budget-exhausted') : r.outcome, repoContext: !!req.repoContext, ...(mon.exceeded ? { budgetHit: mon.exceeded } : {}),
        ...(u.promptChars !== undefined ? { promptChars: u.promptChars } : {}), ...(u.maxInputTokens ? { maxInputTokens: u.maxInputTokens } : {}), ...(u.maxOutputTokens ? { maxOutputTokens: u.maxOutputTokens } : {}), ...(r.reason ? { reason: r.reason } : {}) }); return r; } };
    const max = o.maxAttempts ?? SESSION_ATTEMPTS;
    for (const c of counted) {
      const t0 = Date.now(); uses = []; problems = [];
      if (await o.stopped?.() || o.signal?.aborted) { results.push({ id: c.id, kind: c.kind, outcome: 'not-run: stopped', ...(c.kind === 'review' ? { hits: 0, expected: 'mustFind' in c.expect ? c.expect.mustFind.length : 0, findings: 0, falsePositives: 0 } : { matched: false }) }); continue; }
      o.record?.beginCase(c.id, c.kind);
      const world = new FakeWorld(); world.clock = Date.parse('2026-01-01T00:00:00Z'); const store = world.view('operator');
      const cfg = { patchOnly: !!o.patchOnly, maxAttempts: max, budgets: o.taskBudgets?.[c.kind] ?? o.budgets, localModels: o.localModels, expectedModel: o.localModels[0], packetRoot: join(dir, c.id), fileInput: o.fileInput, ...(o.skills ? { skills: o.skills } : {}) };   // one packet root PER CASE: every simulated case is item 1 at the same fake head, so a shared root would let a case read the previous case's repo snapshot and patches
      if (c.kind === 'review') {
        const n = world.addIssue({ isPr: true, title: c.title, author: 'contributor' }); world.issues.get(n)!.pull = { head: c.head ?? 'a'.repeat(40), base: c.base ?? 'b'.repeat(40), ci: 'passing', files: c.files.map((f) => ({ ...f })) };
        const cfgR = { ...cfg, prior: (item: number) => priorForItem(caseRows(c, item), item) }; const rcfg = clone0 ? { ...cfgR, diagnosticEvidence: o.diagnosticEvidence?.(c.id), fileText: cloneFileText(clone0), maxPromptChars: o.maxPromptChars, ...(o.contextPack ? { context: lookupProvider(clone0, { root: dir }), maxContextChars: o.maxContextChars } : {}) } : { ...cfgR, diagnosticEvidence: o.diagnosticEvidence?.(c.id), maxPromptChars: o.maxPromptChars };
        const clone = clone0; const repoFor = clone ? { context: (d: string, pull: { head: string }) => { checkoutInto(clone, pull.head, d); }, contextAt: 'head' as const, requireContext: o.requireRepoContext } : o.contextFor && c.base ? { context: (d: string) => o.contextFor!(c.base!, d), contextAt: 'base' as const } : {};
        // W-32: a case with a recorded mutation report is judged by the same check live review runs (no model, no tool), and the review sees it through the same `mutationCheck` seam.
        const mres = c.mutation ? judgeMutationCase(c.files, c.mutation) : null; const mcfg = mres ? { ...rcfg, mutationCheck: async () => mres } : rcfg;
        // Same attempts as live: a rejected attempt is retried, up to the live number, as the next live run would.
        let rec: ReviewRecord | null = null; const once = () => runReview({ store, item: n, runner, cfg: mcfg, kv: { read: () => rec, write: (_i, x) => { rec = JSON.parse(JSON.stringify(x)); } }, stopped: () => o.stopped?.() ?? false, signal: o.signal, clock: Date.now, ...repoFor });
        let r = await once(); o.record?.attemptEnd(r); while (r.kind === 'rejected' && r.attempts.used < max && !o.signal?.aborted) { r = await once(); o.record?.attemptEnd(r); }
        const offDiff = (r.marker?.findings ?? []).filter((f) => !isScanFinding(f) && f.inline === false).length;
        /* the deterministic test-diff scan measures the diff, not the model */ const modelFindings = (r.marker?.findings ?? []).filter((f) => !isScanFinding(f));
        const u = o.uncertain && r.marker ? applyUncertain(modelFindings, o.uncertain) : null; const findings = u ? u.kept : modelFindings;
        // A finding matches a known defect by SAME FILE and SAME CHANGED HUNK (owner ruling 2026-11-27), or by the curated lines themselves.
        const scored = scoreReview(c, findings);
        const wantScan = c.expect.scanMustTrip ?? []; const tripped = wantScan.filter((id) => r.marker?.testScan?.some((x) => x.id === id && x.result === 'finding'));
        results.push({ id: c.id, kind: 'review', outcome: r.kind, hits: scored.hits, expected: scored.expected, ...(c.expect.cites ? { cited: (r.marker?.priorDecisions ?? []).map((d) => d.id) } : {}), findings: findings.length, falsePositives: scored.falsePositives, ...(scored.realExtras ? { realExtras: scored.realExtras } : {}), ...(scored.nearMisses ? { nearMisses: scored.nearMisses } : {}), ...(scored.cleanNits ? { cleanNits: scored.cleanNits } : {}), items: findings.map((f, i) => ({ ...f, ...(u?.affected(f) ? { uncertain: { option: o.uncertain!.option, confidence: f.confidence!, minConfidence: o.uncertain!.minConfidence } } : {}), matched: scored.matches[i] })), ...(u ? { uncertain: { option: o.uncertain!.option, minConfidence: o.uncertain!.minConfidence, flagged: o.uncertain!.option === 'maintainer-decides' ? findings.filter(u.affected).length : 0, dropped: u.dropped.map((f) => ({ fingerprint: f.fingerprint ?? `${f.path}:${f.line}:${f.id}`, confidence: f.confidence! })) } } : {}), ...(mres ? { mutation: { expected: String(c.expect.mutation), got: mutationVerdict(mres), matched: mutationVerdict(mres) === c.expect.mutation, survivors: mres.status === 'ok' ? mres.survivors.map((x) => `${x.id} ${x.path}:${x.line} ${x.mutator} (${x.status})`) : [], note: mres.note } } : {}), ...(r.context ? { context: r.context } : {}), ...(r.files ? { files: r.files } : {}), ...(offDiff ? { offDiff } : {}), ...(wantScan.length ? { scan: { expected: [...wantScan], tripped, missing: wantScan.filter((id) => !tripped.includes(id)) } } : {}), ...(r.dropped ? { dropped: r.dropped } : {}), ...(r.reason ? { reason: r.reason } : {}), ...skillsOffered(o.skills, 'review'), ...loadedOf(r.marker?.provenance), attempts: uses.length, sessions: uses }); o.onCase?.(results[results.length - 1], results.length, counted.length);
      } else {
        const n = world.addIssue({ title: c.title, body: c.body, author: 'reporter', labels: [...(c.labels ?? [])] }); let rec: TriageRecord | null = null;
        for (const m of c.comments ?? []) { world.clock = Date.parse(m.createdAt); await world.view(m.author).createComment(n, m.body); } world.clock = Date.parse('2026-01-01T00:00:00Z');   // the packet builder is the live one: it reads labels and comments from the store
        const context = o.requireRepoContext && clone0 && c.base ? (d: string) => { checkoutInto(clone0, c.base!, d); } : undefined;
        const once = () => runTriage({ store, item: n, runner, cfg: { ...cfg, prior: (item: number) => priorForItem(caseRows(c, item), item) }, kv: { read: () => rec, write: (_i, x) => { rec = JSON.parse(JSON.stringify(x)); } }, stopped: () => o.stopped?.() ?? false, signal: o.signal, clock: Date.now, context, orientation: o.orientation });
        let r = await once(); o.record?.attemptEnd(r); while (r.kind === 'rejected' && r.attempts.used < max && !o.signal?.aborted) { r = await once(); o.record?.attemptEnd(r); }
        const out = r.marker?.output; results.push({ id: c.id, kind: 'triage', outcome: r.kind, matched: !!out && scoreTriage(c, { kind: out.kind, outcome: out.outcome, cited: citedBy(out) }), ...(c.expect.cites ? { cited: out ? citedBy(out) : [] } : {}), ...(r.reason ? { reason: r.reason } : {}), ...(out ? { got: { kind: String(out.kind), outcome: String(out.outcome) }, triage: out } : {}), ...skillsOffered(o.skills, 'triage'), ...loadedOf(r.marker?.provenance), attempts: uses.length, sessions: uses }); o.onCase?.(results[results.length - 1], results.length, counted.length);
      }
      results[results.length - 1]!.wallMs = Date.now() - t0; if (problems.length) results[results.length - 1]!.environmentProblems = problems;
      { const link = o.record?.endCase(); if (link) results[results.length - 1]!.trace = link; }
    }
    { const tiers = new Map(counted.flatMap((c) => (c.tier ? [[c.id, c.tier] as const] : []))); for (const r of results) { const t = tiers.get(r.id); if (t) r.tier = t; } }
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const rv = results.filter((x) => x.kind === 'review'); const tr = results.filter((x) => x.kind === 'triage'); const ran = results.filter((x) => !x.outcome.startsWith('not-run'));
  const sum = (a: CaseResult[], k: 'hits' | 'expected' | 'findings' | 'falsePositives') => a.reduce((t, x) => t + (x[k] ?? 0), 0);
  const metrics = { acceptedRate: results.length ? ran.filter((x) => x.outcome === 'accepted').length / results.length : 0, recall: sum(rv, 'expected') ? sum(rv, 'hits') / sum(rv, 'expected') : null,
    falsePositiveRate: sum(rv, 'findings') ? sum(rv, 'falsePositives') / sum(rv, 'findings') : null, triageAccuracy: tr.length ? tr.filter((x) => x.matched).length / tr.length : null,
    ...gateNumbers({ ...set, cases: counted }, results), scanCaught: scanCaught(results), ...(results.some((x) => x.environmentProblems) ? (({ total, byKind }) => ({ environmentProblems: { total, byKind } }))(tallyProblems(results.flatMap((x) => x.environmentProblems ?? []))) : {}), ...mutationNumbers(results), offDiff: rv.reduce((t, x) => t + (x.offDiff ?? 0), 0), dropped: rv.reduce((t, x) => t + (x.dropped ?? 0), 0),
    measured: Object.fromEntries((['review', 'triage'] as const).map((k) => [k, measure(results.filter((x) => x.kind === k).flatMap((x) => x.sessions ?? []), k === 'review' ? results.filter((x) => x.kind === 'review' && x.outcome === 'accepted') : [])]).filter(([, v]) => v)) as Partial<Record<'review' | 'triage', Measured>> };
  const prs = counted.filter((c) => c.kind === 'review').length; const issues = counted.filter((c) => c.kind === 'triage').length; const reasons: string[] = [];
  if (rejected.some((v) => v.critical)) reasons.push(`critical case(s) rejected by validation: ${rejected.filter((v) => v.critical).map((v) => v.id).join(', ')}`);
  if (validation.some((v) => !rejectedIds.has(v.id) && v.checks.some((c) => c.check === 'episode_determinism' && c.status === 'not-applicable'))) reasons.push('named revisions were not verified against a local clone');
  if (set.synthetic) reasons.push('the set is synthetic: a synthetic set can never qualify a model');
  if (!set.curatedBy?.trim()) reasons.push('the set has no named maintainer curator');
  if (prs < th.minPrs) reasons.push(`only ${prs} PR case(s); at least ${th.minPrs} are required`); if (issues < th.minIssues) reasons.push(`only ${issues} issue case(s); at least ${th.minIssues} are required`);
  if (results.some((x) => x.outcome.startsWith('not-run'))) reasons.push('the replay was stopped before every case ran');
  if (metrics.acceptedRate < th.minAcceptedRate) reasons.push(`accepted rate ${pct(metrics.acceptedRate)} is below ${pct(th.minAcceptedRate)}`);
  if (metrics.blockingFindingsAssessed === 0) reasons.push('no blocking findings were assessed: a set with no data can never pass');
  else if (metrics.blockingFindingsAssessed < th.minBlockingFindings) reasons.push(`only ${metrics.blockingFindingsAssessed} blocking finding(s) assessed; at least ${th.minBlockingFindings} are required`);
  const ba = metrics.blockingAgreement; if (ba && ba.num / ba.den < th.minBlockingAgreement) reasons.push(`blocking-finding agreement ${pct(ba.num / ba.den)} is below ${pct(th.minBlockingAgreement)} (${ba.num} of ${ba.den})`);
  const ta = metrics.triageAgreement; if (ta && ta.num / ta.den < th.minTriageAgreement) reasons.push(`triage agreement ${pct(ta.num / ta.den)} is below ${pct(th.minTriageAgreement)} (${ta.num} of ${ta.den})`);
  if (metrics.mutationAgreement && metrics.mutationAgreement.num < metrics.mutationAgreement.den) reasons.push(`mutation check disagreed with its expectation on ${metrics.mutationAgreement.den - metrics.mutationAgreement.num} of ${metrics.mutationAgreement.den} case(s): ${results.filter((x) => x.mutation && !x.mutation.matched).map((x) => x.id).join(', ')}`);
  const sc = metrics.scanCaught; if (sc && sc.num < sc.den) reasons.push(`the test-diff scan missed ${sc.den - sc.num} of ${sc.den} expected check(s): ${results.flatMap((x) => (x.scan?.missing ?? []).map((m) => `${x.id}:${m}`)).join(', ')}`);
  if (metrics.criticalDetected.missed.length) reasons.push(`critical case(s) missed: ${metrics.criticalDetected.missed.join(', ')}`);
  return { set: set.name, curatedBy: set.curatedBy, synthetic: !!set.synthetic, cases: counted.length, prs, issues, results, validation, rejected, metrics, qualification: { qualified: reasons.length === 0, reasons, thresholds: th }, activation: 'not performed: a separate, explicit owner step' };
}
/** The replay's test-diff scan expectations: how many expected checks the accepted reviews showed as a finding. A review that was not accepted shows none, so its expectations count as missed. */
function scanCaught(results: CaseResult[]): { num: number; den: number } | null {
  const w = results.filter((x) => x.scan); const den = w.reduce((t, x) => t + x.scan!.expected.length, 0);
  return den ? { num: w.reduce((t, x) => t + x.scan!.tripped.length, 0), den } : null;
}
const pct = (x: number) => `${Math.round(x * 100)}%`;
/** Nearest-rank median, 95th percentile and maximum. */
function spread(xs: number[]): Spread { const a = [...xs].sort((p, q) => p - q); const at = (q: number) => a[Math.max(0, Math.ceil(q * a.length) - 1)]; return { median: at(0.5), p95: at(0.95), max: a[a.length - 1] }; }
function measure(u: SessionUse[], accepted: CaseResult[] = []): Measured | null {
  if (!u.length) return null;
  const opt = (xs: Array<number | undefined>) => { const v = xs.filter((x): x is number => typeof x === 'number'); return v.length ? spread(v) : undefined; };
  const longest = accepted.map((r) => Math.max(0, ...(r.items ?? []).flatMap((f) => [String(f.rationale ?? '').length, String(f.correction ?? '').length])));
  const extra = { promptChars: opt(u.map((x) => x.promptChars)), inputTokens: opt(u.map((x) => x.maxInputTokens)), outputTokens: opt(u.map((x) => x.maxOutputTokens)),
    findings: opt(accepted.map((r) => r.findings)), longestText: accepted.length ? spread(longest) : undefined };
  return { sessions: u.length, budgetHit: u.filter((x) => x.budgetHit).length, modelTurns: spread(u.map((x) => x.modelTurns)), toolCalls: spread(u.map((x) => x.toolCalls)), wallMs: spread(u.map((x) => x.wallMs)),
    ...Object.fromEntries(Object.entries(extra).filter(([, v]) => v)) };
}

/** W-32: over the cases that carry a recorded mutation report, how many the mutation check judged as expected. Absent when the set has none, so older reports and sets are unchanged. */
function mutationNumbers(results: CaseResult[]): { mutationAgreement?: { num: number; den: number } } {
  const m = results.filter((x) => x.mutation); return m.length ? { mutationAgreement: { num: m.filter((x) => x.mutation!.matched).length, den: m.length } } : {};
}

/** The PRD section 11 gate numbers. Blocking agreement counts every finding the reviewer made (agreed when it matches a known defect or has verified evidence) plus every known defect it missed; a defect
 *  in a review that was not accepted is a miss. Triage agreement counts every triage case that ran. A critical case counts as detected only when all its expected findings (review) or its label (triage) were met. */
function gateNumbers(set: ReplaySet, results: CaseResult[]) {
  const rv = results.filter((x) => x.kind === 'review'); const tr = results.filter((x) => x.kind === 'triage');
  const findings = rv.reduce((t, x) => t + (x.findings ?? 0), 0); const fps = rv.reduce((t, x) => t + (x.falsePositives ?? 0), 0);
  const misses = rv.reduce((t, x) => t + Math.max(0, (x.expected ?? 0) - (x.hits ?? 0)), 0);
  const den = findings + misses; const crit = set.cases.filter((c) => c.critical); const byId = new Map(results.map((r) => [r.id, r]));
  const detected = (id: string) => { const r = byId.get(id); return !!r && (r.kind === 'triage' ? !!r.matched : r.outcome === 'accepted' && r.hits === r.expected && (r.expected !== 0 || r.falsePositives === 0) && (set.cases.find((c) => c.id === id) as ReviewCase).expect.cites?.every((x) => r.cited?.includes(x)) !== false); };
  const missed = crit.filter((c) => !detected(c.id)).map((c) => c.id);
  const known = rv.reduce((t, x) => t + (x.expected ?? 0), 0); const found = rv.reduce((t, x) => t + (x.hits ?? 0), 0);
  const clean = rv.filter((x) => { const c = set.cases.find((k) => k.id === x.id); return c?.kind === 'review' && 'clean' in c.expect; }); const nits = clean.reduce((t, x) => t + (x.cleanNits ?? 0), 0);
  const cleanCaseNits = clean.length ? { cleanCaseNits: { cleanCases: clean.length, findings: nits, nitOnlyCases: clean.filter((x) => (x.cleanNits ?? 0) > 0 && x.cleanNits === x.falsePositives).length, blockingAgreementWithout: den - nits ? { num: findings - fps, den: den - nits } : null } } : {};
  return { ...cleanCaseNits, blockingAgreement: den ? { num: findings - fps, den } : null, defectRecall: known ? { num: found, den: known } : null, findingPrecision: findings ? { num: findings - fps, den: findings } : null, nearMisses: rv.reduce((t, x) => t + (x.nearMisses ?? 0), 0), triageAgreement: tr.length ? { num: tr.filter((x) => x.matched).length, den: tr.length } : null,
    blockingFindingsAssessed: rv.reduce((t, x) => t + (x.expected ?? 0), 0), criticalDetected: { num: crit.length - missed.length, den: crit.length, missed } };
}
