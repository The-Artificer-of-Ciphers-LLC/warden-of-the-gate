import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { recordSurface, surfaceProblems, cleanSurface } from '../src/runner/tool-surface.ts';
import { configurationKey, configurationKeyText } from '../src/config/profile.ts';
import { cleanProvenance, provenanceOf } from '../src/runner/provenance.ts';
import { NO_BUDGETS, outputContract, runValidated } from '../src/runner/agent-runner.ts';
import type { AgentRunner, PreflightReport, SessionRequest } from '../src/runner/agent-runner.ts';
import { REVIEW_REPO_TOOLS, runReview } from '../src/review/slice.ts';
import type { ReviewKV, ReviewRecord } from '../src/review/slice.ts';
import { runTriage } from '../src/triage/slice.ts';
import type { TriageKV, TriageRecord } from '../src/triage/slice.ts';
import { IMPL_TOOLS } from '../src/implement/slice.ts';
import { FakeWorld } from '../src/github/fake.ts';

/** WP-10 (MVP restart plan, wave 2). Tests ADR 0030 d1 (the tool surface is part of the configuration: recorded per session, a tool or server off the recorded surface fails preflight closed)
 *  and PRD [M] step 1. Falsification: a session that starts with an unrecorded tool and is not refused, or a surface change that leaves the configuration key unchanged. */
const SRV = { name: 'lookup', version: '1.2.0', toolsDigest: 'a'.repeat(64) };

test('the surface descriptor is canonical: order and duplicates do not matter, any added tool or server changes the digest', () => {
  const a = recordSurface(['read', 'glob', 'grep']);
  assert.deepEqual(a.tools, ['glob', 'grep', 'read']); assert.deepEqual(a.servers, []); assert.match(a.digest, /^[0-9a-f]{64}$/);
  assert.equal(recordSurface(['grep', 'read', 'glob', 'read']).digest, a.digest);
  assert.notEqual(recordSurface(['read', 'glob']).digest, a.digest);
  assert.notEqual(recordSurface(['read', 'glob', 'grep'], [SRV]).digest, a.digest);
  assert.notEqual(recordSurface(['read', 'glob', 'grep'], [{ ...SRV, version: '1.2.1' }]).digest, recordSurface(['read', 'glob', 'grep'], [SRV]).digest);
  assert.notEqual(recordSurface(['read', 'glob', 'grep'], [{ ...SRV, toolsDigest: 'b'.repeat(64) }]).digest, recordSurface(['read', 'glob', 'grep'], [SRV]).digest);
});

test('review, triage, and implement have contained command and subagent tools', () => {
  assert.deepEqual(recordSurface(REVIEW_REPO_TOOLS).tools, ['glob', 'grep', 'read', 'shell', 'subagent']);
  assert.deepEqual(recordSurface(IMPL_TOOLS).tools, ['apply_patch', 'edit', 'glob', 'grep', 'read', 'shell', 'subagent', 'write']);
});

test('surfaceProblems fails closed on a live tool or server that is not recorded, or a server whose tool list changed; an unreported live surface is not a problem (unknown, not guessed)', () => {
  const rec = recordSurface(['read', 'glob', 'grep'], [SRV]);
  assert.deepEqual(surfaceProblems(rec, undefined), []);
  assert.deepEqual(surfaceProblems(rec, { tools: ['read', 'grep'], servers: [SRV] }), [], 'a subset of the record is fine');
  assert.match(surfaceProblems(rec, { tools: ['read', 'write'] }).join(';'), /tool "write" is not on the recorded surface/);
  assert.match(surfaceProblems(rec, { servers: [{ ...SRV, name: 'other' }] }).join(';'), /server "other" is not on the recorded surface/);
  assert.match(surfaceProblems(rec, { servers: [{ ...SRV, toolsDigest: 'c'.repeat(64) }] }).join(';'), /server "lookup" tool list differs/);
  assert.match(surfaceProblems(rec, { servers: [{ ...SRV, version: '9' }] }).join(';'), /server "lookup" version 9 is not the recorded 1.2.0/);
  assert.match(surfaceProblems(recordSurface(['read']), { servers: [SRV] }).join(';'), /server "lookup" is not on the recorded surface/);
});

const pf = (extra: Partial<PreflightReport> = {}): PreflightReport => ({ ok: true, resolvedModel: 'm', isolation: 'seatbelt', failures: [], ...extra });
const req = (allow: string[], servers?: typeof SRV[]): SessionRequest => ({ task: 'review', item: 1, packetDir: '/nope', tools: { allow, ...(servers ? { servers } : {}) }, resultSchema: { type: 'object' }, budgets: NO_BUDGETS, expectedModel: 'm' });
const runnerOf = (p: PreflightReport) => { let ran = 0; const r: AgentRunner = { name: 'fake', pinnedVersion: '0', preflight: async () => p, run: async () => { ran++; return { outcome: 'completed', structuredOutput: {}, usage: { toolCalls: 0, modelTurns: 0, wallMs: 0 } }; } }; return { r, ran: () => ran }; };

