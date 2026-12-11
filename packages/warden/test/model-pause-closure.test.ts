import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rig, REPO, WRITER } from './helpers.ts';
import type { Rig } from './helpers.ts';
import { cliEnv } from './cli-env.ts';
import { InstanceStorage } from '../src/storage/instance.ts';
import { newLedger, isControlLedger } from '../src/state/model.ts';
import { encodeLedger, parseLedger, LEDGER_MARK } from '../src/writer/protocol.ts';
import { planSweep, planReconcile, intakeDryRun } from '../src/tasks/registry.ts';
import { planClaims } from '../src/tasks/claims.ts';
import { inventory } from '../src/tasks/adopt.ts';
import { syncCards } from '../src/discord/sync.ts';
import { eligibleIssues } from '../src/scan/triage-scan.ts';
import { gatherRetro, hasEvidence, packetIds } from '../src/retro/gather.ts';
import { renderRetroReport, validateRetro } from '../src/retro/slice.ts';
import { pauseBlocks } from '../src/merge/model-pause.ts';
import type { PauseKV } from '../src/merge/model-pause.ts';
import { pauseIntent, pauseModel, fileModelPauseKV, identityIntent, ledgerPauseKV } from '../src/merge/model-pause.ts';

/** #100 closure: the unknown writer, the ordering of a pause against a merge decision, the proof of who lifts, the Retro flag, and every consumer that enumerates ledgers ignoring the control issue's. */
const NOW0 = Date.parse('2026-12-06T00:00:00Z');
const setup = async () => {
  const r = rig({ mode: 'live' }); const n = r.world.addIssue({ isPr: true, title: 'docs fix', author: 'contrib1' });
  r.world.issues.get(n)!.pull = { head: 'headaaaa0000', base: 'basebbbb0000', ci: 'passing', files: [{ path: 'docs/guide.md', status: 'modified' }] };
  await r.world.view('x').addLabel(n, 'warden:merge-ready');
  const l = newLedger(REPO, n, 'pr'); l.state = 'merge-ready'; l.facets = { risk: 'low', workKind: 'documentation' };
  await r.world.view(WRITER).createComment(n, encodeLedger(l));
  return { r, n };
};
const record = (r: Rig, n: number) => r.send({ kind: 'review-record', item: n, itemKind: 'pr', origin: 'ai', actor: 'warden-reviewer', payload: { head: 'headaaaa0000', base: 'basebbbb0000', verdict: 'no findings', severities: [], policyDigest: r.policy.digest, provenance: { tier: 'local-unverified', endpoint: '127.0.0.1:1', model: 'm-good', harness: 'opencode 2.2.7' } } });
const request = (r: Rig, n: number, id = 'm1') => r.send({ kind: 'merge-request', item: n, itemKind: 'pr', origin: 'deterministic', actor: 'warden-actions', payload: { expectedHead: 'headaaaa0000' }, source: { kind: 'event', id, observedAt: new Date(r.world.now()).toISOString() } });
const pauseIt = (r: Rig, model: string) => r.send({ kind: 'model-pause', item: r.control, itemKind: 'issue', origin: 'deterministic', actor: 'warden-implement', payload: { model, trigger: 'unresolved-citation', reason: 'cited a rule that does not exist', evidence: [] } });
const merged = (r: Rig, n: number) => r.world.issues.get(n)!.pull!.merged === true;
const ledgerOf = async (r: Rig, n: number) => { const c = (await r.world.view('x').listComments(n)).find((x) => x.body.startsWith(LEDGER_MARK))!; return { c, l: parseLedger(c.body)! }; };
const factoryOwned = async (r: Rig, n: number, writerModel?: string) => { const { c, l } = await ledgerOf(r, n); l.owner = { kind: 'factory', id: 'warden-implement', opid: 'o1' }; if (writerModel) l.writerModel = writerModel; await r.world.view(WRITER).updateComment(c.id, encodeLedger(l)); };

