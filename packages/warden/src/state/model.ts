/** Typed workflow model (PRD section 4). State, facets, ownership, leases and attempts are INDEPENDENT dimensions. Labels are only a
 *  projection of this ledger. Issues have no PR head SHA by construction: `PrEvidence.head` exists only on the PR variant. */
export const ISSUE_OPEN_STATES = ['needs-triage', 'needs-info', 'needs-decision', 'ready', 'claimed', 'implementing', 'in-review', 'blocked'] as const;
export const ISSUE_TERMINAL_STATES = ['resolved', 'closed'] as const;
export const PR_OPEN_STATES = ['needs-review', 'needs-author', 'needs-rework', 'needs-decision', 'waiting-checks', 'merge-ready', 'blocked'] as const;
export const PR_TERMINAL_STATES = ['merged', 'closed'] as const;
export type IssueWorkflowState = (typeof ISSUE_OPEN_STATES)[number] | (typeof ISSUE_TERMINAL_STATES)[number];
export type PrWorkflowState = (typeof PR_OPEN_STATES)[number] | (typeof PR_TERMINAL_STATES)[number];
export type ItemKind = 'issue' | 'pr';
export type WorkflowState = IssueWorkflowState | PrWorkflowState;

export const isTerminal = (kind: ItemKind, s: WorkflowState) => (kind === 'issue' ? (ISSUE_TERMINAL_STATES as readonly string[]) : (PR_TERMINAL_STATES as readonly string[])).includes(s);
export const statesFor = (kind: ItemKind): readonly string[] => (kind === 'issue' ? [...ISSUE_OPEN_STATES, ...ISSUE_TERMINAL_STATES] : [...PR_OPEN_STATES, ...PR_TERMINAL_STATES]);

/** Independent facets: none of these is a workflow state, and a quick win is not a kind. */
export interface Facets {
  workKind?: 'bug' | 'feature' | 'enhancement' | 'dependency' | 'documentation' | string;
  severity?: 'blocker' | 'major' | 'minor' | 'nit';   // highest open finding severity
  risk?: 'low' | 'medium' | 'high' | 'uncertain';      // change risk, assessed independently of severity
  quickWin?: boolean;
}
export type Owner = { kind: 'contributor' | 'factory'; id: string; opid: string;
  /** Set when GitHub refused to assign this contributor (owner ruling 2026-11-26, PRD §5 Claim): the claim lives in the ledger only, so a
   *  missing GitHub assignment is expected and is not a reason to release it. Absent on every assigned claim. */
  ledgerOnly?: true };
/** Does GitHub's assignee list show that a contributor claim ended outside Warden? An assigned claim ends when its owner is no longer
 *  assigned; a ledger-only claim (never assigned) ends only when GitHub shows the issue assigned to someone else. */
export function claimEndedOnGitHub(owner: Owner, assignees: string[]): boolean {
  return owner.ledgerOnly ? assignees.some((a) => a !== owner.id) : !assignees.includes(owner.id);
}
export interface Blocker { reason: string; resumeTo: WorkflowState; at: string }
/** Processing lease/attempts are separate from workflow state. */
export interface ProcessingLease { holder: string; epoch: number; acquiredAt: string; expiresAt: string }
export interface Attempts { launchRetries: number; reworkCycles: number; contributorFixRounds: number; review: number }
export interface Evidence {
  /** PR only. Issues never carry a head. */
  head?: string;
  base?: string;
  policyDigest?: string;
  evidenceDigest?: string;       // digest of material evidence context (checks, verification, tool/model context)
  criteriaDigest?: string;       // feature/enhancement acceptance criteria revision: sha256 of `criteriaText` (approvals/criteria.ts); a digest with no text is unpinned
  criteriaText?: string;         // the approved criteria text spec citations of a feature resolve against it only
  revision?: string;             // the item revision approvals bind to (PR head sha or issue body/criteria revision)
  updatedAt?: string;
}
export interface Obligation {
  type: 'delivery' | 'fix-window' | 'response' | 'information'; startedAt: string; dueAt: string; source: string;
  /** Genuinely complete submission recorded in time (satisfies delivery/fix-window). Nothing sets these three yet: see handoff. */
  satisfiedAt?: string;
  hold?: { startedAt: string; remainingMs: number; reason: string };
  completenessUnassessed?: boolean;
}
export type ApprovalType = 'action' | 'feature-design';
export type ApprovalStatus = 'pending' | 'approved' | 'denied' | 'expired' | 'invalidated';
export interface ApprovalBinding { revision: string; policyDigest: string; evidenceDigest: string }
export interface ApprovalRec {
  id: string; type: ApprovalType; action: string;           // e.g. 'merge', 'extra-fix-round', 'feature-scope'
  binding: ApprovalBinding; bindingDigest: string;
  subjectAuthor?: string;                                     // identity that authored the proposal/change (cannot approve own change)
  requestedBy: string; requestedAt: string; expiresAt: string | null;  // null: feature design persists until materially changed
  status: ApprovalStatus; decidedBy?: string; decidedAt?: string; decisionSource?: string; reason?: string; invalidReason?: string;
}

