import type { Comment, IssueEvent, IssueState, Label, PullCommit, PullInfo, Store, WaitingRun, WorkflowHealth } from './store.ts';
import { Faults, NetworkError, iso, jitter, sleep } from '../util.ts';
import { GITHUB_NO_HEADER_WAIT_MS, RateLimited } from './rate-limit.ts';

interface FakeIssue extends IssueState { events: IssueEvent[]; pull?: Omit<PullInfo, 'number' | 'title' | 'author' | 'draft' | 'state' | 'merged' | 'approvals' | 'headRef'> & { headRef?: string } & { merged?: boolean; approvals?: string[]; commits?: PullCommit[] } }
export interface WorldSnapshot { nextId: number; nextEvent: number; nextIssue: number; comments: { issue: number; c: Comment }[]; labels: Label[]; issues: FakeIssue[]; clock?: number; workflows?: Record<string, WorkflowHealth> }

/** Shared in-memory "GitHub": monotonic comment ids, edit timestamps, atomic unique label create, labeled/unlabeled events with
 *  actors, randomized latency so concurrent callers really interleave. Serializable for the file-backed sim backend. */
/** The numeric user id the simulated GitHub gives a login: stable, and different for different logins. */
export const fakeUserId = (login: string): number => { let h = 7; for (const ch of login) h = (h * 31 + ch.charCodeAt(0)) % 2_000_000_011; return h + 1; };

export class FakeWorld {
  nextId = 1000; nextEvent = 1; nextIssue = 1;
  comments = new Map<number, { issue: number; c: Comment }>();
  labels = new Map<string, Label>();
  issues = new Map<number, FakeIssue>();
  nonAtomicCreate = false;
  maxLatency = 0;
  /** Optional controllable clock for deterministic expiry tests. */
  clock: number | null = null;
  /** Test knob: make every call fail (outage). */
  down = false;
  /** Test knob (W-14): a simulated secondary rate limit. `allow` more mutating calls succeed; every one after that is refused with RateLimited, carrying `retryAfterSeconds` as GitHub's `retry-after` (left out: no wait header). Null: no limit. */
  rateLimit: { allow: number; retryAfterSeconds?: number; /** Counted by the store: how many mutating calls were refused. */ refused?: number } | null = null;
  /** Test knob: logins GitHub would refuse to assign on this repository. */
  nonAssignable = new Set<string>();
  /** Test knob: the numeric user id of a login. A login not listed gets a stable id made from its name, as GitHub gives every account one. */
  userIds: Record<string, number> = {};
  userId(login: string): number { return this.userIds[login] ?? fakeUserId(login); }
  /** Posted reviews and check runs (the simulated GitHub keeps them so tests can read them back). */
  reviews: Array<{ id: number; item: number; body: string; commitId: string; author: string; comments: Array<{ path: string; line: number; body: string }> }> = [];
  /** Workflow runs the simulated repository holds for approval, and the ids approved (the world keeps both so tests can read them back). */
  runs: WaitingRun[] = [];
  approvedRuns: number[] = [];
  /** W-16: the simulated repository's workflows by file name: state and newest successful run. A file not listed does not exist. */
  workflows: Record<string, WorkflowHealth> = {};
  checkRuns: Array<{ id: number; name: string; headSha: string; externalId: string; conclusion: string; title: string; summary: string }> = [];
  view(actor: string, faults = new Faults()): FakeStore { return new FakeStore(this, actor, faults); }
  now() { return this.clock ?? Date.now(); }
  addIssue(o: Partial<IssueState> & { title?: string } = {}): number {
    const n = this.nextIssue++; const t = iso(this.now());
    this.issues.set(n, { number: n, assignees: [], labels: [], state: 'open', title: o.title ?? `issue ${n}`, body: o.body ?? '', author: o.author ?? 'contributor1', isPr: o.isPr ?? false, draft: o.draft, head: o.head, createdAt: t, updatedAt: t, events: [], ...(o as object) } as FakeIssue);
    return n;
  }
  snapshot(): WorldSnapshot { return { nextId: this.nextId, nextEvent: this.nextEvent, nextIssue: this.nextIssue, comments: [...this.comments.values()], labels: [...this.labels.values()], issues: [...this.issues.values()], clock: this.clock ?? undefined, ...(Object.keys(this.workflows).length ? { workflows: this.workflows } : {}) }; }
  static restore(s: WorldSnapshot): FakeWorld {
    const w = new FakeWorld(); w.nextId = s.nextId; w.nextEvent = s.nextEvent; w.nextIssue = s.nextIssue; w.clock = s.clock ?? null; w.workflows = s.workflows ?? {};
    for (const x of s.comments) w.comments.set(x.c.id, x); for (const l of s.labels) w.labels.set(l.name, l); for (const i of s.issues) w.issues.set(i.number, i);
    return w;
  }
}

