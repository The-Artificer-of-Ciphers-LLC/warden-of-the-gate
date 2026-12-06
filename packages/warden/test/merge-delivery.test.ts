import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig, REPO, WRITER } from './helpers.ts';
import type { Rig } from './helpers.ts';
import { newLedger } from '../src/state/model.ts';
import { encodeLedger, parseLedger, LEDGER_MARK } from '../src/writer/protocol.ts';
import { Faults } from '../src/util.ts';
import { planSweep } from '../src/tasks/registry.ts';

/** P4 merge delivery through the one serialized writer: enqueue is not merge; the merge is bound to the head the requester saw; GitHub must confirm
 *  before the ledger says merged; stale, duplicate and lost-acknowledgement deliveries produce no second accepted merge. Shadow mode never merges. */
const setup = async (over: Record<string, unknown> = { mode: 'live' }) => {
  const r = rig(over); const n = r.world.addIssue({ isPr: true, title: 'docs fix', author: 'contrib1' });
  r.world.issues.get(n)!.pull = { head: 'headaaaa0000', base: 'basebbbb0000', ci: 'passing', files: [{ path: 'docs/guide.md', status: 'modified' }] };
  await r.world.view('x').addLabel(n, 'warden:merge-ready');
  const l = newLedger(REPO, n, 'pr'); l.state = 'merge-ready'; l.facets = { risk: 'low', workKind: 'documentation' };
  await r.world.view(WRITER).createComment(n, encodeLedger(l));
  return { r, n };
};
const ledgerOf = async (r: Rig, n: number) => parseLedger((await r.world.view('x').listComments(n)).filter((c) => c.body.startsWith(LEDGER_MARK))[0].body)!;
const record = (r: Rig, n: number, sev: string[] = []) => r.send({ kind: 'review-record', item: n, itemKind: 'pr', origin: 'ai', actor: 'warden-reviewer', payload: { head: 'headaaaa0000', base: 'basebbbb0000', verdict: sev.length ? 'changes needed' : 'no findings', severities: sev, policyDigest: r.policy.digest } });
// observedAt is part of the operation identity (opidOf hashes the whole core), so a redelivery of one source event must reuse the same timestamp.
const request = (r: Rig, n: number, head = 'headaaaa0000', id = 'm1', observedAt = new Date(r.world.now()).toISOString()) => r.send({ kind: 'merge-request', item: n, itemKind: 'pr', origin: 'deterministic', actor: 'warden-actions', payload: { expectedHead: head }, source: { kind: 'event', id, observedAt } });
const merged = (r: Rig, n: number) => r.world.issues.get(n)!.pull!.merged === true;

test('shadow mode never merges: the AI review cannot be recorded and a merge request is refused', async () => {
  const { r, n } = await setup({}); await record(r, n); await request(r, n); await r.writer().drain();
  assert.equal(merged(r, n), false); assert.equal((await ledgerOf(r, n)).state, 'merge-ready'); assert.equal((await ledgerOf(r, n)).review, undefined);
});

test('live: an eligible, reviewed PR is merged bound to its head; GitHub confirms before the ledger says merged; the ready label is projected away', async () => {
  const { r, n } = await setup(); await record(r, n); await request(r, n);
  const rep = await r.writer().drain(); assert.ok(rep.processed.every((p) => p.result === 'applied'), JSON.stringify(rep.processed));
  assert.equal(merged(r, n), true); const l = await ledgerOf(r, n); assert.equal(l.state, 'merged');
  assert.ok(!(await r.world.view('x').getIssue(n)).labels.includes('warden:merge-ready'));
});

test('ineligible requests are rejected with no merge: no review, an open blocker, pending checks, a draft, an escalation', async () => {
  for (const [name, prep] of [
    ['no review', async (r: Rig, n: number) => { void r; void n; }],
    ['blocker', async (r: Rig, n: number) => { await record(r, n, ['blocker']); }],
    ['checks pending', async (r: Rig, n: number) => { await record(r, n); r.world.issues.get(n)!.pull!.ci = 'pending'; }],
    ['draft', async (r: Rig, n: number) => { await record(r, n); r.world.issues.get(n)!.draft = true; }],
    ['workflow path', async (r: Rig, n: number) => { await record(r, n); r.world.issues.get(n)!.pull!.files = [{ path: '.github/workflows/ci.yml', status: 'modified' }]; }],
  ] as const) {
    const { r, n } = await setup(); await prep(r, n); await request(r, n);
    const rep = await r.writer().drain(); assert.equal(merged(r, n), false, name); assert.ok(rep.processed.some((p) => p.result === 'rejected' && /^merge-/.test(p.reason ?? '')), name + JSON.stringify(rep.processed));
  }
});

