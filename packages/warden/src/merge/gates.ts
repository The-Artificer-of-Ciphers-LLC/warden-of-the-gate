import type { PullInfo } from '../github/store.ts';
import type { Ledger } from '../state/model.ts';
import type { PolicySnapshot } from '../config/snapshot.ts';
import { evaluate } from '../config/policy.ts';
import { checkAuthorized } from '../approvals/approvals.ts';
import { boundaryClassesOf, boundaryHits } from '../verify/boundary.ts';
import { attentionFloors, attentionFor } from '../verify/attention.ts';
import { planningDocBlocks } from '../review/planning-docs.ts';
import { changedCode, provenanceBlocks, testProvenance } from '../review/provenance.ts';
import { pauseBlocks } from './model-pause.ts';
import type { FamilyOf, PauseKV } from './model-pause.ts';

/** P4 merge eligibility: a PURE decision from current facts. It never merges anything: it says merge / wait / escalate / block with reasons.
 *  Mandatory rules (not weakenable by configuration): blocker findings always gate; high or uncertain risk, workflow/access/maintainer/standing-order
 *  paths, wontfix and a PR authorizing itself need a maintainer; a draft never merges; stop and holds block; origin comes from the verified author
 *  identity, never from a label; a second model session is not an independent GitHub identity. */
export interface GatesCfg { blocker: true; major: boolean; minor: boolean; nit: boolean }
export interface BranchRules { requiredApprovals: number; approvals: Array<{ login: string }>; appLogin?: string; factoryLogins?: string[];
  /** W-47: read from the branch's rulesets (`branchRulesFromRulesets`). Absent means the rules were not introspected, and the gates behave as they did before. */
  requiredChecks?: string[]; /** The "require branches to be up to date" policy. */ strictUpToDate?: boolean;
  /** Requirements the rules set that Warden has no way to observe (code owner review, last-push approval, review thread resolution): each floors at a maintainer decision. */
  unverifiable?: string[] }
/** #107: read classic branch protection (`GET /repos/{repo}/branches/{branch}/protection`, 200 body) into BranchRules. `null` (GitHub's 404 "Branch not protected") is no requirement. Shape per the GitHub REST docs:
 *  `required_status_checks: { strict, contexts: string[], checks: [{ context, app_id }] }`, `required_pull_request_reviews: { required_approving_review_count, require_code_owner_reviews, require_last_push_approval }`, `required_conversation_resolution: { enabled }`.
 *  Malformed input throws. Protection settings Warden does not model (linear history, signatures, push restrictions, admin enforcement) are ignored. */
export function branchRulesFromProtection(protection: unknown, who: Pick<BranchRules, 'approvals' | 'appLogin' | 'factoryLogins'>): BranchRules {
  const base = { approvals: who.approvals, appLogin: who.appLogin, factoryLogins: who.factoryLogins };
  if (protection === null) return { requiredApprovals: 0, ...base, requiredChecks: [], strictUpToDate: false, unverifiable: [] };
  if (!protection || typeof protection !== 'object' || Array.isArray(protection)) return bad('classic protection is not an object');
  const pr = protection as { required_status_checks?: Record<string, unknown> | null; required_pull_request_reviews?: Record<string, unknown> | null; required_conversation_resolution?: { enabled?: unknown } | null };
  const checks = new Set<string>(); let strict = false; let approvals = 0; const unverifiable = new Set<string>();
  const sc = pr.required_status_checks;
  if (sc != null) {
    if (typeof sc !== 'object') bad('required_status_checks is not an object');
    const { contexts, checks: named } = sc as { contexts?: unknown; checks?: unknown };
    if (contexts !== undefined && !(Array.isArray(contexts) && contexts.every((c) => typeof c === 'string'))) bad('required_status_checks.contexts is not a list of names');
    if (named !== undefined && !(Array.isArray(named) && named.every((c) => c && typeof (c as { context?: unknown }).context === 'string'))) bad('required_status_checks.checks is not a list of checks');
    for (const c of (contexts as string[] | undefined) ?? []) checks.add(c);
    for (const c of (named as Array<{ context: string }> | undefined) ?? []) checks.add(c.context);
    if (sc.strict === true) strict = true;
  }
  const rv = pr.required_pull_request_reviews;
  if (rv != null) {
    if (typeof rv !== 'object') bad('required_pull_request_reviews is not an object');
    // GitHub always returns `required_approving_review_count` inside `required_pull_request_reviews` (live: 1 on a classic-protected sandbox branch). A review object without a usable count is therefore not a response Warden understands: it is unreadable and fails closed, never read as 0 approvals.
    const n = rv.required_approving_review_count; if (typeof n !== 'number' || !Number.isInteger(n) || n < 0) bad('required_pull_request_reviews has no review count (GitHub always returns one)');
    approvals = n as number;
    if (rv.require_code_owner_reviews === true) unverifiable.add('code owner review');
    if (rv.require_last_push_approval === true) unverifiable.add('last-push approval');
  }
  if (pr.required_conversation_resolution?.enabled === true) unverifiable.add('review thread resolution');
  return { requiredApprovals: approvals, ...base, requiredChecks: [...checks], strictUpToDate: strict, unverifiable: [...unverifiable] };
}

