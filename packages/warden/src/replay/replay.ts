import { isScanFinding } from '../review/test-scan.ts';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FakeWorld } from '../github/fake.ts';
import { sameHunk } from '../review/findings.ts';
import { runReview } from '../review/slice.ts';
import type { ReviewRecord } from '../review/slice.ts';
import { runTriage } from '../triage/slice.ts';
import type { TriageRecord } from '../triage/slice.ts';
import type { TriageOutput } from '../triage/schema.ts';
import type { AgentRunner, Budgets } from '../runner/agent-runner.ts';
import { SESSION_ATTEMPTS } from '../config/defaults.ts';
import { cloneFileText, lookupProvider } from '../lookup/provider.ts';
import { checkoutInto } from '../lookup/checkout.ts';
import type { ContextSummary } from '../review/context.ts';

/** P7 replay and qualification framework. A maintainer-curated set of historical PRs and issues, each with a known-good expectation, is replayed against the
 *  configured local model in a SIMULATED repository (nothing touches GitHub). The result is a measured report and a qualification VERDICT only: this module can
 *  never turn anything on, a synthetic set can never qualify, and activation is a separate, explicit owner step that does not exist here. */
export interface PullFileCase { path: string; status: string; patch: string }
export interface FindingLocation { path: string; lineMin: number; lineMax: number }
export interface ExpectedDefect extends FindingLocation { /** Curator-approved alternative citations for this SAME defect, such as a broken caller. */ alsoAt?: FindingLocation[] }
/** `head`/`base`: the pull request's commits. `base` serves the optional read-only repository snapshot (`contextFor`); `head` serves the context pack (`lookupClone`). */
export interface ReviewCase { id: string; kind: 'review'; title: string; /** A case the maintainer marked critical: the replay must detect it (PRD section 11). */ critical?: boolean; head?: string; base?: string; files: PullFileCase[]; expect: ({ clean: true } | { mustFind: ExpectedDefect[] }) & { /** Findings OUTSIDE mustFind that evidence (not the model) showed to be true. They are reported as `realExtras`, not false positives. A finding without such a verdict stays a false positive. */ verifiedReal?: FindingLocation[] } }
export interface TriageCase { id: string; kind: 'triage'; title: string; critical?: boolean; body: string; /** Repository revision at the time of the issue. */ base?: string; expect: { kind: string | string[]; outcome: string | string[] } }
export interface ReplaySet { name: string; curatedBy: string; synthetic?: boolean; cases: Array<ReviewCase | TriageCase> }
/** PRD section 11 (owner ruling 2026-11-27): 90% maintainer agreement separately on blocking findings and on triage outcomes, each with its denominator; at least 10 blocking findings assessed; every curated critical case detected. */
export interface Thresholds { minPrs: number; minIssues: number; minBlockingAgreement: number; minTriageAgreement: number; minBlockingFindings: number; minAcceptedRate: number }
export const DEFAULT_THRESHOLDS: Thresholds = { minPrs: 20, minIssues: 20, minBlockingAgreement: 0.9, minTriageAgreement: 0.9, minBlockingFindings: 10, minAcceptedRate: 0.9 };

