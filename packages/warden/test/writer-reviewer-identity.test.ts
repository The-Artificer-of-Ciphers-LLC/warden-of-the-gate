import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanProvenance, provenanceOf } from '../src/runner/provenance.ts';
import { familyFromConfig } from '../src/merge/model-pause.ts';
import { reviewRecordIntent } from '../src/review/record.ts';
import { fileKV, runReview } from '../src/review/slice.ts';
import { runTriage } from '../src/triage/slice.ts';
import type { TriageKV, TriageRecord } from '../src/triage/slice.ts';
import { FakeWorld } from '../src/github/fake.ts';
import { InstanceStorage } from '../src/storage/instance.ts';
import { exportData, pathsFor, purgeData, SCOPES } from '../src/data/data.ts';
import { newLedger } from '../src/state/model.ts';
import type { Ledger } from '../src/state/model.ts';
import { encodeLedger, parseLedger, LEDGER_MARK } from '../src/writer/protocol.ts';
import { rig, REPO, WRITER, wardenCfg } from './helpers.ts';
import type { AgentRunner, PreflightReport, SessionResult } from '../src/runner/agent-runner.ts';

/** W-29 (#89): every verdict records the model id and family of the writer AND the reviewer, and that record is what an export carries and what a purge leaves alone. */
const WRITER_MODEL = 'pipenetwork/Inkling-2-Mini-MLX-bf16'; const REVIEWER_MODEL = 'beamster/Qwen3.8-Flash-Next-Sushi-2bpw';
const PROFILES = { [WRITER_MODEL]: { family: 'inkling' }, [REVIEWER_MODEL]: { family: 'qwen' } };
const PF: PreflightReport = { ok: true, resolvedModel: REVIEWER_MODEL, isolation: 'seatbelt', harnessVersion: '2.2.7', tier: 'local-unverified', endpoint: '127.0.0.1:11234', failures: [] };
const done = (o: unknown): SessionResult => ({ outcome: 'completed', structuredOutput: o, usage: { toolCalls: 1, modelTurns: 1, wallMs: 5 } });
const runner = (out: unknown): AgentRunner => ({ name: 'opencode', pinnedVersion: '0', preflight: async () => PF, run: async () => done(out) });
const HEAD = 'headaaaa0000'; const BASE = 'basebbbb0000';

test('provenance carries the family only when it is given, and a payload family is validated like every other field', () => {
  assert.equal('family' in provenanceOf(PF, 'opencode'), false, 'no family named: none recorded, never inferred from the model id');
  assert.equal(provenanceOf(PF, 'opencode', undefined, undefined, 'qwen').family, 'qwen');
  assert.equal('family' in provenanceOf(PF, 'opencode', undefined, undefined, '  '), false, 'a blank family is no family');
  const good = { tier: 'local-unverified', endpoint: '127.0.0.1:11234', model: 'm', family: 'qwen', harness: 'opencode 2.2.7' };
  assert.deepEqual(cleanProvenance(good), good);
  assert.equal(cleanProvenance({ ...good, family: 'a\nb' })?.family, undefined, 'a malformed family is dropped on its own; the verdict keeps the rest');
  assert.equal(cleanProvenance({ ...good, family: 'x'.repeat(200) })?.family, undefined);
});

test('the review and triage verdicts record the reviewer family from the trusted profile; with no profile they record none', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'warden-w29-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const world = new FakeWorld(); world.clock = Date.parse('2026-11-18T12:00:00Z');
  const pr = world.addIssue({ isPr: true, title: 'p', author: 'outside' }); world.issues.get(pr)!.pull = { head: HEAD, base: BASE, ci: 'passing', files: [{ path: 'src/a.ts', status: 'modified', patch: '@@ -1 +1 @@\n-a\n+b' }] };
  const cfg = { maxAttempts: 3, budgets: { maxToolCalls: 20, maxModelTurns: 10, wallTimeMs: 60_000 }, localModels: [REVIEWER_MODEL], expectedModel: REVIEWER_MODEL, packetRoot: dir };
  const mem = () => { let s: string | null = null; return { read: () => (s ? JSON.parse(s) : null), write: (_i: number, r: unknown) => { s = JSON.stringify(r); } }; };
  const withFam = await runReview({ store: world.view('operator'), item: pr, runner: runner({ verdict: 'no findings', findings: [] }), kv: mem(), cfg: { ...cfg, familyOf: familyFromConfig({ runtime: { profiles: PROFILES } }) }, stopped: () => false });
  assert.equal(withFam.marker?.provenance?.family, 'qwen'); assert.equal(withFam.marker?.provenance?.model, REVIEWER_MODEL);
  const without = await runReview({ store: world.view('operator'), item: pr, runner: runner({ verdict: 'no findings', findings: [] }), kv: mem(), cfg, stopped: () => false });
  assert.equal(without.marker?.provenance && 'family' in without.marker.provenance, false);
  const iss = world.addIssue({ title: 'Saving crashes', body: 'Steps: open, save, crash.', author: 'reporter' });
  const BUG = { kind: 'bug', outcome: 'likely-bug', summary: 'Crash on save', severity: 'major', risk: 'low', quickWin: true, evidence: [{ kind: 'reporter-claim', detail: 'App exits with code 1 when saving an empty document.' }] };
  let rec: TriageRecord | null = null; const kv: TriageKV = { read: () => (rec ? JSON.parse(JSON.stringify(rec)) : null), write: (_i, r) => { rec = JSON.parse(JSON.stringify(r)); } };
  const tri = await runTriage({ store: world.view('operator'), item: iss, runner: runner(BUG), kv, cfg: { ...cfg, familyOf: familyFromConfig({ runtime: { profiles: PROFILES } }) }, stopped: () => false });
  assert.equal(tri.kind, 'accepted'); assert.equal((rec as TriageRecord | null)?.marker?.provenance?.family, 'qwen');
});

