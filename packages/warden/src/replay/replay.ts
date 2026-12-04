import { isScanFinding } from '../review/test-scan.ts';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { FakeWorld } from '../github/fake.ts';
import { diffLines, hunkRanges, sameHunk } from '../review/findings.ts';
import { runReview } from '../review/slice.ts';
import type { ReviewRecord } from '../review/slice.ts';
import { runTriage } from '../triage/slice.ts';
import type { TriageRecord } from '../triage/slice.ts';
import type { TriageOutput } from '../triage/schema.ts';
import { KINDS, OUTCOMES } from '../triage/schema.ts';
import type { AgentRunner, Budgets } from '../runner/agent-runner.ts';
import { SESSION_ATTEMPTS } from '../config/defaults.ts';
import { cloneFileText, lookupProvider } from '../lookup/provider.ts';
import { checkoutInto } from '../lookup/checkout.ts';
import type { ContextSummary } from '../review/context.ts';
import type { DiagnosticHandoff } from '../review/prompt.ts';

/** P7 replay and qualification framework. A maintainer-curated set of historical PRs and issues, each with a known-good expectation, is replayed against the
 *  configured local model in a SIMULATED repository (nothing touches GitHub). The result is a measured report and a qualification VERDICT only: this module can
 *  never turn anything on, a synthetic set can never qualify, and activation is a separate, explicit owner step that does not exist here. */
export interface PullFileCase { path: string; status: string; patch: string }
export interface FindingLocation { path: string; lineMin: number; lineMax: number }
export interface ExpectedDefect extends FindingLocation { /** Curator-approved alternative citations for this SAME defect, such as a broken caller. */ alsoAt?: FindingLocation[] }
export interface CausalAdjudication {
  findingId: string;
  outcome: 'expected-defect' | 'verified-real' | 'false-positive';
  /** Zero-based index into `expect.mustFind`; required when outcome is `expected-defect`. */
  defectIndex?: number;
  adjudicatedBy: string;
  rationale: string;
}
/** `head`/`base`: the pull request's commits. `base` serves the optional read-only repository snapshot (`contextFor`); `head` serves the context pack (`lookupClone`). */
export interface ReviewCase { id: string; kind: 'review'; title: string; /** A case the maintainer marked critical: the replay must detect it (PRD section 11). */ critical?: boolean; head?: string; base?: string; files: PullFileCase[]; expect: ({ clean: true } | { mustFind: ExpectedDefect[] }) & { /** Locations of independently verified real extras outside mustFind; overlap alone does not classify a returned finding. */ verifiedReal?: FindingLocation[] }; /** Independent, finding-specific causal rulings. Location overlap alone never earns correctness credit. */ causalAdjudications?: CausalAdjudication[] }
export interface TriageCase { id: string; kind: 'triage'; title: string; critical?: boolean; body: string; /** Repository revision at the time of the issue. */ base?: string; expect: { kind: string | string[]; outcome: string | string[] } }
export interface ReplaySet { name: string; curatedBy: string; synthetic?: boolean; cases: Array<ReviewCase | TriageCase> }
/** PRD section 11 (owner ruling 2026-11-27): 90% maintainer agreement separately on blocking findings and on triage outcomes, each with its denominator; at least 10 blocking findings assessed; every curated critical case detected. */
export interface Thresholds { minPrs: number; minIssues: number; minBlockingAgreement: number; minTriageAgreement: number; minBlockingFindings: number; minAcceptedRate: number }
export const DEFAULT_THRESHOLDS: Thresholds = { minPrs: 20, minIssues: 20, minBlockingAgreement: 0.9, minTriageAgreement: 0.9, minBlockingFindings: 10, minAcceptedRate: 0.9 };