// ---- (4) a writer whose model is unknown is recorded and checked against a pause
test('#100: a Warden-written pull request whose model was not named is recorded as unknown and blocks while any pause is in force; a contributor pull request is not a Warden writer', async () => {
  const a = await setup(); await record(a.r, a.n); await factoryOwned(a.r, a.n); await pauseIt(a.r, 'm-other'); await a.r.writer().drain();
  await request(a.r, a.n); const rep = await a.r.writer().drain();
  assert.equal(merged(a.r, a.n), false); assert.match(rep.processed.map((p) => p.reason ?? '').join(' | '), /the model that wrote this pull request cannot be named \(unknown\) while a model pause is in force/);
  const b = await setup(); await record(b.r, b.n); await pauseIt(b.r, 'm-other'); await b.r.writer().drain(); await request(b.r, b.n); await b.r.writer().drain();
  assert.equal(merged(b.r, b.n), true, 'a contributor pull request has no Warden writer model to check');
  const c = await setup(); await record(c.r, c.n); await factoryOwned(c.r, c.n); await request(c.r, c.n); await c.r.writer().drain();
  assert.equal(merged(c.r, c.n), true, 'with no pause in force an unnamed writer changes nothing');
});
test('#100: link-pr for a factory pull request records the writer model, and records "unknown" when the preflight named none', async () => {
  for (const [model, want] of [['m-writer', 'm-writer'], [undefined, 'unknown']] as const) {
    const { r, n } = await setup(); const issue = r.world.addIssue({ title: 'bug' });
    await r.send({ kind: 'link-pr', item: n, itemKind: 'pr', origin: 'deterministic', actor: 'warden-implement', payload: { issue, factory: true, ...(model ? { model } : {}) } });
    await r.writer().drain(); assert.equal((await ledgerOf(r, n)).l.writerModel, want);
  }
});
test('#100: pauseBlocks says an unnamed writer blocks, a null writer is not checked', () => {
  const kv: PauseKV = { read: () => ({ v: 1, paused: { 'm-bad': { model: 'm-bad', trigger: 't', reason: 'r', at: '2026-12-01T00:00:00Z', evidence: [] } } }), write: () => {} };
  assert.equal(pauseBlocks(kv, { writer: 'unknown', reviewers: [] }).length, 1); assert.equal(pauseBlocks(kv, { writer: '', reviewers: [] }).length, 0); assert.deepEqual(pauseBlocks(kv, { writer: null, reviewers: [] }), []);
});

// ---- (5) ordering: a pause submitted before a merge decision is applied before it
test('#100: a pause that sits AFTER a merge request in the inbox is still applied before that merge is decided', async () => {
  const { r, n } = await setup(); await record(r, n); await factoryOwned(r, n, 'm-bad');
  await request(r, n); await pauseIt(r, 'm-bad');                  // inbox order: merge request first, pause second
  const rep = await r.writer().drain();
  assert.equal(merged(r, n), false); assert.match(rep.processed.map((p) => p.reason ?? '').join(' | '), /auto-merge is paused for m-bad, which wrote this pull request/);
  assert.equal(rep.processed.filter((p) => p.result === 'applied').length >= 1, true); assert.deepEqual(rep.pendingAfter, []);
  const ids = rep.processed.map((p) => p.commentId); assert.equal(new Set(ids).size, ids.length, 'every intent is decided once');
});
test('#100: a pause submitted while an earlier merge request is pending in a LATER pass still blocks it (second drain, no pause applied before)', async () => {
  const { r, n } = await setup(); await record(r, n); await factoryOwned(r, n, 'm-bad'); await request(r, n); await pauseIt(r, 'm-bad'); await pauseIt(r, 'm-bad2');
  await r.writer({ maxIntentsPerRun: 1 }).drain(); await r.writer().drain(); assert.equal(merged(r, n), false);
});