test('stale delivery: a request bound to an old head is rejected; a head that moves between decision and effect is a clean stale-merge rejection with no retry and no merge', async () => {
  const a = await setup(); await record(a.r, a.n); await request(a.r, a.n, 'oldhead00000');
  const ra = await a.r.writer().drain(); assert.ok(ra.processed.some((p) => /stale-request/.test(p.reason ?? ''))); assert.equal(merged(a.r, a.n), false);

  const b = await setup(); await record(b.r, b.n); await request(b.r, b.n);
  const faults = new Faults(); faults.onStall('before-effect:1', async () => { b.r.world.issues.get(b.n)!.pull!.head = 'headmoved000'; });
  const rb = await b.r.writer({}, faults).drain();
  const last = rb.processed.at(-1)!; assert.equal(last.result, 'rejected'); assert.match(last.reason ?? '', /stale-merge:head moved/);
  assert.equal(merged(b.r, b.n), false); assert.equal((await ledgerOf(b.r, b.n)).state, 'merge-ready');
  const led = await ledgerOf(b.r, b.n); assert.equal(led.ops[Object.keys(led.ops).at(-1)!].attempts, 0, 'no retry of a stale merge');
});

test('duplicate delivery and a lost acknowledgement produce exactly one accepted merge', async () => {
  const { r, n } = await setup(); await record(r, n);
  const at = new Date(r.world.now()).toISOString(); await request(r, n, undefined, 'm1', at); await request(r, n, undefined, 'm1', at);   // the same event delivered twice
  const rep = await r.writer().drain(); assert.ok(rep.processed.some((p) => p.result === 'duplicate')); assert.equal(merged(r, n), true);

  const lost = await setup(); await record(lost.r, lost.n); await request(lost.r, lost.n);
  const faults = new Faults(); faults.arm('reply-lost:mergePull');
  const first = await lost.r.writer({}, faults).drain();
  const mine = first.processed.filter((p) => p.opid === first.processed.find((x) => x.result === 'retry')!.opid);
  assert.deepEqual(mine.map((p) => p.result), ['retry', 'applied'], 'the lost reply is retried and resolved against GitHub, not merged twice');
  assert.equal(merged(lost.r, lost.n), true); assert.equal((await ledgerOf(lost.r, lost.n)).state, 'merged');
  const second = await lost.r.writer().drain(); assert.deepEqual(second.processed, [], 'nothing left to do; no second merge effect');
});