export class FakeStore implements Store {
  readonly name = 'fake';
  private w: FakeWorld; who: string; faults: Faults;
  onWrite?: () => void;
  constructor(w: FakeWorld, actor: string, faults: Faults) { this.w = w; this.who = actor; this.faults = faults; }
  now() { return this.w.now(); }
  actor() { return this.who; }
  private async lat() { if (this.w.down) throw new NetworkError('simulated outage'); if (this.w.maxLatency) await sleep(jitter(this.w.maxLatency)); }
  private async maybeLost(op: string) { if (this.faults.take('reply-lost:' + op)) throw new NetworkError('reply lost after ' + op); }
  private touch() { this.onWrite?.(); }
  /** W-14: a mutating call under the simulated rate limit. The allowance is counted down; when it is used up the call is refused before it changes anything. */
  private mut(op: string) { const r = this.w.rateLimit; if (!r) return; if (r.allow > 0) { r.allow--; return; } r.refused = (r.refused ?? 0) + 1; const s = r.retryAfterSeconds; throw new RateLimited(s === undefined ? { kind: 'secondary', waitMs: GITHUB_NO_HEADER_WAIT_MS, from: 'documented-minimum' } : { kind: 'secondary', waitMs: s * 1000, from: 'retry-after' }, this.w.now(), `sim ${op}`); }

