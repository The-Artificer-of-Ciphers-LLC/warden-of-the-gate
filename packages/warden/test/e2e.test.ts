import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { cliEnv } from './cli-env.ts';
import { loadWarden } from '../src/config/load.ts';
import { InstanceStorage } from '../src/storage/instance.ts';

const h = (s: string) => createHash('sha256').update(s).digest('hex');
const worldHash = (e: { world: string }) => h(readFileSync(e.world, 'utf8'));

test('status reports a legacy or foreign ledger explicitly without claiming GitHub is unreachable or adopting it', async (t) => {
  const e = await cliEnv(); t.after(() => rmSync(e.dir, { recursive: true, force: true }));
  await e.sim('sim', 'issue', '--title', 'Legacy P0 item');
  assert.equal((await e.sim('sim', 'comment', '--issue', '3', '--as', 'warden-writer', '--body',
    '<!-- warden-ledger:v1 -->\n```json\n{"v":1,"item":3,"state":"ready","owner":null,"ops":{},"order":[],"seq":1,"epoch":1}\n```')).code, 0);
  const result = await e.json('status');
  assert.equal(result.data.remote.reachable, true);
  const legacy = result.data.remote.items.find((i: { item: number }) => i.item === 3);
  assert.equal(legacy.state, 'invalid-ledger');
  assert.match(legacy.blocker.reason, /unsupported|malformed|another instance/);
});

test('corrupt local stop state blocks runs and status explicitly', async (t) => {
  const e = await cliEnv(); t.after(() => rmSync(e.dir, { recursive: true, force: true }));
  const st = InstanceStorage.open(e.home, 'acme/widgets', { create: false });
  for (const file of [st.stopPath, st.globalStopPath]) {
    for (const contents of ['{', 'null', '{}', '{"stopped":"false"}']) {
      writeFileSync(file, contents);
      const run = await e.run('run', '--task', 'intake', '--dry-run');
      assert.equal(run.code, 1, contents); assert.match(run.err, /STORAGE FAILURE/);
      const status = await e.run('status');
      assert.equal(status.code, 1, contents); assert.match(status.err, /STORAGE FAILURE/);
    }
    rmSync(file); mkdirSync(file);
    const unreadable = await e.run('run', '--task', 'intake', '--dry-run');
    assert.equal(unreadable.code, 1); assert.match(unreadable.err, /STORAGE FAILURE/);
    rmSync(file, { recursive: true }); writeFileSync(file, '{"stopped":false}');
  }
});

test('global stop persists local fallback and global resume preserves an independent instance stop', async (t) => {
  const e = await cliEnv(); t.after(() => rmSync(e.dir, { recursive: true, force: true }));
  await e.sim('sim', 'issue', '--title', 'Global control');
  const cfg = loadWarden(e.repo).value!;
  e.write('.github/warden.yml', stringify({ ...cfg, inbox: { ...cfg.inbox, globalControl: { repository: cfg.repository, issue: 3 } } }));
  e.envVars.WARDEN_SIM_DOWN = '1';
  const stopped = await e.json('stop', '--global');
  assert.equal(stopped.code, 2); assert.equal(stopped.data.remote, 'unconfirmed');
  e.envVars.WARDEN_SIM_DOWN = '0';
  assert.equal((await e.run('run', '--task', 'intake', '--dry-run')).code, 4, 'local fallback survives failed propagation');
  const instanceResume = await e.json('resume', '--confirm');
  assert.equal(instanceResume.code, 1); assert.equal(instanceResume.data.local, 'stopped', 'instance resume cannot clear the global fallback');
  assert.equal((await e.run('resume', '--global', '--confirm')).code, 0);
  assert.equal((await e.run('run', '--task', 'intake', '--dry-run')).code, 0);
  await e.run('stop');
  await e.run('stop', '--global');
  const resumed = await e.json('resume', '--global', '--confirm');
  assert.equal(resumed.code, 1); assert.equal(resumed.data.local, 'stopped');
  assert.equal((await e.run('run', '--task', 'intake', '--dry-run')).code, 4, 'global resume cannot clear an instance stop');
  assert.equal((await e.run('resume', '--confirm')).code, 0);
  assert.equal((await e.run('run', '--task', 'intake', '--dry-run')).code, 0);
});

