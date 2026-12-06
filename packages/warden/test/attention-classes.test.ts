import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { loadOrders } from '../src/config/load.ts';
import type { AttentionClassCfg, Orders } from '../src/config/load.ts';
import { validateEffective } from '../src/config/policy.ts';
import { buildPolicy } from '../src/config/snapshot.ts';
import { evaluateMerge } from '../src/merge/gates.ts';
import type { MergeInput } from '../src/merge/gates.ts';
import { attentionFloors, attentionFor, attentionOutcome, isTrustedSource } from '../src/verify/attention.ts';
import { renderDecisionCard } from '../src/factory/decision-card.ts';
import { gatherDigest, readDigestMark, renderDigest, runDigest } from '../src/retro/digest.ts';
import { prepareRetroBranch } from '../src/retro/slice.ts';
import { LocalOutboxPublisher } from '../src/implement/publishers.ts';
import { cliEnv } from './cli-env.ts';
import { InstanceStorage } from '../src/storage/instance.ts';
import { newLedger } from '../src/state/model.ts';
import type { ApprovalRec } from '../src/state/model.ts';
import { encodeLedger, parseLedger, LEDGER_MARK } from '../src/writer/protocol.ts';
import type { PullInfo } from '../src/github/store.ts';
import { ORDERS, REPO, WRITER, rig, wardenCfg } from './helpers.ts';
import type { Rig } from './helpers.ts';

/** ADR 0020 (W-59): attention classes in `.github/ORDERS.yaml`. `read-before` floors at a maintainer decision with the full diff on the card; `read-after` changes no eligibility for a trusted source and goes into a digest
 *  built from ledger records; `evidence-only` is today's behavior. A boundary class wins. An unread digest never pauses work, and `evidence-only` never weakens a merge gate. */
const cls = (name: string, mode: AttentionClassCfg['mode'], ...paths: string[]): AttentionClassCfg => ({ name, mode, paths });
const withAttention = (...a: AttentionClassCfg[]): Orders => ({ ...ORDERS, attention: a });
const S = (origin: 'contributor' | 'factory' | 'automation', author = 'someone') => ({ origin, author, maintainers: ['maint1', 'maint2'] });
const NOW = Date.parse('2026-11-18T12:00:00Z');