export interface CaseResult { id: string; kind: 'review' | 'triage'; outcome: string; context?: ContextSummary; /** Changed files the reviewer got whole at the head, and as a patch only. */ files?: { whole: number; patch: number }; hits?: number; expected?: number; findings?: number; falsePositives?: number; /** Findings outside mustFind that a verified-real entry covers (not counted as false positives). */ realExtras?: number; /** False positives on a known defect's file but outside its lines and hunk: usually a wrong line number, not a wrong defect. */ nearMisses?: number; /** The review's findings as returned, each marked with whether it matched an expected one. */ items?: Array<Record<string, unknown> & { matched: boolean }>; matched?: boolean; reason?: string; got?: { kind: string; outcome: string }; /** Measured wall time of the case in ms. */ wallMs?: number;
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
export interface ReplayReport { set: string; curatedBy: string; synthetic: boolean; cases: number; prs: number; issues: number; results: CaseResult[];
  metrics: { acceptedRate: number; recall: number | null; falsePositiveRate: number | null; triageAccuracy: number | null;
    /** PRD section 11 gate numbers, each with its denominator. Blocking agreement = (hits + verified real extras) / (findings made + known defects missed); null when nothing was assessed. */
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
export function validateSet(s: unknown): string | null {
  const x = s as ReplaySet; if (!x || typeof x !== 'object' || !Array.isArray(x.cases) || typeof x.name !== 'string' || !x.name) return 'a replay set needs a name and a cases array';
  const ids = new Set<string>();
  for (const c of x.cases) { if (!c?.id || ids.has(c.id)) return `case id missing or duplicated: ${c?.id}`; ids.add(c.id);
    if (c.kind === 'review') {
      if (!c.files?.length || !c.expect) return `review case ${c.id} needs files and an expectation`;
      if ('mustFind' in c.expect) {
        if (!c.expect.mustFind.length) return `review case ${c.id}: mustFind is empty (use {clean:true})`;
        for (const defect of c.expect.mustFind) if (defect.alsoAt !== undefined && (!Array.isArray(defect.alsoAt) || !defect.alsoAt.length || defect.alsoAt.some((at) => !at || typeof at.path !== 'string' || !at.path || !Number.isInteger(at.lineMin) || at.lineMin < 1 || !Number.isInteger(at.lineMax) || at.lineMax < at.lineMin))) return `review case ${c.id}: alsoAt needs non-empty, valid citation ranges`;
      }
    }
    else if (c.kind === 'triage') { if (!present(c.expect?.kind) || !present(c.expect?.outcome)) return `triage case ${c.id} needs expect.kind and expect.outcome`; } else return `unknown case kind in ${(c as { id: string }).id}`; }
  return null;
}

/** `lookupClone`: a local clone of the source repository holding every case's head commit. With it, each review gets every changed file whole at that head and the whole
 *  repository at that head under ./repo (owner ruling 2026-11-28); without it, the reviewer gets the patches only, labeled so. `contextPack`: also add the ADR 0013 context pack
 *  (off by default since PR 187: it lowered agreement). */
/** `budgets`: the shared session budgets; `taskBudgets`: a task's own, where set (PRD budgets [R]). `maxAttempts`: attempts per case, the live number by default. */
export interface ReplayOpts { lookupClone?: string; requireRepoContext?: boolean; fileInput?: 'inline' | 'reference'; contextPack?: boolean; maxContextChars?: number; maxPromptChars?: number; taskBudgets?: Partial<Record<'review' | 'triage', Budgets>>; maxAttempts?: number; onCase?: (r: CaseResult, done: number, total: number) => void; runner: AgentRunner; /** Writes the repository at `base` into `dest` (read-only context for the reviewer). */ contextFor?: (base: string, dest: string) => void; localModels: string[]; budgets: Budgets; thresholds?: Partial<Thresholds>; stopped?: () => boolean | Promise<boolean>; signal?: AbortSignal }
export async function runReplay(set: ReplaySet, o: ReplayOpts): Promise<ReplayReport> {
  const bad = validateSet(set); if (bad) throw new Error(bad);
  if (o.fileInput === 'reference' && (!o.lookupClone || !o.requireRepoContext)) throw new Error('reference input requires a lookup clone and required repository context');
  if (o.requireRepoContext) {
    if (!o.lookupClone) throw new Error('requiring repository context needs a local lookup clone');
    for (const c of set.cases) {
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
    for (const c of set.cases) {
      const t0 = Date.now(); uses = [];
      if (await o.stopped?.() || o.signal?.aborted) { results.push({ id: c.id, kind: c.kind, outcome: 'not-run: stopped' }); continue; }
      const world = new FakeWorld(); world.clock = Date.parse('2026-01-01T00:00:00Z'); const store = world.view('operator');
      const cfg = { maxAttempts: max, budgets: o.taskBudgets?.[c.kind] ?? o.budgets, localModels: o.localModels, expectedModel: o.localModels[0], packetRoot: join(dir, c.id), fileInput: o.fileInput };   // one packet root PER CASE: every simulated case is item 1 at the same fake head, so a shared root would let a case read the previous case's repo snapshot and patches
      if (c.kind === 'review') {
        const n = world.addIssue({ isPr: true, title: c.title, author: 'contributor' }); world.issues.get(n)!.pull = { head: c.head ?? 'a'.repeat(40), base: c.base ?? 'b'.repeat(40), ci: 'passing', files: c.files.map((f) => ({ ...f })) };
        const rcfg = o.lookupClone ? { ...cfg, fileText: cloneFileText(o.lookupClone), maxPromptChars: o.maxPromptChars, ...(o.contextPack ? { context: lookupProvider(o.lookupClone, { root: dir }), maxContextChars: o.maxContextChars } : {}) } : { ...cfg, maxPromptChars: o.maxPromptChars };
        const clone = o.lookupClone; const repoFor = clone ? { context: (d: string, pull: { head: string }) => { checkoutInto(clone, pull.head, d); }, contextAt: 'head' as const, requireContext: o.requireRepoContext } : o.contextFor && c.base ? { context: (d: string) => o.contextFor!(c.base!, d), contextAt: 'base' as const } : {};
        // Same attempts as live: a rejected attempt is retried, up to the live number, as the next live run would.
        let rec: ReviewRecord | null = null; const once = () => runReview({ store, item: n, runner, cfg: rcfg, kv: { read: () => rec, write: (_i, x) => { rec = JSON.parse(JSON.stringify(x)); } }, stopped: () => o.stopped?.() ?? false, signal: o.signal, clock: Date.now, ...repoFor });
        let r = await once(); while (r.kind === 'rejected' && r.attempts.used < max && !o.signal?.aborted) r = await once();
        const offDiff = (r.marker?.findings ?? []).filter((f) => !isScanFinding(f) && f.inline === false).length;
        /* the deterministic test-diff scan measures the diff, not the model */ const findings = (r.marker?.findings ?? []).filter((f) => !isScanFinding(f)); const must = 'mustFind' in c.expect ? c.expect.mustFind : [];
        // A finding matches a known defect by SAME FILE and SAME CHANGED HUNK (owner ruling 2026-11-27), or by the curated lines themselves.
        const hit = (m: ExpectedDefect, f: { path: string; line: number }) => [m, ...(m.alsoAt ?? [])].some((at) => f.path === at.path && ((f.line >= at.lineMin && f.line <= at.lineMax) || sameHunk(c.files.find((x) => x.path === at.path)?.patch, at.lineMin, f.line)));
        const hits = must.filter((m) => findings.some((f) => hit(m, f))).length;
        const inR = (rs: ExpectedDefect[], f: { path: string; line: number }) => rs.some((m) => hit(m, f)); const vr = c.expect.verifiedReal ?? [];
        const realExtras = findings.filter((f) => !inR(must, f) && inR(vr, f)).length; const fp = findings.filter((f) => !inR(must, f) && !inR(vr, f)).length;
        const near = findings.filter((f) => !inR(must, f) && !inR(vr, f) && must.some((m) => m.path === f.path)).length;
        results.push({ id: c.id, kind: 'review', outcome: r.kind, hits, expected: must.length, findings: findings.length, falsePositives: fp, ...(realExtras ? { realExtras } : {}), ...(near ? { nearMisses: near } : {}), items: findings.map((f) => ({ ...(f as object), matched: inR(must, f) })), ...(r.context ? { context: r.context } : {}), ...(r.files ? { files: r.files } : {}), ...(offDiff ? { offDiff } : {}), ...(r.dropped ? { dropped: r.dropped } : {}), ...(r.reason ? { reason: r.reason } : {}), attempts: uses.length, sessions: uses }); o.onCase?.(results[results.length - 1], results.length, set.cases.length);
      } else {
        const n = world.addIssue({ title: c.title, body: c.body, author: 'reporter' }); let rec: TriageRecord | null = null;
        const context = o.requireRepoContext && o.lookupClone && c.base ? (d: string) => { checkoutInto(o.lookupClone!, c.base!, d); } : undefined;
        const once = () => runTriage({ store, item: n, runner, cfg, kv: { read: () => rec, write: (_i, x) => { rec = JSON.parse(JSON.stringify(x)); } }, stopped: () => o.stopped?.() ?? false, signal: o.signal, clock: Date.now, context });
        let r = await once(); while (r.kind === 'rejected' && r.attempts.used < max && !o.signal?.aborted) r = await once();
        const out = r.marker?.output; results.push({ id: c.id, kind: 'triage', outcome: r.kind, matched: !!out && oneOf(c.expect.kind, out.kind) && oneOf(c.expect.outcome, out.outcome), ...(r.reason ? { reason: r.reason } : {}), ...(out ? { got: { kind: String(out.kind), outcome: String(out.outcome) }, triage: out } : {}), attempts: uses.length, sessions: uses }); o.onCase?.(results[results.length - 1], results.length, set.cases.length);
      }
      results[results.length - 1]!.wallMs = Date.now() - t0;
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const rv = results.filter((x) => x.kind === 'review'); const tr = results.filter((x) => x.kind === 'triage'); const ran = results.filter((x) => !x.outcome.startsWith('not-run'));
  const sum = (a: CaseResult[], k: 'hits' | 'expected' | 'findings' | 'falsePositives') => a.reduce((t, x) => t + (x[k] ?? 0), 0);
  const metrics = { acceptedRate: results.length ? ran.filter((x) => x.outcome === 'accepted').length / results.length : 0, recall: sum(rv, 'expected') ? sum(rv, 'hits') / sum(rv, 'expected') : null,
    falsePositiveRate: sum(rv, 'findings') ? sum(rv, 'falsePositives') / sum(rv, 'findings') : null, triageAccuracy: tr.length ? tr.filter((x) => x.matched).length / tr.length : null,
    ...gateNumbers(set, results), offDiff: rv.reduce((t, x) => t + (x.offDiff ?? 0), 0), dropped: rv.reduce((t, x) => t + (x.dropped ?? 0), 0),
    measured: Object.fromEntries((['review', 'triage'] as const).map((k) => [k, measure(results.filter((x) => x.kind === k).flatMap((x) => x.sessions ?? []), k === 'review' ? results.filter((x) => x.kind === 'review' && x.outcome === 'accepted') : [])]).filter(([, v]) => v)) as Partial<Record<'review' | 'triage', Measured>> };
  const prs = set.cases.filter((c) => c.kind === 'review').length; const issues = set.cases.filter((c) => c.kind === 'triage').length; const reasons: string[] = [];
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
  return { set: set.name, curatedBy: set.curatedBy, synthetic: !!set.synthetic, cases: set.cases.length, prs, issues, results, metrics, qualification: { qualified: reasons.length === 0, reasons, thresholds: th }, activation: 'not performed: a separate, explicit owner step' };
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

/** The PRD section 11 gate numbers. Blocking agreement counts every finding the reviewer made (agreed when it matches a known defect or has verified evidence) plus every known defect it missed; a defect
 *  in a review that was not accepted is a miss. Triage agreement counts every triage case that ran. A critical case counts as detected only when all its expected findings (review) or its label (triage) were met. */
function gateNumbers(set: ReplaySet, results: CaseResult[]) {
  const rv = results.filter((x) => x.kind === 'review'); const tr = results.filter((x) => x.kind === 'triage' && !x.outcome.startsWith('not-run'));
  const findings = rv.reduce((t, x) => t + (x.findings ?? 0), 0); const fps = rv.reduce((t, x) => t + (x.falsePositives ?? 0), 0);
  const misses = rv.reduce((t, x) => t + Math.max(0, (x.expected ?? 0) - (x.hits ?? 0)), 0);
  const den = findings + misses; const crit = set.cases.filter((c) => c.critical); const byId = new Map(results.map((r) => [r.id, r]));
  const detected = (id: string) => { const r = byId.get(id); return !!r && (r.kind === 'triage' ? !!r.matched : r.outcome === 'accepted' && (r.expected ?? 0) > 0 && r.hits === r.expected); };
  const missed = crit.filter((c) => !detected(c.id)).map((c) => c.id);
  const known = rv.reduce((t, x) => t + (x.expected ?? 0), 0); const found = rv.reduce((t, x) => t + (x.hits ?? 0), 0);
  return { blockingAgreement: den ? { num: findings - fps, den } : null, defectRecall: known ? { num: found, den: known } : null, findingPrecision: findings ? { num: findings - fps, den: findings } : null, nearMisses: rv.reduce((t, x) => t + (x.nearMisses ?? 0), 0), triageAgreement: tr.length ? { num: tr.filter((x) => x.matched).length, den: tr.length } : null,
    blockingFindingsAssessed: rv.reduce((t, x) => t + (x.expected ?? 0), 0), criticalDetected: { num: crit.length - missed.length, den: crit.length, missed } };
}