/** A pull request ledger as the factory leaves it after Implement links the PR (`link-pr` with the writer's model). */
async function factoryPr(over: Record<string, unknown>, writerModel: string | null | undefined) {
  const r = rig({ mode: 'live', ...over }); const n = r.world.addIssue({ isPr: true, title: 'docs fix', author: 'factory-bot' });
  r.world.issues.get(n)!.pull = { head: HEAD, base: BASE, ci: 'passing', files: [{ path: 'docs/guide.md', status: 'modified' }] };
  const l = newLedger(REPO, n, 'pr'); l.state = 'needs-review'; l.facets = { risk: 'low', workKind: 'documentation' };
  if (writerModel !== null) { l.owner = { kind: 'factory', id: 'warden-factory', opid: 'o1' }; if (writerModel) l.writerModel = writerModel; }
  await r.world.view(WRITER).createComment(n, encodeLedger(l)); return { r, n };
}
const ledgerOf = async (r: ReturnType<typeof rig>, n: number): Promise<Ledger> => parseLedger((await r.world.view('x').listComments(n)).filter((c) => c.body.startsWith(LEDGER_MARK))[0].body)!;
const record = async (r: ReturnType<typeof rig>, n: number, prov: unknown) => { await r.send({ kind: 'review-record', item: n, itemKind: 'pr', origin: 'ai', actor: 'warden-reviewer', payload: { head: HEAD, base: BASE, verdict: 'no findings', severities: [], policyDigest: r.policy.digest, provenance: prov } }); await r.writer().drain(); };
const REVIEWER = provenanceOf(PF, 'opencode');

test('the ledger verdict records model id and family for BOTH the writer and the reviewer, families taken from the trusted config', async () => {
  const { r, n } = await factoryPr({ runtime: { profiles: PROFILES } }, WRITER_MODEL);
  await record(r, n, REVIEWER);
  const rv = (await ledgerOf(r, n)).review!;
  assert.deepEqual(rv.writer, { model: WRITER_MODEL, family: 'inkling' });
  assert.equal(rv.provenance?.model, REVIEWER_MODEL); assert.equal(rv.provenance?.family, 'qwen');
  assert.notEqual(rv.writer?.family, rv.provenance?.family, 'two different families are told apart');
});

test('a family claimed inside the intent is never trusted: the config decides, and no profile means no family', async () => {
  const a = await factoryPr({ runtime: { profiles: PROFILES } }, WRITER_MODEL); await record(a.r, a.n, { ...REVIEWER, family: 'inkling' });
  assert.equal((await ledgerOf(a.r, a.n)).review?.provenance?.family, 'qwen', 'the reviewer cannot claim the writer\'s family to dodge a family check');
  const b = await factoryPr({}, WRITER_MODEL); await record(b.r, b.n, { ...REVIEWER, family: 'inkling' });
  const rv = (await ledgerOf(b.r, b.n)).review!;
  assert.equal(rv.provenance && 'family' in rv.provenance, false); assert.deepEqual(rv.writer, { model: WRITER_MODEL });
});

test('a factory pull request whose writer model was never recorded says unknown; a contributor pull request has no writer', async () => {
  const a = await factoryPr({ runtime: { profiles: PROFILES } }, undefined); await record(a.r, a.n, REVIEWER);
  assert.deepEqual((await ledgerOf(a.r, a.n)).review?.writer, { model: 'unknown' });
  const b = await factoryPr({ runtime: { profiles: PROFILES } }, null); await record(b.r, b.n, REVIEWER);
  const rv = (await ledgerOf(b.r, b.n)).review!; assert.equal('writer' in rv, false, 'no Warden session wrote it: nothing is invented'); assert.equal(rv.provenance?.family, 'qwen');
});