// ---- (7) the actor of a lift is proven by GitHub, not typed
const lift = async (r: Rig, o: { author: string; actor: string; model?: string; edit?: boolean; origin?: 'maintainer' | 'deterministic'; text?: string }) => {
  const model = o.model ?? 'm-bad'; const cm = await r.world.view(o.author).createComment(r.control, o.text ?? `/warden lift-pause ${model} report-x.json`);
  if (o.edit) await r.world.view(o.author).updateComment(cm.id, `/warden lift-pause ${model} report-y.json`);
  await r.send({ kind: 'model-pause-lift', item: r.control, itemKind: 'issue', origin: o.origin ?? 'maintainer', actor: o.actor, payload: { model, replay: 'report-x.json' }, source: { kind: 'gh-comment', id: String(cm.id), observedAt: cm.createdAt } });
  const rep = await r.writer().drain(); const { l } = await ledgerOf(r, r.control); return { reasons: rep.processed.map((p) => p.reason ?? '').join(' | '), still: !!l.modelPauses?.['m-bad'] };
};
test('#100: a lift names the maintainer only if GitHub says that maintainer wrote the unedited comment; a typed actor, an edited comment, a deterministic origin and a missing source lift nothing', async () => {
  const { r } = await setup(); await pauseIt(r, 'm-bad'); await r.writer().drain();
  let x = await lift(r, { author: 'random-contributor', actor: 'maint1' }); assert.equal(x.still, true); assert.match(x.reasons, /model-pause-lift-unverified-source/, 'actor typed as a maintainer, comment written by someone else');
  x = await lift(r, { author: 'maint1', actor: 'maint1', edit: true }); assert.equal(x.still, true); assert.match(x.reasons, /unverified-source/, 'an edited comment is not the command');
  x = await lift(r, { author: 'maint1', actor: 'maint1', text: 'please lift m-bad' }); assert.equal(x.still, true, 'text that is not the command');
  x = await lift(r, { author: 'maint1', actor: 'maint1', origin: 'deterministic' }); assert.equal(x.still, true); assert.match(x.reasons, /model-pause-origin/);
  await r.send({ kind: 'model-pause-lift', item: r.control, itemKind: 'issue', origin: 'maintainer', actor: 'maint1', payload: { model: 'm-bad', replay: 'x' } }); const rep = await r.writer().drain();
  assert.equal((await ledgerOf(r, r.control)).l.modelPauses?.['m-bad'] !== undefined, true, rep.processed.map((p) => p.reason).join());
  x = await lift(r, { author: 'random-contributor', actor: 'random-contributor' }); assert.equal(x.still, true); assert.match(x.reasons, /model-pause-lift-not-maintainer/);
  x = await lift(r, { author: 'maint1', actor: 'maint1' }); assert.equal(x.still, false, 'the maintainer\'s own comment lifts');
});
test('#100: a `/warden lift-pause` comment on its own lifts nothing: the event handler ignores it (the replay check lives in `warden model-pause lift`)', async () => {
  const e = await cliEnv(); const ev = join(e.dir, 'ev.json');
  const { writeFileSync } = await import('node:fs'); writeFileSync(ev, JSON.stringify({ action: 'created', issue: { number: 2 }, comment: { id: 99, body: '/warden lift-pause m-bad report-x.json', user: { login: 'maint1' } } }));
  const r = await e.json('event', 'handle', '--event-path', ev); assert.equal(r.code, 0, r.out); assert.equal(r.data.ignored, 'model-pause-lift');
});

// ---- (1) the Retro flag
test('#100: a model pause is a Retro flag: gathered from the control ledger whatever the window, citable by id, evidence on its own, and written into every report by code', async (t) => {
  const { r } = await setup(); await pauseIt(r, 'm-bad'); await r.writer().drain();
  const home = mkdtempSync(join(tmpdir(), 'warden-retro-flag-')); t.after(() => rmSync(home, { recursive: true, force: true }));
  const st = InstanceStorage.open(home, REPO, { create: true });
  const p = await gatherRetro(st, r.world.view('operator'), { now: NOW0 + 400 * 86_400_000, windowDays: 30, controlIssue: r.control });
  assert.deepEqual(p.pauses.map((m) => [m.id, m.model, m.trigger]), [['m1', 'm-bad', 'unresolved-citation']]); assert.deepEqual(p.escapes, [], 'the control ledger is not an escape');
  assert.equal(packetIds(p).has('m1'), true); assert.equal(hasEvidence(p), true, 'a pause alone is evidence');
  assert.equal(validateRetro({ proposals: [{ id: 'p1', category: 'rule', title: 't', rationale: 'r', evidence: ['m1'], example: 'x', validation: 'v', scope: 's' }] }, p), null);
  const report = renderRetroReport(p, { kind: 'no-change', notice: '', output: { noChange: { reason: 'quiet' }, proposals: [] }, needsMaintainer: [] }, NOW0);
  assert.match(report, /Retro flag, auto-merge paused for `m-bad`/); assert.match(report, /1 model pause\(s\)/);
  assert.match(renderRetroReport(p, { kind: 'no-data', notice: 'none', needsMaintainer: [] }, NOW0), /Retro flag, auto-merge paused for `m-bad`/);
  const none = await gatherRetro(st, r.world.view('operator'), { now: NOW0, controlIssue: undefined }); assert.deepEqual(none.pauses, []);
});

