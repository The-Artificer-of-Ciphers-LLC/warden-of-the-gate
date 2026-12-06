import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig, REPO, WRITER } from './helpers.ts';
import type { Rig } from './helpers.ts';
import { newLedger } from '../src/state/model.ts';
import { encodeLedger, parseLedger, LEDGER_MARK } from '../src/writer/protocol.ts';
import { Faults } from '../src/util.ts';
import { pauseModel } from '../src/merge/model-pause.ts';
import type { PauseFile, PauseKV } from '../src/merge/model-pause.ts';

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

// W-40 (#100): a model paused for a breach cannot make a pull request eligible, whether it wrote the change or reviewed it; only the maintainer's lift (src/commands/model-pause.ts) ends that.
const kvOf = (): PauseKV => { let f: PauseFile | null = null; return { read: () => f, write: (x) => { f = JSON.parse(JSON.stringify(x)); } }; };
const PROV = (model: string) => ({ tier: 'local-unverified', endpoint: '127.0.0.1:1', model, harness: 'opencode 2.2.7' });
const pausedSetup = async (o: { writer?: string; reviewer?: string | null; pausedModel?: string | null }) => {
  const { r, n } = await setup();
  await r.send({ kind: 'review-record', item: n, itemKind: 'pr', origin: 'ai', actor: 'warden-reviewer', payload: { head: 'headaaaa0000', base: 'basebbbb0000', verdict: 'no findings', severities: [], policyDigest: r.policy.digest, ...(o.reviewer ? { provenance: PROV(o.reviewer) } : {}) } });
  if (o.writer) { const l = await ledgerOf(r, n); l.writerModel = o.writer; const c = (await r.world.view('x').listComments(n)).find((x) => x.body.startsWith(LEDGER_MARK))!; await r.world.view(WRITER).updateComment(c.id, encodeLedger(l)); }
  const kv = kvOf(); if (o.pausedModel) pauseModel(kv, { model: o.pausedModel, trigger: 'unresolved-citation', reason: 'cited a rule that does not exist', now: 1 });
  await request(r, n); const rep = await r.writer({ pause: kv }).drain(); return { r, n, rep, reasons: rep.processed.map((p) => p.reason ?? '').join(' | ') };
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
test('W-40: a pause record that cannot be read stops the merge rather than reading as "no pause"', async () => {
  const { r, n } = await setup(); await record(r, n); await request(r, n);
  const rep = await r.writer({ pause: { read: () => { throw new Error('STORAGE FAILURE: invalid JSON'); }, write: () => {} } }).drain();
  assert.equal(merged(r, n), false); assert.match(rep.processed.map((p) => p.reason ?? '').join(' | '), /merge-pause-unreadable/);
});
