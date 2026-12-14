import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FakeWorld } from '../src/github/fake.ts';
import * as slice from '../src/review/slice.ts';
import { runReview } from '../src/review/slice.ts';
import type { ReviewKV, ReviewRecord } from '../src/review/slice.ts';
import type { AgentRunner, PreflightReport, SessionRequest, SessionResult, BudgetMonitor } from '../src/runner/agent-runner.ts';
import type { ReviewOutput } from '../src/review/schema.ts';
import { annotate, fingerprint, patchId } from '../src/review/findings.ts';
import { reviewPostIntent, reviewRecordIntent } from '../src/review/record.ts';
import { makeIntent } from '../src/writer/protocol.ts';
import { rig as writerRig } from './helpers.ts';
import type { Marker } from '../src/review/slice.ts';

/** W-21 (#82): finding fingerprints, interdiff by patch equivalence, and reviews bound to the reviewed commit. */
const GOOD: PreflightReport = { ok: true, resolvedModel: 'local-default', isolation: 'seatbelt', failures: [] };
const done = (output: unknown): SessionResult => ({ outcome: 'completed', structuredOutput: output, usage: { toolCalls: 1, modelTurns: 1, wallMs: 5 } });
class FakeRunner implements AgentRunner {
  readonly name = 'fake'; readonly pinnedVersion = '0'; calls = 0;
  script: (req: SessionRequest, signal: AbortSignal, mon: BudgetMonitor, n: number) => SessionResult;
  constructor(script: (req: SessionRequest, signal: AbortSignal, mon: BudgetMonitor, n: number) => SessionResult) { this.script = script; }
  async preflight() { return GOOD; }
  async run(req: SessionRequest, signal: AbortSignal, mon: BudgetMonitor) { this.calls++; return this.script(req, signal, mon, this.calls); }
}
const memKV = (): ReviewKV => { let s: string | null = null; return { read: () => (s ? (JSON.parse(s) as ReviewRecord) : null), write: (_i, r) => { s = JSON.stringify(r); } }; };
const PATCH_A = '@@ -10,3 +10,4 @@\n keep1\n-old\n+new\n+added\n keep2';
// the same change after a rebase: different line numbers, different surrounding context, same added and removed lines
const PATCH_A_REBASED = '@@ -52,3 +61,4 @@ other()\n ctx-x\n-old\n+new\n+added\n ctx-y';
const PATCH_B = '@@ -10,3 +10,4 @@\n keep1\n-old\n+new\n+different\n keep2';
const file = (patch: string) => [{ path: 'src/a.ts', status: 'modified', patch }];

function rig(patch = PATCH_A) {
  const world = new FakeWorld(); world.clock = Date.parse('2026-12-06T12:00:00Z');
  const n = world.addIssue({ isPr: true, title: 'change', author: 'outside-contributor' });
  const pull = world.issues.get(n)!; pull.pull = { head: 'a1b2c3d4e5f6', base: 'base000000aa', ci: 'passing', files: file(patch) };
  const packetRoot = mkdtempSync(join(tmpdir(), 'warden-interdiff-')); const kv = memKV();
  const cfg: slice.ReviewConfig = { maxAttempts: 3, budgets: { maxToolCalls: 20, maxModelTurns: 10, wallTimeMs: 60_000 }, localModels: ['local-default'], expectedModel: 'local-default', packetRoot };
  const scan = (runner: AgentRunner) => runReview({ store: world.view('operator'), item: n, runner, kv, cfg, stopped: () => false });
  const move = (head: string, base: string, p: string) => { pull.pull!.head = head; pull.pull!.base = base; pull.pull!.files = file(p); };
  return { scan, move, kv, n, cleanup: () => rmSync(packetRoot, { recursive: true, force: true }) };
}
const FINDING = { id: 'race-1', severity: 'major' as const, path: 'src/a.ts', line: 11, rationale: 'r', correction: 'c' };

test('1 a repeated finding is matched to its earlier fingerprint, across a line shift and a counter in its id', () => {
  const first = annotate([FINDING], file(PATCH_A))[0].fingerprint;
  const shifted = { ...FINDING, id: 'race-2', line: 62 };   // the same added line is 62 after the rebase
  assert.equal(fingerprint(shifted, file(PATCH_A_REBASED)), first);
  assert.notEqual(fingerprint({ ...FINDING, id: 'leak-1' }, file(PATCH_A)), first, 'another rule is another finding');
  assert.notEqual(fingerprint({ ...FINDING, path: 'src/b.ts' }, [{ path: 'src/b.ts', status: 'modified', patch: PATCH_A }]), first, 'another file is another finding');
});