// ---- (6) every consumer that enumerates ledgers ignores the control issue's ledger
const withControl = async () => { const { r, n } = await setup(); await pauseIt(r, 'm-bad'); await r.writer().drain(); const { l } = await ledgerOf(r, r.control); assert.equal(isControlLedger(l), true); assert.equal(l.control, true); return { r, n }; };
test('control ledger: the writer marks it, and a ledger that carries pauses is one even without the mark', () => {
  assert.equal(isControlLedger(newLedger(REPO, 1, 'issue')), false); assert.equal(isControlLedger({ ...newLedger(REPO, 1, 'issue'), modelPauses: {} }), true); assert.equal(isControlLedger(null), false);
  assert.equal(pauseIntent({ repo: REPO, controlIssue: 3, model: 'm', trigger: 't', reason: 'r', now: 0 }).item, 3);
});
test('consumer planSweep: the control issue is never planned for, even decades on and with no skip set', async () => {
  const { r } = await withControl(); assert.deepEqual((await planSweep(r.world.view('x'), r.cfg, { now: r.world.now() + 4000 * 24 * 3600_000 })).filter((f) => f.item === r.control), []);
});
test('consumer planReconcile: the control issue is never reconciled, with label projection on and no skip set', async () => {
  const { r } = await withControl(); const cfg = { ...r.cfg, labels: { ...r.cfg.labels, projection: true } };
  assert.deepEqual((await planReconcile(r.world.view('x'), cfg)).filter((f) => f.item === r.control), []);
  const bare = { ...r.cfg, labels: { ...r.cfg.labels, projection: true } }; const marked = await ledgerOf(r, r.control); marked.l.control = undefined; delete marked.l.control;
  assert.deepEqual((await planReconcile(r.world.view('x'), bare)).filter((f) => f.item === r.control), []);
});
test('consumer planClaims: a claim comment on the control issue is never taken, with no skip set', async () => {
  const { r } = await withControl(); const { c, l } = await ledgerOf(r, r.control); l.state = 'ready'; await r.world.view(WRITER).updateComment(c.id, encodeLedger(l));
  await r.world.view('contrib1').createComment(r.control, '/warden claim');
  assert.deepEqual((await planClaims(r.world.view('x'), r.cfg)).found.filter((f) => f.item === r.control), []);
});
test('consumer intakeDryRun: the control issue gets no proposal at all (it is instance storage, not an item to adopt)', async () => {
  const { r } = await withControl(); const out = await intakeDryRun(r.world.view('x'), r.cfg); assert.deepEqual(('proposals' in out ? out.proposals : []).filter((p: { item: number }) => p.item === r.control), []);
});
test('consumer adoption inventory: the control issue is never offered for adoption, with no skip set', async () => {
  const { r } = await withControl(); const inv = await inventory(r.world.view('x'), r.cfg, { now: r.world.now() }); assert.deepEqual(inv.items.filter((i) => i.item === r.control), []);
});
test('consumer discord card sync: nothing is read from the control ledger', async () => {
  const { r } = await withControl(); const posted: unknown[] = [];
  const rep = await syncCards({ store: r.world.view('x'), gateway: { post: async (_c: string, card: unknown) => { posted.push(card); return { messageId: 'm' }; }, edit: async () => {} } as never, channelId: 'c', repo: REPO, kv: { read: () => ({}), write: () => {} }, now: r.world.now(), dryRun: false, mentionable: new Set() });
  assert.deepEqual(posted, []); assert.deepEqual(rep.posted, []);
});
test('consumer triage scan: the control issue (a needs-triage issue ledger by construction) is never a candidate, with no skip set', async () => {
  const { r } = await withControl(); const { l } = await ledgerOf(r, r.control); assert.equal(l.state, 'needs-triage');
  const out = await eligibleIssues(r.world.view('x'), { kvFor: () => ({ read: () => undefined, write: () => {} }) as never, cfg: { maxAttempts: 3 } as never, maintainers: ['maint1'] });
  assert.deepEqual(out.cands.filter((c) => c.item === r.control), []); assert.deepEqual(out.skipped.filter((c) => c.item === r.control), []);
});
test('consumers status and metrics (CLI): the control issue is not an open item, not a state count, not an invalid ledger', async () => {
  const e = await cliEnv();
  pauseModel(fileModelPauseKV(InstanceStorage.open(e.home, 'acme/widgets', { create: false })), { model: 'm-bad', trigger: 't', reason: 'r', now: e.clock.now }); assert.equal((await e.json('model-pause', 'migrate', '--drain')).code, 0);
  const s = await e.json('status'); assert.equal(s.code, 0, s.out); assert.equal(s.out.includes('invalid-ledger'), false); assert.equal(s.out.includes('needs-triage'), false, 'the control ledger state is not reported as work');
  const m = await e.json('metrics'); assert.equal(m.code, 0, m.out); assert.equal(m.out.includes('issue:needs-triage'), false, 'the control ledger is not counted as an open item');
});

