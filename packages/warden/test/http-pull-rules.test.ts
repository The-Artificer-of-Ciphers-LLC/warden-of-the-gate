import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { HttpStore } from '../src/github/http.ts';

// W-47 (#107): HttpStore.getPull carries what the merge gate needs to read the base branch's rules, against a local server shaped like the GitHub REST responses.
const serve = async (routes: Record<string, { status?: number; json: unknown }>) => {
  const seen: string[] = []; const srv = createServer((req, res) => {
    const path = String(req.url).split('?')[0]; seen.push(path); const r = routes[path];
    res.statusCode = r ? r.status ?? 200 : 404; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(r ? r.json : { message: 'Not Found' }));
  });
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok)); const port = (srv.address() as { port: number }).port;
  const store = new HttpStore('acme/widgets', { token: async () => 't', status: () => [] }, { operation: 'write', repository: 'acme/widgets', permissions: { issues: 'write' } }, 'warden', `http://127.0.0.1:${port}`);
  return { store, seen, close: () => srv.close() };
};
const base = (extra: Record<string, { status?: number; json: unknown }> = {}) => ({
  '/repos/acme/widgets/pulls/7': { json: { head: { sha: 'h'.repeat(40), ref: 'feat' }, base: { sha: 'b'.repeat(40), ref: 'main' }, title: 't', user: { login: 'u' }, state: 'open', merged: false } },
  '/repos/acme/widgets/pulls/7/files': { json: [] }, '/repos/acme/widgets/pulls/7/reviews': { json: [] },
  [`/repos/acme/widgets/commits/${'h'.repeat(40)}/check-runs`]: { json: { check_runs: [{ name: 'build', status: 'completed', conclusion: 'success' }, { name: 'lint', status: 'in_progress' }, { name: 'docs', status: 'completed', conclusion: 'failure' }] } },
  ...extra,
});

test('getPull reads the base branch rules, the per-name check results and whether the head is behind the base', async () => {
  const rules = [{ type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'build' }] } }];
  const s = await serve(base({ '/repos/acme/widgets/rules/branches/main': { json: rules }, [`/repos/acme/widgets/compare/main...${'h'.repeat(40)}`]: { json: { behind_by: 2, ahead_by: 1 } } }));
  try {
    const p = await s.store.getPull(7);
    assert.deepEqual(p.branchRules, { rules }); assert.deepEqual(p.checks, [{ name: 'build', state: 'passing' }, { name: 'lint', state: 'pending' }, { name: 'docs', state: 'failing' }]); assert.equal(p.behindBase, true);
  } finally { s.close(); }
});
test('a rules read that fails is reported as an error, never as "no rules"; an unreadable position stays unknown, never "not behind"', async () => {
  const s = await serve(base({ '/repos/acme/widgets/rules/branches/main': { status: 403, json: { message: 'forbidden' } } }));
  try {
    const p = await s.store.getPull(7);
    assert.ok(p.branchRules && 'error' in p.branchRules && /403/.test(p.branchRules.error)); assert.equal(p.behindBase, undefined);
  } finally { s.close(); }
});
test('a branch with no rules reads as an empty rules list, and a current head is not behind', async () => {
  const s = await serve(base({ '/repos/acme/widgets/rules/branches/main': { json: [] }, [`/repos/acme/widgets/compare/main...${'h'.repeat(40)}`]: { json: { behind_by: 0 } } }));
  try { const p = await s.store.getPull(7); assert.deepEqual(p.branchRules, { rules: [] }); assert.equal(p.behindBase, false); } finally { s.close(); }
});