/** #107: the branch's requirements from everything the store observed, rulesets and classic protection together, each taking the strictest reading (highest approval count, union of checks, strict if either is strict, union of unverifiable).
 *  `undefined` when neither was introspected. Throws when either read failed or cannot be parsed: unreadable rules never read as "no rules". */
export function readBranchRules(pull: Pick<PullInfo, 'branchRules' | 'branchProtection'>, who: Pick<BranchRules, 'approvals' | 'appLogin' | 'factoryLogins'>): BranchRules | undefined {
  const parts: BranchRules[] = [];
  for (const o of [pull.branchRules, pull.branchProtection]) {
    if (!o) continue;
    if ('error' in o) throw new Error(o.error);
    parts.push('rules' in o ? branchRulesFromRulesets(o.rules, who) : branchRulesFromProtection(o.protection, who));
  }
  if (!parts.length) return undefined;
  return { requiredApprovals: Math.max(...parts.map((r) => r.requiredApprovals)), ...who, requiredChecks: [...new Set(parts.flatMap((r) => r.requiredChecks ?? []))], strictUpToDate: parts.some((r) => r.strictUpToDate), unverifiable: [...new Set(parts.flatMap((r) => r.unverifiable ?? []))] };
}
type CheckState = 'passing' | 'failing' | 'pending';
const bad = (what: string): never => { throw new Error(`branch rules unreadable: ${what}`); };
/** W-47: read the `rules` array GitHub returns for a branch (`GET /repos/{repo}/rules/branches/{branch}`, or the `rules` of a ruleset file) into BranchRules. Several rules take the
 *  strictest reading. Malformed input throws: unreadable rules must never read as "no rules". Rule types Warden does not model are ignored. Classic branch protection is read by `branchRulesFromProtection`; `readBranchRules` combines both. */