// ---- model family: a pause keyed by the family named in the model's profile
const FAM = { mode: 'live', runtime: { modelPool: ['m-bad', 'm-sib', 'm-other'], profiles: { 'm-bad': { family: 'fam-a' }, 'm-sib': { family: 'fam-a' } } } };
const famSetup = async (o: { writer?: string; reviewer?: string; paused?: string }) => {
  const r = rig(FAM); const n = r.world.addIssue({ isPr: true, title: 'docs fix', author: 'contrib1' });
  r.world.issues.get(n)!.pull = { head: 'headaaaa0000', base: 'basebbbb0000', ci: 'passing', files: [{ path: 'docs/guide.md', status: 'modified' }] };
  await r.world.view('x').addLabel(n, 'warden:merge-ready');
  const l = newLedger(REPO, n, 'pr'); l.state = 'merge-ready'; l.facets = { risk: 'low', workKind: 'documentation' }; if (o.writer) l.writerModel = o.writer;
  await r.world.view(WRITER).createComment(n, encodeLedger(l));
  await r.send({ kind: 'review-record', item: n, itemKind: 'pr', origin: 'ai', actor: 'warden-reviewer', payload: { head: 'headaaaa0000', base: 'basebbbb0000', verdict: 'no findings', severities: [], policyDigest: r.policy.digest, provenance: { tier: 'local-unverified', endpoint: '127.0.0.1:1', model: o.reviewer ?? 'm-good', harness: 'opencode 2.2.7' } } });
  if (o.paused) { await pauseIt(r, o.paused); await r.writer({ env: 'mac' }).drain(); }
  await request(r, n); const rep = await r.writer({ env: 'actions' }).drain(); return { r, n, reasons: rep.processed.map((p) => p.reason ?? '').join(' | ') };
};
test('family: a pause raised by a model with a family is recorded under the family, and blocks every model that shares it, as writer or as reviewer', async () => {
  const w = await famSetup({ writer: 'm-sib', paused: 'm-bad' }); const { l } = await ledgerOf(w.r, w.r.control);
  assert.deepEqual(Object.keys(l.familyPauses ?? {}), ['fam-a']); assert.equal(l.modelPauses, undefined); assert.equal(l.familyPauses!['fam-a'].model, 'm-bad');
  assert.equal(merged(w.r, w.n), false); assert.match(w.reasons, /paused for m-sib \(its family fam-a is paused, raised by m-bad\), which wrote this pull request/);
  const v = await famSetup({ writer: 'm-other', reviewer: 'm-sib', paused: 'm-bad' }); assert.equal(merged(v.r, v.n), false); assert.match(v.reasons, /m-sib .*family fam-a.*which reviewed/);
  const o = await famSetup({ writer: 'm-other', reviewer: 'm-good', paused: 'm-bad' }); assert.equal(merged(o.r, o.n), true, 'a model outside the family still merges');
});
test('family: a model with no family is paused by its exact id only, and that does not touch a family', async () => {
  const a = await famSetup({ writer: 'm-other', paused: 'm-other' }); const { l } = await ledgerOf(a.r, a.r.control);
  assert.deepEqual(Object.keys(l.modelPauses ?? {}), ['m-other']); assert.equal(l.familyPauses, undefined); assert.equal(merged(a.r, a.n), false);
  const b = await famSetup({ writer: 'm-sib', paused: 'm-other' }); assert.equal(merged(b.r, b.n), true, 'a pause on an exact id does not pause a family member');
  const c = await famSetup({ writer: 'm-sib', paused: 'm-bad' }); assert.equal(merged(c.r, c.n), false);
});
test('family: recording is idempotent per family; the family comes from the writer\'s trusted config, not from the intent', async () => {
  const { r } = await setup(); void r; const f = rig(FAM);
  await f.send({ kind: 'model-pause', item: f.control, itemKind: 'issue', origin: 'deterministic', actor: 'warden-implement', payload: { model: 'm-other', family: 'fam-a', trigger: 't', reason: 'forged family' } });
  await pauseIt(f, 'm-bad'); await pauseIt(f, 'm-sib'); await f.writer().drain(); const { l } = await ledgerOf(f, f.control);
  assert.deepEqual(Object.keys(l.modelPauses ?? {}), ['m-other'], 'a family named in the intent is ignored'); assert.deepEqual(Object.keys(l.familyPauses ?? {}), ['fam-a']); assert.equal(l.familyPauses!['fam-a'].model, 'm-bad', 'the first record is kept');
});
test('family: a family is lifted by the maintainer\'s own comment naming the family; lifting a member by id does not lift the family', async () => {
  const { r } = await (async () => { const r = rig(FAM); await pauseIt(r, 'm-bad'); await r.writer().drain(); return { r }; })();
  const send = async (payload: Record<string, unknown>, text: string, author = 'maint1') => { const cm = await r.world.view(author).createComment(r.control, text); await r.send({ kind: 'model-pause-lift', item: r.control, itemKind: 'issue', origin: 'maintainer', actor: author, payload, source: { kind: 'gh-comment', id: String(cm.id), observedAt: cm.createdAt } }); const rep = await r.writer().drain(); return rep.processed.map((p) => p.reason ?? '').join(' | '); };
  assert.match(await send({ model: 'm-sib', replay: 'x' }, '/warden lift-pause m-sib x'), /model-pause-lift-not-paused/); assert.deepEqual(Object.keys((await ledgerOf(r, r.control)).l.familyPauses ?? {}), ['fam-a']);
  assert.match(await send({ family: 'fam-a', replay: 'x' }, '/warden lift-pause family:fam-a x', 'random-contributor'), /model-pause-lift-not-maintainer/);
  assert.match(await send({ family: 'fam-b', replay: 'x' }, '/warden lift-pause family:fam-b x'), /model-pause-lift-not-paused/);
  await send({ family: 'fam-a', replay: 'x' }, '/warden lift-pause family:fam-a x'); const { l } = await ledgerOf(r, r.control); assert.equal(l.familyPauses, undefined);
});
test('family: the profile accepts a family and rejects one that is not a plain word; it changes no request digest', async () => {
  const { loadWarden } = await import('../src/config/load.ts'); const { mkdirSync, writeFileSync } = await import('node:fs'); const { effectiveProfile, profileDigest } = await import('../src/config/profile.ts');
  const load = (fam: string) => { const d = mkdtempSync(join(tmpdir(), 'fam-')); mkdirSync(join(d, '.github')); writeFileSync(join(d, '.github/warden.yml'), `schemaVersion: 1\nrepository: a/b\nmaintainers: [m]\nruntime:\n  modelPool: [q]\n  profiles:\n    q:\n      family: ${fam}\n      window: {context: 4096}\n`); return loadWarden(d); };
  const ok = load('qwen'); assert.ok(ok.ok, ok.errors.join(';')); assert.equal(ok.value!.runtime.profiles.q.family, 'qwen');
  const bad = load('"two words"'); assert.equal(bad.ok, false);
  const withFam = effectiveProfile(ok.value!, 'q')!; assert.deepEqual(withFam, { window: { context: 4096 } }); assert.equal(profileDigest(withFam), profileDigest({ window: { context: 4096 } }));
});
test('family: `warden model-pause list|lift` show and accept both the id and the family, and the replay of the model that raised the pause is the one required', async () => {
  const e = await cliEnv(); const { readFileSync, writeFileSync, mkdirSync } = await import('node:fs');
  writeFileSync(join(e.repo, '.github/warden.yml'), readFileSync(join(e.repo, '.github/warden.yml'), 'utf8') + '\nruntime:\n  modelPool: [m-bad, m-sib]\n  profiles:\n    m-bad: {family: fam-a}\n    m-sib: {family: fam-a}\n');
  const st = InstanceStorage.open(e.home, 'acme/widgets', { create: false });
  pauseModel(fileModelPauseKV(st), { model: 'm-bad', trigger: 'unresolved-citation', reason: 'r', now: Date.parse('2026-12-01T00:00:00Z') }); assert.equal((await e.json('model-pause', 'migrate', '--drain')).code, 0);
  const list = await e.json('model-pause', 'list'); assert.deepEqual(list.data.paused.map((p: { model: string; family?: string }) => [p.model, p.family]), [['m-bad', 'fam-a']]); assert.match((await e.run('model-pause', 'list')).out, /family fam-a \(raised by m-bad\)/);
  const rep = (model: string) => { mkdirSync(st.path('replay'), { recursive: true }); writeFileSync(st.path('replay', 'report-2026-12-02T10-00-00-000Z.json'), JSON.stringify({ model, synthetic: false, qualification: { qualified: true, reasons: [], thresholds: {} }, validation: [], rejected: [], metrics: {}, set: 's', curatedBy: 'c', prs: 20, issues: 20, results: [], cases: 40, activation: 'x' })); };
  assert.notEqual((await e.json('model-pause', 'lift', '--as', 'maint1')).code, 0, 'neither --model nor --family');
  assert.notEqual((await e.json('model-pause', 'lift', '--model', 'm-sib', '--family', 'fam-a', '--as', 'maint1')).code, 0, 'both');
  rep('m-sib'); const wrong = await e.json('model-pause', 'lift', '--family', 'fam-a', '--as', 'maint1'); assert.notEqual(wrong.code, 0); assert.match(wrong.out, /no replay of m-bad is on record/, 'a replay of a sibling does not qualify the model that raised the pause');
  rep('m-bad'); const ok = await e.json('model-pause', 'lift', '--model', 'm-sib', '--as', 'maint1', '--drain'); assert.equal(ok.code, 0, ok.out); assert.deepEqual(ok.data.family, 'fam-a');
  assert.deepEqual((await e.json('model-pause', 'list')).data.paused, []);
});