test('patchId: equal for the same change under different line numbers and context, different for any changed or whitespace-changed line', () => {
  assert.equal(patchId(file(PATCH_A)), patchId(file(PATCH_A_REBASED)));
  assert.notEqual(patchId(file(PATCH_A)), patchId(file(PATCH_B)));
  assert.notEqual(patchId(file(PATCH_A)), patchId(file(PATCH_A.replace('+new', '+ new'))), 'whitespace is content');
  assert.notEqual(patchId(file(PATCH_A)), patchId([{ path: 'src/other.ts', status: 'modified', patch: PATCH_A }]), 'the path is content');
  assert.notEqual(patchId(file(PATCH_A)), patchId([...file(PATCH_A), { path: 'src/z.ts', status: 'added', patch: '@@ -0,0 +1 @@\n+z' }]), 'a further file is a change');
});

test('2 a rebase with no content change produces no new review: no model call, the accepted review follows the new head and base', async (t) => {
  const r = rig(); t.after(r.cleanup);
  const runner = new FakeRunner(() => done({ verdict: 'changes needed', findings: [FINDING] } satisfies ReviewOutput));
  const a = await r.scan(runner); assert.equal(a.kind, 'accepted'); assert.equal(runner.calls, 1);
  r.move('9999999aaaaa', 'base111111bb', PATCH_A_REBASED);
  const b = await r.scan(runner);
  assert.equal(b.kind, 'reused'); assert.equal(b.rebased, true); assert.equal(runner.calls, 1, 'no model call'); assert.equal(b.mode, undefined);
  assert.equal(b.marker?.head, '9999999aaaaa'); assert.equal(b.marker?.base, 'base111111bb');
  assert.deepEqual(b.marker?.findings.map((f) => f.fingerprint), a.marker?.findings.map((f) => f.fingerprint), 'the findings are the same findings');
  const again = await r.scan(runner); assert.equal(again.kind, 'reused'); assert.equal(runner.calls, 1);
  // a real content change after the rebase is a review again
  r.move('8888888ccccc', 'base111111bb', PATCH_B);
  const c = await r.scan(new FakeRunner(() => done({ verdict: 'no findings', findings: [], revalidated: [{ id: 'race-1', status: 'resolved' }] })));
  assert.equal(c.kind, 'accepted'); assert.equal(c.mode, 'delta');
});

test('4 a finding on old, unchanged code is still raised in a later review of a changed head; its fingerprint is the earlier one and nothing is suppressed', async (t) => {
  const r = rig(); t.after(r.cleanup);
  const first = await r.scan(new FakeRunner(() => done({ verdict: 'no findings', findings: [] })));
  assert.equal(first.kind, 'accepted'); assert.equal(first.marker?.findings.length, 0, 'the first review found nothing on this code');
  // a later head changes a different line; line 11 (the old `new`) is untouched
  const LATER = '@@ -10,3 +10,5 @@\n keep1\n-old\n+new\n+added\n keep2\n+tail';
  r.move('7777777ddddd', 'base000000aa', LATER);
  const later = await r.scan(new FakeRunner(() => done({ verdict: 'changes needed', findings: [{ ...FINDING, id: 'race-1' }] })));
  assert.equal(later.kind, 'accepted'); assert.equal(later.marker?.findings.length, 1, 'raised, although the code was reviewed before');
  assert.equal(later.marker?.findings[0].fingerprint, annotate([FINDING], file(PATCH_A))[0].fingerprint, 'and recognised as the finding the code would have had earlier');
  assert.equal(later.marker?.verdict, 'changes needed');
});

/** GitHub's own output for one pull request before and after real rebases (fixtures/github-pull-files): the patch text is what `GET /pulls/{n}/files` returned, mapped the way the HTTP store maps it. */
const REAL = JSON.parse(readFileSync(new URL('../fixtures/github-pull-files/rebase-2026-12-11.json', import.meta.url), 'utf8')) as { states: Array<{ id: string; head: string; base: string; files: Array<{ filename: string; status: string; previous_filename?: string; patch?: string }> }> };
const real = (id: string) => { const st = REAL.states.find((x) => x.id === id)!; return { ...st, files: st.files.map((f) => ({ path: f.filename, status: f.status, patch: f.patch, ...(f.previous_filename ? { previousPath: f.previous_filename } : {}) })) }; };

