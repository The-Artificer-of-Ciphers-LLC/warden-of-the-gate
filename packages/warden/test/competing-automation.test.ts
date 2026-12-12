import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cliEnv } from './cli-env.ts';
import { rig, REPO, WRITER } from './helpers.ts';
import { newLedger } from '../src/state/model.ts';
import { encodeLedger } from '../src/writer/protocol.ts';
import { openSim } from '../src/github/filesim.ts';
import { planReconcile, submitReconcile } from '../src/tasks/registry.ts';
import { competingLabelChange, scanWorkflows } from '../src/control/competing.ts';
import type { IssueEvent } from '../src/github/store.ts';

/** W-49 (issue 109; PRD section 10 [R]): competing automation is detected and reported, never disabled; a bot's change to a state label is not fought. */
test('setup scan: a stale workflow and other AI reviewers are found by the action they use; comments and other actions are not', () => {
  const found = scanWorkflows([
    { file: 'stale.yml', text: 'jobs:\n  s:\n    steps:\n      - uses: actions/stale@v9\n        with: { days-before-close: 7 }\n' },
    { file: 'review.yml', text: 'jobs:\n  r:\n    steps:\n      - name: review\n        uses: "anthropics/claude-code-action@v1"\n      - uses: The-PR-Agent/pr-agent@main\n      - uses: qodo-ai/pr-agent/sub/path@abc\n' },
    { file: 'ci.yml', text: 'jobs:\n  t:\n    steps:\n      - uses: actions/checkout@v4\n      # - uses: actions/stale@v9\n      - run: echo "uses: actions/stale@v9"\n      - uses: actions/stale-but-not@v1\n' },
  ]);
  assert.deepEqual(found, [{ file: 'stale.yml', kind: 'stale-clock', action: 'actions/stale' }, { file: 'review.yml', kind: 'ai-reviewer', action: 'anthropics/claude-code-action' }, { file: 'review.yml', kind: 'ai-reviewer', action: 'The-PR-Agent/pr-agent' }, { file: 'review.yml', kind: 'ai-reviewer', action: 'qodo-ai/pr-agent/sub/path' }]);
});

const T = (s: number) => new Date(Date.parse('2026-12-11T10:00:00Z') + s * 1000).toISOString();
const ev = (id: number, event: string, actor: string, label: string, s: number, actorType?: string): IssueEvent => ({ id, event, actor, label, createdAt: T(s), ...(actorType ? { actorType } : {}) });
const O = { want: 'ready-for-work', states: ['ready-for-work', 'needs-triage', 'stale'], ledgerUpdatedAt: T(10) };

test('label change: a bot that removed the wanted state label or added another one, after the ledger was last written, is competing; a person, an earlier change, a non-state label and a change toward the ledger are not', () => {
  assert.deepEqual(competingLabelChange([ev(1, 'labeled', 'warden-writer', 'ready-for-work', 5), ev(2, 'unlabeled', 'stale-bot[bot]', 'ready-for-work', 60)], O), { actor: 'stale-bot[bot]', event: 'unlabeled', label: 'ready-for-work', at: T(60), eventId: 2 });
  assert.equal(competingLabelChange([ev(3, 'labeled', 'triage-app', 'stale', 60, 'Bot')], O)?.actor, 'triage-app', 'GitHub\'s account type marks a bot whose login has no [bot] suffix');
  assert.equal(competingLabelChange([ev(3, 'labeled', 'github-actions[bot]', 'stale', 60)], O)?.label, 'stale', 'another workflow on the shared Actions identity is still seen: Warden\'s own writes never leave a mismatch behind');
  assert.equal(competingLabelChange([ev(4, 'unlabeled', 'maint1', 'ready-for-work', 60, 'User')], O), null, 'a person');
  assert.equal(competingLabelChange([ev(5, 'labeled', 'warden-writer[bot]', 'needs-triage', 5)], O), null, 'before the ledger\'s last update: Warden\'s own earlier projection, not yet replaced');
  assert.equal(competingLabelChange([ev(6, 'labeled', 'x[bot]', 'dependencies', 60)], O), null, 'not a state label');
  assert.equal(competingLabelChange([ev(7, 'labeled', 'x[bot]', 'ready-for-work', 60), ev(8, 'unlabeled', 'x[bot]', 'stale', 61)], O), null, 'toward the ledger');
  assert.equal(competingLabelChange([ev(9, 'unlabeled', 'x[bot]', 'ready-for-work', 60), ev(10, 'labeled', 'maint1', 'needs-triage', 90)], O), null, 'a person changed it last');
  assert.equal(competingLabelChange([], O), null);
});