export interface OpRec {
  status: 'applying' | 'applied' | 'rejected' | 'failed'; decision: 'accept' | 'reject'; reason?: string;
  plan: Effect[]; step: number; attempts: number; epoch: number; intentCommentId: number;
}
export type Effect =
  | { t: 'assign'; login: string }
  | { t: 'label'; add?: string[]; remove?: string[] }
  | { t: 'comment'; text: string }
  | { t: 'unassign'; login: string }
  | { t: 'merge'; expectedHead: string }
  | { t: 'mark-merged'; /** The head the merge was bound to: linked issues resolve only if this is the head GitHub shows merged. */ expectedHead?: string; /** W-59 (ADR 0020): what the post-merge digest needs, decided from the approved policy when the merge was requested. Absent on a plan recorded before it existed. */ record?: MergeRecordInput }
  | { t: 'close' }
  | { t: 'review'; commitId: string; body: string; comments: Array<{ path: string; line: number; body: string }> }
  | { t: 'check-run'; headSha: string; conclusion: 'success' | 'neutral' | 'action_required'; title: string; summary: string };

/** A per-model auto-merge pause (ADR 0018, W-40). Kept on the instance control issue's ledger (`Ledger.modelPauses`), so every writer reads the same record. */
export interface ModelPause { model: string; /** Set when the breaching model has a family: the pause then covers every model of that family (the record is kept under `Ledger.familyPauses`). */ family?: string; trigger: string; reason: string; at: string; evidence: string[] }

/** W-59: the `read-after` paths a merged pull request changed, by attention class, and who it came from. Paths only; the digest reads the diff from GitHub when it is built. */
export interface MergeRecordInput { origin: 'contributor' | 'factory' | 'automation'; attention: Array<{ class: string; paths: string[] }> }
export interface MergeRecord extends MergeRecordInput { at: string; head: string }

/** W-61 (#121, ADR 0022): the identity last recorded for a model on an endpoint (the ledger key is `${endpointId}|${model}`): the endpoint's host and the version or digest preflight saw. `source` says where the version came from: `reported` by the endpoint, `pinned` by the maintainer, or `none` (nothing to compare, the maintainer was told). */
export interface ModelIdentity { endpointId: string; endpoint: string; model: string; version?: string; source: 'reported' | 'pinned' | 'none'; at: string }