// W-40 / #100: a model paused for a breach cannot make a pull request eligible, whether it wrote the change or reviewed it. The pause is recorded on the control issue's ledger (the item ledger every writer reads),
// so a writer on another runner with no shared filesystem sees it: the pause is recorded by one Writer ('mac') and the merge is decided by another ('actions'); the only thing they share is GitHub.
const PROV = (model: string) => ({ tier: 'local-unverified', endpoint: '127.0.0.1:1', model, harness: 'opencode 2.2.7' });
const pauseIt = (r: Rig, model: string, o: Record<string, unknown> = {}) => r.send({ kind: 'model-pause', item: r.control, itemKind: 'issue', origin: 'deterministic', actor: 'warden-implement', payload: { model, trigger: 'unresolved-citation', reason: 'cited a rule that does not exist', evidence: [], ...o } });
const liftIt = async (r: Rig, model: string, actor: string, o: { as?: string; edit?: boolean } = {}) => {   // a lift is the maintainer's own `/warden lift-pause` comment on the control issue; the writer proves the actor from GitHub's author of that comment
  const cm = await r.world.view(o.as ?? actor).createComment(r.control, `/warden lift-pause ${model} report-x.json`);
  if (o.edit) await r.world.view(o.as ?? actor).updateComment(cm.id, `/warden lift-pause ${model} report-y.json`);
  return r.send({ kind: 'model-pause-lift', item: r.control, itemKind: 'issue', origin: 'maintainer', actor, payload: { model, replay: 'report-x.json' }, source: { kind: 'gh-comment', id: String(cm.id), observedAt: cm.createdAt } });
};
const controlLedger = async (r: Rig) => { const c = (await r.world.view('x').listComments(r.control)).find((x) => x.body.startsWith(LEDGER_MARK)); return c ? parseLedger(c.body)! : null; };
const pausedSetup = async (o: { writer?: string; reviewer?: string | null; pausedModel?: string | null }) => {
  const { r, n } = await setup();
  await r.send({ kind: 'review-record', item: n, itemKind: 'pr', origin: 'ai', actor: 'warden-reviewer', payload: { head: 'headaaaa0000', base: 'basebbbb0000', verdict: 'no findings', severities: [], policyDigest: r.policy.digest, ...(o.reviewer ? { provenance: PROV(o.reviewer) } : {}) } });
  if (o.writer) { const l = await ledgerOf(r, n); l.writerModel = o.writer; const c = (await r.world.view('x').listComments(n)).find((x) => x.body.startsWith(LEDGER_MARK))!; await r.world.view(WRITER).updateComment(c.id, encodeLedger(l)); }
  if (o.pausedModel) { await pauseIt(r, o.pausedModel); const rep = await r.writer({ env: 'mac' }).drain(); assert.ok(rep.processed.every((p) => p.result === 'applied'), JSON.stringify(rep.processed)); }
  await request(r, n); const rep = await r.writer({ env: 'actions' }).drain(); return { r, n, rep, reasons: rep.processed.map((p) => p.reason ?? '').join(' | ') };
};
test('W-40: while a model is paused, nothing it wrote auto-merges', async () => {
  const x = await pausedSetup({ writer: 'm-bad', reviewer: 'm-good', pausedModel: 'm-bad' }); assert.equal(merged(x.r, x.n), false); assert.match(x.reasons, /merge-block:.*auto-merge is paused for m-bad, which wrote this pull request/);
});
test('W-40: while a model is paused, nothing it reviewed auto-merges, and a verdict that names no model is not trusted while any pause is in force', async () => {
  const a = await pausedSetup({ writer: 'm-good', reviewer: 'm-bad', pausedModel: 'm-bad' }); assert.equal(merged(a.r, a.n), false); assert.match(a.reasons, /paused for m-bad, which reviewed this pull request/);
  const b = await pausedSetup({ writer: 'm-good', reviewer: null, pausedModel: 'm-bad' }); assert.equal(merged(b.r, b.n), false); assert.match(b.reasons, /cannot be attributed to a model/);
});
test('W-40: a pause for one model leaves other models merging, and with no pause nothing changes', async () => {
  const a = await pausedSetup({ writer: 'm-good', reviewer: 'm-good2', pausedModel: 'm-bad' }); assert.equal(merged(a.r, a.n), true);
  const b = await pausedSetup({ writer: 'm-good', reviewer: null, pausedModel: null }); assert.equal(merged(b.r, b.n), true);
});
test('#100: a pause recorded by one writer is seen by another with no shared filesystem, and the record is on the control issue ledger', async () => {
  const { r, n } = await setup(); await record(r, n); await pauseIt(r, 'm-bad', { evidence: ['item 5'] });
  await r.writer({ env: 'mac', holder: 'mac-1' }).drain();
  const led = await controlLedger(r); assert.deepEqual(Object.keys(led!.modelPauses!), ['m-bad']); assert.equal(led!.modelPauses!['m-bad'].trigger, 'unresolved-citation'); assert.deepEqual(led!.modelPauses!['m-bad'].evidence, ['item 5']);
  const l = await ledgerOf(r, n); l.writerModel = 'm-bad'; const c = (await r.world.view('x').listComments(n)).find((x) => x.body.startsWith(LEDGER_MARK))!; await r.world.view(WRITER).updateComment(c.id, encodeLedger(l));
  await request(r, n); const rep = await r.writer({ env: 'actions', holder: 'run-77' }).drain();
  assert.equal(merged(r, n), false); assert.match(rep.processed.map((p) => p.reason ?? '').join(' | '), /paused for m-bad/);
});
test('#100: recording is idempotent and keeps the first record; a pause that is unattributed, not deterministic, or aimed at another item records nothing', async () => {
  const { r, n } = await setup(); await pauseIt(r, 'm-bad', { reason: 'first' }); await pauseIt(r, 'm-bad', { reason: 'second' });
  await r.writer().drain(); assert.equal((await controlLedger(r))!.modelPauses!['m-bad'].reason, 'first');
  const reasons: string[] = [];
  for (const c of [{ model: 'unknown' }, { model: '  ' }, { model: 5 }]) { await pauseIt(r, 'x', c); }
  await r.send({ kind: 'model-pause', item: r.control, itemKind: 'issue', origin: 'ai', actor: 'a', payload: { model: 'm-ai', trigger: 't', reason: 'r' } });
  await r.send({ kind: 'model-pause', item: n, itemKind: 'pr', origin: 'deterministic', actor: 'a', payload: { model: 'm-pr', trigger: 't', reason: 'r' } });
  const rep = await r.writer().drain(); for (const p of rep.processed) reasons.push(p.reason ?? '');
  assert.deepEqual(Object.keys((await controlLedger(r))!.modelPauses!), ['m-bad']); assert.match(reasons.join(' | '), /model-pause-unattributed/); assert.match(reasons.join(' | '), /model-pause-origin/); assert.match(reasons.join(' | '), /model-pause-not-control-issue/);
});
test('#100: only a configured maintainer lifts a pause, only a paused model, and the model merges again once the lift is applied', async () => {
  const { r, n } = await setup(); await record(r, n); await pauseIt(r, 'm-bad'); await r.writer().drain();
  await liftIt(r, 'm-bad', 'random-contributor'); await liftIt(r, 'm-other', 'maint1');
  const rep = await r.writer().drain(); assert.match(rep.processed.map((p) => p.reason ?? '').join(' | '), /model-pause-lift-not-maintainer/); assert.match(rep.processed.map((p) => p.reason ?? '').join(' | '), /model-pause-lift-not-paused/);
  assert.deepEqual(Object.keys((await controlLedger(r))!.modelPauses!), ['m-bad']);
  await liftIt(r, 'm-bad', 'Maint1'); await r.writer({ env: 'mac' }).drain(); assert.equal((await controlLedger(r))!.modelPauses, undefined);
});
test('W-40: a pause record that cannot be read stops the merge rather than reading as "no pause": a retired local file with pauses, a competing control ledger, a ledger no writer authored', async () => {
  const stop = async (prep: (r: Rig) => Promise<void> | void, cfg: Record<string, unknown> = {}) => {
    const { r, n } = await setup(); await record(r, n); await prep(r); await request(r, n);
    const rep = await r.writer(cfg).drain(); assert.equal(merged(r, n), false); return rep.processed.map((p) => p.reason ?? '').join(' | ') + (rep.haltReason ?? '');
  };
  assert.match(await stop(() => {}, { pauseGuard: () => 'model-pauses.json holds 1 pause(s) that were never migrated' }), /merge-pause-unreadable:model-pauses\.json holds 1/);
  const led = (r: Rig) => encodeLedger({ ...newLedger(REPO, r.control, 'issue'), modelPauses: {} });
  assert.match(await stop(async (r) => { await r.world.view(WRITER).createComment(r.control, led(r)); await r.world.view(WRITER).createComment(r.control, led(r)); }), /competing ledger|merge-pause-unreadable/);
  assert.match(await stop(async (r) => { await r.world.view('x').createComment(r.control, led(r)); }), /non-writer identity|merge-pause-unreadable/);
});