test('the writer model recorded by a real link-pr intent is the one the verdict carries', async () => {
  const r = rig({ mode: 'live', runtime: { profiles: PROFILES } }); const issue = r.world.addIssue({ title: 'task', author: 'maint1' }); const n = r.world.addIssue({ isPr: true, title: 'docs fix', author: 'factory-bot' });
  r.world.issues.get(n)!.pull = { head: HEAD, base: BASE, ci: 'passing', files: [{ path: 'docs/guide.md', status: 'modified' }] };
  const l = newLedger(REPO, n, 'pr'); l.state = 'needs-review'; await r.world.view(WRITER).createComment(n, encodeLedger(l));
  await r.send({ kind: 'link-pr', item: n, itemKind: 'pr', payload: { issue, factory: true, model: WRITER_MODEL } }); await r.writer().drain();
  assert.equal((await ledgerOf(r, n)).writerModel, WRITER_MODEL);
  await record(r, n, REVIEWER);
  assert.deepEqual((await ledgerOf(r, n)).review?.writer, { model: WRITER_MODEL, family: 'inkling' });
});

test('the identity record survives data export and purge: export carries both identities intact, purge deletes only local files, the ledger is in no scope', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'warden-w29-data-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const NOW = Date.parse('2026-11-18T12:00:00Z'); const st = InstanceStorage.open(dir, 'acme/widgets', { create: true });
  // The reviewer's local verdict (what the review slice writes), and the ledger the writer wrote for the same verdict.
  const world = new FakeWorld(); world.clock = NOW; const pr = world.addIssue({ isPr: true, title: 'p', author: 'outside' }); world.issues.get(pr)!.pull = { head: HEAD, base: BASE, ci: 'passing', files: [{ path: 'src/a.ts', status: 'modified', patch: '@@ -1 +1 @@\n-a\n+b' }] };
  const kv = fileKV(st); const cfg = { maxAttempts: 3, budgets: { maxToolCalls: 20, maxModelTurns: 10, wallTimeMs: 60_000 }, localModels: [REVIEWER_MODEL], expectedModel: REVIEWER_MODEL, packetRoot: st.path('review', 'packets'), familyOf: familyFromConfig({ runtime: { profiles: PROFILES } }) };
  const o = await runReview({ store: world.view('operator'), item: pr, runner: runner({ verdict: 'no findings', findings: [] }), kv, cfg, stopped: () => false }); assert.equal(o.kind, 'accepted');
  const { r, n } = await factoryPr({ runtime: { profiles: PROFILES } }, WRITER_MODEL); await record(r, n, kv.read(pr)!.marker!.provenance);
  const ledgerBefore = JSON.stringify((await ledgerOf(r, n)).review);
  // Export: the bundle names the reviewer model and family unmangled (no redaction false positive on a model id).
  const out = join(dir, 'out', 'x.json'); const exp = exportData(st, { scopes: ['reviews'], out, now: NOW, confirm: true }); assert.equal(exp.written, true);
  const bundle = JSON.parse(readFileSync(out, 'utf8')) as { data: { reviews: Array<{ file: string; content: string }> } };
  const entry = bundle.data.reviews.find((e) => e.file === `review/${pr}.json`)!; const exported = JSON.parse(entry.content) as { marker: { provenance: { model: string; family: string } } };
  assert.equal(exported.marker.provenance.model, REVIEWER_MODEL); assert.equal(exported.marker.provenance.family, 'qwen');
  // Purge every local scope that can be purged, with the review file past retention: the local file goes, the ledger record does not.
  const file = st.path('review', `${pr}.json`); const old = (NOW - 90 * 86_400_000) / 1000; utimesSync(file, old, old); writeFileSync(st.auditPath, '');
  const purge = purgeData(st, { scopes: SCOPES.filter((s) => s !== 'decisions'), olderThanDays: 30, now: NOW, confirm: true, retention: { transcriptDays: 30, securityAuditDays: 365 } });
  assert.equal(purge.executed, true); assert.equal(pathsFor(st, 'reviews').includes(file), false, 'the local verdict file is purged by the rules that exist');
  const after = (await ledgerOf(r, n)).review!; assert.equal(JSON.stringify(after), ledgerBefore, 'the ledger copy is untouched by purge');
  assert.deepEqual(after.writer, { model: WRITER_MODEL, family: 'inkling' }); assert.equal(after.provenance?.family, 'qwen');
  assert.ok(!SCOPES.some((s) => /ledger/i.test(s)), 'no data scope reaches the ledger');
  void wardenCfg; void reviewRecordIntent;
});
