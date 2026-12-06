import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateMerge, bindingFor, deliverable, originOf } from '../src/merge/gates.ts';
import type { MergeInput } from '../src/merge/gates.ts';
import { newLedger } from '../src/state/model.ts';
import type { ApprovalRec } from '../src/state/model.ts';
import { buildPolicy } from '../src/config/snapshot.ts';
import { wardenCfg, ORDERS, REPO } from './helpers.ts';
import type { PullInfo } from '../src/github/store.ts';

const cfg = wardenCfg(); const policy = buildPolicy(cfg, ORDERS); const NOW = Date.parse('2026-11-18T12:00:00Z');
const pull = (o: Partial<PullInfo> = {}): PullInfo => ({ merged: false, approvals: [], number: 7, head: 'headaaaa0000', base: 'basebbbb0000', title: 't', author: 'contrib1', draft: false, state: 'open', ci: 'passing', files: [{ path: 'docs/guide.md', status: 'modified' }], ...o });
function input(o: { pull?: Partial<PullInfo>; risk?: 'low' | 'medium' | 'high' | 'uncertain' | null; kind?: string; findings?: Array<'blocker' | 'major' | 'minor' | 'nit'>; state?: string; mutate?: (i: MergeInput) => void } = {}): MergeInput {
  const l = newLedger(REPO, 7, 'pr'); l.state = (o.state ?? 'merge-ready') as typeof l.state; if (o.risk !== null) l.facets.risk = o.risk ?? 'low'; l.facets.workKind = o.kind ?? 'documentation';
  const p = pull(o.pull);
  const i: MergeInput = { ledger: l, pull: p, review: { head: p.head, severities: o.findings ?? [], policyDigest: policy.digest },
    gates: { blocker: true, major: true, minor: true, nit: true }, policy, rules: { requiredApprovals: 0, approvals: [], appLogin: 'warden-app[bot]', factoryLogins: ['warden-factory'] }, automationLogins: ['dependabot[bot]'], hold: false, stopped: false, now: NOW, policyDigest: policy.digest };
  o.mutate?.(i); return i;
}
const approved = (action = 'merge', over: Partial<ApprovalRec> = {}): ApprovalRec => ({ id: 'apr_1', type: 'action', action, binding: { revision: '', policyDigest: policy.digest, evidenceDigest: '' }, bindingDigest: 'x', requestedBy: 'agent', requestedAt: '2026-11-18T10:00:00Z', expiresAt: '2026-11-19T10:00:00Z', status: 'approved', decidedBy: 'maint1', ...over });

test('a clean, low-risk, standing-order-covered PR with passing checks is eligible; the verdict is only a decision, never a merge', () => {
  const v = evaluateMerge(input()); assert.equal(v.action, 'merge'); assert.equal((v as { via: string }).via, 'standing-order');
});

test('blocker always gates; major/minor/nit gates follow configuration; an unreviewed or stale-head review waits; pending checks wait', () => {
  assert.equal(evaluateMerge(input({ findings: ['blocker'], mutate: (i) => { i.gates = { blocker: true, major: false, minor: false, nit: false }; } })).action, 'block');
  assert.equal(evaluateMerge(input({ findings: ['major'], mutate: (i) => { i.gates = { blocker: true, major: false, minor: true, nit: true }; } })).action, 'merge');
  assert.equal(evaluateMerge(input({ findings: ['major'] })).action, 'block');
  assert.equal(evaluateMerge(input({ findings: ['nit'] })).action, 'block'); assert.equal(evaluateMerge(input({ findings: ['nit'], mutate: (i) => { i.gates = { blocker: true, major: true, minor: true, nit: false }; } })).action, 'merge');
  assert.deepEqual((evaluateMerge(input({ mutate: (i) => { i.review = null; } })) as { reasons: string[] }).reasons, ['no accepted review']);
  assert.match((evaluateMerge(input({ mutate: (i) => { i.review!.head = 'oldhead00000'; } })) as { reasons: string[] }).reasons[0], /older head/);
  assert.match((evaluateMerge(input({ mutate: (i) => { i.review!.policyDigest = 'different'; } })) as { reasons: string[] }).reasons[0], /predates the current policy/);
  assert.match((evaluateMerge(input({ pull: { ci: 'pending' } })) as { reasons: string[] }).reasons[0], /required checks are pending/);
});