// W-47 (#107): the writer reads the base branch's rules from the PR snapshot before it calls a PR eligible, and resolves linked issues only for what was confirmed merged.
const RULES = { rules: [{ type: 'required_status_checks', parameters: { strict_required_status_checks_policy: true, required_status_checks: [{ context: 'build' }] } }] };
const tryMerge = async (prep: (p: NonNullable<ReturnType<Rig['world']['issues']['get']>>['pull']) => void) => {
  const { r, n } = await setup(); await record(r, n); prep(r.world.issues.get(n)!.pull!); await request(r, n);
  const rep = await r.writer().drain(); return { r, n, rep, reasons: rep.processed.map((p) => p.reason ?? '').join(' | ') };
};
test('W-47: a check the branch rules require that has no result is never eligible, and the rejection names it', async () => {
  const x = await tryMerge((p) => { p!.branchRules = RULES; p!.checks = []; p!.behindBase = false; });
  assert.equal(merged(x.r, x.n), false); assert.match(x.reasons, /merge-wait:.*required check "build" has no result/);
});
test('W-47: a required check that is failing, a branch behind its base under the strict policy, and an unobserved position all stop the merge', async () => {
  const f = await tryMerge((p) => { p!.branchRules = RULES; p!.checks = [{ name: 'build', state: 'failing' }]; p!.behindBase = false; }); assert.equal(merged(f.r, f.n), false); assert.match(f.reasons, /"build" is failing/);
  const b = await tryMerge((p) => { p!.branchRules = RULES; p!.checks = [{ name: 'build', state: 'passing' }]; p!.behindBase = true; }); assert.equal(merged(b.r, b.n), false); assert.match(b.reasons, /behind its base/);
  const u = await tryMerge((p) => { p!.branchRules = RULES; p!.checks = [{ name: 'build', state: 'passing' }]; }); assert.equal(merged(u.r, u.n), false); assert.match(u.reasons, /position against the base is unknown/);
});
test('W-47: with every required check passing and the branch current, the same PR merges', async () => {
  const x = await tryMerge((p) => { p!.branchRules = RULES; p!.checks = [{ name: 'build', state: 'passing' }]; p!.behindBase = false; }); assert.equal(merged(x.r, x.n), true);
});
test('W-47: rules that could not be read, or a review requirement Warden cannot observe, never read as "no rules"', async () => {
  const e = await tryMerge((p) => { p!.branchRules = { error: 'GET rules -> 403' }; }); assert.equal(merged(e.r, e.n), false); assert.match(e.reasons, /merge-branch-rules-unreadable:GET rules -> 403/);
  const m = await tryMerge((p) => { p!.branchRules = { rules: 'nonsense' }; }); assert.equal(merged(m.r, m.n), false); assert.match(m.reasons, /merge-branch-rules-unreadable/);
  const c = await tryMerge((p) => { p!.branchRules = { rules: [{ type: 'pull_request', parameters: { required_approving_review_count: 0, require_code_owner_review: true } }] }; }); assert.equal(merged(c.r, c.n), false); assert.match(c.reasons, /merge-escalate:.*code owner review/);
});
test('W-47: a required approval count from the ruleset is enforced even when warden.yml asks for none', async () => {
  const x = await tryMerge((p) => { p!.branchRules = { rules: [{ type: 'pull_request', parameters: { required_approving_review_count: 1 } }] }; }); assert.equal(merged(x.r, x.n), false); assert.match(x.reasons, /required GitHub approvals 1/);
});