test('runValidated refuses before any session when preflight lists a tool or server that is not on the surface the request records', async () => {
  const bad = runnerOf(pf({ surface: { tools: ['read', 'bash'] } }));
  const r = await runValidated(bad.r, req(['read', 'glob', 'grep']), { stopped: () => false });
  assert.equal(r.accepted, false); assert.match((r as { reason: string }).reason, /preflight failed: .*tool "bash" is not on the recorded surface/); assert.equal(bad.ran(), 0, 'no session started');
  const srv = runnerOf(pf({ surface: { servers: [SRV] } }));
  assert.equal((await runValidated(srv.r, req(['read']), { stopped: () => false })).accepted, false); assert.equal(srv.ran(), 0);
  const good = runnerOf(pf({ surface: { tools: ['read', 'glob'] } }));
  assert.equal((await runValidated(good.r, req(['read', 'glob', 'grep']), { stopped: () => false })).accepted, true); assert.equal(good.ran(), 1);
  const silent = runnerOf(pf());
  assert.equal((await runValidated(silent.r, req(['read']), { stopped: () => false })).accepted, true, 'a runner that reports no live surface is unchanged today');
});

test('the configuration key holds the tool-surface digest: a different surface is a different configuration; no surface keeps the old text', () => {
  const s1 = recordSurface(REVIEW_REPO_TOOLS); const s2 = recordSurface(['read']);
  const k = (surface?: string) => configurationKey({ model: 'q', harnessName: 'opencode', harnessVersion: '2.2.7', ...(surface ? { toolSurface: surface } : {}) });
  assert.notEqual(k(s1.digest).digest, k(s2.digest).digest); assert.notEqual(k(s1.digest).digest, k().digest);
  assert.equal(k(s1.digest).toolSurface, s1.digest); assert.equal(k().toolSurface, null);
  assert.match(configurationKeyText(k(s1.digest)), new RegExp(` \\| tools ${s1.digest.slice(0, 12)}$`));
  assert.equal(configurationKeyText(k()), 'q | opencode 2.x | effort unset | sampling unset | structured-output prompt-only', 'unset is not printed as a guess');
});

test('provenance records the surface and the profile key covers it; a payload surface is validated whole and a forged digest is dropped', () => {
  const a = recordSurface(REVIEW_REPO_TOOLS); const b = recordSurface(['read']);
  const prof = { reasoning: { effort: 'high' as const, sentVia: 'reasoning_effort' as const } };
  const pa = provenanceOf(pf({ tier: 'local-unverified', endpoint: '127.0.0.1:1', harnessVersion: '2.2.7' }), 'opencode', prof, a);
  const pb = provenanceOf(pf({ tier: 'local-unverified', endpoint: '127.0.0.1:1', harnessVersion: '2.2.7' }), 'opencode', prof, b);
  assert.deepEqual(pa.surface, a); assert.notEqual(pa.profile!.key, pb.profile!.key, 'the key moves with the surface');
  assert.equal(pa.profile!.key, configurationKey({ model: 'm', harnessName: 'opencode', harnessVersion: '2.2.7', profile: prof, toolSurface: a.digest }).digest);
  assert.equal(provenanceOf(pf(), 'opencode').surface, undefined, 'no surface given: nothing invented');
  assert.deepEqual(cleanProvenance(pa)?.surface, a);
  assert.equal(cleanProvenance({ ...pa, surface: { ...a, digest: 'f'.repeat(64) } })?.surface, undefined, 'forged digest dropped; the rest of the provenance is kept');
  assert.ok(cleanProvenance({ ...pa, surface: { ...a, digest: 'f'.repeat(64) } }));
  assert.equal(cleanSurface({ ...a, tools: ['read\n'] }), null); assert.equal(cleanSurface({ ...a, tools: 'read' }), null); assert.equal(cleanSurface(null), null);
});