test('draft, closed, stop, hold and a non-merge-ready state block; they are never weakened by approvals', () => {
  for (const [name, mut] of [['draft', (i: MergeInput) => { i.pull.draft = true; }], ['closed', (i: MergeInput) => { i.pull.state = 'closed'; }], ['stop', (i: MergeInput) => { i.stopped = true; }], ['hold', (i: MergeInput) => { i.hold = true; }]] as const) {
    const v = evaluateMerge(input({ mutate: (i) => { i.ledger.approvals.a = approved('merge'); mut(i); } })); assert.equal(v.action, 'block', name);
  }
  assert.equal(evaluateMerge(input({ state: 'needs-review' })).action, 'block');
  assert.equal(evaluateMerge(input({ mutate: (i) => { i.ledger.obligations.push({ type: 'delivery', startedAt: 'a', dueAt: 'b', source: 's', hold: { startedAt: 'a', remainingMs: 5, reason: 'r' } }); } })).action, 'block');
});

test('risk is independent of severity and confidence: high, uncertain and missing risk need a maintainer; workflow/access paths always do', () => {
  for (const risk of ['high', 'uncertain', null] as const) assert.equal(evaluateMerge(input({ risk })).action, 'escalate', String(risk));
  const wf = evaluateMerge(input({ pull: { files: [{ path: '.github/workflows/ci.yml', status: 'modified' }] } })); assert.equal(wf.action, 'escalate'); assert.match((wf as { reasons: string[] }).reasons.join(), /authority\/workflow\/access paths/);
  assert.equal(evaluateMerge(input({ pull: { files: [{ path: '.github/ORDERS.yaml', status: 'modified' }] } })).action, 'escalate');
});

test('a maintainer approval can satisfy a human-gated merge, but expiry, binding changes and the mandatory classes still bind', () => {
  const human = (o: Partial<ApprovalRec> = {}, extra?: (i: MergeInput) => void) => evaluateMerge(input({ risk: 'high', mutate: (i) => { i.ledger.approvals.a = approved('merge', o); extra?.(i); } }));
  const ok = human(); assert.equal(ok.action, 'merge'); assert.equal((ok as { via: string }).via, 'maintainer-approval'); assert.equal((ok as { approvalId?: string }).approvalId, 'apr_1');
  assert.equal(human({ expiresAt: '2026-11-18T11:00:00Z' }).action, 'escalate', 'expired at use time');
  assert.equal(human({ binding: { revision: '', policyDigest: 'old', evidenceDigest: '' } }).action, 'escalate', 'policy changed since the approval');
  assert.equal(human({ status: 'denied' }).action, 'escalate'); assert.equal(human({ status: 'pending' }).action, 'escalate');
});

test('origin comes from the verified author identity, never a label or PR text; automation migrations and breaking majors cannot bypass escalation', () => {
  const rules = { requiredApprovals: 0, approvals: [], appLogin: 'warden-app[bot]', factoryLogins: ['warden-factory'] };
  assert.equal(originOf(pull({ author: 'dependabot[bot]' }), ['dependabot[bot]'], rules), 'automation');
  assert.equal(originOf(pull({ author: 'contrib1', title: 'chore(deps): bump x [dependabot]' }), ['dependabot[bot]'], rules), 'contributor', 'spoofed title/label is not an identity');
  assert.equal(originOf(pull({ author: 'warden-factory' }), [], rules), 'factory'); assert.equal(originOf(pull({ author: 'warden-app[bot]' }), [], rules), 'factory');
  for (const dep of [{ breakingMajor: true }, { migration: true }]) {
    const v = evaluateMerge(input({ pull: { author: 'dependabot[bot]' }, kind: 'dependency', mutate: (i) => { i.dependency = dep; i.ledger.approvals.a = approved('merge'); } })); assert.equal(v.action, 'escalate'); assert.match((v as { reasons: string[] }).reasons.join(), /breaking major|migration/);
  }
});