test('sweep planning: a competing bot\'s label change is detected and reported, and no reconcile is submitted for it; a person\'s change is reconciled as before', async () => {
  const r = rig(); const states = r.cfg.labels.states; const want = states.ready; const other = Object.values(states).find((x) => x !== want)!;
  const mk = async () => { const n = r.world.addIssue({ title: 'a bug', author: 'reporter1' }); await r.world.view(WRITER).createComment(n, encodeLedger({ ...newLedger(REPO, n, 'issue'), state: 'ready' })); await r.world.view(WRITER).addLabel(n, want); return n; };
  const a = await mk(); const b = await mk(); const c = await mk();
  assert.deepEqual((await planReconcile(r.world.view('x'), r.cfg)).filter((f) => [a, b, c].includes(f.item)), [], 'in step');
  r.world.clock = r.world.now() + 60_000;
  await r.world.view('stale-bot[bot]').removeLabel(a, want); await r.world.view('stale-bot[bot]').addLabel(a, other); await r.world.view('maint1').removeLabel(b, want);
  const plan = (await planReconcile(r.world.view('x'), r.cfg)).filter((f) => [a, b, c].includes(f.item));
  assert.deepEqual(plan.map((f) => [f.item, f.why]), [[a, 'competing-automation'], [b, 'label-projection-mismatch']]);
  assert.deepEqual({ actor: plan[0].competing!.actor, event: plan[0].competing!.event, label: plan[0].competing!.label }, { actor: 'stale-bot[bot]', event: 'labeled', label: other });
  const sent = await submitReconcile(plan, { submitStore: r.submitStore, repo: REPO, inboxIssue: r.inbox, now: r.world.now() }); assert.deepEqual(sent, [b], 'only the person\'s change is put back');
  await r.writer().drain(); assert.deepEqual((await r.world.view('x').getIssue(a)).labels, [other], 'Warden did not fight the bot'); assert.ok((await r.world.view('x').getIssue(b)).labels.includes(want), 'the reconcile restored the label a person removed');
});

test('sweep command: the competing change is in the result, in the security audit once, and on `warden status`; it clears when a maintainer sets the label', async () => {
  const e = await cliEnv(); const { DEFAULT_WARDEN } = await import('../src/config/defaults.ts'); const want = DEFAULT_WARDEN.labels.states.ready;
  let n = 0;
  { const s = openSim(e.world, 'warden-writer'); n = s.world.addIssue({ title: 'a bug', author: 'reporter1' }); await s.store.createComment(n, encodeLedger({ ...newLedger('acme/widgets', n, 'issue'), state: 'ready' })); await s.store.addLabel(n, want); s.save(); }
  assert.deepEqual((await e.json('run', '--task', 'sweep')).data.competing, []);
  await e.sim('sim', 'advance', '--ms', '60000'); await e.sim('sim', 'label', '--issue', String(n), '--label', want, '--as', 'stale-bot[bot]', '--remove', 'true');
  const r = await e.json('run', '--task', 'sweep'); assert.equal(r.code, 0, r.out); assert.equal(r.data.competing.length, 1); assert.equal(r.data.competing[0].item, n); assert.equal(r.data.competing[0].actor, 'stale-bot[bot]'); assert.deepEqual(r.data.reconcile, []);
  const txt = await e.run('run', '--task', 'sweep'); assert.match(txt.out, new RegExp(`COMPETING AUTOMATION on 1 item\\(s\\) \\(#${n}: label \`${want}\` removed by stale-bot\\[bot\\] at `)); assert.match(txt.out, /Warden did not put the label back/);
  assert.match((await e.run('status')).out, new RegExp(`COMPETING AUTOMATION \\(sweep of [^)]+\\): #${n}: label \`${want}\` removed by stale-bot\\[bot\\]`)); assert.equal((await e.json('status')).data.competingAutomation.length, 1);
  const { InstanceStorage } = await import('../src/storage/instance.ts'); const st = InstanceStorage.open(e.home, 'acme/widgets', { create: false });
  const audit = readFileSync(st.auditPath, 'utf8').split('\n').filter((l) => l.includes('"competing-automation"')); assert.equal(audit.length, 1, 'two sweeps saw the same change: one audit line');
  assert.ok(!(await e.worldJson()).issues.find((i: { number: number }) => i.number === n).labels.includes(want), 'the label was left as the bot set it');
  await e.sim('sim', 'label', '--issue', String(n), '--label', want, '--as', 'maint1');
  assert.deepEqual((await e.json('run', '--task', 'sweep')).data.competing, []); assert.doesNotMatch((await e.run('status')).out, /COMPETING AUTOMATION/);
});

test('setup reports competing workflows as a warning and changes nothing', async () => {
  const e = await cliEnv(); const stale = 'name: stale\non: { schedule: [{ cron: "0 0 * * *" }] }\njobs:\n  s:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/stale@v9\n';
  assert.equal((await e.json('setup')).data.checks.find((x: { name: string }) => x.name === 'competing-automation').status, 'ok');
  e.write('.github/workflows/stale.yml', stale);
  const s = await e.json('setup'); const check = s.data.checks.find((x: { name: string }) => x.name === 'competing-automation');
  assert.equal(check.status, 'warn'); assert.match(check.detail, /\.github\/workflows\/stale\.yml uses actions\/stale \(a stale workflow/); assert.match(check.detail, /Setup changed nothing/); assert.equal(s.code, 0, 'a report, not a failure');
  assert.equal(e.read('.github/workflows/stale.yml'), stale);
});