export interface CaseResult { id: string; kind: 'review' | 'triage'; outcome: string; context?: ContextSummary; /** Changed files the reviewer got whole at the head, and as a patch only. */ files?: { whole: number; patch: number }; hits?: number; expected?: number; findings?: number; falsePositives?: number; /** Findings independently adjudicated as real but outside mustFind (not counted as false positives). */ realExtras?: number; /** False positives on a known defect's file but outside its lines and hunk: usually a wrong line number, not a wrong defect. */ nearMisses?: number; /** The review's findings as returned, each marked with whether it matched an expected one. */ items?: Array<Record<string, unknown> & { matched: boolean }>; matched?: boolean; reason?: string; got?: { kind: string; outcome: string }; /** Measured wall time of the case in ms. */ wallMs?: number;
  /** Location-supported findings withheld from correctness totals pending independent causal adjudication. */
  provisionalFindings?: number; /** Findings included in correctness denominators (excludes provisional findings). */
  assessedFindings?: number;
  /** Attempts the case used (live and replay get the same number, audit 2026-11-29 item 7), and each session's measured use, for setting per-task budgets (PRD budgets [R]). */
  attempts?: number; sessions?: SessionUse[]; /** Full accepted triage evidence and questions, for auditing decisions rather than only labels. */ triage?: TriageOutput;
  /** Findings left out because they cite a file the reviewer was not shown; findings kept but outside the diff (shown in the review body, not inline; ADR 0028 counts them separately). */
  dropped?: number; offDiff?: number }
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
    /** Findings awaiting causal adjudication are supporting evidence only and excluded from correctness denominators. */
    provisionalFindings?: number; assessedFindings?: number;
    /** PRD section 11 gate numbers, each with its denominator. Blocking agreement counts adjudicated or otherwise assessed findings plus known defects not credited as hits; provisional findings are excluded. */
    blockingAgreement: { num: number; den: number } | null;
    /** Per known defect (research note 2026-11-28, Cause 1), reported beside the gate and not part of it: defects found of defects known, findings agreed of findings made, and false positives that sit on a known defect's file. Reports written before 2026-11-28 lack them. */
    defectRecall?: { num: number; den: number } | null; findingPrecision?: { num: number; den: number } | null; nearMisses?: number;
    triageAgreement: { num: number; den: number } | null; blockingFindingsAssessed: number; criticalDetected: { num: number; den: number; missed: string[] };
    /** Off-diff findings and dropped findings across review cases, beside the gate and not part of it. */ offDiff?: number; dropped?: number;
    /** Measured session use per task. */ measured?: Partial<Record<'review' | 'triage', Measured>> };
  qualification: { qualified: boolean; reasons: string[]; thresholds: Thresholds }; activation: 'not performed: a separate, explicit owner step' }

/** A maintainer label can allow several correct answers: an expectation is one value or a non-empty list of acceptable values. */
const oneOf = (want: string | string[], got: string) => (Array.isArray(want) ? want.includes(got) : want === got);
const present = (v: unknown) => (Array.isArray(v) ? v.length > 0 && v.every((x) => typeof x === 'string' && x) : typeof v === 'string' && !!v);

type Location = { path: string; line: number };
const hitLocation = (c: ReviewCase, m: FindingLocation, f: Location) => f.path === m.path
  && ((f.line >= m.lineMin && f.line <= m.lineMax) || sameHunk(c.files.find((x) => x.path === m.path)?.patch, m.lineMin, f.line));
type ReviewScore = { hits: number; expected: number; realExtras: number; falsePositives: number; nearMisses: number; assessedFindings: number; provisionalFindings: number;
  matches: boolean[]; statuses: Array<'adjudicated-expected' | 'adjudicated-real' | 'adjudicated-false-positive' | 'needs-adjudication' | 'false-positive'> };