test('a review and a triage record the surface their session was given', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'wp10-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const P = pf({ tier: 'local-unverified', endpoint: '127.0.0.1:11234', harnessVersion: '2.2.7' });
  const world = new FakeWorld(); world.clock = Date.parse('2026-11-18T12:00:00Z'); const n = world.addIssue({ isPr: true, title: 'p', author: 'outside' });
  world.issues.get(n)!.pull = { head: 'a1b2c3d4e5f6', base: 'base000000aa', ci: 'passing', files: [{ path: 'src/a.ts', status: 'modified', patch: '@@ -1 +1 @@\n-a\n+b' }] };
  let s: string | null = null; const kv: ReviewKV = { read: () => (s ? (JSON.parse(s) as ReviewRecord) : null), write: (_i, r) => { s = JSON.stringify(r); } };
  const cfg = { maxAttempts: 3, budgets: { maxToolCalls: 20, maxModelTurns: 10, wallTimeMs: 60_000 }, localModels: ['m'], expectedModel: 'm', packetRoot: dir };
  const mk = (out: unknown): AgentRunner => ({ name: 'opencode', pinnedVersion: '0', preflight: async () => P, run: async () => ({ outcome: 'completed', structuredOutput: out, usage: { toolCalls: 1, modelTurns: 1, wallMs: 5 } }) });
  const o = await runReview({ store: world.view('operator'), item: n, runner: mk({ verdict: 'no findings', findings: [] }), kv, cfg, stopped: () => false });
  assert.equal(o.kind, 'accepted'); assert.deepEqual(o.marker?.provenance?.surface, recordSurface(REVIEW_REPO_TOOLS), 'no checkout: tools are still on by default');
  const w2 = new FakeWorld(); const m = w2.addIssue({ title: 'Saving crashes', body: 'Steps: open, save, crash.', author: 'reporter' });
  let rec: TriageRecord | null = null; const tkv: TriageKV = { read: () => (rec ? JSON.parse(JSON.stringify(rec)) : null), write: (_i, r) => { rec = JSON.parse(JSON.stringify(r)); } };
  const BUG = { kind: 'bug', outcome: 'likely-bug', summary: 'Crash on save', severity: 'major', risk: 'low', quickWin: true, evidence: [{ kind: 'reporter-claim', detail: 'App exits with code 1 when saving an empty document.' }] };
  const to = await runTriage({ store: w2.view('operator'), item: m, runner: mk(BUG), kv: tkv, cfg: { ...cfg, budgets: { maxToolCalls: 5, maxModelTurns: 5, wallTimeMs: 1000 } }, stopped: () => false });
  assert.equal(to.kind, 'accepted'); assert.deepEqual((rec as TriageRecord | null)?.marker?.provenance?.surface, recordSurface(REVIEW_REPO_TOOLS), 'no repository context: tools are still on by default');
});

test('tools are on by default for triage and review sessions, patch-only is the explicit opt-out, and the prompt says so', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'tools-default-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const P = pf({ tier: 'local-unverified', endpoint: '127.0.0.1:11234', harnessVersion: '2.2.7' });
  const seen: Array<{ task: string; allow: string[]; repoContext?: boolean }> = [];
  const mk = (out: unknown): AgentRunner => ({ name: 'opencode', pinnedVersion: '0', preflight: async () => P, run: async (req) => { seen.push({ task: req.task, allow: [...req.tools.allow], repoContext: req.repoContext }); return { outcome: 'completed', structuredOutput: out, usage: { toolCalls: 0, modelTurns: 1, wallMs: 1 } }; } });
  const base = { maxAttempts: 3, budgets: { maxToolCalls: 20, maxModelTurns: 10, wallTimeMs: 60_000 }, localModels: ['m'], expectedModel: 'm', packetRoot: dir };
  const BUG = { kind: 'bug', outcome: 'likely-bug', summary: 'Crash on save', severity: 'major', risk: 'low', quickWin: true, evidence: [{ kind: 'reporter-claim', detail: 'App exits with code 1 when saving an empty document.' }] };
  for (const patchOnly of [false, true]) {
    const w = new FakeWorld(); const m = w.addIssue({ title: 'Saving crashes', body: 'Steps: open, save, crash.', author: 'reporter' }); let rec: TriageRecord | null = null;
    const kv: TriageKV = { read: () => (rec ? JSON.parse(JSON.stringify(rec)) : null), write: (_i, r) => { rec = JSON.parse(JSON.stringify(r)); } };
    const to = await runTriage({ store: w.view('operator'), item: m, runner: mk(BUG), kv, cfg: { ...base, packetRoot: join(dir, `t${patchOnly}`), patchOnly }, stopped: () => false });
    assert.equal(to.kind, 'accepted');
    assert.deepEqual(seen.at(-1)!.allow, patchOnly ? [] : ['read', 'glob', 'grep', 'shell', 'subagent'], `triage tools, patchOnly=${patchOnly}`);
    const contract = outputContract({ repoContext: false, tools: { allow: seen.at(-1)!.allow }, resultSchema: {} });
    assert.equal(/No tools are available/.test(contract), patchOnly, 'the contract says no tools only when none are granted');
    const w2 = new FakeWorld(); w2.clock = Date.parse('2026-11-18T12:00:00Z'); const n = w2.addIssue({ isPr: true, title: 'p', author: 'outside' });
    w2.issues.get(n)!.pull = { head: 'a1b2c3d4e5f6', base: 'base000000aa', ci: 'passing', files: [{ path: 'src/a.ts', status: 'modified', patch: '@@ -1 +1 @@\n-a\n+b' }] };
    let s: string | null = null; const rkv: ReviewKV = { read: () => (s ? (JSON.parse(s) as ReviewRecord) : null), write: (_i, r) => { s = JSON.stringify(r); } };
    const ro = await runReview({ store: w2.view('operator'), item: n, runner: mk({ verdict: 'no findings', findings: [] }), kv: rkv, cfg: { ...base, packetRoot: join(dir, `r${patchOnly}`), patchOnly }, stopped: () => false });
    assert.equal(ro.kind, 'accepted');
    assert.deepEqual(seen.at(-1)!.allow, patchOnly ? ['read'] : ['read', 'glob', 'grep', 'shell', 'subagent'], `review tools, patchOnly=${patchOnly}`);
    assert.deepEqual(ro.marker?.provenance?.surface, recordSurface(patchOnly ? ['read'] : REVIEW_REPO_TOOLS));
  }
});