test('independent approvals: the author, the App and the factory identity do not count; a second model session is not an identity', () => {
  const need = (approvals: string[]) => evaluateMerge(input({ mutate: (i) => { i.rules.requiredApprovals = 1; i.rules.approvals = approvals.map((login) => ({ login })); } }));
  assert.equal(need([]).action, 'escalate'); assert.equal(need(['contrib1']).action, 'escalate'); assert.equal(need(['warden-app[bot]', 'warden-factory']).action, 'escalate');
  const v = need(['contrib1']); assert.match((v as { reasons: string[] }).reasons[0], /second model session is not an independent identity/);
  assert.equal(need(['maint2']).action, 'merge');
  const own = evaluateMerge(input({ pull: { author: 'warden-app[bot]' }, mutate: (i) => { i.rules.requiredApprovals = 1; i.rules.approvals = [{ login: 'warden-app[bot]' }]; } })); assert.equal(own.action, 'escalate', "an App's own PR needs another identity");
});

test('delivery binding: a request is stale if the head, policy or evidence moved or the verdict is no longer merge; unchanged delivers', () => {
  const base = input(); const v = evaluateMerge(base) as Extract<ReturnType<typeof evaluateMerge>, { action: 'merge' }>; const b = bindingFor(base, v);
  assert.deepEqual(deliverable(b, input()), { ok: true });
  assert.match((deliverable(b, input({ pull: { head: 'headcccc0000' } })) as { reason: string }).reason, /head moved/);
  assert.match((deliverable(b, input({ mutate: (i) => { i.policyDigest = 'new'; } })) as { reason: string }).reason, /policy changed/);
  assert.match((deliverable({ ...b, evidenceDigest: 'e1' }, input()) as { reason: string }).reason, /evidence changed/);
  assert.match((deliverable(b, input({ mutate: (i) => { i.stopped = true; } })) as { reason: string }).reason, /no longer eligible: stop is in force/);
});

test('ADR 0015: a boundary change floors at a maintainer decision even when review, checks and standing orders are clean; an approval clears it', () => {
  const clean = evaluateMerge(input()); assert.equal(clean.action, 'merge');
  const v = evaluateMerge(input({ pull: { files: [{ path: 'migrations/001.sql', status: 'added' }] } })); assert.equal(v.action, 'escalate'); assert.match((v as { reasons: string[] }).reasons.join(' '), /boundary change \(database-schema\): a maintainer decision is required/);
  const ok = evaluateMerge(input({ pull: { files: [{ path: 'migrations/001.sql', status: 'added' }] }, mutate: (i) => { i.ledger.approvals['apr_1'] = approved(); } })); assert.equal(ok.action, 'merge'); assert.equal((ok as { via: string }).via, 'maintainer-approval');
  const factory = evaluateMerge(input({ pull: { author: 'warden-factory', files: [{ path: '.github/workflows/release.yml', status: 'modified' }] } })); assert.equal(factory.action, 'escalate'); assert.match((factory as { reasons: string[] }).reasons.join(' '), /external-effect/);
  const dep = evaluateMerge(input({ pull: { files: [{ path: 'package.json', status: 'modified', patch: '@@\n-    "ajv": "^8.0.0",\n+    "ajv": "^9.0.0",' }] } })); assert.equal(dep.action, 'escalate');
  const gone = evaluateMerge(input({ pull: { files: [{ path: 'src/old.js', status: 'removed' }] } })); assert.equal(gone.action, 'escalate');
  assert.equal(evaluateMerge(input({ pull: { files: [{ path: 'src/shared/ui/Button.tsx', status: 'modified' }] }, mutate: (i) => { i.policy = { ...i.policy, boundaries: { 'shared-component': ['src/shared/'] } }; } })).action, 'escalate', 'the repository names its shared components');
  assert.equal(evaluateMerge(input({ pull: { files: [{ path: 'docs/old.md', status: 'removed' }] } })).action, 'escalate'); assert.equal(evaluateMerge(input({ pull: { files: [{ path: 'docs/old.md', status: 'removed' }] }, mutate: (i) => { i.policy = { ...i.policy, boundaries: {} }; } })).action, 'merge', 'an explicitly empty configured set means no boundary classes');
});