const withIssue = async () => {
  const { r, n } = await setup(); const issue = r.world.addIssue({ title: 'the bug' }); const other = r.world.addIssue({ isPr: true, title: 'replaced PR' }); r.world.issues.get(other)!.pull = { head: 'x', base: 'y', ci: 'none', files: [] };
  const l = await ledgerOf(r, n); l.linked = [issue, other];
  const c = (await r.world.view('x').listComments(n)).find((x) => x.body.startsWith(LEDGER_MARK))!; await r.world.view(WRITER).updateComment(c.id, encodeLedger(l));
  return { r, n, issue, other };
};
test('W-47: after GitHub confirms the merge at the bound head, the linked issue is closed; a linked pull request is never closed as if it were an issue', async () => {
  const { r, n, issue, other } = await withIssue(); await record(r, n); await request(r, n); await r.writer().drain();
  assert.equal(merged(r, n), true); assert.equal(r.world.issues.get(issue)!.state, 'closed'); assert.equal(r.world.issues.get(other)!.state, 'open');
});
test('W-47: a different head than the approved one was merged: the linked issue stays open', async () => {
  const { r, n, issue } = await withIssue(); await record(r, n); await request(r, n);
  const faults = new Faults(); for (const k of [2, 3, 4]) faults.onStall(`before-effect:${k}`, async () => { r.world.issues.get(n)!.pull!.head = 'othermerged0'; });
  await r.writer({}, faults).drain();
  assert.equal(r.world.issues.get(issue)!.state, 'open', 'a partly merged change leaves its issue open');
});

test('#100: the control issue now carries a ledger, and the sweep plans nothing for it (a pause record is never mistaken for work that is due)', async () => {
  const { r } = await setup(); await pauseIt(r, 'm-bad'); await r.writer().drain(); assert.ok(await controlLedger(r));
  const found = await planSweep(r.world.view('x'), r.cfg, { now: r.world.now() + 400 * 24 * 3600_000 }); assert.deepEqual(found.filter((f) => f.item === r.control), []);
});