export function scoreReview(c: ReviewCase, findings: readonly (Location & { id: string })[]): ReviewScore {
  const must = 'mustFind' in c.expect ? c.expect.mustFind : [];
  const inRanges = (rs: readonly FindingLocation[], f: Location) => rs.some((m) => hitLocation(c, m, f));
  const real = c.expect.verifiedReal ?? [];
  const adjudications = new Map((c.causalAdjudications ?? []).map((a) => [a.findingId, a]));
  const matchedDefects = new Set<number>();
  let realExtras = 0; let falsePositives = 0; let provisionalFindings = 0; let nearMisses = 0; let assessedFindings = 0;
  const statuses: ReviewScore['statuses'] = [];
  for (const f of findings) {
    const ruling = adjudications.get(f.id);
    if (ruling) {
      assessedFindings++;
      if (ruling.outcome === 'expected-defect') { matchedDefects.add(ruling.defectIndex!); statuses.push('adjudicated-expected'); }
      else if (ruling.outcome === 'verified-real') { realExtras++; statuses.push('adjudicated-real'); }
      else { falsePositives++; statuses.push('adjudicated-false-positive'); }
      continue;
    }
    if (inRanges(must, f) || inRanges(real, f)) {
      provisionalFindings++; statuses.push('needs-adjudication');
    } else {
      assessedFindings++; falsePositives++; statuses.push('false-positive');
      if (must.some((m) => m.path === f.path)) nearMisses++;
    }
  }
  const matches = findings.map((f) => adjudications.get(f.id)?.outcome === 'expected-defect');
  return { hits: matchedDefects.size, expected: must.length, realExtras, falsePositives, nearMisses, assessedFindings, provisionalFindings, matches, statuses };
}
const scoreTriage = (c: TriageCase, got: { kind: string; outcome: string }) => oneOf(c.expect.kind, got.kind) && oneOf(c.expect.outcome, got.outcome);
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
      const reference = must.map((m, i) => ({ id: `oracle-${i}`, path: m.path, line: [...diffLines(c.files.find((f) => f.path === m.path)?.patch).keys()].find((n) => n >= m.lineMin && n <= m.lineMax) ?? m.lineMin }));
      const oracle: ReviewCase = { ...c, causalAdjudications: reference.map((f, defectIndex) => ({ findingId: f.id, outcome: 'expected-defect', defectIndex, adjudicatedBy: 'case-validation-oracle', rationale: 'Synthetic scorer canary represents the curated expected cause.' })) };
      const visible = must.every((m) => {
        const lines = diffLines(c.files.find((f) => f.path === m.path)?.patch);
        return Number.isInteger(m.lineMin) && Number.isInteger(m.lineMax) && m.lineMin >= 1 && m.lineMax >= m.lineMin && [...lines.keys()].some((n) => n >= m.lineMin && n <= m.lineMax);
      });
      record('oracle_max', visible && passingReview(scoreReview(oracle, reference)), 'expected defect locations must be visible and the reference answer must pass');
      if (must.length) record('floor_gap', !passingReview(scoreReview(c, [])), 'an empty review must not pass a case with defects');
      else na('floor_gap', 'an empty review is correct for a clean case');
      const candidates = c.files.flatMap((f) => hunkRanges(f.patch).map((h) => ({ id: 'canary', path: f.path, line: h.from })));
      const wrong = candidates.filter((f) => !must.some((m) => [m, ...(m.alsoAt ?? [])].some((at) => hitLocation(c, at, f))));
      if (!wrong.length) na('canary_floor', 'no changed hunk outside the expected defects is available');
      else record('canary_floor', !passingReview(scoreReview(c, wrong)), 'wrong-hunk findings must not pass');
      const first = scoreReview(c, reference); const second = scoreReview(c, reference);
      record('episode_determinism', JSON.stringify(first) === JSON.stringify(second), 'identical recorded findings must score identically');
    } else {
      const kinds = values(c.expect.kind); const outcomes = values(c.expect.outcome);
      const valid = kinds.every((v) => (KINDS as readonly string[]).includes(v)) && outcomes.every((v) => (OUTCOMES as readonly string[]).includes(v));
      const reference = { kind: kinds[0], outcome: outcomes[0] };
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
export function validateSet(s: unknown): string | null {
  const x = s as ReplaySet; if (!x || typeof x !== 'object' || !Array.isArray(x.cases) || typeof x.name !== 'string' || !x.name) return 'a replay set needs a name and a cases array';
  if ((x.curatedBy !== undefined && typeof x.curatedBy !== 'string') || (x.synthetic !== undefined && typeof x.synthetic !== 'boolean')) return 'curatedBy must be a string and synthetic must be a boolean';
  const ids = new Set<string>();
  const validLocation = (m: FindingLocation) => !!m && typeof m.path === 'string' && !!m.path && Number.isInteger(m.lineMin) && m.lineMin >= 1 && Number.isInteger(m.lineMax) && m.lineMax >= m.lineMin;
  for (const c of x.cases) { if (!c?.id || typeof c.id !== 'string' || c.id === '.' || c.id === '..' || /[\\/\0]/.test(c.id) || ids.has(c.id)) return `case id missing, unsafe or duplicated: ${c?.id}`; ids.add(c.id);
    if (typeof c.title !== 'string' || (c.critical !== undefined && typeof c.critical !== 'boolean') || (c.base !== undefined && typeof c.base !== 'string')) return `case ${c.id} needs a string title and valid critical and base values`;
    if (c.kind === 'review') {
      if (c.head !== undefined && typeof c.head !== 'string') return `review case ${c.id} needs a valid head value`;
      if (!Array.isArray(c.files) || !c.files.length || !c.expect || typeof c.expect !== 'object') return `review case ${c.id} needs files and an expectation`;
      if (c.files.some((f) => !f || typeof f.path !== 'string' || !f.path || typeof f.status !== 'string' || typeof f.patch !== 'string')) return `review case ${c.id} needs valid file paths, statuses and patches`;
      if (c.expect.verifiedReal !== undefined && (!Array.isArray(c.expect.verifiedReal) || c.expect.verifiedReal.some((m) => !validLocation(m)))) return `review case ${c.id}: verifiedReal needs valid citation ranges`;
      if (c.causalAdjudications !== undefined) {
        if (!Array.isArray(c.causalAdjudications)) return `review case ${c.id}: causalAdjudications must be an array`;
        const ids = new Set<string>();
        for (const a of c.causalAdjudications) {
          if (!a || typeof a.findingId !== 'string' || !a.findingId || ids.has(a.findingId)
            || !['expected-defect', 'verified-real', 'false-positive'].includes(a.outcome)
            || typeof a.adjudicatedBy !== 'string' || !a.adjudicatedBy.trim()
            || typeof a.rationale !== 'string' || !a.rationale.trim()) return `review case ${c.id}: causalAdjudications need unique finding ids, a supported outcome, adjudicator and rationale`;
          ids.add(a.findingId);
          if (a.outcome === 'expected-defect') {
            if (!Number.isInteger(a.defectIndex) || a.defectIndex! < 0 || !('mustFind' in c.expect) || !Array.isArray(c.expect.mustFind) || a.defectIndex! >= c.expect.mustFind.length) return `review case ${c.id}: expected-defect adjudication needs a valid defectIndex`;
          } else if (a.defectIndex !== undefined) return `review case ${c.id}: defectIndex is only valid for expected-defect adjudications`;
        }
      }
      if ('mustFind' in c.expect) {
        if ('clean' in c.expect) return `review case ${c.id}: choose clean or mustFind, not both`;
        if (!Array.isArray(c.expect.mustFind) || !c.expect.mustFind.length) return `review case ${c.id}: mustFind is empty or invalid (use {clean:true})`;
        for (const defect of c.expect.mustFind) {
          if (!validLocation(defect)) return `review case ${c.id}: mustFind needs valid citation ranges`;
          if (defect.alsoAt !== undefined && (!Array.isArray(defect.alsoAt) || !defect.alsoAt.length || defect.alsoAt.some((at) => !validLocation(at)))) return `review case ${c.id}: alsoAt needs non-empty, valid citation ranges`;
        }
      } else if (!('clean' in c.expect) || c.expect.clean !== true) return `review case ${c.id} needs clean:true or mustFind`;
    }
    else if (c.kind === 'triage') { if (typeof c.body !== 'string') return `triage case ${c.id} needs a string body`; if (!present(c.expect?.kind) || !present(c.expect?.outcome)) return `triage case ${c.id} needs expect.kind and expect.outcome`; } else return `unknown case kind in ${(c as { id: string }).id}`; }
  return null;
}

/** `lookupClone`: a local clone of the source repository holding every case's head commit. With it, each review gets every changed file whole at that head and the whole
 *  repository at that head under ./repo (owner ruling 2026-11-28); without it, the reviewer gets the patches only, labeled so. `contextPack`: also add the ADR 0013 context pack
 *  (off by default since PR 187: it lowered agreement). */
/** `budgets`: the shared session budgets; `taskBudgets`: a task's own, where set (PRD budgets [R]). `maxAttempts`: attempts per case, the live number by default. */
export interface ReplayOpts { lookupClone?: string; requireRepoContext?: boolean; fileInput?: 'inline' | 'reference'; contextPack?: boolean; maxContextChars?: number; maxPromptChars?: number; taskBudgets?: Partial<Record<'review' | 'triage', Budgets>>; maxAttempts?: number; onCase?: (r: CaseResult, done: number, total: number) => void; runner: AgentRunner; /** Writes the repository at `base` into `dest` (read-only context for the reviewer). */ contextFor?: (base: string, dest: string) => void; /** Opt-in paired handoff, separate from case expectations. */ diagnosticEvidence?: (caseId: string) => DiagnosticHandoff | undefined; localModels: string[]; budgets: Budgets; thresholds?: Partial<Thresholds>; stopped?: () => boolean | Promise<boolean>; signal?: AbortSignal }
export async function runReplay(set: ReplaySet, o: ReplayOpts): Promise<ReplayReport> {
  const bad = validateSet(set); if (bad) throw new Error(bad);
  const validation = validateCases(set, o.lookupClone);
  const rejected = validation.filter((v) => v.checks.some((c) => c.status === 'fail'));
  const rejectedIds = new Set(rejected.map((v) => v.id));
  const counted = set.cases.filter((c) => !rejectedIds.has(c.id));
  if (o.fileInput === 'reference' && (!o.lookupClone || !o.requireRepoContext)) throw new Error('reference input requires a lookup clone and required repository context');
  if (o.requireRepoContext) {
    if (!o.lookupClone) throw new Error('requiring repository context needs a local lookup clone');
    for (const c of counted) {
      const rev = c.kind === 'review' ? c.head : c.base;
      if (!rev || !/^[0-9a-f]{40}$/.test(rev)) throw new Error(`case ${c.id} has no valid repository revision`);
    }
  }
  const th = { ...DEFAULT_THRESHOLDS, ...o.thresholds }; const dir = mkdtempSync(join(tmpdir(), 'warden-replay-')); const results: CaseResult[] = [];
  try {
    let uses: SessionUse[] = [];
    const runner: AgentRunner = { name: o.runner.name, pinnedVersion: o.runner.pinnedVersion, get observedVersion() { return o.runner.observedVersion; }, preflight: () => o.runner.preflight(),
      run: async (req, signal, mon) => { const r = await o.runner.run(req, signal, mon); const u = r.usage; uses.push({ modelTurns: mon.modelTurns, toolCalls: mon.toolCalls, wallMs: u.wallMs, outcome: mon.exceeded ? 'budget-exceeded' : r.outcome, repoContext: !!req.repoContext, ...(mon.exceeded ? { budgetHit: mon.exceeded } : {}),
        ...(u.promptChars !== undefined ? { promptChars: u.promptChars } : {}), ...(u.maxInputTokens ? { maxInputTokens: u.maxInputTokens } : {}), ...(u.maxOutputTokens ? { maxOutputTokens: u.maxOutputTokens } : {}), ...(r.reason ? { reason: r.reason.slice(0, 400) } : {}) }); return r; } };
    const max = o.maxAttempts ?? SESSION_ATTEMPTS;
    for (const c of counted) {
      const t0 = Date.now(); uses = []; let attempts = 0;
      if (await o.stopped?.() || o.signal?.aborted) { results.push({ id: c.id, kind: c.kind, outcome: 'not-run: stopped', ...(c.kind === 'review' ? { hits: 0, expected: 'mustFind' in c.expect ? c.expect.mustFind.length : 0, findings: 0, falsePositives: 0 } : { matched: false }) }); continue; }
      const world = new FakeWorld(); world.clock = Date.parse('2026-01-01T00:00:00Z'); const store = world.view('operator');
      const cfg = { maxAttempts: max, budgets: o.taskBudgets?.[c.kind] ?? o.budgets, localModels: o.localModels, expectedModel: o.localModels[0], packetRoot: join(dir, c.id), fileInput: o.fileInput };   // one packet root PER CASE: every simulated case is item 1 at the same fake head, so a shared root would let a case read the previous case's repo snapshot and patches
      if (c.kind === 'review') {
        const n = world.addIssue({ isPr: true, title: c.title, author: 'contributor' }); world.issues.get(n)!.pull = { head: c.head ?? 'a'.repeat(40), base: c.base ?? 'b'.repeat(40), ci: 'passing', files: c.files.map((f) => ({ ...f })) };
        const rcfg = o.lookupClone ? { ...cfg, diagnosticEvidence: o.diagnosticEvidence?.(c.id), fileText: cloneFileText(o.lookupClone), maxPromptChars: o.maxPromptChars, ...(o.contextPack ? { context: lookupProvider(o.lookupClone, { root: dir }), maxContextChars: o.maxContextChars } : {}) } : { ...cfg, diagnosticEvidence: o.diagnosticEvidence?.(c.id), maxPromptChars: o.maxPromptChars };
        const clone = o.lookupClone; const repoFor = clone ? { context: (d: string, pull: { head: string }) => { checkoutInto(clone, pull.head, d); }, contextAt: 'head' as const, requireContext: o.requireRepoContext } : o.contextFor && c.base ? { context: (d: string) => o.contextFor!(c.base!, d), contextAt: 'base' as const } : {};
        // Same attempts as live: a rejected attempt is retried, up to the live number, as the next live run would.
        let rec: ReviewRecord | null = null; const once = () => runReview({ store, item: n, runner, cfg: rcfg, kv: { read: () => rec, write: (_i, x) => { attempts = Math.max(attempts, x.attempts.used); rec = JSON.parse(JSON.stringify(x)); } }, stopped: () => o.stopped?.() ?? false, signal: o.signal, clock: Date.now, ...repoFor });
        let r = await once(); while (r.kind === 'rejected' && r.attempts.used < max && !o.signal?.aborted) r = await once();
        const offDiff = (r.marker?.findings ?? []).filter((f) => !isScanFinding(f) && f.inline === false).length;
        /* the deterministic test-diff scan measures the diff, not the model */ const findings = (r.marker?.findings ?? []).filter((f) => !isScanFinding(f));
        // Location overlap is supporting evidence only. Independent case-level causal adjudication is required for correctness credit.
        const scored = scoreReview(c, findings);
        results.push({ id: c.id, kind: 'review', outcome: r.kind, hits: scored.hits, expected: scored.expected, findings: findings.length, assessedFindings: scored.assessedFindings, provisionalFindings: scored.provisionalFindings, falsePositives: scored.falsePositives, ...(scored.realExtras ? { realExtras: scored.realExtras } : {}), ...(scored.nearMisses ? { nearMisses: scored.nearMisses } : {}), items: findings.map((f, i) => {
          const adjudication = c.causalAdjudications?.find((a) => a.findingId === f.id);
          return { ...f, matched: scored.matches[i], scoring: { status: scored.statuses[i], ...(adjudication ? { adjudication } : {}), ...(scored.statuses[i] === 'needs-adjudication' ? { note: 'Location overlap is provisional and excluded from correctness totals until causal adjudication.' } : {}) } };
        }), ...(r.context ? { context: r.context } : {}), ...(r.files ? { files: r.files } : {}), ...(offDiff ? { offDiff } : {}), ...(r.dropped ? { dropped: r.dropped } : {}), ...(r.reason ? { reason: r.reason } : {}), attempts, sessions: uses }); o.onCase?.(results[results.length - 1], results.length, counted.length);
      } else {
        const n = world.addIssue({ title: c.title, body: c.body, author: 'reporter' }); let rec: TriageRecord | null = null;
        const context = o.requireRepoContext && o.lookupClone && c.base ? (d: string) => { checkoutInto(o.lookupClone!, c.base!, d); } : undefined;
        const once = () => runTriage({ store, item: n, runner, cfg, kv: { read: () => rec, write: (_i, x) => { attempts = Math.max(attempts, x.attempts.used); rec = JSON.parse(JSON.stringify(x)); } }, stopped: () => o.stopped?.() ?? false, signal: o.signal, clock: Date.now, context });
        let r = await once(); while (r.kind === 'rejected' && r.attempts.used < max && !o.signal?.aborted) r = await once();
        const out = r.marker?.output; results.push({ id: c.id, kind: 'triage', outcome: r.kind, matched: !!out && scoreTriage(c, out), ...(r.reason ? { reason: r.reason } : {}), ...(out ? { got: { kind: String(out.kind), outcome: String(out.outcome) }, triage: out } : {}), attempts, sessions: uses }); o.onCase?.(results[results.length - 1], results.length, counted.length);
      }
      results[results.length - 1]!.wallMs = Date.now() - t0;
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const rv = results.filter((x) => x.kind === 'review'); const tr = results.filter((x) => x.kind === 'triage'); const ran = results.filter((x) => !x.outcome.startsWith('not-run'));
  const sum = (a: CaseResult[], k: 'hits' | 'expected' | 'findings' | 'falsePositives') => a.reduce((t, x) => t + (x[k] ?? 0), 0);
  const assessedFindings = rv.reduce((t, x) => t + (x.assessedFindings ?? x.findings ?? 0), 0);
  const metrics = { acceptedRate: results.length ? ran.filter((x) => x.outcome === 'accepted').length / results.length : 0, recall: sum(rv, 'expected') ? sum(rv, 'hits') / sum(rv, 'expected') : null,
    falsePositiveRate: assessedFindings ? sum(rv, 'falsePositives') / assessedFindings : null, triageAccuracy: tr.length ? tr.filter((x) => x.matched).length / tr.length : null,
    ...gateNumbers({ ...set, cases: counted }, results), offDiff: rv.reduce((t, x) => t + (x.offDiff ?? 0), 0), dropped: rv.reduce((t, x) => t + (x.dropped ?? 0), 0),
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
  if (metrics.criticalDetected.missed.length) reasons.push(`critical case(s) missed: ${metrics.criticalDetected.missed.join(', ')}`);
  return { set: set.name, curatedBy: set.curatedBy, synthetic: !!set.synthetic, cases: counted.length, prs, issues, results, validation, rejected, metrics, qualification: { qualified: reasons.length === 0, reasons, thresholds: th }, activation: 'not performed: a separate, explicit owner step' };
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

/** The PRD section 11 gate numbers. Blocking agreement counts assessed findings (adjudicated matches, verified extras and false positives) plus every known defect it missed; location-only provisional findings are excluded. A defect
 *  in a review that was not accepted is a miss. Triage agreement counts every triage case that ran. A critical case counts as detected only when all its expected findings (review) or its label (triage) were met. */
function gateNumbers(set: ReplaySet, results: CaseResult[]) {
  const rv = results.filter((x) => x.kind === 'review'); const tr = results.filter((x) => x.kind === 'triage');
  const findings = rv.reduce((t, x) => t + (x.assessedFindings ?? x.findings ?? 0), 0); const fps = rv.reduce((t, x) => t + (x.falsePositives ?? 0), 0);
  const provisional = rv.reduce((t, x) => t + (x.provisionalFindings ?? 0), 0);
  const misses = rv.reduce((t, x) => t + Math.max(0, (x.expected ?? 0) - (x.hits ?? 0)), 0);
  const den = findings + misses; const crit = set.cases.filter((c) => c.critical); const byId = new Map(results.map((r) => [r.id, r]));
  const detected = (id: string) => { const r = byId.get(id); return !!r && (r.kind === 'triage' ? !!r.matched : r.outcome === 'accepted' && r.hits === r.expected && (r.expected !== 0 || r.falsePositives === 0)); };
  const missed = crit.filter((c) => !detected(c.id)).map((c) => c.id);
  const known = rv.reduce((t, x) => t + (x.expected ?? 0), 0); const found = rv.reduce((t, x) => t + (x.hits ?? 0), 0);
  return { blockingAgreement: den ? { num: findings - fps, den } : null, defectRecall: known ? { num: found, den: known } : null, findingPrecision: findings ? { num: findings - fps, den: findings } : null, nearMisses: rv.reduce((t, x) => t + (x.nearMisses ?? 0), 0), assessedFindings: findings, provisionalFindings: provisional, triageAgreement: tr.length ? { num: tr.filter((x) => x.matched).length, den: tr.length } : null,
    blockingFindingsAssessed: rv.reduce((t, x) => t + (x.expected ?? 0), 0), criticalDetected: { num: crit.length - missed.length, den: crit.length, missed } };
}