// #107: classic branch protection is read beside the rulesets. 404 "Branch not protected" is the only 404 that means no protection.
const PROT = '/repos/acme/widgets/branches/main/protection';
test('getPull reads classic protection: a 200 body is carried, "Branch not protected" is null, anything else is an error', async () => {
  const body = { required_status_checks: { strict: true, contexts: ['build'], checks: [{ context: 'build', app_id: null }] } };
  const a = await serve(base({ '/repos/acme/widgets/rules/branches/main': { json: [] }, [PROT]: { json: body } }));
  try { const p = await a.store.getPull(7); assert.deepEqual(p.branchProtection, { protection: body }); assert.deepEqual(p.branchRules, { rules: [] }); } finally { a.close(); }
  const b = await serve(base({ '/repos/acme/widgets/rules/branches/main': { json: [] }, [PROT]: { status: 404, json: { message: 'Branch not protected' } } }));
  try { assert.deepEqual((await b.store.getPull(7)).branchProtection, { protection: null }); } finally { b.close(); }
  const c = await serve(base({ '/repos/acme/widgets/rules/branches/main': { json: [] }, [PROT]: { status: 404, json: { message: 'Branch not found' } } }));
  try { const p = await c.store.getPull(7); assert.ok(p.branchProtection && 'error' in p.branchProtection && /404/.test(p.branchProtection.error)); } finally { c.close(); }
  const d = await serve(base({ '/repos/acme/widgets/rules/branches/main': { json: [] }, [PROT]: { status: 403, json: { message: 'Resource not accessible by integration' } } }));
  try { const p = await d.store.getPull(7); assert.ok(p.branchProtection && 'error' in p.branchProtection && /403/.test(p.branchProtection.error)); } finally { d.close(); }
});
test('a base branch name with a slash is URL-encoded for the protection read', async () => {
  const routes = base({ '/repos/acme/widgets/rules/branches/release%2F1.x': { json: [] }, '/repos/acme/widgets/branches/release%2F1.x/protection': { status: 404, json: { message: 'Branch not protected' } } });
  (routes['/repos/acme/widgets/pulls/7'] as { json: { base: { ref: string } } }).json.base.ref = 'release/1.x';
  const s = await serve(routes);
  try { const p = await s.store.getPull(7); assert.deepEqual(p.branchProtection, { protection: null }); assert.ok(s.seen.includes('/repos/acme/widgets/branches/release%2F1.x/protection')); } finally { s.close(); }
});

// #107: legacy commit statuses count toward a required check, and a missing permission is named.
const HS = 'h'.repeat(40);
test('a required context that only a legacy commit status satisfies has a result: newest status per context, and the stricter state wins over a check run of the same name', async () => {
  const s = await serve(base({ '/repos/acme/widgets/rules/branches/main': { json: [] }, [`/repos/acme/widgets/commits/${HS}/statuses`]: { json: [{ context: 'ci/legacy', state: 'success' }, { context: 'ci/legacy', state: 'failure' }, { context: 'ci/slow', state: 'pending' }, { context: 'ci/bad', state: 'error' }, { context: 'build', state: 'failure' }] } }));
  try {
    const p = await s.store.getPull(7); const by = Object.fromEntries((p.checks ?? []).map((c) => [c.name, c.state]));
    assert.equal(by['ci/legacy'], 'passing'); assert.equal(by['ci/slow'], 'pending'); assert.equal(by['ci/bad'], 'failing'); assert.equal(by['build'], 'failing', 'a failing status and a passing run of one name: the stricter wins'); assert.equal(p.statusesError, undefined);
  } finally { s.close(); }
});
test('commit statuses that cannot be read are reported with the permission they need, never as "none"', async () => {
  const s = await serve(base({ '/repos/acme/widgets/rules/branches/main': { json: [] }, [`/repos/acme/widgets/commits/${HS}/statuses`]: { status: 403, json: { message: 'Resource not accessible by integration' } } }));
  try { const p = await s.store.getPull(7); assert.match(p.statusesError ?? '', /403.*Commit statuses: read/); } finally { s.close(); }
});
test('classic protection that a credential without Administration: read cannot read: no protection reads as none, protection that exists is an error naming the permission', async () => {
  const denied = { status: 403, json: { message: 'Resource not accessible by integration' } };
  const none = await serve(base({ '/repos/acme/widgets/rules/branches/main': { json: [] }, [PROT]: denied, '/repos/acme/widgets/branches/main': { json: { protected: true, protection: { enabled: false } } } }));
  try { assert.deepEqual((await none.store.getPull(7)).branchProtection, { protection: null }); } finally { none.close(); }
  const some = await serve(base({ '/repos/acme/widgets/rules/branches/main': { json: [] }, [PROT]: denied, '/repos/acme/widgets/branches/main': { json: { protected: true, protection: { enabled: true } } } }));
  try { const p = await some.store.getPull(7); assert.ok(p.branchProtection && 'error' in p.branchProtection); assert.match((p.branchProtection as { error: string }).error, /403.*enabled on main.*Administration: read/); } finally { some.close(); }
  const unreadable = await serve(base({ '/repos/acme/widgets/rules/branches/main': { json: [] }, [PROT]: denied }));
  try { const p = await unreadable.store.getPull(7); assert.match((p.branchProtection as { error: string }).error, /Administration: read/); } finally { unreadable.close(); }
});
test('a base branch with a slash is encoded in every read: the rules, the protection and the compare', async () => {
  const routes = base({ '/repos/acme/widgets/rules/branches/release%2F1.x': { json: [] }, '/repos/acme/widgets/branches/release%2F1.x/protection': { status: 404, json: { message: 'Branch not protected' } }, [`/repos/acme/widgets/compare/release%2F1.x...${HS}`]: { json: { behind_by: 3 } } });
  (routes['/repos/acme/widgets/pulls/7'] as { json: { base: { ref: string } } }).json.base.ref = 'release/1.x';
  const s = await serve(routes);
  try { const p = await s.store.getPull(7); assert.equal(p.behindBase, true); assert.deepEqual(p.branchRules, { rules: [] }); assert.ok(s.seen.includes(`/repos/acme/widgets/compare/release%2F1.x...${HS}`)); } finally { s.close(); }
});