  async listComments(issue: number) { await this.lat(); return [...this.w.comments.values()].filter((x) => x.issue === issue).map((x) => ({ ...x.c })).sort((a, b) => a.id - b.id); }
  async createComment(issue: number, body: string) {
    await this.lat(); this.mut('createComment'); const id = this.w.nextId++; const t = iso(this.w.now());
    const c: Comment = { id, body, author: this.who, authorId: this.w.userId(this.who), createdAt: t, updatedAt: t };
    this.w.comments.set(id, { issue, c }); this.touch(); await this.maybeLost('createComment'); return { ...c };
  }
  async getComment(id: number) { await this.lat(); const x = this.w.comments.get(id); if (!x) throw new Error('404 comment ' + id); return { ...x.c }; }
  async updateComment(id: number, body: string) {
    await this.lat(); this.mut('updateComment'); const x = this.w.comments.get(id); if (!x) throw new Error('404 comment ' + id);
    x.c = { ...x.c, body, updatedAt: iso(this.w.now() + 1) }; this.touch(); await this.maybeLost('updateComment'); return { ...x.c };
  }
  async deleteComment(id: number) { await this.lat(); this.mut('deleteComment'); this.w.comments.delete(id); this.touch(); }
  private issue(n: number): FakeIssue { const i = this.w.issues.get(n); if (!i) { const e: Error & { status?: number } = new Error('404 issue ' + n); e.status = 404; throw e; } return i; }
  private view(i: FakeIssue): IssueState { const { events: _e, ...s } = i; return { ...s, assignees: [...i.assignees], labels: [...i.labels] }; }
  async getIssue(n: number) { await this.lat(); return this.view(this.issue(n)); }
  async getPull(n: number): Promise<PullInfo> {
    await this.lat(); const i = this.issue(n);
    if (!i.isPr || !i.pull) { const e: Error & { status?: number } = new Error('404 pull ' + n); e.status = 404; throw e; }
    return { number: n, headRef: i.pull.headRef, title: i.title, author: i.author, draft: !!i.draft, state: i.state, merged: !!i.pull.merged, approvals: [...(i.pull.approvals ?? [])], head: i.pull.head, base: i.pull.base, ci: i.pull.ci, files: i.pull.files.map((f) => ({ ...f })),
      ...(i.pull.branchRules ? { branchRules: i.pull.branchRules } : {}), ...(i.pull.branchProtection ? { branchProtection: i.pull.branchProtection } : {}), ...(i.pull.checks ? { checks: i.pull.checks.map((c) => ({ ...c })) } : {}), ...(i.pull.statusesError ? { statusesError: i.pull.statusesError } : {}), ...(i.pull.behindBase !== undefined ? { behindBase: i.pull.behindBase } : {}) };
  }
  async listIssues(o: { state?: 'open' | 'closed' | 'all' } = {}) { await this.lat(); return [...this.w.issues.values()].filter((i) => !o.state || o.state === 'all' || i.state === o.state).map((i) => this.view(i)); }
  async createReview(n: number, o: { commitId: string; body: string; comments: Array<{ path: string; line: number; body: string }> }) { await this.lat(); this.mut('createReview'); this.issue(n); const id = this.w.nextId++; this.w.reviews.push({ id, item: n, body: o.body, commitId: o.commitId, author: this.who, comments: o.comments.map((c) => ({ ...c })) }); this.touch(); await this.maybeLost('createReview'); return { id }; }
  async listReviews(n: number) { await this.lat(); return this.w.reviews.filter((r) => r.item === n).map((r) => ({ id: r.id, body: r.body, commitId: r.commitId, author: r.author })); }
  async createCheckRun(o: { name: string; headSha: string; conclusion: 'success' | 'neutral' | 'action_required'; title: string; summary: string; externalId: string }) { await this.lat(); this.mut('createCheckRun'); const id = this.w.nextId++; this.w.checkRuns.push({ id, name: o.name, headSha: o.headSha, externalId: o.externalId, conclusion: o.conclusion, title: o.title, summary: o.summary }); this.touch(); await this.maybeLost('createCheckRun'); return { id }; }
  async listCheckRuns(headSha: string) { await this.lat(); return this.w.checkRuns.filter((c) => c.headSha === headSha).map((c) => ({ id: c.id, name: c.name, externalId: c.externalId, conclusion: c.conclusion })); }
  async listWaitingRuns(headSha: string) { await this.lat(); return this.w.runs.filter((r) => r.headSha === headSha && r.status === 'action_required').map((r) => ({ ...r, pullNumbers: [...r.pullNumbers] })); }
  async getWorkflow(file: string): Promise<WorkflowHealth | null> { await this.lat(); const x = this.w.workflows[file]; return x ? { state: x.state, lastSuccess: x.lastSuccess ? { ...x.lastSuccess } : null } : null; }
  async getRun(runId: number) { await this.lat(); const r = this.w.runs.find((x) => x.id === runId); return r ? { ...r, pullNumbers: [...r.pullNumbers] } : null; }
  async approveRun(runId: number) { await this.lat(); this.mut('approveRun'); const r = this.w.runs.find((x) => x.id === runId); if (!r || r.status !== 'action_required') { const e: Error & { status?: number } = new Error('403 run is not waiting for approval'); e.status = 403; throw e; } r.status = 'queued'; this.w.approvedRuns.push(runId); this.touch(); }
  async canAssign(login: string) { await this.lat(); return !this.w.nonAssignable.has(login); }
  async addAssignee(n: number, login: string) { await this.lat(); this.mut('addAssignee'); const i = this.issue(n); if (!i.assignees.includes(login)) i.assignees.push(login); this.touch(); await this.maybeLost('addAssignee'); }
  async addLabel(n: number, label: string) {
    await this.lat(); this.mut('addLabel'); const i = this.issue(n);
    if (!i.labels.includes(label)) { i.labels.push(label); i.events.push({ id: this.w.nextEvent++, event: 'labeled', actor: this.who, label, createdAt: iso(this.w.now()) }); }
    this.touch(); await this.maybeLost('addLabel');
  }
  async removeLabel(n: number, label: string) {
    await this.lat(); this.mut('removeLabel'); const i = this.issue(n);
    if (i.labels.includes(label)) { i.labels = i.labels.filter((l) => l !== label); i.events.push({ id: this.w.nextEvent++, event: 'unlabeled', actor: this.who, label, createdAt: iso(this.w.now()) }); }
    this.touch();
  }
  async listEvents(n: number) { await this.lat(); return [...this.issue(n).events]; }
  async listLabels() { await this.lat(); return [...this.w.labels.values()].map((l) => ({ ...l })); }
  async createLabel(name: string, description: string) {
    await this.lat(); this.mut('createLabel');
    if (this.w.labels.has(name) && !this.w.nonAtomicCreate) return 'exists' as const;
    if (this.w.nonAtomicCreate) { const had = this.w.labels.has(name); await sleep(2 + jitter(4)); if (had) return 'exists' as const; }
    const l: Label = { name, description }; this.w.labels.set(name, l); this.touch(); await this.maybeLost('createLabel'); return { ...l };
  }
  async updateLabel(name: string, description: string) { await this.lat(); this.mut('updateLabel'); const l = this.w.labels.get(name); if (!l) throw new Error('404 label'); l.description = description; this.touch(); return { ...l }; }
  async deleteLabel(name: string) { await this.lat(); this.mut('deleteLabel'); this.w.labels.delete(name); this.touch(); }
  async createIssue(title: string, body: string) { await this.lat(); this.mut('createIssue'); const n = this.w.addIssue({ title, body, author: this.who }); this.touch(); return n; }
  async removeAssignee(n: number, login: string) { await this.lat(); this.mut('removeAssignee'); const i = this.issue(n); i.assignees = i.assignees.filter((a) => a !== login); this.touch(); await this.maybeLost('removeAssignee'); }
  async listPullCommits(n: number): Promise<PullCommit[]> { await this.lat(); return [...(this.issue(n).pull?.commits ?? [])]; }
  async getBranchHead(branch: string) { await this.lat(); const h = (this.w as unknown as { branchHeads?: Record<string, string> }).branchHeads?.[branch]; if (!h) { const e: Error & { status?: number } = new Error('404 branch ' + branch); e.status = 404; throw e; } return h; }
  async mergePull(n: number, expectedHead: string) {
    await this.lat(); this.mut('mergePull'); const i = this.issue(n);
    if (!i.isPr || !i.pull) { const e: Error & { status?: number } = new Error('404 pull'); e.status = 404; throw e; }
    if (i.pull.merged) return;
    if (i.pull.head !== expectedHead) { const e: Error & { status?: number } = new Error('409 head branch was modified'); e.status = 409; throw e; }
    i.pull.merged = true; i.state = 'closed'; this.touch(); await this.maybeLost('mergePull');
  }
  async closeIssue(n: number) { await this.lat(); this.mut('closeIssue'); this.issue(n).state = 'closed'; this.touch(); }
  /** Simulated factory publisher surface: the branch tip must have been recorded (as a push would) in `branchHeads`. */
  async createPull(o: { head: string; base: string; title: string; body: string; draft: boolean }) { await this.lat(); this.mut('createPull'); const heads = (this.w as unknown as { branchHeads?: Record<string, string> }).branchHeads ?? {}; const sha = heads[o.head]; if (!sha) { const e: Error & { status?: number } = new Error('422 head branch not found'); e.status = 422; throw e; } const n = this.w.addIssue({ isPr: true, title: o.title, body: o.body, author: this.who, draft: o.draft }); this.w.issues.get(n)!.pull = { head: sha, headRef: o.head, base: heads[o.base] ?? 'base', ci: 'none', files: [] }; this.touch(); return { number: n, url: `sim://pull/${n}`, headSha: sha }; }
  async branchHead(branch: string) { return this.getBranchHead(branch); }
}