export interface Ledger {
  v: 1; repository: string; item: number; kind: ItemKind; epoch: number; seq: number;
  state: WorkflowState; facets: Facets; owner: Owner | null; blocker?: Blocker;
  lease?: ProcessingLease; attempts: Attempts; evidence: Evidence; obligations: Obligation[];
  approvals: Record<string, ApprovalRec>; linked: number[];
  ops: Record<string, OpRec>; order: string[]; dropped: number; mac?: string;
  /** P2 sweep bookkeeping: which response nudges were published for the current silence start (resets when the author replies). */
  sweep?: { since: string; nudgesSent: Array<48 | 72> };
  /** Set by deliberate adoption: an existing draft was kept; policy closure does not apply to it. */
  draftDecision?: 'keep';
  /** Latest accepted AI review summary, recorded through a live-mode `review-record` intent (never in shadow). Severities only: no finding text is copied. */
  review?: { head: string; base: string; verdict: string; severities: Array<'blocker' | 'major' | 'minor' | 'nit'>; /** parallel to `severities`: which finding each severity belongs to, so a dismissal can remove it */ fingerprints?: string[]; policyDigest?: string; /** tier, endpoint and exact model of the session that produced it (owner ruling 2026-11-27); absent on reviews recorded before it existed, never guessed */ provenance?: { tier: string; endpoint: string; model: string; /** the reviewer's family, from the trusted config's profile for that model when the review was recorded (W-29) */ family?: string; harness: string }; /** W-29: the model that wrote this pull request (`Ledger.writerModel`, with its family from the trusted config at the time of this verdict). Absent when no Warden session wrote the pull request, and on reviews recorded before it existed. */ writer?: { model: string; family?: string }; acceptedAt: string };
  /** W-40: the exact model id of the session that wrote this factory PR, recorded from the runner's preflight when Implement links the PR (never from the model's own claim). Absent on a PR not written by the factory, and on any recorded before it existed. */
  writerModel?: string;
  /** #100: the per-model auto-merge pauses in force, by exact model id. Only the ledger of the instance control issue carries it: a pause is an instance fact, not an item fact, and the ledger is the one record every writer (the Mac, an Actions runner) reads. */
  modelPauses?: Record<string, ModelPause>;
  /** Pauses by model family (`ModelPause.family`), keyed by the family name: every model whose profile names that family is paused. */
  familyPauses?: Record<string, ModelPause>;
  /** W-61 (#121, ADR 0022): the last recorded identity of each model on each endpoint, keyed `${endpointId}|${model}`. Instance control ledger only. A first sight or a change pauses the model (`modelPauses` / `familyPauses`). */
  modelIdentities?: Record<string, ModelIdentity>;
  /** W-59: written when GitHub confirms Warden's own merge. The weekly digest of `read-after` changes is built from this record. Nothing reads it to decide anything. */
  merged?: MergeRecord;
  /** Set when the writer creates the ledger of the instance control issue. That ledger holds instance records (model pauses), not workflow state of an item: every consumer that enumerates ledgers ignores it (`isControlLedger`). */
  control?: true;
  /** A maintainer asked for a full review of this PR (`/warden review`); cleared when a review accepted after that moment is recorded. */
  forceReview?: { by: string; at: string };
  /** Findings a maintainer dismissed (`/warden dismiss <fingerprint>`); a dismissed finding stays dismissed while its code is unchanged (the fingerprint includes the anchor text). */
  dismissed?: Record<string, { by: string; at: string; reason?: string }>;
  /** ADR 0016: surviving mutants a maintainer cleared as equivalent (`/warden clear-mutant <id> <reason>`). The id includes the mutated line's text, so a clearance lapses when that code changes. */
  /** ADR 0014: the acceptance tests frozen when a factory PR was opened (path, sha256, base commit); Rework keeps them. Set once, by the PR's link, never replaced. */
  frozen?: { baseCommit: string; files: Array<{ path: string; sha256: string }> };
  /** ADR 0015 card: what the frozen tests did on the unchanged base when the factory opened this PR (check id and exit code). */
  /** ADR 0016 hidden-checks pilot: pass or fail per check id (never content), and the maintainer's verdict on each failure. */
  holdout?: { results: Array<{ id: string; pass: boolean }>; verdicts?: Record<string, { verdict: 'defect' | 'wrong-check'; by: string; at: string; reason?: string }> };
  /** ADR 0015 design card: the maintainer's pick per boundary class the issue points at (`/warden design <class> proceed|narrow|decline`). */
  designDecisions?: Record<string, { pick: 'proceed' | 'narrow' | 'decline'; by: string; at: string }>;
  frozenResult?: Array<{ check: string; exit: number | null }>;
  mutantClearances?: Record<string, { by: string; at: string; reason: string }>;
  /** The review last posted to GitHub for this PR (head and the fingerprints it contained): the same review is never posted twice. */
  reviewPosted?: { head: string; fingerprints: string[]; at: string };
  /** Critical escape / unauthorized effect: the affected scope is paused (only notes and an explicit maintainer resume are accepted) and evidence is preserved. */
  paused?: { reason: string; at: string; evidence: string[] };
  /** Adoption receipt reference (the inventory/receipt file is NOT a second canonical ledger). */
  adoptedAt?: string;
}
export const newLedger = (repository: string, item: number, kind: ItemKind): Ledger => ({
  v: 1, repository, item, kind, epoch: 0, seq: 0, state: kind === 'issue' ? 'needs-triage' : 'needs-review', facets: {}, owner: null,
  attempts: { launchRetries: 0, reworkCycles: 0, contributorFixRounds: 0, review: 0 }, evidence: {}, obligations: [], approvals: {}, linked: [],
  ops: {}, order: [], dropped: 0,
});