// W-16 (issue 77): the sweep workflow's state and newest successful run, shaped like GitHub's "Get a workflow" and "List workflow runs for a workflow" responses.
test('getWorkflow reads the workflow by file name, asks for successful runs only, and takes the newest run whatever order the page is in', async () => {
  const urls: string[] = []; const srv = createServer((req, res) => { urls.push(String(req.url)); const path = String(req.url).split('?')[0]; res.setHeader('content-type', 'application/json');
    if (path === '/repos/acme/widgets/actions/workflows/warden-sweep.yml') return res.end(JSON.stringify({ id: 1, state: 'disabled_inactivity', path: '.github/workflows/warden-sweep.yml' }));
    if (path === '/repos/acme/widgets/actions/workflows/warden-sweep.yml/runs') return res.end(JSON.stringify({ total_count: 3, workflow_runs: [
      { id: 10, event: 'schedule', created_at: '2026-12-01T00:00:00Z', run_started_at: '2026-12-01T00:00:05Z', html_url: 'https://github.test/runs/10' },
      { id: 12, event: 'workflow_dispatch', created_at: '2026-12-09T00:00:00Z', run_started_at: '2026-12-09T00:00:07Z', html_url: 'https://github.test/runs/12' },
      { id: 11, event: 'workflow_dispatch', created_at: '2026-12-05T00:00:00Z' }] }));
    res.statusCode = 404; res.end(JSON.stringify({ message: 'Not Found' })); });
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok)); const port = (srv.address() as { port: number }).port;
  const store = new HttpStore('acme/widgets', { token: async () => 't', status: () => [] }, { operation: 'write', repository: 'acme/widgets', permissions: { issues: 'write' } }, 'warden', `http://127.0.0.1:${port}`);
  try {
    assert.deepEqual(await store.getWorkflow('warden-sweep.yml'), { state: 'disabled_inactivity', lastSuccess: { at: '2026-12-09T00:00:07.000Z', runId: 12, event: 'workflow_dispatch', url: 'https://github.test/runs/12' } });
    assert.ok(urls.some((u) => u.startsWith('/repos/acme/widgets/actions/workflows/warden-sweep.yml/runs?') && /status=success/.test(u)), urls.join(' '));
    assert.equal(await store.getWorkflow('absent.yml'), null, 'a workflow the repository does not have is null, not an error');
  } finally { srv.close(); }
});