// ---------- the file ----------
test('ORDERS.yaml: attention classes are optional, validated, and none exist until the maintainer names them', () => {
  const dir = mkdtempSync(join(tmpdir(), 'warden-attn-')); try {
    const src = (text: string) => ({ describe: () => 'ORDERS.yaml', read: (rel: string) => (rel.endsWith('ORDERS.yaml') ? text : null) });
    const ok = loadOrders(src(stringify({ schemaVersion: 1, programs: [] }))); assert.equal(ok.ok, true); assert.equal(ok.value!.attention, undefined, 'no paths are in a class by default');
    const shipped = loadOrders(src(readFileSync(new URL('../templates/ORDERS.yaml', import.meta.url), 'utf8'))); assert.equal(shipped.ok, true); assert.equal(shipped.value!.attention, undefined);
    const good = loadOrders(src(stringify({ schemaVersion: 1, programs: [], attention: [{ name: 'core', mode: 'read-before', paths: ['src/core/'] }, { name: 'html', mode: 'evidence-only', paths: ['src/export/**'], description: 'not read' }] })));
    assert.equal(good.ok, true, good.errors.join('; ')); assert.equal(good.value!.attention!.length, 2);
    for (const [why, bad] of [['unknown mode', { name: 'a', mode: 'read-never', paths: ['x/'] }], ['no paths', { name: 'a', mode: 'read-after', paths: [] }], ['no mode', { name: 'a', paths: ['x/'] }], ['bad name', { name: 'A b', mode: 'read-after', paths: ['x/'] }], ['stray key', { name: 'a', mode: 'read-after', paths: ['x/'], weight: 3 }]] as const)
      assert.equal(loadOrders(src(stringify({ schemaVersion: 1, programs: [], attention: [bad] }))).ok, false, why);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('validateEffective: two attention classes with one name is an error', () => {
  const dup = validateEffective(wardenCfg(), withAttention(cls('core', 'read-before', 'a/'), cls('core', 'read-after', 'b/')));
  assert.ok(dup.some((f) => f.level === 'error' && f.code === 'orders.attention-duplicate'));
  assert.ok(!validateEffective(wardenCfg(), withAttention(cls('core', 'read-before', 'a/'), cls('docs', 'read-after', 'b/'))).some((f) => f.code === 'orders.attention-duplicate'));
});

// ---------- classification ----------
test('classification: modes, strictest mode wins for one path, boundary wins over every attention class, trusted vs not trusted', () => {
  const files = [{ path: 'src/core/loop.ts' }, { path: 'src/ui/page.ts' }, { path: 'src/export/html.ts' }, { path: 'docs/a.md' }];
  const classes = [cls('core', 'read-before', 'src/core/'), cls('ui', 'read-after', 'src/ui/'), cls('export', 'evidence-only', 'src/export/'), cls('everything', 'read-after', 'src/**')];
  const t = attentionOutcome(files, classes, S('factory'));
  assert.deepEqual(t.before.map((h) => h.path), ['src/core/loop.ts'], 'read-before beats the read-after class that also names the path');
  assert.deepEqual(t.after.map((h) => `${h.class}:${h.path}`), ['ui:src/ui/page.ts', 'everything:src/export/html.ts'], 'read-after beats evidence-only for one path');
  assert.deepEqual([t.fullReview, t.evidenceOnly], [[], []]);
  const u = attentionOutcome(files, classes, S('contributor')); assert.deepEqual(u.after, [], 'read-after of an untrusted source is not light'); assert.deepEqual(u.fullReview.map((h) => h.path), ['src/ui/page.ts', 'src/export/html.ts']);
  assert.deepEqual(attentionOutcome(files, classes, S('automation')).after.length, 2, 'a verified automation identity is a trusted source');
  assert.deepEqual(attentionOutcome(files, undefined, S('factory')), { before: [], after: [], fullReview: [], evidenceOnly: [] }); assert.deepEqual(attentionOutcome(files, [], S('contributor')).before, []);
  // boundary wins: migrations/ is a default boundary class, so an attention class on it never claims the path
  const withBoundary = attentionFor([{ path: 'migrations/001.sql', status: 'modified' }, { path: 'src/core/x.ts', status: 'modified' }], [cls('db', 'read-before', 'migrations/'), cls('core', 'read-before', 'src/core/')], undefined, S('factory'));
  assert.deepEqual(withBoundary.before.map((h) => h.path), ['src/core/x.ts']);
  assert.deepEqual(attentionFloors(attentionOutcome(files, [cls('ui', 'read-after', 'src/ui/'), cls('export', 'evidence-only', 'src/export/')], S('factory'))), [], 'read-after (trusted) and evidence-only never floor');
});

// ---------- merge gate ----------
const policyFor = (o: Orders) => buildPolicy(wardenCfg(), o);
const pull = (files: PullInfo['files'], author = 'contrib1'): PullInfo => ({ merged: false, approvals: [], number: 7, head: 'headaaaa0000', base: 'basebbbb0000', title: 't', author, draft: false, state: 'open', ci: 'passing', files });
const input = (orders: Orders, files: PullInfo['files'], o: { author?: string; mutate?: (i: MergeInput) => void; findings?: Array<'blocker' | 'major' | 'minor' | 'nit'> } = {}): MergeInput => {
  const policy = policyFor(orders); const l = newLedger(REPO, 7, 'pr'); l.state = 'merge-ready'; l.facets = { risk: 'low', workKind: 'documentation' };
  const p = pull(files, o.author);
  const i: MergeInput = { ledger: l, pull: p, review: { head: p.head, severities: o.findings ?? [], policyDigest: policy.digest }, gates: { blocker: true, major: true, minor: true, nit: true }, policy,
    rules: { requiredApprovals: 0, approvals: [], appLogin: 'warden-app[bot]', factoryLogins: ['warden-factory'] }, automationLogins: ['dependabot[bot]'], hold: false, stopped: false, now: NOW, policyDigest: policy.digest };
  o.mutate?.(i); return i;
};
const approved = (i: MergeInput): ApprovalRec => ({ id: 'apr_1', type: 'action', action: 'merge', binding: { revision: '', policyDigest: i.policyDigest, evidenceDigest: '' }, bindingDigest: 'x', requestedBy: 'agent', requestedAt: '2026-11-18T10:00:00Z', expiresAt: '2026-11-19T10:00:00Z', status: 'approved', decidedBy: 'maint1', decidedAt: '2026-11-18T11:00:00Z' });
const DOC = [{ path: 'docs/guide.md', status: 'modified' }]; const CORE = [{ path: 'docs/core/design.md', status: 'modified' }];
const verdict = (i: MergeInput) => { const v = evaluateMerge(i); return v.action === 'merge' ? { action: v.action, via: v.via } : { action: v.action, reasons: v.reasons }; };

test('read-before floors a merge at a maintainer decision, for any source; a recorded maintainer approval clears it like any other floor', () => {
  const orders = withAttention(cls('core', 'read-before', 'docs/core/'));
  assert.equal(evaluateMerge(input(orders, DOC)).action, 'merge', 'a path outside the class is unchanged');
  for (const author of ['contrib1', 'warden-factory', 'dependabot[bot]']) { const v = evaluateMerge(input(orders, CORE, { author })); assert.equal(v.action, 'escalate', author); assert.match((v as { reasons: string[] }).reasons.join(), /attention class core \(read-before: docs\/core\/design\.md\).*maintainer decision is required/); }
  const i = input(orders, CORE, { mutate: (x) => { x.ledger.approvals.a = approved(x); } }); const v = evaluateMerge(i); assert.equal(v.action, 'merge'); assert.equal((v as { via: string }).via, 'maintainer-approval');
});

test('read-after: no change to eligibility for a trusted source; a source that is not trusted gets full review (a maintainer decision)', () => {
  const orders = withAttention(cls('core', 'read-after', 'docs/core/'));
  assert.deepEqual(verdict(input(orders, CORE, { author: 'warden-factory' })), verdict(input(ORDERS, CORE, { author: 'warden-factory' })), 'factory: same verdict as with no attention classes');
  assert.equal(evaluateMerge(input(orders, CORE, { author: 'warden-factory' })).action, 'merge');
  assert.equal(evaluateMerge(input(orders, CORE, { author: 'dependabot[bot]' })).action, 'merge');
  assert.equal(evaluateMerge(input(ORDERS, CORE, { author: 'contrib1' })).action, 'merge', 'without the class a contributor docs PR is eligible today');
  const v = evaluateMerge(input(orders, CORE, { author: 'contrib1' })); assert.equal(v.action, 'escalate'); assert.match((v as { reasons: string[] }).reasons.join(), /read-after: docs\/core\/design\.md\) changed by a source that is not trusted: full review/);
});

test('boundary classes win: a path in a boundary class and an attention class gets the boundary handling, whatever the attention mode', () => {
  const wf = [{ path: 'migrations/001.sql', status: 'modified' }];
  for (const mode of ['read-before', 'read-after', 'evidence-only'] as const) {
    const v = evaluateMerge(input(withAttention(cls('db', mode, 'migrations/')), wf, { author: 'warden-factory' })) as { action: string; reasons: string[] };
    assert.equal(v.action, 'escalate', mode); assert.match(v.reasons.join(), /boundary change \(database-schema\)/, mode); assert.doesNotMatch(v.reasons.join(), /attention class/, `${mode}: the boundary handling applies, not the attention floor`);
  }
});

test('evidence-only never weakens a merge gate: the verdict is identical with and without the class across blocks, waits, escalations and approvals', () => {
  const evidence = withAttention(cls('everything', 'evidence-only', '**', 'docs/', 'migrations/', '.github/'));
  const cases: Array<[string, PullInfo['files'], (i: MergeInput) => void, string?]> = [
    ['eligible docs change', DOC, () => {}], ['boundary change', [{ path: 'migrations/001.sql', status: 'modified' }], () => {}], ['removed file', [{ path: 'docs/old.md', status: 'removed' }], () => {}],
    ['workflow path (mandatory human gate)', [{ path: '.github/workflows/ci.yml', status: 'modified' }], () => {}], ['standing-order path', [{ path: '.github/ORDERS.yaml', status: 'modified' }], () => {}],
    ['open blocker', DOC, (i) => { i.review!.severities = ['blocker']; }], ['pending checks', DOC, (i) => { i.pull.ci = 'pending'; }], ['draft', DOC, (i) => { i.pull.draft = true; }], ['stop', DOC, (i) => { i.stopped = true; }], ['hold', DOC, (i) => { i.hold = true; }],
    ['no review', DOC, (i) => { i.review = null; }], ['uncertain risk', DOC, (i) => { i.ledger.facets.risk = 'uncertain'; }], ['approval required by branch rules', DOC, (i) => { i.rules.requiredApprovals = 1; }],
    ['approved boundary change', [{ path: 'migrations/001.sql', status: 'modified' }], (i) => { i.ledger.approvals.a = approved(i); }],
  ];
  for (const author of ['contrib1', 'warden-factory', 'dependabot[bot]']) for (const [name, files, mutate] of cases)
    assert.deepEqual(verdict(input(evidence, files, { author, mutate })), verdict(input(ORDERS, files, { author, mutate })), `${name} / ${author}`);
  assert.equal(evaluateMerge(input(evidence, [{ path: 'migrations/001.sql', status: 'modified' }], { author: 'warden-factory' })).action, 'escalate', 'the boundary floor stands');
  assert.equal(evaluateMerge(input(evidence, DOC, { mutate: (i) => { i.review!.severities = ['blocker']; } })).action, 'block', 'a blocker still gates');
});

// ---------- decision card ----------
test('card: read-before shows the whole diff of those paths inline, however long; read-after is named for the digest; evidence-only and boundary paths are not claimed', () => {
  const long = '@@ -1,2000 +1,2000 @@\n' + Array.from({ length: 2000 }, (_, k) => `-old line ${k}\n+new line ${k}`).join('\n');
  const files: PullInfo['files'] = [{ path: 'src/core/loop.ts', status: 'modified', patch: long }, { path: 'src/ui/page.ts', status: 'modified', patch: '@@ -1 +1 @@\n-ui old\n+ui new' }, { path: 'src/export/html.ts', status: 'modified', patch: '@@ -1 +1 @@\n-html old\n+html new' }, { path: 'migrations/001.sql', status: 'added', patch: '@@ -0,0 +1 @@\n+drop table x;' }];
  const attention = [cls('core', 'read-before', 'src/core/'), cls('ui', 'read-after', 'src/ui/'), cls('export', 'evidence-only', 'src/export/'), cls('db', 'read-before', 'migrations/')];
  const l = newLedger('acme/widgets', 7, 'pr'); l.facets = { risk: 'low', workKind: 'bug' };
  const card = (origin?: 'factory' | 'contributor') => renderDecisionCard({ repo: 'acme/widgets', pr: { ...pull(files), author: 'x' }, ledger: l, attention, source: origin ? { origin, maintainers: ['maint1'] } : undefined });
  const t = card('factory');
  assert.match(t, /Shown here because of the attention classes you named \(full diff, never a link\)/); assert.match(t, /\*\*src\/core\/loop\.ts\*\* \(core, read-before/);
  assert.ok(t.includes('-old line 1999\n+new line 1999'), 'the last line of a 2000-line diff is inline: no cut'); assert.ok(t.includes(long));
  assert.match(t, /Read after merge, in the weekly digest \(no change to eligibility\): src\/ui\/page\.ts \(ui\)/); assert.doesNotMatch(t, /ui old/); assert.doesNotMatch(t, /html old/, 'evidence-only: evidence and a link, no inline diff');
  assert.equal((t.match(/drop table x/g) ?? []).length, 1, 'the boundary file is shown once, under the boundary handling');
  const u = card('contributor'); assert.match(u, /read-after, but this source is not trusted: full review/); assert.match(u, /ui old/); assert.doesNotMatch(u, /weekly digest/);
  assert.doesNotMatch(card(undefined), /attention classes you named/, 'no origin, no attention section');
});

// ---------- merge record and digest ----------
const live = (orders: Orders) => rig({ mode: 'live', merge: { factoryLogins: ['warden-factory'] } }, orders);
async function openPr(r: Rig, o: { author: string; files: Array<{ path: string; status: string; patch?: string }>; issue?: number; title?: string }) {
  const n = r.world.addIssue({ isPr: true, title: o.title ?? 'a change', author: o.author });
  r.world.issues.get(n)!.pull = { head: 'headaaaa0000', base: 'basebbbb0000', ci: 'passing', files: o.files } as never;
  const l = newLedger(REPO, n, 'pr'); l.state = 'merge-ready'; l.facets = { risk: 'low', workKind: 'documentation' }; if (o.issue) l.linked = [o.issue];
  await r.world.view(WRITER).createComment(n, encodeLedger(l)); return n;
}
const review = (r: Rig, n: number) => r.send({ kind: 'review-record', item: n, itemKind: 'pr', origin: 'ai', actor: 'warden-reviewer', payload: { head: 'headaaaa0000', base: 'basebbbb0000', verdict: 'no findings', severities: [], policyDigest: r.policy.digest } });
const mergeIt = async (r: Rig, n: number, id = 'm' + n) => { await review(r, n); await r.send({ kind: 'merge-request', item: n, itemKind: 'pr', origin: 'deterministic', actor: 'warden-actions', payload: { expectedHead: 'headaaaa0000' }, source: { kind: 'event', id, observedAt: new Date(r.world.now()).toISOString() } }); return r.writer().drain(); };
const ledgerOf = async (r: Rig, n: number) => parseLedger((await r.world.view('x').listComments(n)).filter((c) => c.body.startsWith(LEDGER_MARK))[0].body)!;
const isMerged = (r: Rig, n: number) => r.world.issues.get(n)!.pull!.merged === true;
const PATCH = '@@ -1 +1 @@\n-the old rule\n+the new rule';

test('end to end through the writer: read-before blocks the auto-merge; a trusted read-after change merges and is recorded; a contributor read-after change does not merge', async () => {
  const orders: Orders = { ...ORDERS, attention: [cls('core', 'read-before', 'docs/core/'), cls('rules', 'read-after', 'docs/rules/')], programs: [{ name: 'docs', tasks: ['merge', 'review'], decision: 'allow', scope: { kinds: ['documentation'], paths: ['docs/**'] } }] };
  const r = live(orders);
  const before = await openPr(r, { author: 'warden-factory', files: [{ path: 'docs/core/design.md', status: 'modified', patch: PATCH }] }); await mergeIt(r, before);
  assert.equal(isMerged(r, before), false, 'read-before: not merged without a maintainer decision'); assert.equal((await ledgerOf(r, before)).state, 'merge-ready');
  const issue = r.world.addIssue({ title: 'Rules are unclear', body: 'x' });
  const after = await openPr(r, { author: 'warden-factory', issue, title: 'Clarify rules', files: [{ path: 'docs/rules/a.md', status: 'modified', patch: PATCH }, { path: 'docs/other.md', status: 'modified' }] }); const rep = await mergeIt(r, after);
  assert.ok(rep.processed.every((p) => p.result === 'applied'), JSON.stringify(rep.processed)); assert.equal(isMerged(r, after), true, 'read-after: eligibility unchanged for a trusted source');
  const l = await ledgerOf(r, after); assert.equal(l.state, 'merged'); assert.equal(l.merged!.origin, 'factory'); assert.equal(l.merged!.head, 'headaaaa0000'); assert.deepEqual(l.merged!.attention, [{ class: 'rules', paths: ['docs/rules/a.md'] }]); assert.ok(Date.parse(l.merged!.at) > 0);
  const contrib = await openPr(r, { author: 'contrib1', files: [{ path: 'docs/rules/b.md', status: 'modified', patch: PATCH }] }); await mergeIt(r, contrib);
  assert.equal(isMerged(r, contrib), false, 'read-after from a contributor: full review, so no auto-merge');
});

test('digest: lists each read-after merge once, with the diff and the linked issue; it needs no model; a second run lists nothing; dry-run writes nothing', async () => {
  const orders: Orders = { ...ORDERS, attention: [cls('rules', 'read-after', 'docs/rules/')], programs: [{ name: 'docs', tasks: ['merge', 'review'], decision: 'allow', scope: { kinds: ['documentation'], paths: ['docs/**'] } }] };
  const r = live(orders); const issue = r.world.addIssue({ title: 'Rules are unclear', body: 'x' });
  const a = await openPr(r, { author: 'warden-factory', issue, title: 'Clarify rules', files: [{ path: 'docs/rules/a.md', status: 'modified', patch: PATCH }] }); await mergeIt(r, a);
  const plain = await openPr(r, { author: 'warden-factory', title: 'Typo', files: [{ path: 'docs/typo.md', status: 'modified', patch: PATCH }] }); await mergeIt(r, plain);
  assert.equal(isMerged(r, a) && isMerged(r, plain), true);
  const home = mkdtempSync(join(tmpdir(), 'warden-digest-')); try {
    const st = InstanceStorage.open(home, REPO, { create: true }); const store = r.world.view(OPERATOR_LOGIN);
    const dry = await runDigest(st, store, { repo: REPO, now: NOW, dryRun: true }); assert.deepEqual([dry.entries, dry.items], [1, [a]]); assert.equal(existsSync(st.path('retro')), false, 'dry-run writes nothing'); assert.deepEqual(readDigestMark(st), []);
    const run = await runDigest(st, store, { repo: REPO, now: NOW }); assert.equal(run.entries, 1); assert.deepEqual(run.items, [a], 'a merged PR with no read-after path is not listed');
    const text = readFileSync(run.file!, 'utf8'); assert.equal(text, run.report);
    for (const want of [`## PR #${a}: Clarify rules`, '### Class rules', '**docs/rules/a.md**', '-the old rule\n+the new rule', `#${issue} Rules are unclear`, 'source: factory', 'Nothing waits on it', 'silence is neither approval nor disapproval']) assert.ok(text.includes(want), want);
    assert.ok(!text.includes('Typo')); assert.deepEqual(readDigestMark(st), [a]);
    assert.equal((await runDigest(st, store, { repo: REPO, now: NOW + 1000 })).entries, 0, 'each merged PR is listed once'); assert.equal(readdirSync(st.path('retro')).filter((f) => f.startsWith('digest-') && f.endsWith('.md')).length, 1);
    const b = await openPr(r, { author: 'warden-factory', title: 'More rules', files: [{ path: 'docs/rules/c.md', status: 'modified', patch: PATCH }] }); await mergeIt(r, b);
    const second = await runDigest(st, store, { repo: REPO, now: NOW + 2000 }); assert.deepEqual(second.items, [b]); assert.deepEqual(readDigestMark(st), [a, b]);
    assert.equal(renderDigest([], { repo: REPO, now: NOW }).includes('0 merged pull request(s)'), true);
  } finally { rmSync(home, { recursive: true, force: true }); }
});
const OPERATOR_LOGIN = 'maint1';

test('an unread digest never pauses work: any number of unlisted read-after merges leaves the next eligible PR merging, and no decision path reads the digest or its mark', async () => {
  const orders: Orders = { ...ORDERS, attention: [cls('rules', 'read-after', 'docs/rules/')], programs: [{ name: 'docs', tasks: ['merge', 'review'], decision: 'allow', scope: { kinds: ['documentation'], paths: ['docs/**'] } }] };
  const r = live(orders); const done: number[] = [];
  for (let k = 0; k < 6; k++) { const n = await openPr(r, { author: 'warden-factory', files: [{ path: `docs/rules/r${k}.md`, status: 'modified', patch: PATCH }] }); await mergeIt(r, n); assert.equal(isMerged(r, n), true, `PR ${k} merged although ${k} earlier digest entries were never listed`); done.push(n); }
  assert.equal((await gatherDigest(r.world.view(OPERATOR_LOGIN), [])).length, 6, 'all six are waiting in the digest, unread');
  // Structural: only the digest module, the Retro command that sends it, and the ledger record writer touch the digest; merge gates, the writer's reducer, sweep and approvals never do.
  const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  for (const f of ['merge/gates.ts', 'writer/reduce.ts', 'writer/writer.ts', 'sweep/clocks.ts', 'sweep/derive.ts', 'approvals/approvals.ts', 'tasks/registry.ts', 'config/policy.ts', 'verify/attention.ts']) assert.doesNotMatch(src(f), /retro\/digest|digest-mark|gatherDigest|runDigest|readDigestMark/, f);
});

test('the digest goes out like the retro report: its own branch and report file in the outbox, named by date and time so two digests in a day never collide', async () => {
  const d = mkdtempSync(join(tmpdir(), 'warden-digest-branch-')); try {
    const src = join(d, 'src'); mkdirSync(src); const g = (...a: string[]) => spawnSync('git', ['-C', src, ...a], { encoding: 'utf8' });
    spawnSync('git', ['init', '-q', '-b', 'main', src]); writeFileSync(join(src, 'a.txt'), 'x'); g('add', '.'); g('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init'); const sha = g('rev-parse', 'HEAD').stdout.trim();
    const out = await prepareRetroBranch({ source: src, baseSha: sha, report: 'digest text', now: NOW, author: { name: 'warden', email: 'w@x.invalid' }, publisher: new LocalOutboxPublisher(join(d, 'outbox.git')), workRoot: join(d, 'work'), kind: 'digest' });
    assert.equal(out.branch, 'warden/digest-2026-11-18T12-00-00-000Z');
    assert.equal(spawnSync('git', ['--git-dir', join(d, 'outbox.git'), 'diff', '--name-only', sha, out.branch], { encoding: 'utf8' }).stdout.trim(), 'docs/retro/DIGEST-2026-11-18T12-00-00-000Z.md');
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('warden run --task retro sends the digest with Retro, even when the model run has no evidence to read; a second run lists nothing; the dry run writes nothing', async (t) => {
  const e = await cliEnv(); t.after(() => rmSync(e.dir, { recursive: true, force: true }));
  await e.sim('sim', 'issue', '--title', 'Clarify rules', '--pr', 'true');   // #3
  const l = newLedger('acme/widgets', 3, 'pr'); l.state = 'merged'; l.merged = { at: '2026-11-18T10:00:00.000Z', head: 'a'.repeat(40), origin: 'factory', attention: [{ class: 'rules', paths: ['docs/rules/a.md'] }] };
  assert.equal((await e.sim('sim', 'comment', '--issue', '3', '--as', 'warden-writer', '--body', encodeLedger(l))).code, 0);
  const w = e.worldJson(); const pr = w.issues.find((i: { number: number }) => i.number === 3); pr.pull = { head: 'a'.repeat(40), base: 'b'.repeat(40), ci: 'passing', merged: true, files: [{ path: 'docs/rules/a.md', status: 'modified', patch: PATCH }] }; writeFileSync(e.world, JSON.stringify(w));
  const dry = await e.json('run', '--task', 'retro', '--dry-run'); assert.equal(dry.code, 0); assert.equal(dry.data.digest.entries, 1); assert.deepEqual(dry.data.digest.items, [3]); assert.equal(dry.data.digest.file, null);
  const st = InstanceStorage.open(e.home, 'acme/widgets', { create: false }); assert.equal(existsSync(st.path('retro')), false, 'dry-run wrote nothing');
  const run = await e.json('run', '--task', 'retro'); assert.equal(run.code, 0); assert.equal(run.data.outcome, 'no-data', 'no model evidence, no model call'); assert.equal(run.data.digest.entries, 1);
  const text = readFileSync(run.data.digest.file, 'utf8'); assert.match(text, /## PR #3: Clarify rules/); assert.ok(text.includes('-the old rule\n+the new rule'));
  assert.equal((await e.json('run', '--task', 'retro')).data.digest.entries, 0, 'listed once');
});

test('a maintainer is a trusted source for read-after (owner decision 2026-12-06): the same path from a maintainer merges, from another contributor needs full review', async () => {
  assert.equal(isTrustedSource('contributor', 'maint1', ['maint1']), true); assert.equal(isTrustedSource('contributor', 'MAINT1', ['maint1']), true, 'logins compare without case');
  assert.equal(isTrustedSource('contributor', 'contrib1', ['maint1']), false); assert.equal(isTrustedSource('factory', 'x', []), true); assert.equal(isTrustedSource('automation', 'x', []), true);
  const orders = withAttention(cls('core', 'read-after', 'docs/core/'));
  assert.equal(evaluateMerge(input(orders, CORE, { author: 'maint1' })).action, 'merge', 'maintainer: eligibility unchanged');
  assert.equal(evaluateMerge(input(orders, CORE, { author: 'contrib1' })).action, 'escalate');
  // read-before still floors a maintainer's own PR: trust only lightens read-after
  assert.equal(evaluateMerge(input(withAttention(cls('core', 'read-before', 'docs/core/')), CORE, { author: 'maint1' })).action, 'escalate');
  const files: PullInfo['files'] = [{ path: 'docs/core/a.md', status: 'modified', patch: '@@ -1 +1 @@\n-a\n+b' }]; const l = newLedger('acme/widgets', 7, 'pr');
  const t = renderDecisionCard({ repo: 'acme/widgets', pr: pull(files, 'maint1'), ledger: l, attention: [cls('core', 'read-after', 'docs/core/')], source: { origin: 'contributor', maintainers: ['maint1'] } });
  assert.match(t, /weekly digest/); assert.doesNotMatch(t, /not trusted/);
  // through the writer: a maintainer's read-after PR merges and is recorded for the digest
  const o: Orders = { ...ORDERS, attention: [cls('rules', 'read-after', 'docs/rules/')], programs: [{ name: 'docs', tasks: ['merge', 'review'], decision: 'allow', scope: { kinds: ['documentation'], paths: ['docs/**'] } }] };
  const r = live(o); const n = await openPr(r, { author: 'maint2', files: [{ path: 'docs/rules/a.md', status: 'modified', patch: PATCH }] }); await mergeIt(r, n);
  assert.equal(isMerged(r, n), true); assert.deepEqual((await ledgerOf(r, n)).merged!.attention, [{ class: 'rules', paths: ['docs/rules/a.md'] }]); assert.equal((await ledgerOf(r, n)).merged!.origin, 'contributor');
});
