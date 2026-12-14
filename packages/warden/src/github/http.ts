import type { Comment, IssueEvent, IssueState, Label, PullCommit, PullInfo, Store, WaitingRun, WorkflowHealth } from './store.ts';
import { hasSignOff } from '../factory/takeover.ts';
import { NetworkError, sleep } from '../util.ts';
import { RateLimited, pauseBeforeMutation, rateLimitOf } from './rate-limit.ts';
import type { Pace } from './rate-limit.ts';
import type { CredentialProvider, CredentialRequest } from '../credentials/types.ts';

/** Real GitHub REST store. Every request obtains a short-lived token from the CredentialProvider; there is no env/PAT fallback.
 *  CredentialUnavailable suspends the authenticated operation. Exercised by the sandbox App proof; full P1 live acceptance remains gated. */
export class HttpStore implements Store {
  readonly name = 'github';
  skew = 0; private who: string; private repo: string; private creds: CredentialProvider; private credReq: CredentialRequest; private apiBase: string; private pace: Pace;
  /** `pace` (W-14): the wait between mutating requests and the wait assumed for a rate limit response with no wait header; GitHub's documented values when not given (github/rate-limit.ts). */
  constructor(repo: string, creds: CredentialProvider, credReq: CredentialRequest, actor: string, apiBase = 'https://api.github.com', pace: Pace = {}) { this.who = actor; this.repo = repo; this.creds = creds; this.credReq = credReq; this.apiBase = apiBase; this.pace = pace; }
  now() { return Date.now() + this.skew; }
  actor() { return this.who; }
  private async req(method: string, path: string, body?: unknown, o: { okStatuses?: number[]; query?: string } = {}): Promise<{ status: number; json: any }> {
    const url = `${this.apiBase}/repos/${this.repo}${path}${o.query ? '?' + o.query : ''}`;
    for (let attempt = 0; ; attempt++) {
      const token = await this.creds.token(this.credReq);
      if (method !== 'GET') await pauseBeforeMutation(this.pace);
      let res: Response;
      try { res = await fetch(url, { method, headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'content-type': 'application/json', 'user-agent': 'warden-core' }, body: body === undefined ? undefined : JSON.stringify(body) }); }
      catch (e) { if (method === 'GET') { await sleep(300 * (attempt + 1)); continue; } throw new NetworkError(String(e)); }
      const d = res.headers.get('date'); if (d) this.skew = Date.parse(d) - Date.now();
      // W-14 (PRD section 4 [R]): a rate limit is read as GitHub documents it. A mutating request is not retried: it throws RateLimited, so the caller stops and what it had left stays pending (owner decision 2026-12-11).
      // A read waits the time GitHub gave and is sent again, as before; the wait is now `retry-after`, else the `x-ratelimit-reset` time, else the documented minimum.
      const limited = res.status === 403 || res.status === 429 ? rateLimitOf(res.status, (n) => res.headers.get(n), await res.clone().text(), this.now(), this.pace.noHeaderWaitMs) : null;
      if (res.status === 401) this.creds.reportUnauthorized?.(this.credReq);
      if (limited) { if (method !== 'GET') throw new RateLimited(limited, this.now(), `${method} ${path}`); await (this.pace.sleep ?? sleep)(limited.waitMs); continue; }
      if (res.status >= 500 && method === 'GET') { await sleep(500 * (attempt + 1)); continue; }
      const text = await res.text(); let json: any = null; try { json = text ? JSON.parse(text) : null; } catch { json = text; }
      if (!(res.status < 300 || (o.okStatuses ?? []).includes(res.status))) { const err: Error & { status?: number; json?: unknown } = new Error(`${method} ${path} -> ${res.status}`); err.status = res.status; err.json = json; throw err; }
      return { status: res.status, json };
    }
  }
  private async paged(path: string, query = ''): Promise<any[]> {
    const out: any[] = [];
    for (let page = 1; ; page++) { const r = await this.req('GET', path, undefined, { query: `per_page=100&page=${page}${query ? '&' + query : ''}` }); out.push(...r.json); if (r.json.length < 100) break; }
    return out;
  }
  private cm = (c: any): Comment => ({ id: c.id, body: c.body, author: c.user?.login ?? 'unknown', ...(typeof c.user?.id === 'number' ? { authorId: c.user.id } : {}), createdAt: c.created_at, updatedAt: c.updated_at });
  private is = (j: any): IssueState => ({ number: j.number, assignees: (j.assignees ?? []).map((a: any) => a.login), labels: (j.labels ?? []).map((l: any) => (typeof l === 'string' ? l : l.name)), state: j.state, title: j.title, body: j.body ?? '', author: j.user?.login ?? 'unknown', isPr: !!j.pull_request, draft: j.draft, head: j.head?.sha, createdAt: j.created_at, updatedAt: j.updated_at });
  async listComments(issue: number) { return (await this.paged(`/issues/${issue}/comments`)).map(this.cm).sort((a, b) => a.id - b.id); }
  async createComment(issue: number, body: string) { return this.cm((await this.req('POST', `/issues/${issue}/comments`, { body })).json); }
  async getComment(id: number) { return this.cm((await this.req('GET', `/issues/comments/${id}`)).json); }
  async updateComment(id: number, body: string) { return this.cm((await this.req('PATCH', `/issues/comments/${id}`, { body })).json); }
  async deleteComment(id: number) { await this.req('DELETE', `/issues/comments/${id}`); }
  async getPull(n: number): Promise<PullInfo> {
    const p = (await this.req('GET', `/pulls/${n}`)).json;
    const files = (await this.paged(`/pulls/${n}/files`)).map((f: any) => ({ path: f.filename, status: f.status, patch: f.patch, ...(f.previous_filename ? { previousPath: String(f.previous_filename) } : {}) }));
    const runs = (await this.req('GET', `/commits/${p.head.sha}/check-runs`, undefined, { query: 'per_page=100' })).json?.check_runs ?? [];
    const ci: PullInfo['ci'] = !runs.length ? 'none' : runs.some((r: any) => r.status !== 'completed') ? 'pending' : runs.every((r: any) => ['success', 'neutral', 'skipped'].includes(r.conclusion)) ? 'passing' : 'failing';
    const latest = new Map<string, string>(); for (const r of await this.paged(`/pulls/${n}/reviews`)) if (r.state !== 'COMMENTED' && r.user?.login) latest.set(r.user.login, r.state);
    // W-47: what the base branch's rulesets require, which check results exist at the head, and whether the head is behind the base. A read that fails is reported, never read as "no rules" / "not behind".
    const baseRef = String(p.base.ref);
    let branchRules: PullInfo['branchRules']; try { branchRules = { rules: await this.paged(`/rules/branches/${encodeURIComponent(baseRef)}`) }; } catch (e) { branchRules = { error: String((e as Error).message ?? e) }; }
    // #107: classic branch protection, the other place a branch's requirements live. GitHub answers 404 "Branch not protected" when there is none; any other failure (including a different 404) is reported, never read as "not protected".
    // Reading the protection settings needs the GitHub App permission Administration: read (the response carries `x-accepted-github-permissions: administration=read`; without it GitHub answers 403 "Resource not accessible by integration", checked live).
    // A credential without it can still tell whether classic protection exists at all: `GET /branches/{b}` shows `protection.enabled` to any reader (checked live with an App token lacking Administration, and anonymously on three public repositories). No classic protection then reads as no requirement;
    // classic protection that exists but cannot be read is an error that names the missing permission. It is never read as "not protected".
    let branchProtection: PullInfo['branchProtection'];
    const protectionPath = `/branches/${encodeURIComponent(baseRef)}/protection`;
    try { branchProtection = { protection: (await this.req('GET', protectionPath)).json }; }
    catch (e) {
      const err = e as Error & { status?: number; json?: { message?: unknown } };
      if (err.status === 404 && /not protected/i.test(String(err.json?.message ?? ''))) branchProtection = { protection: null };
      else if (err.status === 401 || err.status === 403) {
        const need = `reading classic branch protection needs the GitHub App permission Administration: read (GitHub answered ${err.status}: ${String(err.json?.message ?? 'no message')})`;
        try {
          const summary = (await this.req('GET', `/branches/${encodeURIComponent(baseRef)}`)).json?.protection?.enabled;
          branchProtection = summary === false ? { protection: null } : summary === true ? { error: `${String(err.message)}: classic protection is enabled on ${baseRef} and ${need}` } : { error: `${String(err.message)}: ${need}` };
        } catch { branchProtection = { error: `${String(err.message)}: ${need}` }; }
      } else branchProtection = { error: String(err.message ?? e) };
    }
    // Check results at the head: check runs, and the legacy commit statuses a required context can also be satisfied by (`GET /commits/{sha}/statuses`, newest first, needs Commit statuses: read). When a name has both, the stricter state counts.
    const rank = { passing: 0, pending: 1, failing: 2 } as const;
    const byName = new Map<string, NonNullable<PullInfo['checks']>[number]['state']>();
    const note = (name: string, state: keyof typeof rank) => { const cur = byName.get(name); if (!cur || rank[state] > rank[cur]) byName.set(name, state); };
    for (const r of runs) note(String(r.name), r.status !== 'completed' ? 'pending' : ['success', 'neutral', 'skipped'].includes(r.conclusion) ? 'passing' : 'failing');
    let statusesError: string | undefined;
    try {
      const seenCtx = new Set<string>();
      for (const st of await this.paged(`/commits/${p.head.sha}/statuses`)) { const ctx = String(st.context); if (seenCtx.has(ctx)) continue; seenCtx.add(ctx); note(ctx, st.state === 'success' ? 'passing' : st.state === 'pending' ? 'pending' : 'failing'); }
    } catch (e) { const x = e as Error & { status?: number }; statusesError = `${String(x.message)}: reading commit statuses needs the GitHub App permission Commit statuses: read; a required check that only a commit status satisfies shows no result`; }
    const checks = [...byName].map(([name, state]): NonNullable<PullInfo['checks']>[number] => ({ name, state }));
    let behindBase: boolean | undefined; try { const cmp = (await this.req('GET', `/compare/${encodeURIComponent(baseRef)}...${p.head.sha}`)).json; if (typeof cmp?.behind_by === 'number') behindBase = cmp.behind_by > 0; } catch { /* unknown stays unknown */ }
    return { number: n, headRef: p.head.ref, head: p.head.sha, base: p.base.sha, title: p.title, author: p.user?.login ?? 'unknown', draft: !!p.draft, state: p.state, merged: !!p.merged, approvals: [...latest].filter(([, s]) => s === 'APPROVED').map(([l]) => l), ci, files, branchRules, branchProtection, checks, ...(statusesError ? { statusesError } : {}), ...(behindBase === undefined ? {} : { behindBase }) };
  }
  async getIssue(n: number) { return this.is((await this.req('GET', `/issues/${n}`)).json); }
  async listIssues(o: { state?: 'open' | 'closed' | 'all' } = {}) { return (await this.paged('/issues', `state=${o.state ?? 'open'}`)).map(this.is); }
  async createReview(n: number, o: { commitId: string; body: string; comments: Array<{ path: string; line: number; body: string }> }) { const r = await this.req('POST', `/pulls/${n}/reviews`, { commit_id: o.commitId, body: o.body, event: 'COMMENT', comments: o.comments.map((c) => ({ path: c.path, line: c.line, side: 'RIGHT', body: c.body })) }); return { id: r.json.id as number }; }
  async listReviews(n: number) { return (await this.paged(`/pulls/${n}/reviews`)).map((x) => ({ id: x.id as number, body: String(x.body ?? ''), commitId: String(x.commit_id ?? ''), author: x.user?.login ?? 'unknown' })); }
  async createCheckRun(o: { name: string; headSha: string; conclusion: 'success' | 'neutral' | 'action_required'; title: string; summary: string; externalId: string }) { const r = await this.req('POST', '/check-runs', { name: o.name, head_sha: o.headSha, status: 'completed', conclusion: o.conclusion, external_id: o.externalId, output: { title: o.title, summary: o.summary } }); return { id: r.json.id as number }; }
  async listCheckRuns(headSha: string) { const r = await this.req('GET', `/commits/${encodeURIComponent(headSha)}/check-runs`, undefined, { query: 'per_page=100' }); return ((r.json?.check_runs ?? []) as any[]).map((x) => ({ id: x.id as number, name: String(x.name), externalId: String(x.external_id ?? ''), conclusion: String(x.conclusion ?? '') })); }
  async canAssign(login: string) { return (await this.req('GET', `/assignees/${encodeURIComponent(login)}`, undefined, { okStatuses: [404] })).status === 204; }
  async addAssignee(n: number, login: string) { await this.req('POST', `/issues/${n}/assignees`, { assignees: [login] }); }
  async removeAssignee(n: number, login: string) { await this.req('DELETE', `/issues/${n}/assignees`, { assignees: [login] }); }
  async addLabel(n: number, label: string) { await this.req('POST', `/issues/${n}/labels`, { labels: [label] }); }
  async removeLabel(n: number, label: string) { await this.req('DELETE', `/issues/${n}/labels/${encodeURIComponent(label)}`, undefined, { okStatuses: [404] }); }
  async listEvents(n: number): Promise<IssueEvent[]> { return (await this.paged(`/issues/${n}/events`)).map((e) => ({ id: e.id, event: e.event, actor: e.actor?.login ?? 'unknown', ...(typeof e.actor?.type === 'string' ? { actorType: e.actor.type } : {}), label: e.label?.name, createdAt: e.created_at })); }
  async listLabels(): Promise<Label[]> { return (await this.paged('/labels')).map((l) => ({ name: l.name, description: l.description ?? '' })); }
  async createLabel(name: string, description: string, color = 'ededed') {
    try { const r = await this.req('POST', '/labels', { name, description, color }); return { name: r.json.name, description: r.json.description ?? '' }; }
    catch (e) { const x = e as { status?: number; json?: unknown }; if (x.status === 422 && /already_exists/.test(JSON.stringify(x.json))) return 'exists' as const; throw e; }
  }
  async updateLabel(name: string, description: string) { const r = await this.req('PATCH', `/labels/${encodeURIComponent(name)}`, { description }); return { name: r.json.name, description: r.json.description ?? '' }; }
  async deleteLabel(name: string) { await this.req('DELETE', `/labels/${encodeURIComponent(name)}`, undefined, { okStatuses: [404] }); }
  async createIssue(title: string, body: string) { return (await this.req('POST', '/issues', { title, body })).json.number; }
  async listPullCommits(n: number): Promise<PullCommit[]> { return (await this.paged(`/pulls/${n}/commits`)).map((c: any) => ({ sha: c.sha, authorLogin: c.author?.login ?? c.commit?.author?.name ?? 'unknown', authorName: c.commit?.author?.name ?? 'unknown', authorEmail: c.commit?.author?.email ?? '', ...(typeof c.author?.id === 'number' ? { authorId: c.author.id } : {}), signedOff: hasSignOff(String(c.commit?.message ?? '')), subject: String(c.commit?.message ?? '').split('\n')[0] })); }
  /** GitHub's contents API: base64 text for files up to 1 MB; anything else (a directory, a larger file, a missing path, no Contents read permission) is null. */
  async getFileText(path: string, ref: string): Promise<string | null> {
    const r = await this.req('GET', `/contents/${path.split('/').map(encodeURIComponent).join('/')}`, undefined, { okStatuses: [403, 404], query: `ref=${encodeURIComponent(ref)}` });
    const j = r.json; if (r.status !== 200 || !j || Array.isArray(j) || j.encoding !== 'base64' || typeof j.content !== 'string') return null;
    const buf = Buffer.from(j.content, 'base64'); return buf.includes(0) ? null : buf.toString('utf8');
  }
  private run = (r: any): WaitingRun => ({ id: r.id as number, headSha: String(r.head_sha), event: String(r.event), name: String(r.name ?? ''), status: String(r.status), pullNumbers: ((r.pull_requests ?? []) as any[]).map((x) => Number(x.number)) });
  async listWaitingRuns(headSha: string): Promise<WaitingRun[]> {
    const out: WaitingRun[] = [];
    for (let page = 1; ; page++) { const r = await this.req('GET', '/actions/runs', undefined, { query: `status=action_required&head_sha=${encodeURIComponent(headSha)}&per_page=100&page=${page}` }); const rs = (r.json?.workflow_runs ?? []) as any[]; out.push(...rs.map(this.run)); if (rs.length < 100) break; }
    return out;
  }
  async getRun(runId: number): Promise<WaitingRun | null> { const r = await this.req('GET', `/actions/runs/${runId}`, undefined, { okStatuses: [404] }); return r.status === 404 ? null : this.run(r.json); }
  /** W-16. GitHub REST: "You can replace workflow_id with the workflow file name"; `status=success` filters the run list. GitHub's page does not state the order of the list (observed 2026-12-11: newest first), so the newest of the page returned is taken, never the first entry. */
  async getWorkflow(file: string): Promise<WorkflowHealth | null> {
    const p = `/actions/workflows/${encodeURIComponent(file)}`; const w = await this.req('GET', p, undefined, { okStatuses: [404] }); if (w.status === 404) return null;
    const rs = ((await this.req('GET', `${p}/runs`, undefined, { query: 'status=success&per_page=100' })).json?.workflow_runs ?? []) as any[];
    let best: WorkflowHealth['lastSuccess'] = null;
    for (const r of rs) { const at = String(r.run_started_at ?? r.created_at ?? ''); if (!Number.isFinite(Date.parse(at))) continue; if (!best || Date.parse(at) > Date.parse(best.at)) best = { at: new Date(Date.parse(at)).toISOString(), runId: Number(r.id), event: String(r.event ?? ''), ...(r.html_url ? { url: String(r.html_url) } : {}) }; }
    return { state: String(w.json?.state ?? 'unknown'), lastSuccess: best };
  }
  async approveRun(runId: number) { await this.req('POST', `/actions/runs/${runId}/approve`); }
  async getBranchHead(branch: string) { return String((await this.req('GET', `/branches/${encodeURIComponent(branch)}`)).json.commit.sha); }
  async mergePull(n: number, expectedHead: string) { await this.req('PUT', `/pulls/${n}/merge`, { sha: expectedHead, merge_method: 'merge' }); }
  async closeIssue(n: number) { await this.req('PATCH', `/issues/${n}`, { state: 'closed' }); }
  /** Factory publisher surface (needs pull-request write permission the issues-only App ceiling does not grant). Always a draft. */
  async createPull(o: { head: string; base: string; title: string; body: string; draft: boolean }) { const j = (await this.req('POST', '/pulls', o)).json; return { number: j.number as number, url: j.html_url as string, headSha: j.head.sha as string }; }
  async branchHead(branch: string) { return this.getBranchHead(branch); }
}