// #107: classic branch protection is read beside the rulesets. A repository with protection and no ruleset must not read as "no rules".
const CLASSIC = { protection: { required_status_checks: { strict: true, contexts: ['build'], checks: [{ context: 'build', app_id: null }] }, required_pull_request_reviews: { required_approving_review_count: 0, require_code_owner_reviews: false } } };
test('#107: classic-only protection (no ruleset) gates the merge on its required check and strict policy', async () => {
  const none = await tryMerge((p) => { p!.branchRules = { rules: [] }; p!.branchProtection = CLASSIC; p!.checks = []; p!.behindBase = false; }); assert.equal(merged(none.r, none.n), false); assert.match(none.reasons, /required check "build" has no result/);
  const behind = await tryMerge((p) => { p!.branchRules = { rules: [] }; p!.branchProtection = CLASSIC; p!.checks = [{ name: 'build', state: 'passing' }]; p!.behindBase = true; }); assert.equal(merged(behind.r, behind.n), false); assert.match(behind.reasons, /behind its base/);
  const ok = await tryMerge((p) => { p!.branchRules = { rules: [] }; p!.branchProtection = CLASSIC; p!.checks = [{ name: 'build', state: 'passing' }]; p!.behindBase = false; }); assert.equal(merged(ok.r, ok.n), true);
});
test('#107: ruleset and classic protection together take the stricter reading; an unreadable classic read stops the merge', async () => {
  const both = await tryMerge((p) => { p!.branchRules = RULES; p!.branchProtection = { protection: { required_status_checks: { strict: false, contexts: ['lint'] } } }; p!.checks = [{ name: 'build', state: 'passing' }]; p!.behindBase = false; });
  assert.equal(merged(both.r, both.n), false); assert.match(both.reasons, /required check "lint" has no result/);
  const unprotected = await tryMerge((p) => { p!.branchRules = RULES; p!.branchProtection = { protection: null }; p!.checks = [{ name: 'build', state: 'passing' }]; p!.behindBase = false; }); assert.equal(merged(unprotected.r, unprotected.n), true);
  const e = await tryMerge((p) => { p!.branchRules = RULES; p!.branchProtection = { error: 'GET protection -> 403' }; }); assert.equal(merged(e.r, e.n), false); assert.match(e.reasons, /merge-branch-rules-unreadable:GET protection -> 403/);
  const a = await tryMerge((p) => { p!.branchProtection = { protection: { required_pull_request_reviews: { required_approving_review_count: 2 } } }; }); assert.equal(merged(a.r, a.n), false); assert.match(a.reasons, /required GitHub approvals 2/);
});

// #107: the legacy commit-status reason, a review count GitHub did not give, and a change split across pull requests.
test('#107: a required check no result exists for names why when the commit statuses could not be read', async () => {
  const x = await tryMerge((p) => { p!.branchRules = RULES; p!.checks = []; p!.behindBase = false; p!.statusesError = 'GET statuses -> 403: reading commit statuses needs the GitHub App permission Commit statuses: read'; });
  assert.equal(merged(x.r, x.n), false); assert.match(x.reasons, /required check "build" has no result \(.*Commit statuses: read\)/);
});
test('#107: a protection or ruleset review requirement with no approval count stops the merge as unreadable', async () => {
  const a = await tryMerge((p) => { p!.branchProtection = { protection: { required_pull_request_reviews: { required_approving_review_count: null } } }; }); assert.equal(merged(a.r, a.n), false); assert.match(a.reasons, /merge-branch-rules-unreadable:.*no review count/);
  const b = await tryMerge((p) => { p!.branchRules = { rules: [{ type: 'pull_request', parameters: {} }] }; }); assert.equal(merged(b.r, b.n), false); assert.match(b.reasons, /merge-branch-rules-unreadable:.*no review count/);
});
const withSplit = async (sibling: 'open' | 'closed' | 'merged') => {
  const { r, n, issue } = await withIssue(); const sib = r.world.addIssue({ isPr: true, title: 'second part' }); r.world.issues.get(sib)!.pull = { head: 'sib', base: 'y', ci: 'none', files: [] };
  if (sibling !== 'open') { r.world.issues.get(sib)!.state = 'closed'; if (sibling === 'merged') r.world.issues.get(sib)!.pull!.merged = true; }
  const il = newLedger(REPO, issue, 'issue'); il.linked = [n, sib];
  await r.world.view(WRITER).createComment(issue, encodeLedger(il));
  await record(r, n); await request(r, n); await r.writer().drain();
  return { r, n, issue };
};
test('#107: a change split across pull requests: the issue stays open while the other pull request is open, and closes once it is merged or abandoned', async () => {
  const open = await withSplit('open'); assert.equal(merged(open.r, open.n), true); assert.equal(open.r.world.issues.get(open.issue)!.state, 'open', 'partly merged: the other part is still open');
  const done = await withSplit('merged'); assert.equal(done.r.world.issues.get(done.issue)!.state, 'closed');
  const gone = await withSplit('closed'); assert.equal(gone.r.world.issues.get(gone.issue)!.state, 'closed', 'a replaced pull request closed unmerged is not a part still to come');
});