// PRD section 5 Implement [S] (decided 2026-11-26, W-38): factory PRs add no planning or design documents unless the issue asks for them; adding them is scope expansion, so it floors at a maintainer decision.
test('a factory PR that adds a planning or design document escalates unless the issue asked for it; an approval clears it; contributor and automation PRs are not held to it', () => {
  const doc = (path: string) => [{ path, status: 'added', patch: '@@ -0,0 +1 @@\n+text' }];
  assert.equal(evaluateMerge(input({ pull: { author: 'warden-factory', files: doc('docs/usage.md') } })).action, 'merge', 'an ordinary new doc is fine');
  const v = evaluateMerge(input({ pull: { author: 'warden-factory', files: doc('docs/plans/auth.md') } })); assert.equal(v.action, 'escalate'); assert.match((v as { reasons: string[] }).reasons.join(' '), /factory pull request adds planning or design documents.*docs\/plans\/auth\.md.*scope expansion/);
  assert.equal(evaluateMerge(input({ pull: { author: 'warden-factory', files: doc('docs/plans/auth.md') }, mutate: (i) => { i.planningDocsAsked = true; } })).action, 'merge', 'the issue asked for it');
  const ok = evaluateMerge(input({ pull: { author: 'warden-factory', files: doc('docs/plans/auth.md') }, mutate: (i) => { i.ledger.approvals['apr_1'] = approved(); } })); assert.equal(ok.action, 'merge'); assert.equal((ok as { via: string }).via, 'maintainer-approval');
  assert.equal(evaluateMerge(input({ pull: { author: 'contrib1', files: doc('docs/plans/auth.md') } })).action, 'merge', 'a contributor owns their own scope');
});
// ADR 0017 (decided 2026-11-26, W-34): editing or deleting a pre-existing test, and a refactor or bug fix with no pre-existing test covering it, floor at a maintainer decision.
const hunk = (...lines: string[]) => `@@ -1,3 +1,3 @@\n${lines.join('\n')}`;
const EDIT_TEST = { path: 'test/a.test.ts', status: 'modified', patch: hunk(" test('edited', () => {", '-  assert.equal(c(), 3);', '+  assert.equal(c(), 4);', ' });') };
const ADD_TEST = { path: 'test/a.test.ts', status: 'modified', patch: hunk("+test('fresh', () => {});") };
const SRC = { path: 'src/a.ts', status: 'modified', patch: hunk('-a', '+b') };
// A standing order that covers these kinds and paths, so only the ADR 0017 rules decide the verdict.
const allow = (i: MergeInput) => { i.policy = { ...i.policy, orders: { schemaVersion: 1, programs: [{ name: 'code', tasks: ['merge'], decision: 'allow', scope: { kinds: ['bug', 'refactor', 'feature', 'documentation'], paths: ['src/**', 'test/**', 'docs/**'] } }] } }; };
test('ADR 0017: a PR that edits or deletes a pre-existing test escalates, and a maintainer approval clears it; an added test alone does not', () => {
  const edit = evaluateMerge(input({ kind: 'feature', pull: { files: [SRC, EDIT_TEST] }, mutate: allow })); assert.equal(edit.action, 'escalate'); assert.match((edit as { reasons: string[] }).reasons.join(' '), /pre-existing test.*edited or deleted.*test\/a\.test\.ts: edited/);
  const gone = evaluateMerge(input({ kind: 'feature', pull: { files: [SRC, { path: 'test/old.test.ts', status: 'removed' }] }, mutate: allow })); assert.equal(gone.action, 'escalate');
  assert.equal(evaluateMerge(input({ kind: 'feature', pull: { files: [SRC, ADD_TEST] }, mutate: allow })).action, 'merge');
  const ok = evaluateMerge(input({ kind: 'feature', pull: { files: [SRC, EDIT_TEST] }, mutate: (i) => { allow(i); i.ledger.approvals['apr_1'] = approved(); } })); assert.equal(ok.action, 'merge'); assert.equal((ok as { via: string }).via, 'maintainer-approval');
  assert.equal(evaluateMerge(input({ kind: 'feature', pull: { files: [SRC, { path: 'src/legacy/x.test.ts', status: 'modified', patch: hunk('-a', '+b') }] }, mutate: (i) => { allow(i); i.testGlobs = ['test/']; } })).action, 'merge', 'configured test paths decide what a test is');
});
test('ADR 0017: a bug fix or refactor needs a pre-existing test over the changed code; unknown coverage counts as not covered; features and test-only or docs changes are exempt', () => {
  for (const kind of ['bug', 'refactor']) {
    const unknown = evaluateMerge(input({ kind, pull: { files: [SRC, ADD_TEST] }, mutate: allow })); assert.equal(unknown.action, 'escalate', kind); assert.match((unknown as { reasons: string[] }).reasons.join(' '), /no pre-existing test is shown to cover.*src\/a\.ts/);
    assert.equal(evaluateMerge(input({ kind, pull: { files: [SRC, ADD_TEST] }, mutate: (i) => { allow(i); i.coverage = { covered: [] }; } })).action, 'escalate', 'known and empty');
    assert.equal(evaluateMerge(input({ kind, pull: { files: [SRC, ADD_TEST] }, mutate: (i) => { allow(i); i.coverage = { covered: ['src/a.ts'] }; } })).action, 'merge', 'covered');
    assert.equal(evaluateMerge(input({ kind, pull: { files: [{ path: 'docs/a.md', status: 'modified' }] }, mutate: allow })).action, 'merge', 'no code changed');
  }
  assert.equal(evaluateMerge(input({ kind: 'feature', pull: { files: [SRC, ADD_TEST] }, mutate: allow })).action, 'merge', 'new behavior has no older test to point at');
  const part = evaluateMerge(input({ kind: 'bug', pull: { files: [SRC, { path: 'src/b.ts', status: 'modified', patch: hunk('-a', '+b') }] }, mutate: (i) => { allow(i); i.coverage = { covered: ['src/a.ts'] }; } })); assert.match((part as { reasons: string[] }).reasons.join(' '), /src\/b\.ts/); assert.doesNotMatch((part as { reasons: string[] }).reasons.join(' '), /src\/a\.ts/);
});

