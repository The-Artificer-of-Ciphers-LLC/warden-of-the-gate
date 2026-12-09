import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeWorld } from '../src/github/fake.ts';
import { readOnly, ReadOnlyViolation } from '../src/github/store.ts';
import { approveWaitingRuns, describeRunApproval, gatePathsTouched } from '../src/review/run-approval.ts';

const H1 = 'a'.repeat(40), H2 = 'b'.repeat(40);
function setup(files: Array<{ path: string; previousPath?: string }>, head = H1) {
  const w = new FakeWorld(); const n = w.addIssue({ isPr: true, author: 'contrib1' });
  w.issues.get(n)!.pull = { head, base: 'base', ci: 'none', files: files.map((f) => ({ ...f, status: 'modified' })) };
  return { w, n };
}
const run = (id: number, headSha: string, status = 'action_required') => ({ id, headSha, event: 'pull_request', name: 'checks', status, pullNumbers: [] });

test('AC1: a waiting run for the reviewed head is approved and the record carries the head SHA', async () => {
  const { w, n } = setup([{ path: 'src/a.ts' }]); w.runs.push(run(7, H1));
  const rec = await approveWaitingRuns({ store: w.view('app'), pull: n, reviewedHead: H1 });
  assert.deepEqual(w.approvedRuns, [7]);
  assert.deepEqual(rec.outcomes, [{ kind: 'approved', runId: 7, headSha: H1 }]);
  assert.equal(rec.reviewedHead, H1);
  assert.match(describeRunApproval(rec)[0], /approved for reviewed head aaaaaaaaaaaa/);
});

test('AC2: a run whose head differs from the reviewed head is left alone and reported (head moved)', async () => {
  const { w, n } = setup([{ path: 'src/a.ts' }], H2); w.runs.push(run(8, H2), run(9, H1));
  const rec = await approveWaitingRuns({ store: w.view('app'), pull: n, reviewedHead: H1 });
  assert.deepEqual(w.approvedRuns, []);
  assert.deepEqual(rec.outcomes.map((o) => o.kind).sort(), ['left-head-differs', 'left-head-differs']);
  assert.ok(describeRunApproval(rec).every((l) => /left alone/.test(l)));
});

test('AC2: a run that moved to another head between listing and approval is not approved', async () => {
  const { w, n } = setup([{ path: 'src/a.ts' }]); w.runs.push(run(10, H1));
  const s = w.view('app'); const get = s.getRun.bind(s); s.getRun = async (id) => { const r = await get(id); w.runs[0].headSha = H2; return r && { ...r, headSha: H2 }; };
  const rec = await approveWaitingRuns({ store: s, pull: n, reviewedHead: H1 });
  assert.deepEqual(w.approvedRuns, []); assert.equal(rec.outcomes[0].kind, 'left-head-differs');
});

test('AC2: a push between the read and the write (pull head moves) blocks the approval', async () => {
  const { w, n } = setup([{ path: 'src/a.ts' }]); w.runs.push(run(11, H1));
  const s = w.view('app'); const get = s.getRun.bind(s); s.getRun = async (id) => { const r = await get(id); w.issues.get(n)!.pull!.head = H2; return r; };
  const rec = await approveWaitingRuns({ store: s, pull: n, reviewedHead: H1 });
  assert.deepEqual(w.approvedRuns, []); assert.equal(rec.outcomes[0].kind, 'left-head-differs');
});

const gateSamples = ['.github/workflows/ci.yml', '.github/warden.yml', '.github/ORDERS.yaml', '.github/CODEOWNERS', 'CODEOWNERS', 'MAINTAINERS', 'MAINTAINERS.md', '.github/MAINTAINERS',
  'AGENTS.md', 'sub/dir/AGENTS.md', 'CLAUDE.md', 'pkg/CLAUDE.md', 'GEMINI.md', 'x/GEMINI.md', '.opencode/agent/a.md', '.claude/settings.json', '.cursor/rules/r.mdc', '.github/warden/skills/triage-citation-form/SKILL.md'];
test('AC3: a pull request touching any human-gate path never gets a run approved (every gate path, incl. agent instruction files)', async () => {
  for (const g of gateSamples) {
    const { w, n } = setup([{ path: 'src/a.ts' }, { path: g }]); w.runs.push(run(20, H1));
    const rec = await approveWaitingRuns({ store: w.view('app'), pull: n, reviewedHead: H1 });
    assert.deepEqual(w.approvedRuns, [], g); assert.equal(rec.outcomes[0].kind, 'left-human-gate', g); assert.deepEqual(rec.gatePaths, [g]);
  }
});

test('AC3: a rename out of a human-gate path still counts as touching it', async () => {
  const { w, n } = setup([{ path: 'docs/ci.yml', previousPath: '.github/workflows/ci.yml' }]); w.runs.push(run(21, H1));
  const rec = await approveWaitingRuns({ store: w.view('app'), pull: n, reviewedHead: H1 });
  assert.deepEqual(w.approvedRuns, []); assert.equal(rec.outcomes[0].kind, 'left-human-gate');
});

test('AC3: files that only look like gate paths are not gate paths', () => {
  assert.deepEqual(gatePathsTouched([{ path: 'docs/AGENTS.md.txt', status: 'm' }, { path: '.github/workflowsx/a.yml', status: 'm' }, { path: 'src/claude.ts', status: 'm' }]), []);
});

test('a run no longer waiting, a failing approval and a store that cannot approve are reported, never read as approved', async () => {
  const a = setup([{ path: 'src/a.ts' }]); a.w.runs.push(run(30, H1));
  const s = a.w.view('app'); const get = s.getRun.bind(s); s.getRun = async (id) => { const r = await get(id); a.w.runs[0].status = 'completed'; return r && { ...r, status: 'completed' }; };
  assert.equal((await approveWaitingRuns({ store: s, pull: a.n, reviewedHead: H1 })).outcomes[0].kind, 'left-not-waiting');
  const b = setup([{ path: 'src/a.ts' }]); b.w.runs.push(run(31, H1)); const t = b.w.view('app'); t.approveRun = async () => { throw new Error('403 Resource not accessible by integration'); };
  const rb = await approveWaitingRuns({ store: t, pull: b.n, reviewedHead: H1 }); assert.equal(rb.outcomes[0].kind, 'failed'); assert.match(describeRunApproval(rb)[0], /approval failed .*403/);
  const c = setup([{ path: 'src/a.ts' }]); const u = c.w.view('app'); (u as { approveRun?: unknown }).approveRun = undefined;
  assert.match((await approveWaitingRuns({ store: u, pull: c.n, reviewedHead: H1 })).unavailable ?? '', /cannot list or approve/);
});

test('no waiting run is stated as such; a read-only store refuses approval', async () => {
  const { w, n } = setup([{ path: 'src/a.ts' }]);
  assert.match(describeRunApproval(await approveWaitingRuns({ store: w.view('app'), pull: n, reviewedHead: H1 }))[0], /no workflow run is waiting/);
  w.runs.push(run(40, H1)); const rec = await approveWaitingRuns({ store: readOnly(w.view('app')), pull: n, reviewedHead: H1 });
  assert.equal(rec.outcomes[0].kind, 'failed'); assert.match((rec.outcomes[0] as { error: string }).error, /READ-ONLY/); assert.deepEqual(w.approvedRuns, []);
  assert.ok(ReadOnlyViolation);
});
