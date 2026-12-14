/** Minimal GitHub-shaped surface. Implemented by FakeStore (offline / sim backend) and HttpStore (real, credential-provider backed). */
/** `authorId`: the author's numeric GitHub user id (`user.id`). A login can be renamed or look like another; the id cannot, so ledger trust goes by it (W-13, PRD section 4 [R]). Absent when GitHub sent none. */
export interface Comment { id: number; body: string; author: string; authorId?: number; createdAt: string; updatedAt: string }
export interface Label { name: string; description: string }
export interface IssueState { number: number; assignees: string[]; labels: string[]; state: 'open' | 'closed'; title: string; body: string; author: string; isPr: boolean; draft?: boolean; head?: string; createdAt: string; updatedAt: string }
/** `actorType`: GitHub's account type of the actor (`Bot`, `User`, ...), when GitHub sent one. */
export interface IssueEvent { id: number; event: string; actor: string; actorType?: string; label?: string; createdAt: string }

/** Read-only pull request snapshot input. `head` is the commit the review is bound to; `ci` is a coarse summary of checks on that head. */
/** `headRef`: the head branch name (read-only), needed to update a factory branch. */
export interface PullFile { path: string; status: string; patch?: string; /** the path a renamed file had before (GitHub's `previous_filename`): a rename out of a human-gate path still touches it */ previousPath?: string }
/** A workflow run the repository holds for approval (GitHub's `action_required`, first-time contributor on a fork). `pullNumbers` is what GitHub lists on the run, which is often empty for forks. */
export interface WaitingRun { id: number; headSha: string; event: string; name: string; status: string; pullNumbers: number[] }
export interface PullInfo { number: number; headRef?: string; head: string; base: string; title: string; author: string; draft: boolean; state: 'open' | 'closed'; merged: boolean; /** logins whose latest review is an approval */ approvals: string[]; ci: 'passing' | 'failing' | 'pending' | 'none'; files: PullFile[];
  /** W-47: what the base branch's rulesets require, as the store observed it: the raw `rules` array GitHub returns for the branch, or the reason it could not be read. Absent means not introspected (a store that cannot). */
  branchRules?: { rules: unknown } | { error: string };
  /** #107: the base branch's classic branch protection (`GET /branches/{branch}/protection`), read alongside the rulesets. `protection: null` means GitHub answered that the branch is not protected (the one 404 that means so); `error` is any other failure, never read as "not protected". Absent means not introspected. */
  branchProtection?: { protection: unknown } | { error: string };
  /** W-47: the result of each check run at `head`, by name (the rules' named checks are matched against these). Absent means not observed. */
  checks?: Array<{ name: string; state: 'passing' | 'failing' | 'pending' }>;
  /** W-47: whether `head` is behind the base branch. Absent means unknown. */
  behindBase?: boolean;
  /** #107: set when the legacy commit statuses at `head` could not be read (so a required check only a status satisfies shows no result, and the reason says why). */
  statusesError?: string }

/** `authorId` is the GitHub account id of the commit's author, present only when GitHub linked the commit to an account; `signedOff` says whether the full commit message carries a `Signed-off-by` line. */
export interface PullCommit { sha: string; authorLogin: string; authorId?: number; authorName: string; authorEmail: string; subject: string; signedOff?: boolean }