export function branchRulesFromRulesets(rules: unknown, who: Pick<BranchRules, 'approvals' | 'appLogin' | 'factoryLogins'>): BranchRules {
  if (!Array.isArray(rules)) return bad('expected an array of rules');
  let approvals = 0; let strict = false; const checks = new Set<string>(); const unverifiable = new Set<string>();
  for (const r of rules) {
    if (!r || typeof r !== 'object' || typeof (r as { type?: unknown }).type !== 'string') bad('a rule has no type');
    const { type, parameters: p } = r as { type: string; parameters?: Record<string, unknown> };
    if (type === 'pull_request') {
      // GitHub always returns `required_approving_review_count` in a pull_request rule's parameters (live: 2 on a sandbox ruleset). Absent or null is not a response Warden understands: fail closed, never 0 approvals.
      const n = p?.required_approving_review_count; if (typeof n !== 'number' || !Number.isInteger(n) || n < 0) bad('pull_request has no review count (GitHub always returns one)');
      approvals = Math.max(approvals, n as number);
      if (p!.require_code_owner_review === true) unverifiable.add('code owner review');
      if (p!.require_last_push_approval === true) unverifiable.add('last-push approval');
      if (p!.required_review_thread_resolution === true) unverifiable.add('review thread resolution');
    } else if (type === 'required_status_checks') {
      const list = p?.required_status_checks; if (!Array.isArray(list) || !list.every((c) => c && typeof (c as { context?: unknown }).context === 'string')) bad('required_status_checks has no check list');
      for (const c of list as Array<{ context: string }>) checks.add(c.context);
      if (p!.strict_required_status_checks_policy === true) strict = true;
    }
  }
  return { requiredApprovals: approvals, approvals: who.approvals, appLogin: who.appLogin, factoryLogins: who.factoryLogins, requiredChecks: [...checks], strictUpToDate: strict, unverifiable: [...unverifiable] };
}
export interface MergeInput {
  ledger: Ledger; pull: PullInfo; review: { head: string; policyDigest?: string; severities: Array<'blocker' | 'major' | 'minor' | 'nit'>; /** The model that produced the accepted review (verdict provenance); absent when the verdict recorded none. */ model?: string } | null; gates: GatesCfg; policy: PolicySnapshot; rules: BranchRules;
  automationLogins: string[]; hold: boolean; stopped: boolean; now: number; policyDigest: string;
  dependency?: { breakingMajor?: boolean; migration?: boolean; verifiedAdvisory?: boolean };
  /** PRD section 5 Implement [S]: the issue asked for planning or design documents, so a factory PR adding them is in scope. Absent means it did not. */
  planningDocsAsked?: boolean;
  /** `verification.testPaths`: which paths are tests (defaults when unset). */
  testGlobs?: readonly string[];
  /** ADR 0017: the changed source files a pre-existing test exercises, as the executor measured them. Absent means coverage is unknown, and unknown counts as not covered. */
  coverage?: { covered: readonly string[] };
  /** W-40 (ADR 0018): the per-model pauses in force. A paused model that wrote or reviewed this PR blocks it; absent means no pause store is available to this caller. */
  pause?: PauseKV;
  /** A model's family (its profile's `family` in the trusted config), so a family pause covers every model that shares it. */
  pauseFamily?: FamilyOf;
  /** W-47: the per-check results at the PR head, by check name, for the rules' `requiredChecks`. Absent while checks are required means not observed. */
  checks?: ReadonlyArray<{ name: string; state: CheckState }>;
  /** W-47: whether the PR branch is behind its base. Absent means unknown, and unknown counts as behind when the rules require an up-to-date branch. */
  behindBase?: boolean;
  /** #107: why the legacy commit statuses could not be read, when they could not; named on a required check that has no result. */
  checksNote?: string;
}
export type MergeVerdict = { action: 'merge'; origin: Origin; via: 'standing-order' | 'maintainer-approval'; approvalId?: string } | { action: 'wait' | 'escalate' | 'block'; reasons: string[]; origin: Origin };
export type Origin = 'contributor' | 'factory' | 'automation';

/** Origin from the VERIFIED author identity. Labels and PR text are contributor-controlled and never consulted. */
export function originOf(pull: PullInfo, automationLogins: string[], rules: BranchRules): Origin {
  if ((rules.factoryLogins ?? []).includes(pull.author) || (rules.appLogin && pull.author === rules.appLogin)) return 'factory';
  return automationLogins.includes(pull.author) ? 'automation' : 'contributor';
}