// ---- W-61 (#121, ADR 0022): a model's identity is the endpoint, the model id and the version or digest the endpoint reports; a new or changed identity pauses the model
const idCore = (r: Rig, o: Partial<Parameters<typeof identityIntent>[0]> = {}) => identityIntent({ repo: REPO, controlIssue: r.control, endpointId: 'e1', endpoint: '127.0.0.1:9999', model: 'm-new', version: 'sha256:aaa', source: 'reported', now: r.world.now(), ...o });
const sendId = async (r: Rig, o: Partial<Parameters<typeof identityIntent>[0]> = {}) => { await r.send(idCore(r, o)); const rep = await r.writer().drain(); return { rep, reasons: rep.processed.map((p) => p.reason ?? '').join(' | ') }; };
test('W-61: the first identity seen for a model on an endpoint is recorded and pauses the model with trigger new-identity, naming the identity', async () => {
  const r = rig({ mode: 'live' }); await sendId(r); const { l } = await ledgerOf(r, r.control);
  assert.equal(isControlLedger(l), true); assert.deepEqual(Object.keys(l.modelIdentities ?? {}), ['e1|m-new']);
  const id = l.modelIdentities!['e1|m-new']; assert.deepEqual([id.endpointId, id.endpoint, id.model, id.version, id.source], ['e1', '127.0.0.1:9999', 'm-new', 'sha256:aaa', 'reported']); assert.ok(Number.isFinite(Date.parse(id.at)));
  const p = l.modelPauses!['m-new']; assert.equal(p.trigger, 'new-identity'); assert.match(p.reason, /model m-new on endpoint e1 \(127\.0\.0\.1:9999\) has not qualified on replay under this identity \(version sha256:aaa\)/);
  const none = rig({ mode: 'live' }); await sendId(none, { version: undefined, source: 'none' }); const q = (await ledgerOf(none, none.control)).l;
  assert.match(q.modelPauses!['m-new'].reason, /\(no version or digest reported\)/); assert.equal(q.modelIdentities!['e1|m-new'].version, undefined); assert.equal(q.modelIdentities!['e1|m-new'].source, 'none');
});
test('W-61: the same identity again changes nothing, and a pause a maintainer lifted in between does not come back', async () => {
  const r = rig({ mode: 'live' }); await sendId(r); const first = (await ledgerOf(r, r.control)).l;
  await sendId(r, { now: r.world.now() + 60_000 }); const again = (await ledgerOf(r, r.control)).l;
  assert.deepEqual(again.modelIdentities, first.modelIdentities); assert.deepEqual(again.modelPauses, first.modelPauses);
  delete again.modelPauses; const { c } = await ledgerOf(r, r.control); await r.world.view(WRITER).updateComment(c.id, encodeLedger(again));
  await sendId(r, { now: r.world.now() + 120_000 }); assert.equal((await ledgerOf(r, r.control)).l.modelPauses, undefined, 'a known identity does not pause again');
});
test('W-61: a changed version, host or source replaces the record and pauses with trigger identity-changed, naming the old and the new', async () => {
  for (const [change, want] of [[{ version: 'sha256:bbb' }, /sha256:aaa.*sha256:bbb/], [{ endpoint: '10.0.0.5:8080' }, /127\.0\.0\.1:9999.*10\.0\.0\.5:8080/], [{ version: undefined, source: 'none' as const }, /sha256:aaa.*no version or digest/]] as const) {
    const r = rig({ mode: 'live' }); await sendId(r); const { c, l } = await ledgerOf(r, r.control); delete l.modelPauses; await r.world.view(WRITER).updateComment(c.id, encodeLedger(l));   // as if the first pause had been lifted
    await sendId(r, { ...change, now: r.world.now() + 60_000 }); const after = (await ledgerOf(r, r.control)).l;
    assert.equal(after.modelPauses!['m-new'].trigger, 'identity-changed'); assert.match(after.modelPauses!['m-new'].reason, want);
    const rec = after.modelIdentities!['e1|m-new']; assert.equal(rec.version, 'version' in change ? change.version : 'sha256:aaa'); assert.equal(rec.endpoint, 'endpoint' in change ? change.endpoint : '127.0.0.1:9999');
  }
  const k = rig({ mode: 'live' }); await sendId(k); await sendId(k, { version: 'sha256:bbb', now: k.world.now() + 1000 }); assert.equal((await ledgerOf(k, k.control)).l.modelPauses!['m-new'].trigger, 'new-identity', 'an existing pause keeps its first record');
});
test('W-61: only a deterministic intent on the control issue with a well-formed payload is recorded; everything else is refused and writes nothing', async () => {
  const r = rig({ mode: 'live' }); const other = r.world.addIssue({ title: 'some issue' });
  const good = { endpointId: 'e1', endpoint: 'h:1', model: 'm-new', version: 'v1', source: 'reported' };
  const send = (c: Record<string, unknown>) => r.send({ kind: 'model-identity', item: r.control, itemKind: 'issue', origin: 'deterministic', actor: 'warden-run', payload: good, ...c });
  await send({ origin: 'ai' }); await send({ origin: 'maintainer' }); await send({ item: other });
  for (const bad of [{ ...good, model: 'unknown' }, { ...good, model: '' }, { ...good, endpointId: '' }, { ...good, endpoint: 5 }, { ...good, source: 'guessed' }, { ...good, version: 5 }, { ...good, source: 'none' }, { ...good, version: undefined }, { ...good, version: '' }]) await send({ payload: bad });
  const rep = await r.writer().drain(); const reasons = rep.processed.map((p) => p.reason ?? '').join(' | ');
  assert.match(reasons, /model-identity-origin/); assert.match(reasons, /model-identity-not-control-issue/); assert.match(reasons, /model-identity-unattributed/); assert.match(reasons, /model-identity-malformed/);
  const l = (await ledgerOf(r, r.control).catch(() => null))?.l; assert.equal(l?.modelIdentities, undefined); assert.equal(l?.modelPauses, undefined);
});
test('W-61: a model with a family pauses its family, and the merge gate then blocks a pull request that model wrote', async () => {
  const f = rig(FAM); await sendId(f, { model: 'm-bad' }); const { l } = await ledgerOf(f, f.control);
  assert.deepEqual(Object.keys(l.familyPauses ?? {}), ['fam-a']); assert.equal(l.familyPauses!['fam-a'].trigger, 'new-identity'); assert.equal(l.modelPauses, undefined); assert.deepEqual(Object.keys(l.modelIdentities ?? {}), ['e1|m-bad']);
});
test('W-61: after a new-identity pause the gate reports the model, and a merge request for its pull request is refused; the intent is applied before a merge decision that sits ahead of it in the inbox', async () => {
  const { r, n } = await setup(); await record(r, n); await factoryOwned(r, n, 'm-new');
  await request(r, n); await r.send(idCore(r));                       // inbox order: merge request first, identity second
  const rep = await r.writer().drain(); assert.equal(merged(r, n), false); assert.match(rep.processed.map((p) => p.reason ?? '').join(' | '), /auto-merge is paused for m-new, which wrote this pull request \(model m-new on endpoint e1/);
  const { l } = await ledgerOf(r, r.control); assert.match(pauseBlocks(ledgerPauseKV(l), { writer: 'm-new', reviewers: ['m-good'] }).join(' '), /paused for m-new/); assert.deepEqual(pauseBlocks(ledgerPauseKV(l), { writer: 'm-other', reviewers: ['m-good'] }), []);
});
test('W-61: identityIntent is a deterministic model-identity intent on the control issue whose source id comes from the identity values', () => {
  const a = identityIntent({ repo: REPO, controlIssue: 3, endpointId: 'e1', endpoint: 'h:1', model: 'm', version: 'v1', source: 'reported', now: 0 }); const b = identityIntent({ repo: REPO, controlIssue: 3, endpointId: 'e1', endpoint: 'h:1', model: 'm', version: 'v1', source: 'reported', now: 99_000 });
  assert.deepEqual([a.kind, a.item, a.itemKind, a.origin], ['model-identity', 3, 'issue', 'deterministic']); assert.equal(a.source.id, b.source.id);
  for (const o of [{ version: 'v2' }, { endpoint: 'h:2' }, { model: 'n' }, { endpointId: 'e2' }, { version: undefined, source: 'none' as const }]) assert.notEqual(identityIntent({ repo: REPO, controlIssue: 3, endpointId: 'e1', endpoint: 'h:1', model: 'm', version: 'v1', source: 'reported', now: 0, ...o }).source.id, a.source.id);
});