/** W-16: a workflow's state as GitHub reports it (`active`, `deleted`, `disabled_fork`, `disabled_inactivity`, `disabled_manually`; REST "Get a workflow") and its newest successful run. `at` is when that run started. */
export interface WorkflowHealth { state: string; lastSuccess: { at: string; runId: number; event: string; url?: string } | null }
export interface Store {
  readonly name: string;
  /** Server-corrected wall clock (ms). Lease expiry never trusts the local clock alone. */
  now(): number;
  /** Identity this store acts as (best known; used for authorship checks). */
  actor(): string;
  listComments(issue: number): Promise<Comment[]>;
  createComment(issue: number, body: string): Promise<Comment>;
  getComment(id: number): Promise<Comment>;
  updateComment(id: number, body: string): Promise<Comment>;
  deleteComment(id: number): Promise<void>;
  getIssue(n: number): Promise<IssueState>;
  /** Read-only. Throws a 404-shaped error when the item is not a pull request. */
  getPull(n: number): Promise<PullInfo>;
  listIssues(opts?: { state?: 'open' | 'closed' | 'all' }): Promise<IssueState[]>;
  /** Read-only: may this login be assigned on this repository (GitHub's `GET /assignees/{login}`: 204 yes, 404 no)? Optional so simulated stores that do not model it stay valid; absent means "assume yes". */
  canAssign?(login: string): Promise<boolean>;
  /** Review posting (PRD section 5 Review): a COMMENT review bound to `commitId`, and a check run on the reviewed head. Optional: a store that cannot post leaves the effect failing visibly. */
  createReview?(n: number, o: { commitId: string; body: string; comments: Array<{ path: string; line: number; body: string }> }): Promise<{ id: number }>;
  listReviews?(n: number): Promise<Array<{ id: number; body: string; commitId: string; author: string }>>;
  createCheckRun?(o: { name: string; headSha: string; conclusion: 'success' | 'neutral' | 'action_required'; title: string; summary: string; externalId: string }): Promise<{ id: number }>;
  listCheckRuns?(headSha: string): Promise<Array<{ id: number; name: string; externalId: string; conclusion: string }>>;
  addAssignee(n: number, login: string): Promise<void>;
  removeAssignee(n: number, login: string): Promise<void>;
  addLabel(n: number, label: string): Promise<void>;
  removeLabel(n: number, label: string): Promise<void>;
  listEvents(n: number): Promise<IssueEvent[]>;
  listLabels(): Promise<Label[]>;
  /** Atomic create-if-absent by label name. VERIFIED atomic on GitHub (P0); milestone titles are NOT. */
  createLabel(name: string, description: string, color?: string): Promise<Label | 'exists'>;
  updateLabel(name: string, description: string): Promise<Label>;
  deleteLabel(name: string): Promise<void>;
  createIssue(title: string, body: string): Promise<number>;
  closeIssue(n: number): Promise<void>;
  /** Merge bound to the head the caller decided on: GitHub refuses (409) when the head moved. Never a fallback to a different head. */
  mergePull(n: number, expectedHead: string): Promise<void>;
  /** Workflow runs held for approval at `headSha` (read-only; GitHub `GET /actions/runs?status=action_required&head_sha=`). Optional: a store that cannot list leaves approval unavailable. */
  listWaitingRuns?(headSha: string): Promise<WaitingRun[]>;
  /** One workflow run by id (read-only), or null when GitHub has no such run. */
  getRun?(runId: number): Promise<WaitingRun | null>;
  /** W-16: the workflow with this file name and its newest successful run; null when the repository has no such workflow. */
  getWorkflow?(file: string): Promise<WorkflowHealth | null>;
  /** Approve a held run (`POST /actions/runs/{id}/approve`). A write: refused by a read-only store. */
  approveRun?(runId: number): Promise<void>;
  /** Tip commit of a branch (read-only). The factory starts from the TRUSTED default-branch tip, never from a contributor branch. */
  getBranchHead(branch: string): Promise<string>;
  /** A file's text at a commit (read-only), or null when it is not there, is binary or too large for the API. Optional: the reviewer then gets that file's patch, labeled why. */
  getFileText?(path: string, ref: string): Promise<string | null>;
  /** Commits of a pull request (read-only): used to credit contributors whose work a takeover ports. */
  listPullCommits(n: number): Promise<PullCommit[]>;
}

/** Write methods of Store; used by ReadOnlyStore and tests. */
export const WRITE_METHODS = ['createComment', 'updateComment', 'deleteComment', 'addAssignee', 'removeAssignee', 'addLabel', 'removeLabel', 'createLabel', 'updateLabel', 'deleteLabel', 'createIssue', 'closeIssue', 'mergePull', 'approveRun'] as const;

export class ReadOnlyViolation extends Error { constructor(m: string) { super('READ-ONLY STORE: refused ' + m); } }
/** Dry-run guard: every mutation throws. Wraps any Store, so "no repository mutation" is enforced, not promised. */
export function readOnly(inner: Store): Store {
  return new Proxy(inner, {
    get(t, p, r) {
      if ((WRITE_METHODS as readonly string[]).includes(String(p))) return () => { throw new ReadOnlyViolation(String(p)); };
      const v = Reflect.get(t, p, r); return typeof v === 'function' ? v.bind(t) : v;
    },
  }) as Store;
}

/** Counts content-creating calls so a drain can respect GitHub's secondary content-creation limits (P0 finding). */
export class CountingStore {
  creates = 0; calls = 0;
}
export function counting(inner: Store, counter: CountingStore): Store {
  const creators = new Set(['createComment', 'createIssue', 'createLabel']);
  return new Proxy(inner, {
    get(t, p, r) {
      const v = Reflect.get(t, p, r);
      if (typeof v !== 'function') return v;
      return (...a: unknown[]) => { counter.calls++; if (creators.has(String(p))) counter.creates++; return (v as (...x: unknown[]) => unknown).apply(t, a); };
    },
  }) as Store;
}