/** Allowed workflow transitions (principal transitions table, PRD section 4). Maintainer override may go further, but never out of a terminal state. */
const ISSUE_T: Record<string, string[]> = {
  'needs-triage': ['needs-info', 'needs-decision', 'ready', 'blocked', 'closed'],
  'needs-info': ['needs-triage', 'closed', 'blocked'],
  'needs-decision': ['ready', 'closed', 'blocked'],
  ready: ['claimed', 'implementing', 'needs-decision', 'blocked', 'closed', 'needs-triage'],
  claimed: ['ready', 'in-review', 'needs-decision', 'blocked', 'closed'],
  implementing: ['in-review', 'ready', 'needs-decision', 'blocked', 'closed'],
  'in-review': ['resolved', 'ready', 'claimed', 'implementing', 'blocked', 'closed'],
  blocked: ['needs-triage', 'needs-info', 'needs-decision', 'ready', 'claimed', 'implementing', 'in-review', 'closed'],
};
const PR_T: Record<string, string[]> = {
  'needs-review': ['needs-author', 'needs-rework', 'waiting-checks', 'merge-ready', 'needs-decision', 'blocked', 'closed'],
  'needs-author': ['needs-review', 'needs-decision', 'blocked', 'closed'],
  'needs-rework': ['needs-review', 'needs-decision', 'blocked', 'closed'],
  'needs-decision': ['needs-review', 'needs-author', 'needs-rework', 'merge-ready', 'blocked', 'closed'],
  'waiting-checks': ['needs-review', 'merge-ready', 'needs-author', 'needs-rework', 'blocked', 'closed'],
  'merge-ready': ['merged', 'needs-review', 'waiting-checks', 'needs-decision', 'blocked', 'closed'],
  blocked: ['needs-review', 'needs-author', 'needs-rework', 'needs-decision', 'waiting-checks', 'closed'],
};
export function canTransition(kind: ItemKind, from: string, to: string): { ok: true } | { ok: false; reason: string } {
  const known = statesFor(kind);
  if (!known.includes(to)) return { ok: false, reason: `unknown-state-for-${kind}:${to}` };
  if (!known.includes(from)) return { ok: false, reason: `unknown-current-state:${from}` };
  if (isTerminal(kind, from as WorkflowState)) return { ok: false, reason: `terminal-state:${from} (never reopen a closed item from a stale operation)` };
  const table = kind === 'issue' ? ISSUE_T : PR_T;
  return (table[from] ?? []).includes(to) ? { ok: true } : { ok: false, reason: `illegal-transition:${from}->${to}` };
}
/** Maintainer override: any non-terminal target, never out of a terminal state. Still passes through the validated writer. */
export function canOverride(kind: ItemKind, from: string, to: string): { ok: true } | { ok: false; reason: string } {
  const known = statesFor(kind);
  if (!known.includes(to)) return { ok: false, reason: `unknown-state-for-${kind}:${to}` };
  if (isTerminal(kind, from as WorkflowState)) return { ok: false, reason: `terminal-state:${from}` };
  return { ok: true };
}
export function stateLabel(labelStates: Record<string, string>, state: string): string | undefined { return labelStates[state]; }

/** The instance control issue's ledger carries pauses, not the workflow state of an item, so nothing that enumerates ledgers (triage, review, claims, sweep, reconcile, adoption, cards, retro, status, metrics) may treat it as work. */
export const isControlLedger = (l: Ledger | null | undefined): boolean => !!l && (l.control === true || l.modelPauses !== undefined || l.familyPauses !== undefined || l.modelIdentities !== undefined);