test('W-30: a change in each default boundary class cannot merge without a recorded maintainer approval, and merges with one', () => {
  const dep = '@@ -1,1 +1,2 @@\n x\n+    "left-pad": "^1.3.0",';
  const files: Record<string, { path: string; status: string; patch?: string }> = {
    'public-interface': { path: 'types/index.d.ts', status: 'modified' }, 'database-schema': { path: 'migrations/001.sql', status: 'added' }, 'auth-secrets': { path: 'src/auth/login.js', status: 'modified' },
    dependency: { path: 'package.json', status: 'modified', patch: dep }, 'verification-ci': { path: 'jest.config.js', status: 'modified' }, 'external-effect': { path: 'Dockerfile', status: 'modified' }, 'file-removal': { path: 'src/old.js', status: 'removed' },
  };
  for (const [cls, f] of Object.entries(files)) {
    const bare = evaluateMerge(input({ pull: { files: [f] } })); assert.equal(bare.action, 'escalate', cls); assert.match((bare as { reasons: string[] }).reasons.join(' '), new RegExp(`boundary change \\([^)]*${cls}`), cls);
    const ok = evaluateMerge(input({ pull: { files: [f] }, mutate: (i) => { i.ledger.approvals['apr_1'] = approved(); } })); assert.equal(ok.action, 'merge', cls); assert.equal((ok as { via: string }).via, 'maintainer-approval', cls);
  }
});