test('2 on GitHub\'s real patch output: three rebases of one pull request (another file added on the base, lines added above the change, context lines next to the change edited) keep the digest, a changed added line changes it, and the accepted review follows with no model call', async (t) => {
  const [opened, shifted, context, changed] = ['head0', 'head2', 'head3', 'head4'].map(real);
  assert.deepEqual(opened.files.map((f) => f.status), ['modified', 'renamed', 'added', 'modified'], 'the recording covers a modified file, a rename with an edit, a new file and a file with no final newline');
  assert.ok(opened.files[3].patch!.includes('\\ No newline at end of file')); assert.notEqual(opened.files[0].patch, shifted.files[0].patch, 'GitHub moved the hunk headers'); assert.ok(context.files[0].patch!.includes(' line 18 base edit'), 'GitHub shows the edited context');
  const id = patchId(opened.files); assert.ok(id); assert.equal(patchId(shifted.files), id); assert.equal(patchId(context.files), id); assert.notEqual(patchId(changed.files), id);
  const finding = { id: 'r-1', severity: 'major' as const, path: 'w21/a.txt', line: 20, rationale: 'r', correction: 'c' };
  assert.equal(fingerprint({ ...finding, line: 25 }, context.files), fingerprint(finding, opened.files), 'the same added line, five lines lower after the rebase, is the same finding');
  const world = new FakeWorld(); world.clock = Date.parse('2026-12-11T12:00:00Z'); const n = world.addIssue({ isPr: true, title: 'change', author: 'outside-contributor' }); const pull = world.issues.get(n)!;
  const at = (st: ReturnType<typeof real>) => { pull.pull = { head: st.head, base: st.base, ci: 'passing', files: st.files }; };
  const packetRoot = mkdtempSync(join(tmpdir(), 'warden-interdiff-')); t.after(() => rmSync(packetRoot, { recursive: true, force: true })); const kv = memKV();
  const cfg: slice.ReviewConfig = { maxAttempts: 3, budgets: { maxToolCalls: 20, maxModelTurns: 10, wallTimeMs: 60_000 }, localModels: ['local-default'], expectedModel: 'local-default', packetRoot };
  const runner = new FakeRunner((_r, _s, _m, call) => done(call === 1 ? { verdict: 'changes needed', findings: [finding] } satisfies ReviewOutput : { verdict: 'no findings', findings: [], revalidated: [{ id: 'r-1', status: 'resolved' }] })); const scan = () => runReview({ store: world.view('operator'), item: n, runner, kv, cfg, stopped: () => false });
  at(opened); const a = await scan(); assert.equal(a.kind, 'accepted', JSON.stringify(a)); assert.equal(runner.calls, 1);
  for (const st of [shifted, context]) { at(st); const b = await scan(); assert.equal(b.kind, 'reused'); assert.equal(b.rebased, true); assert.equal(b.marker?.head, st.head); assert.equal(b.marker?.base, st.base); assert.equal(runner.calls, 1, 'no model call'); }
  at(changed); const c = await scan(); assert.equal(c.kind, 'accepted', JSON.stringify(c)); assert.equal(c.mode, 'delta'); assert.equal(runner.calls, 2, 'a changed line is reviewed');
});

const HEAD = 'a1b2c3d4e5f6';
const MARKER = (findings: Marker['findings']): Marker => ({ head: HEAD, base: 'base000000aa', verdict: 'changes needed', ci: 'passing', acceptedAt: '2026-12-06T10:00:00.000Z', policyDigest: 'd', findings });
const IN = { id: 'in', severity: 'major' as const, path: 'src/a.ts', line: 2, rationale: 'Because in', correction: 'Fix in', fingerprint: 'aaaa1111bbbb2222', inline: true };
const OUT = { id: 'out', severity: 'minor' as const, path: 'src/a.ts', line: 99, rationale: 'Because out', correction: 'Fix out', fingerprint: 'cccc3333dddd4444', inline: true };   // claims inline, but line 99 is not in the diff

test('3 an inline comment whose position is outside the reviewed diff is not posted inline, and the review is bound to the reviewed commit_id', async () => {
  const r = writerRig({ mode: 'live' }); const n = r.world.addIssue({ isPr: true, title: 'p', author: 'c1' });
  r.world.issues.get(n)!.pull = { head: HEAD, base: 'base000000aa', ci: 'passing', files: [{ path: 'src/a.ts', status: 'modified', patch: '@@ -1,2 +1,3 @@\n x\n+y\n z' }] };
  const marker = MARKER([IN, OUT]); const rec = reviewRecordIntent({ repo: 'acme/widgets', item: n, marker });
  await r.send({ ...rec }); await r.writer().drain();
  await r.send({ ...reviewPostIntent({ repo: 'acme/widgets', item: n, marker, causalAfter: makeIntent(rec).opid }) }); await r.writer().drain();
  assert.equal(r.world.reviews.length, 1); const posted = r.world.reviews[0];
  assert.equal(posted.commitId, HEAD, 'bound to the reviewed commit');
  assert.deepEqual(posted.comments.map((c) => c.line), [2], 'only the position the diff shows is posted inline');
  assert.match(posted.body, /src\/a\.ts:99/); assert.match(posted.body, /Because out/, 'the finding is not lost: it is in the review body');
});