test('setup: reports prerequisites, creates only explicitly approved missing starters, never overwrites, adopts nothing', async () => {
  const e = await cliEnv({ configure: false });
  let r: any = await e.json('setup'); assert.equal(r.code, 1); assert.ok(r.data.checks.some((c: any) => c.name === '.github/warden.yml' && c.status === 'missing'));
  assert.ok(!existsSync(join(e.repo, '.github/warden.yml')), 'no flag => no file');
  r = await e.json('setup', '--create-config', '--repo', 'acme/widgets', '--maintainers', 'maint1', '--create-orders');
  assert.ok(r.data.checks.some((c: any) => c.name === '.github/warden.yml' && c.status === 'created'));
  e.write('.github/warden.yml', e.read('.github/warden.yml') + '\n# owner edit\n');
  const before = e.read('.github/warden.yml');
  r = await e.json('setup', '--create-config', '--repo', 'other/repo', '--maintainers', 'x', '--create-orders'); assert.equal(e.read('.github/warden.yml'), before, 'existing file untouched');
  assert.ok(r.data.checks.some((c: any) => c.status === 'exists-untouched'));
  assert.equal(r.data.adoptedBacklog, false); assert.equal(r.data.liveAiActivated, false);
  // labels: missing until explicitly approved
  assert.ok(r.data.checks.some((c: any) => c.name === 'labels' && c.status === 'missing'));
  const w0 = e.worldJson().labels.length; r = await e.json('setup', '--create-labels'); assert.ok(e.worldJson().labels.length > w0); r = await e.json('setup', '--create-labels'); assert.ok(r.data.checks.find((c: any) => c.name === 'labels').status === 'ok');
  assert.equal(e.worldJson().issues.length, 2, 'setup creates no issues and adopts nothing');
  // W-17: the starter explanation is written only on its own flag, from the configured clocks, and never overwritten
  assert.equal(r.data.checks.find((c: any) => c.name === '.github/WARDEN.md').status, 'missing'); assert.ok(!existsSync(join(e.repo, '.github/WARDEN.md')));
  r = await e.json('setup', '--create-explanation'); assert.equal(r.data.checks.find((c: any) => c.name === '.github/WARDEN.md').status, 'created');
  const ex = e.read('.github/WARDEN.md'); assert.equal(/\{\{/.test(ex), false, 'every placeholder is filled');
  assert.match(ex, /maintainers of acme\/widgets/); assert.match(ex, /To reach a human maintainer: mention a maintainer in a comment here \(maint1\)\./); assert.match(ex, /A reminder at 48 hours and at 72 hours\. The pull request is closed after 5 days/); assert.match(ex, /closed after 14 days/); assert.match(ex, /closed after 28 days/); assert.match(ex, /`keep-open` label/);
  e.write('.github/WARDEN.md', ex + '\nowner edit\n'); r = await e.json('setup', '--create-explanation'); assert.equal(r.data.checks.find((c: any) => c.name === '.github/WARDEN.md').status, 'exists-untouched'); assert.match(e.read('.github/WARDEN.md'), /owner edit/);
  e.write('.github/warden.yml', e.read('.github/warden.yml') + '\nvoice:\n  explanation: https://github.com/acme/widgets/issues/1\n'); r = await e.json('setup');
  assert.equal(r.data.checks.find((c: any) => c.name === 'explanation').status, 'ok');
});

test('config validate: malformed, unsupported version, unknown keys, unsafe defaults, conflicts, self-authorizing policy', async () => {
  const e = await cliEnv();
  assert.equal((await e.run('config', 'validate')).code, 0);
  e.write('.github/warden.yml', 'schemaVersion: 1\nrepository: [unclosed');
  let r: any = await e.run('config', 'validate'); assert.equal(r.code, 1); assert.match(r.out, /YAML parse error/);
  e.write('.github/warden.yml', 'schemaVersion: 2\nrepository: acme/widgets\nmaintainers: [m]\n'); r = await e.run('config', 'validate'); assert.match(r.out, /unsupported schemaVersion 2/);
  e.write('.github/warden.yml', 'schemaVersion: 1\nrepository: acme/widgets\nmaintainers: [m]\nbogus: 1\ngates: {blocker: false}\nruntime: {remoteFallback: true, isolation: none}\napprovals: {actionExpiryHours: 500}\n');
  r = await e.run('config', 'validate'); assert.equal(r.code, 1); assert.match(r.out, /bogus/); assert.match(r.out, /blocker/);
  e.write('.github/warden.yml', 'schemaVersion: 1\nrepository: acme/widgets\nmaintainers: [m]\nruntime: {isolation: none}\napprovals: {actionExpiryHours: 100}\ninbox: {inboxIssue: 5, controlIssue: 5}\n');
  r = await e.json('config', 'validate'); const codes = r.data.findings.map((f: any) => f.code); assert.ok(codes.includes('runtime.isolation')); assert.ok(!codes.includes('approvals.expiry'), 'no expiry ceiling or default to warn about'); assert.ok(codes.includes('inbox.control-collision'));
  e.write('.github/warden.yml', 'schemaVersion: 1\nrepository: acme/widgets\nmaintainers: [m]\n');
  e.write('.github/ORDERS.yaml', 'schemaVersion: 1\nprograms:\n  - {name: a, tasks: [merge], decision: allow, scope: {paths: [".github/**"]}}\n  - {name: a, tasks: [review], decision: allow}\n');
  r = await e.json('config', 'validate'); assert.equal(r.code, 1); const c2 = r.data.findings.map((f: any) => f.code); assert.ok(c2.includes('orders.self-authority')); assert.ok(c2.includes('orders.duplicate'));
  e.write('.github/ORDERS.yaml', 'schemaVersion: 1\nprograms:\n  - {name: needs-gate, tasks: [merge], decision: require-approval}\n'); r = await e.run('config', 'validate'); assert.match(r.out, /schema/i);
  const eff = await e.json('config', 'validate', '--show-effective'); assert.equal(eff.data.effective.approvals.actionExpiryHours, undefined, 'no approval expiry by default');
});

test('run --task intake --dry-run: proposed transitions, zero mutation; other tasks unsupported; unknown task usage error', async () => {
  const e = await cliEnv();
  await e.sim('sim', 'issue', '--title', 'Crash on save', '--body', 'Steps to reproduce...'); await e.sim('sim', 'issue', '--title', 'x', '--body', '');
  await e.sim('sim', 'issue', '--title', 'Fix typo', '--pr', '--as', 'dev1'); await e.sim('sim', 'issue', '--title', 'WIP thing', '--pr', '--draft');
  const before = worldHash(e);
  const r = await e.json('run', '--task', 'intake', '--dry-run'); assert.equal(r.code, 0);
  assert.equal(r.data.mutations, 0); assert.equal(worldHash(e), before, 'world byte-identical after dry-run');
  const by = Object.fromEntries(r.data.proposals.map((p: any) => [p.item, p.to])); assert.deepEqual(by, { 3: 'needs-triage', 4: 'needs-info', 5: 'needs-review', 6: 'needs-review' });
  assert.ok(r.data.proposals.find((p: any) => p.item === 6).effects[0].includes('close with explanation'));
  assert.equal(r.data.protection.readOnlyStoreEnforced, true);
  { const x = await e.json('run', '--task', 'retro', '--dry-run'); assert.equal(x.code, 0); assert.equal(x.data.outcome, 'proposed'); assert.equal(x.data.mutations, 0); assert.equal(x.data.digest.entries, 0, 'the digest of read-after changes is read with Retro (W-59): none merged here'); const y = await e.json('run', '--task', 'retro'); assert.equal(y.data.digest.entries, 0); assert.equal(y.code, 0, 'no evidence means no model call and no change'); assert.equal(y.data.outcome, 'no-data'); }
  { const x = await e.json('run', '--task', 'sweep', '--dry-run'); assert.equal(x.code, 0, 'sweep dry-run is implemented (P2, offline)'); assert.equal(x.data.outcome, 'proposed'); assert.equal(x.data.mutations, 0); }
  assert.equal((await e.json('run', '--task', 'sweep')).code, 0, 'live sweep only SUBMITS intents (none here: no item has a ledger)');
  assert.equal((await e.json('run', '--task', 'intake')).code, 2, 'live intake never scans the backlog: --item is required');
  assert.equal((await e.run('run', '--task', 'nope', '--dry-run')).code, 2); assert.equal((await e.run('run', '--dry-run')).code, 2);
  assert.equal(worldHash(e), before);
});

test('stop: local first, confirmed remotely, writers halt before effects and acknowledge; unreachable remote is UNCONFIRMED not success; unknown control fails closed', async () => {
  const e = await cliEnv(); const n = 3; await e.sim('sim', 'issue', '--title', 'Item to claim', '--body', 'body body');
  let r = await e.json('stop', '--reason', 'drill', '--as', 'maint1'); assert.equal(r.code, 0); assert.equal(r.data.remote, 'confirmed'); assert.equal(r.data.operatorAttributed, true);
  assert.match((await e.run('run', '--task', 'intake', '--dry-run')).out, /blocked/); assert.equal((await e.run('run', '--task', 'intake', '--dry-run')).code, 4);
  // an intent is waiting; the writer must halt without any effect
  await e.run('approvals', 'request', '--item', String(n), '--action', 'merge', '--revision', 'abc123', '--evidence-digest', 'e1');
  const w0 = worldHash(e); let w = await e.json('writer', 'drain'); assert.equal(w.code, 5); assert.equal(w.data.halted, 'stop'); assert.equal(w.data.processed.length, 0); assert.equal(w.data.pendingAfter.length, 1);
  const st = await e.json('status'); assert.equal(st.data.remote.controls.stopped, true); assert.ok(st.data.remote.stopAcknowledgements.some((a: any) => a.env === 'actions'));
  assert.ok(worldHash(e) !== w0); // only the ack comment was added
  const issue3 = (await e.sim('sim', 'show', '--issue', '3')).out; assert.ok(!/warden-ledger/.test(issue3), 'no ledger or effect written while stopped');
  // non-operator removing the label cannot resume
  await e.sim('sim', 'label', '--issue', '2', '--label', 'warden:stop', '--remove', 'true', '--as', 'mallory');
  w = await e.json('writer', 'drain'); assert.equal(w.data.halted, 'stop'); assert.match(w.data.haltReason, /non-operator mallory/);
  // unreachable remote
  let o = await cliEnv(); o.envVars.WARDEN_SIM_DOWN = '1';
  r = await o.json('stop'); assert.equal(r.code, 2); assert.equal(r.data.remote, 'unconfirmed'); assert.equal(r.data.globalSuccessClaimed, false); assert.match((await o.run('stop')).out, /NOT confirmed/);
  w = await o.json('writer', 'drain'); assert.equal(w.data.halted, 'stop', 'unreadable control => stopped'); assert.ok(w.data.haltReason);
  assert.equal((await o.run('run', '--task', 'intake', '--dry-run')).code, 4, 'local stop persists even with GitHub down');
});

test('resume: explicit only, starts no AI, resets no counters, restores no revoked authority', async () => {
  const e = await cliEnv(); await e.sim('sim', 'issue', '--title', 'Item', '--body', 'b');
  await e.json('stop', '--as', 'maint1');
  assert.equal((await e.run('resume')).code, 1, 'no --confirm'); assert.match((await e.run('resume')).out, /--confirm/);
  assert.match((await e.run('run', '--task', 'intake', '--dry-run')).out, /blocked/);
  // persisted credential revocation + a persisted attempt counter must survive resume
  const { InstanceStorage } = await import('../src/storage/instance.ts');
  const st = InstanceStorage.open(e.home, 'acme/widgets', { create: false });
  st.writeJson(join(st.credentialsDir, 'credentials-state.json'), { 'write@acme/widgets': { failures: 0, state: 'revoked', revokedAt: 1 } });
  const r = await e.json('resume', '--confirm', '--as', 'maint1'); assert.equal(r.code, 0); assert.equal(r.data.resumed, true);
  assert.match(r.data.notes.join(' '), /starts no AI/);
  assert.equal(readFileSync(join(st.credentialsDir, 'credentials-state.json'), 'utf8').includes('revoked'), true, 'revoked authority not restored');
  assert.equal((await e.json('run', '--task', 'intake', '--dry-run')).code, 0);
  assert.equal(existsSync(st.path('active-run.json')), false, 'resume starts no run');
  // non-operator cannot resume a remote stop
  await e.json('stop', '--as', 'maint1');
  const bad = await e.json('resume', '--confirm', '--as', 'mallory'); assert.equal(bad.code, 1); assert.equal(bad.data.resumed, false); // mallory is not an operator: label removal is ignored, resume refused
  assert.equal((await e.run('run', '--task', 'intake', '--dry-run')).code, 4, 'stop still in force after non-operator removal');
});

test('status: no model, no secrets, shows state/ownership/approvals/credentials/stop acks/pending/evidence', async () => {
  const e = await cliEnv(); const n = 3; await e.sim('sim', 'issue', '--title', 'Item', '--body', 'b');
  const { InstanceStorage } = await import('../src/storage/instance.ts'); const st = InstanceStorage.open(e.home, 'acme/widgets', { create: false });
  const secret = 'ghp_' + 'A'.repeat(36); st.appendLine(join(st.path('journal'), 'journal.jsonl'), { opid: 'op_x', state: 'pending', at: new Date().toISOString(), note: secret });
  await e.run('approvals', 'request', '--item', String(n), '--action', 'merge', '--revision', 'rev1', '--evidence-digest', 'e1', '--drain');
  const r = await e.json('status'); assert.equal(r.code, 0);
  const item = r.data.remote.items.find((i: any) => i.item === n); assert.equal(item.approvals.length, 1); assert.equal(item.approvals[0].status, 'pending'); assert.equal(item.approvals[0].expiresAt, null, 'no expiry unless one is configured');
  assert.equal(r.data.remote.inbox.pending, 0); assert.ok('automation' in r.data.credentials); assert.ok(Array.isArray(r.data.credentials.controller));
  assert.equal(JSON.stringify(r.data).includes(secret), false, 'no secrets in status output'); assert.ok(r.data.journal.unacked.length >= 1);
  const txt = await e.run('status'); assert.match(txt.out, /local stop: running/); assert.match(txt.out, /last sweep/);
  // W-16 (PRD section 5 [R]): status shows the last real sweep, and a missed schedule beyond the configured interval raises the alert (a status line and `--check sweep` exit 1)
  assert.match(txt.out, /last sweep: none recorded; workflow warden-sweep.yml is not installed in the repository\nsweep schedule: not checked for a missed run/); assert.equal((await e.run('status', '--check', 'sweep')).code, 2, 'no interval set: it cannot be checked');
  assert.equal((await e.run('status', '--check', 'inbox')).code, 2);
  const T0 = e.clock.now; const swept = await e.json('run', '--task', 'sweep'); assert.equal(swept.code, 0);
  { const s1 = await e.json('status'); assert.equal(s1.data.lastSweep.at, new Date(T0).toISOString()); assert.equal(s1.data.lastSweep.source, 'this-host'); assert.equal(s1.data.sweepHealth.state, 'unset'); }
  const yml = e.read('.github/warden.yml'); e.write('.github/warden.yml', yml + '\nsweep:\n  missedAfterHours: 12\n');
  { const ok = await e.run('status', '--check', 'sweep'); assert.equal(ok.code, 0, ok.out); assert.match(ok.out, /sweep schedule: on time/); }
  e.clock.now = T0 + 13 * 3600_000;
  { const late = await e.run('status', '--check', 'sweep'); assert.equal(late.code, 1); assert.match(late.out, /SWEEP MISSED: the last successful sweep was 13 hour\(s\) ago, more than sweep.missedAfterHours \(12\); clocks are not being enforced/); assert.equal((await e.run('status')).code, 0, 'without --check, status still exits 0'); }
  await e.sim('sim', 'workflow', '--success-at', new Date(T0 + 12.5 * 3600_000).toISOString());   // a sweep ran in GitHub Actions: this host has no record of it
  { const s2 = await e.json('status', '--check', 'sweep'); assert.equal(s2.code, 0); assert.equal(s2.data.lastSweep.source, 'actions'); assert.equal(s2.data.sweepHealth.workflow.state, 'active'); }
  await e.sim('sim', 'workflow', '--state', 'disabled_inactivity');
  { const off = await e.run('status', '--check', 'sweep'); assert.equal(off.code, 1); assert.match(off.out, /SWEEP MISSED: GitHub disabled the workflow warden-sweep.yml for inactivity/); }
  await e.sim('sim', 'workflow', '--state', 'active'); e.write('.github/warden.yml', yml); e.clock.now = T0;
  // GitHub unreachable: status still works locally and says remote is unknown
  e.envVars.WARDEN_SIM_DOWN = '1'; const d = await e.run('status'); assert.equal(d.code, 0); assert.match(d.out, /UNREACHABLE|unknown/i);
});


test('live intake via the CLI submits only the named item, the writer applies it, and adopt inventories/adopts only the selected existing items', async () => {
  const e = await cliEnv();
  await e.sim('sim', 'issue', '--title', 'Old backlog issue', '--body', 'existing body');     // #3 existing, never touched by intake
  await e.sim('sim', 'issue', '--title', 'Brand new report', '--body', 'fresh body');          // #4 new
  await e.sim('sim', 'issue', '--title', 'Another old issue', '--body', 'old body');          // #5 existing
  const live = await e.json('run', '--task', 'intake', '--item', '4'); assert.equal(live.code, 0); assert.deepEqual(live.data.submitted, [4]);
  assert.equal((await e.json('writer', 'drain')).code, 0);
  const inv = await e.json('adopt', '--dry-run'); assert.equal(inv.code, 0);
  assert.deepEqual(inv.data.items.map((i: any) => i.item), [3, 5], 'item 4 already has Warden state; 3 and 5 are inventoried, not adopted');
  assert.equal((await e.json('status')).code, 0);
  e.write('sel.json', JSON.stringify({ v: 1, repository: 'acme/widgets', inventoryDigest: 'stale', items: [{ item: 3 }] }));
  assert.equal((await e.json('adopt', '--selection', 'repo/sel.json', '--confirm')).code, 1, 'stale inventory digest is refused');
  e.write('sel.json', JSON.stringify({ v: 1, repository: 'acme/widgets', inventoryDigest: inv.data.digest, items: [{ item: 3 }] }));
  assert.equal((await e.json('adopt', '--selection', 'repo/sel.json')).code, 2, 'needs --confirm');
  const done = await e.json('adopt', '--selection', 'repo/sel.json', '--confirm'); assert.equal(done.code, 0); assert.equal(done.data.receipt.submitted.length, 1);
  await e.json('writer', 'drain');
  const after = await e.json('adopt', '--dry-run'); assert.deepEqual(after.data.items.map((i: any) => i.item), [5], 'only the selected item was adopted');
});


test('run --task review: needs one --item, dry-run plans with no model call, and live refuses honestly until the OpenCode adapter exists (never a fabricated review)', async () => {
  const e = await cliEnv(); await e.sim('sim', 'issue', '--title', 'Fix token refresh race', '--pr', '--as', 'outside');
  { const dry = await e.json('run', '--task', 'review', '--dry-run'); assert.equal(dry.code, 0); assert.equal(dry.data.mutations, 0); assert.ok(dry.data.skipped.some((s: any) => /no Warden state/.test(s.why)), 'a PR without Warden state is skipped, not reviewed'); }
  const w = e.worldJson(); const pr = w.issues.find((i: any) => i.isPr); pr.pull = { head: 'a1b2c3d4e5f6', base: 'base000', ci: 'passing', files: [{ path: 'src/a.ts', status: 'modified', patch: '@@' }] };
  writeFileSync(e.world, JSON.stringify(w));
  const before = worldHash(e);
  const plan = await e.json('run', '--task', 'review', '--item', String(pr.number), '--dry-run'); assert.equal(plan.code, 0); assert.equal(plan.data.plan.action, 'full'); assert.equal(plan.data.mutations, 0); assert.equal(worldHash(e), before);
  const live = await e.json('run', '--task', 'review', '--item', String(pr.number)); assert.equal(live.code, 4); assert.equal(live.data.outcome, 'blocked'); assert.match(live.data.notice, /unavailable|unknown|isolation/i);
  assert.equal(live.data.marker, null); assert.equal(worldHash(e), before, 'nothing posted or written');
});


test('run --task triage: one issue per invocation, dry-run plans without a model call, and live refuses honestly until a harness is selected', async () => {
  const e = await cliEnv(); await e.sim('sim', 'issue', '--title', 'Saving crashes the app', '--body', 'Steps: open, save, crash.');
  { const scan = await e.json('run', '--task', 'triage', '--dry-run'); assert.equal(scan.code, 0); assert.equal(scan.data.mutations, 0); assert.deepEqual(scan.data.run, []); assert.match(scan.data.skipped[0].why, /no Warden state/); }
  assert.equal((await e.json('run', '--task', 'triage', '--item', 'x')).code, 2);
  const before = worldHash(e);
  const plan = await e.json('run', '--task', 'triage', '--item', '3', '--dry-run'); assert.equal(plan.code, 0); assert.equal(plan.data.plan.action, 'run'); assert.equal(plan.data.mutations, 0);
  const live = await e.json('run', '--task', 'triage', '--item', '3'); assert.equal(live.code, 4); assert.equal(live.data.outcome, 'blocked'); assert.equal(live.data.marker, null);
  // W-15 (PRD section 9 [R]): a model task says how the host was kept awake; a dry-run holds nothing; WARDEN_KEEP_AWAKE=off turns it off
  assert.equal(live.data.keepAwake.state, process.platform === 'darwin' ? 'on' : 'unsupported'); if (process.platform === 'darwin') assert.equal(live.data.keepAwake.via, `/usr/bin/caffeinate -i -w ${process.pid}`); assert.equal(plan.data.keepAwake, undefined);
  e.envVars.WARDEN_KEEP_AWAKE = 'off'; assert.deepEqual((await e.json('run', '--task', 'triage', '--item', '3')).data.keepAwake, { state: 'unsupported', reason: 'turned off by WARDEN_KEEP_AWAKE=off' }); delete e.envVars.WARDEN_KEEP_AWAKE;
  assert.equal(worldHash(e), before, 'nothing posted, labelled or closed');
});


test('run --task implement: needs --item and a configured factory identity; with both, a dry-run reports eligibility without claiming anything; live refuses honestly without a harness', async () => {
  const e = await cliEnv(); await e.sim('sim', 'issue', '--title', 'Saving crashes the app', '--body', 'Steps: open, save, crash.');
  assert.equal((await e.json('run', '--task', 'implement', '--dry-run')).code, 2);
  assert.equal((await e.json('run', '--task', 'implement', '--item', '3', '--dry-run')).data.plan?.reason ?? (await e.json('run', '--task', 'implement', '--item', '3', '--dry-run')).data.reason, 'no-factory-identity');
  e.write('.github/warden.yml', 'schemaVersion: 1\nrepository: acme/widgets\nmaintainers: [maint1, maint2]\nmerge:\n  factoryLogins: [warden-factory]\nverify:\n  checks:\n    - {id: unit, kind: test, command: node, args: [--test]}\n');
  const before = worldHash(e);
  const plan = await e.json('run', '--task', 'implement', '--item', '3', '--dry-run'); assert.equal(plan.code, 4); assert.equal(plan.data.plan.eligible, false); assert.equal(plan.data.plan.reason, 'no-ledger'); assert.equal(plan.data.mutations, 0);
  const live = await e.json('run', '--task', 'implement', '--item', '3', '--base-sha', 'deadbeef'); assert.equal(live.code, 4); assert.equal(worldHash(e), before, 'nothing claimed, posted or opened');
});


test('run --task rework: needs --item and a factory identity; the dry-run describes the preconditions; live refuses honestly', async () => {
  const e = await cliEnv(); await e.sim('sim', 'issue', '--title', 'a pr', '--pr');
  assert.equal((await e.json('run', '--task', 'rework', '--dry-run')).code, 2);
  assert.equal((await e.json('run', '--task', 'rework', '--item', '3', '--dry-run')).code, 4);
  e.write('.github/warden.yml', 'schemaVersion: 1\nrepository: acme/widgets\nmaintainers: [maint1, maint2]\nmerge:\n  factoryLogins: [warden-factory]\n');
  const dry = await e.json('run', '--task', 'rework', '--item', '3', '--dry-run'); assert.equal(dry.code, 0); assert.equal(dry.data.mutations, 0);
  assert.equal((await e.json('run', '--task', 'rework', '--item', '3')).code, 4);
});

/** GitHub event doorbells end to end through the CLI against the simulated GitHub: each event becomes deterministic intents; the writer decides. */
test('event doorbells: issue opened -> intake; draft PR opened -> closed by policy; /warden claim comment -> verified claim; blocking review -> fix window; every one through the writer', async () => {
  const e = await cliEnv(); const ev = (name: string, body: unknown) => { e.write(`ev-${name}.json`, JSON.stringify(body)); return join(e.repo, `ev-${name}.json`); };
  const ledger = (n: number) => { const c = (e.worldJson().comments as Array<{ issue: number; c: { body: string } }>).find((x) => x.issue === n && x.c.body.startsWith('<!-- warden-ledger:v1 -->')); const m = c?.c.body.match(/```json\n([\s\S]*?)\n```/); return m ? JSON.parse(m[1]) : null; };
  await e.sim('sim', 'issue', '--title', 'Saving crashes the app', '--body', 'Steps: open, save, crash.', '--as', 'reporter');   // #3
  await e.sim('sim', 'issue', '--title', 'WIP change', '--pr', '--draft', '--as', 'dev1');                                                   // #4
  await e.sim('sim', 'issue', '--title', 'Real change', '--pr', '--as', 'dev2');                                                             // #5
  const open = await e.json('event', 'handle', '--event-name', 'issues', '--event-path', ev('i', { action: 'opened', issue: { number: 3 }, repository: { full_name: 'acme/widgets' } }), '--drain');
  assert.equal(open.code, 0, open.out); assert.equal(ledger(3)?.state, 'needs-triage'); assert.ok(e.worldJson().issues.find((i: any) => i.number === 3).labels.includes('warden:needs-triage'));
  await e.json('event', 'handle', '--event-name', 'pull_request', '--event-path', ev('p4', { action: 'opened', pull_request: { number: 4 }, repository: { full_name: 'acme/widgets' } }), '--drain');
  assert.equal(e.worldJson().issues.find((i: any) => i.number === 4).state, 'closed', 'a draft PR is closed by policy with an explanation');
  await e.json('event', 'handle', '--event-name', 'pull_request', '--event-path', ev('p5', { action: 'opened', pull_request: { number: 5 }, repository: { full_name: 'acme/widgets' } }), '--drain'); assert.equal(ledger(5)?.state, 'needs-review');
  // claim: an unedited comment by alice on a READY issue
  await e.sim('sim', 'issue', '--title', 'Ready issue title', '--body', 'b');   // #6
  const w = e.worldJson(); const led = { v: 1, repository: 'acme/widgets', item: 6, kind: 'issue', epoch: 0, seq: 0, state: 'ready', facets: {}, owner: null, attempts: { launchRetries: 0, reworkCycles: 0, contributorFixRounds: 0, review: 0 }, evidence: {}, obligations: [], approvals: {}, linked: [], ops: {}, order: [], dropped: 0 };
  w.comments.push({ issue: 6, c: { id: w.nextId++, body: `<!-- warden-ledger:v1 -->\n**Warden item ledger**\n\`\`\`json\n${JSON.stringify(led)}\n\`\`\``, author: 'warden-writer', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } }); writeFileSync(e.world, JSON.stringify(w));
  await e.sim('sim', 'comment', '--issue', '6', '--as', 'alice', '--body', '/warden claim', '--repo', 'acme/widgets', '--event-out', join(e.repo, 'ev-claim.json'));
  const claim = await e.json('event', 'handle', '--event-path', join(e.repo, 'ev-claim.json'), '--drain'); assert.equal(claim.code, 0, claim.out);
  assert.equal(ledger(6)?.owner?.id, 'alice'); assert.ok(ledger(6)?.obligations.some((o: any) => o.type === 'delivery')); assert.deepEqual(e.worldJson().issues.find((i: any) => i.number === 6).assignees, ['alice']);
  // blocking review by someone other than the author starts the fix window; a review by the author does not
  const own = await e.json('event', 'handle', '--event-name', 'pull_request_review', '--event-path', ev('r0', { action: 'submitted', pull_request: { number: 5, user: { login: 'dev2' } }, review: { id: 1, state: 'changes_requested', user: { login: 'dev2' } }, repository: { full_name: 'acme/widgets' } }), '--drain'); assert.match(own.out, /ignored/);
  await e.json('event', 'handle', '--event-name', 'pull_request_review', '--event-path', ev('r1', { action: 'submitted', pull_request: { number: 5, user: { login: 'dev2' } }, review: { id: 2, state: 'changes_requested', user: { login: 'maint1' }, submitted_at: new Date().toISOString() }, repository: { full_name: 'acme/widgets' } }), '--drain');
  assert.equal(ledger(5)?.state, 'needs-author'); assert.ok(ledger(5)?.obligations.some((o: any) => o.type === 'fix-window'));
  const other = await e.json('event', 'handle', '--event-name', 'workflow_run', '--event-path', ev('x', { action: 'completed' })); assert.equal(other.code, 0); assert.match(other.out, /no handler/);
});

test('run --publisher github: refused honestly when the backend cannot create pull requests or no push remote is given; the local outbox stays the default', async () => {
  const e = await cliEnv(); await e.sim('sim', 'issue', '--title', 'Needs work', '--body', 'x');
  const x = await e.json('run', '--task', 'implement', '--item', '3', '--publisher', 'github'); assert.equal(x.code, 4); assert.equal(x.data.reason, 'publisher-unavailable');
});

test('replay: --set is required, an invalid set is rejected, a valid set validates without a model, and nothing is activated', async () => {
  const e = await cliEnv(); assert.equal((await e.json('replay')).code, 2);
  const ok = await e.json('replay', '--set', new URL('../fixtures/replay/synthetic.json', import.meta.url).pathname, '--validate-only'); assert.equal(ok.code, 0); assert.equal(ok.data.synthetic, true);
  const live = await e.json('replay', '--set', new URL('../fixtures/replay/synthetic.json', import.meta.url).pathname); assert.equal(live.code, 0); assert.equal(live.data.qualification.qualified, false); assert.match(live.data.activation, /explicit owner step/);
});

test('discord sync: needs a channel id; a live sync without a bot token is blocked (the owner supplies it); dry-run needs none and writes nothing', async () => {
  const e = await cliEnv(); assert.equal((await e.json('discord', 'sync')).code, 2); assert.equal((await e.json('discord', 'sync', '--channel', 'abc')).code, 2);
  const before = worldHash(e); const dry = await e.json('discord', 'sync', '--channel', '123456', '--dry-run'); assert.equal(dry.code, 0); assert.equal(dry.data.dryRun, true); assert.equal(worldHash(e), before);
  const live = await e.json('discord', 'sync', '--channel', '123456'); assert.equal(live.code, 4); assert.equal(live.data.reason, 'no-discord-token');
});

// W-14 (issue 75; PRD section 4 [R]): under a secondary rate limit the remaining operations stay pending and `warden status` shows them.
test('writer drain under a simulated secondary rate limit: halts, leaves the intents pending, status shows them and the halt, the next drain on this host sends nothing until the wait has passed, then applies them', async (t) => {
  const e = await cliEnv(); t.after(() => rmSync(e.dir, { recursive: true, force: true }));
  await e.sim('sim', 'issue', '--title', 'First report', '--body', 'b'); await e.sim('sim', 'issue', '--title', 'Second report', '--body', 'b');   // #3 and #4
  for (const n of ['3', '4']) assert.equal((await e.json('run', '--task', 'intake', '--item', n)).code, 0);
  e.envVars.WARDEN_SIM_RATE_LIMIT = '0:30';                                      // every mutation is refused with retry-after: 30
  const halted = await e.json('writer', 'drain'); assert.equal(halted.code, 5, halted.out);
  assert.equal(halted.data.halted, 'rate-limited'); assert.equal(halted.data.rateLimit.from, 'retry-after'); assert.equal(halted.data.rateLimit.waitMs, 30_000); assert.equal(halted.data.pendingAfter.length, 2); assert.deepEqual(halted.data.processed, []);
  delete e.envVars.WARDEN_SIM_RATE_LIMIT;
  const st = await e.json('status'); assert.equal(st.code, 0); assert.equal(st.data.remote.inbox.pending, 2); assert.equal(st.data.rateLimit.pendingAfter, 2); assert.equal(st.data.rateLimit.kind, 'secondary'); assert.equal(st.data.rateLimit.notBefore, halted.data.rateLimit.notBefore);
  const txt = await e.run('status'); assert.match(txt.out, /inbox: 2 pending/); assert.match(txt.out, /GitHub rate limit: the writer on this host halted at .* \(secondary, sim createLabel\); no retry before .*; 2 intent\(s\) were left pending/);
  const before = worldHash(e); const early = await e.json('writer', 'drain');     // GitHub's limit is gone, but its wait has not passed
  assert.equal(early.code, 5); assert.equal(early.data.halted, 'rate-limited'); assert.equal(early.data.sent, false); assert.match((await e.run('writer', 'drain')).out, /writer not started: GitHub secondary rate limit recorded on this host/); assert.equal(worldHash(e), before, 'no request changed anything');
  e.clock.now += 31_000;
  const done = await e.json('writer', 'drain'); assert.equal(done.code, 0, done.out); assert.equal(done.data.pendingAfter.length, 0); assert.equal(done.data.processed.length, 2);
  const after = await e.json('status'); assert.equal(after.data.remote.inbox.pending, 0); assert.equal(after.data.rateLimit, null); assert.doesNotMatch((await e.run('status')).out, /GitHub rate limit/);
});
