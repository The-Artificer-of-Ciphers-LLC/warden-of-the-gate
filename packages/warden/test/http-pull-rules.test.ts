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