export function evaluateMerge(i: MergeInput): MergeVerdict {
  const origin = originOf(i.pull, i.automationLogins, i.rules); const block: string[] = []; const wait: string[] = []; const esc: string[] = [];
  const { pull, ledger: l, review: m } = i;
  if (pull.state !== 'open') block.push('pull request is not open');
  if (pull.draft) block.push('a draft never merges');
  if (i.stopped) block.push('stop is in force');
  if (i.hold || l.obligations.some((o) => o.hold)) block.push('a maintainer hold is in force');
  if (l.state !== 'merge-ready') block.push(`workflow state is ${l.state}, not merge-ready`);
  if (!m) wait.push('no accepted review');
  else if (m.head !== pull.head) wait.push('the accepted review is for an older head');
  else if (m.policyDigest && m.policyDigest !== i.policyDigest) wait.push('the accepted review predates the current policy');
  if (m && m.head === pull.head) {
    const open = m.severities;
    if (open.includes('blocker')) block.push('an open blocker finding always gates merge');
    for (const sev of ['major', 'minor', 'nit'] as const) if (i.gates[sev] && open.includes(sev)) block.push(`an open ${sev} finding gates merge (configured gate on)`);
  }
  if (i.pause) block.push(...pauseBlocks(i.pause, { writer: l.writerModel ?? (l.owner?.kind === 'factory' ? 'unknown' : null), reviewers: m ? [m.model ?? 'unknown'] : [] }, i.pauseFamily));
  if (pull.ci !== 'passing') wait.push(`required checks are ${pull.ci}`);
  // W-47: the branch's own rules. A named required check must be seen passing at this head; a missing result is never read as a pass.
  if (i.rules.requiredChecks?.length) {
    if (!i.checks) wait.push(`required checks were not observed (${i.rules.requiredChecks.length} named by the branch rules)`);
    else for (const name of i.rules.requiredChecks) { const c = i.checks.find((x) => x.name === name); if (!c) wait.push(`required check "${name}" has no result${i.checksNote ? ` (${i.checksNote})` : ''}`); else if (c.state !== 'passing') wait.push(`required check "${name}" is ${c.state}`); }
  }
  if (i.rules.strictUpToDate && i.behindBase !== false) wait.push(i.behindBase ? 'the branch is behind its base and the rules require it up to date' : 'the branch rules require the branch up to date and its position against the base is unknown');
  const risk = l.facets.risk ?? 'uncertain';                      // missing risk is uncertain, never low
  const paths = pull.files.map((f) => f.path);
  const kind = (l.facets.workKind as string | undefined) ?? (origin === 'automation' ? 'dependency' : undefined);
  const dep = origin === 'automation' ? i.dependency : undefined;
  if (origin === 'automation' && (dep?.breakingMajor || dep?.migration)) esc.push('breaking major or migration in an automation PR cannot bypass escalation');
  if (origin === 'automation' && kind === 'dependency' && dep && !dep.verifiedAdvisory && !dep.breakingMajor && !dep.migration) { /* ordinary verified-origin dependency update: standing orders decide */ }
  // ADR 0015: a boundary change floors at a maintainer decision even when every other gate passes. The classes come from approved config; the reason names classes only (no file text).
  const classes = boundaryClassesOf(boundaryHits(pull.files, i.policy.boundaries)); if (classes.length) esc.push(`boundary change (${classes.join(', ')}): a maintainer decision is required`);
  // ADR 0020 (W-59): attention classes the maintainer named. `read-before` floors at a maintainer decision; `read-after` from a source that is not trusted gets full review; `read-after` from a trusted source and `evidence-only` change nothing here, and a path a boundary class hit is left to the boundary above.
  esc.push(...attentionFloors(attentionFor(pull.files, i.policy.orders.attention, i.policy.boundaries, { origin, author: pull.author, maintainers: i.policy.maintainers })));
  // PRD section 5 Implement [S] (decided 2026-11-26): a factory PR adds no planning or design documents unless the issue asks; adding them is scope expansion and floors at a maintainer decision.
  if (origin === 'factory' && !i.planningDocsAsked) esc.push(...planningDocBlocks(pull.files));
  // ADR 0017 (decided 2026-11-26): editing or deleting a pre-existing test, and a bug fix or refactor with no pre-existing test over the changed code, floor at a maintainer decision. Provenance is computed
  // from the diff (review/provenance.ts), never from the model. Features are exempt from the coverage rule: no older test can exist for new behavior.
  esc.push(...provenanceBlocks(testProvenance(pull.files, i.testGlobs)));
  if (kind === 'bug' || kind === 'refactor') {
    const covered = new Set(i.coverage?.covered ?? []); const bare = changedCode(pull.files, i.testGlobs).filter((p) => !covered.has(p));
    if (bare.length) esc.push(`no pre-existing test is shown to cover the changed code (${bare.join(', ')}); unknown coverage counts as not covered: a maintainer decision is required`);
  }
  const pol = evaluate(i.policy.orders, { task: 'merge', kind, paths, origin, risk });
  let via: 'standing-order' | 'maintainer-approval' = 'standing-order'; let approvalId: string | undefined;
  if (pol.decision === 'deny') block.push(...pol.reasons);
  else if (pol.decision === 'human' || esc.length) {
    esc.push(...(pol.decision === 'human' ? pol.reasons : []));
    const a = checkAuthorized(l, 'merge', i.policy, i.now);
    if (a.ok && !esc.some((r) => /breaking major|migration/.test(r))) { via = 'maintainer-approval'; approvalId = a.approval.id; esc.length = 0; }
    else esc.push(a.ok ? 'maintainer approval does not cover a breaking major or migration' : `maintainer approval required (${a.reason})`);
  }
  // Independence: a required GitHub approval must come from a human identity other than the author, the App and the factory identities.
  const independent = i.rules.approvals.filter((a) => a.login !== pull.author && a.login !== i.rules.appLogin && !(i.rules.factoryLogins ?? []).includes(a.login));
  if (i.rules.requiredApprovals > independent.length) esc.push(`required GitHub approvals ${i.rules.requiredApprovals}, independent approvals ${independent.length}: a second model session is not an independent identity and branch rules are never bypassed`);
  for (const u of i.rules.unverifiable ?? []) esc.push(`the branch rules require ${u}, which Warden cannot check: a maintainer decision is required`);
  if (block.length) return { action: 'block', reasons: block, origin };
  if (esc.length) return { action: 'escalate', reasons: esc, origin };
  if (wait.length) return { action: 'wait', reasons: wait, origin };
  return { action: 'merge', origin, via, approvalId };
}

/** What a merge request is BOUND to. Enqueueing is not merging: delivery re-reads the world and compares. */
export interface MergeBinding { item: number; expectedHead: string; policyDigest: string; evidenceDigest?: string; approvalId?: string }
export function bindingFor(i: MergeInput, v: Extract<MergeVerdict, { action: 'merge' }>): MergeBinding {
  return { item: i.ledger.item, expectedHead: i.pull.head, policyDigest: i.policyDigest, evidenceDigest: i.ledger.evidence.evidenceDigest, approvalId: v.approvalId };
}
/** At delivery time: the request is stale if anything it was bound to changed, or the verdict is no longer merge. */
export function deliverable(b: MergeBinding, now: MergeInput): { ok: true } | { ok: false; reason: string } {
  if (now.pull.head !== b.expectedHead) return { ok: false, reason: `stale: head moved ${b.expectedHead.slice(0, 8)} -> ${now.pull.head.slice(0, 8)}` };
  if (now.policyDigest !== b.policyDigest) return { ok: false, reason: 'stale: approved policy changed' };
  if (b.evidenceDigest !== undefined && now.ledger.evidence.evidenceDigest !== b.evidenceDigest) return { ok: false, reason: 'stale: evidence changed' };
  const v = evaluateMerge(now);
  return v.action === 'merge' ? { ok: true } : { ok: false, reason: `no longer eligible: ${v.reasons.join('; ')}` };
}

/** W-47 (#107): which linked issues may be resolved after a merge. PRD section 5 P4 says to "confirm actual merged scope before resolving linked issues" and the lifecycle table says "resolve linked issue according to repository linkage and verified scope". A change is
 *  partly merged, and its linked issue stays open with the reason, when:
 *  - GitHub does not show the pull request merged, or it merged at a head other than the one the review and the approval were bound to (the merged scope is not the verified scope); or
 *  - another pull request linked to the same issue is still open (the change is split across pull requests and not all of it has merged). `siblings` maps an issue to those other open pull requests, as read from the issue's own ledger and GitHub.
 *  A pull request that was closed unmerged (a replaced one) is not a part still to come. Pure: it closes nothing. */
export function linkedIssueResolution(linked: readonly number[], pull: Pick<PullInfo, 'merged' | 'head'>, b: Pick<MergeBinding, 'expectedHead'>, siblings: ReadonlyMap<number, readonly number[]> = new Map()): { resolve: number[]; keepOpen: Array<{ issue: number; reason: string }> } {
  const why = !pull.merged ? 'the pull request is not merged' : pull.head !== b.expectedHead ? `the merged head ${pull.head.slice(0, 8)} is not the head ${b.expectedHead.slice(0, 8)} that was approved` : null;
  if (why) return { resolve: [], keepOpen: linked.map((issue) => ({ issue, reason: why })) };
  const resolve: number[] = []; const keepOpen: Array<{ issue: number; reason: string }> = [];
  for (const issue of linked) { const open = siblings.get(issue) ?? []; if (open.length) keepOpen.push({ issue, reason: `the change is only partly merged: pull request${open.length === 1 ? '' : 's'} ${open.map((n) => '#' + n).join(', ')} linked to the same issue ${open.length === 1 ? 'is' : 'are'} still open` }); else resolve.push(issue); }
  return { resolve, keepOpen };
}
