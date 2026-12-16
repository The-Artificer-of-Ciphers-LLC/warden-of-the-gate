import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { runReplay, validateCases, validateSet } from '../src/replay/replay.ts';
import { replay } from '../src/commands/replay.ts';
import type { ReplaySet } from '../src/replay/replay.ts';
import type { AgentRunner, PreflightReport, SessionResult, SessionRequest } from '../src/runner/agent-runner.ts';

test('build-set generation scopes issue 4869 to its own hidden test file', async (t) => {
  const { chmodSync, mkdtempSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os'); const { execFileSync } = await import('node:child_process'); const { fileURLToPath } = await import('node:url');
  const dir = mkdtempSync(join(tmpdir(), 'warden-build-set-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = join(dir, 'git'); const gh = join(dir, 'gh'); const out = join(dir, 'set.json');
  writeFileSync(git, `#!/bin/sh
case "$*" in
  *rev-list*) printf '%040d %040d\\n' 1 2 ;;
  *diff*) printf 'M\\ttests/audit-command-cutover.test.cjs\\nM\\ttests/debug-session-management.test.cjs\\n' ;;
  *rev-parse*) printf '%040d\\n' 1 ;;
  *) exit 1 ;;
esac
`);
  writeFileSync(gh, '#!/bin/sh\nprintf \'{"title":"audit issue","body":"description"}\\n\'\n');
  chmodSync(git, 0o755); chmodSync(gh, 0o755);
  const script = fileURLToPath(new URL('../../../proof/p7/build-issue-set.ts', import.meta.url));
  execFileSync(process.execPath, [script, '--lookup-clone', dir, '--out', out, '--only', '4869'], { env: { ...process.env, PATH: `${dir}:${process.env.PATH ?? ''}` } });
  const c = JSON.parse(readFileSync(out, 'utf8')).cases[0];
  assert.deepEqual(c.hidden, ['tests/audit-command-cutover.test.cjs', 'tests/debug-session-management.test.cjs']);
  assert.deepEqual(c.run, ['tests/audit-command-cutover.test.cjs']);
  assert.match(c.runReason, /5011/);
});

const GOOD: PreflightReport = { ok: true, resolvedModel: 'local-default', isolation: 'seatbelt', failures: [] };
const done = (o: unknown): SessionResult => ({ outcome: 'completed', structuredOutput: o, usage: { toolCalls: 0, modelTurns: 1, wallMs: 1 } });
class Model implements AgentRunner {
  readonly name = 'fake'; readonly pinnedVersion = '0'; calls = 0; fn: (req: SessionRequest) => unknown;
  constructor(fn: (req: SessionRequest) => unknown) { this.fn = fn; }
  async preflight() { return GOOD; }
  async run(r: SessionRequest) { this.calls++; return done(this.fn(r)); }
}
const set = (): ReplaySet => JSON.parse(readFileSync(new URL('../fixtures/replay/synthetic.json', import.meta.url), 'utf8'));
const o = (m: AgentRunner) => ({ runner: m, localModels: ['local-default'], maxAttempts: 3, budgets: { maxToolCalls: 1, maxModelTurns: 1, wallTimeMs: 1000 } });
const smart = (r: SessionRequest) => r.task === 'review'
  ? (r.packetDir && /sum\.js|sumTo/.test(JSON.stringify(readPrompt(r))) ? { verdict: 'changes needed', findings: [{ id: 'f1', severity: 'major', path: 'src/sum.js', line: 3, rationale: 'off by one', correction: 'use <=' }] } : { verdict: 'no findings', findings: [] })
  : /crash|Exit code/i.test(JSON.stringify(readPrompt(r))) ? { kind: 'bug', outcome: 'likely-bug', summary: 'crash', severity: 'major', risk: 'low', quickWin: false, evidence: [{ kind: 'reporter-claim', detail: 'Exits with code 1 when saving an empty document.' }] } : { kind: 'question', outcome: 'needs-info', summary: 'vague', questions: ['Which version are you running?', 'What are the exact steps?'] };
import { readFileSync as rf } from 'node:fs';
import { join } from 'node:path';
const readPrompt = (r: SessionRequest) => rf(join(r.packetDir, 'prompt.txt'), 'utf8');

test('replay rejects unknown backends and incomplete or non-loopback broker selections', async () => {
  const c = { cwd: process.cwd(), env: {}, now: Date.now };
  assert.match((await replay({ ...c, flags: { 'inference-backend': 'other' } })).text, /must be mlx-serve or broker/);
  assert.match((await replay({ ...c, flags: { 'inference-backend': 'broker' } })).text, /broker requires/);
  const flags = { 'inference-backend': 'broker', runner: 'opencode', 'model-url': 'https://remote.example/v1', 'model-id': 'm' };
  assert.match((await replay({ ...c, flags, env: { WARDEN_REPLAY_UPSTREAM: 'https://remote.example/v1' } })).text, /loopback/);
  flags['model-url'] = 'http://127.0.0.1:1234/v1';
  assert.match((await replay({ ...c, flags, env: { WARDEN_REPLAY_UPSTREAM: 'https://user:secret@remote.example/v1' } })).text, /without userinfo/);
});

test('required repository context rejects missing clone or case revisions before running a model', async () => {
  const m = new Model(smart);
  await assert.rejects(runReplay(set(), { ...o(m), fileInput: 'reference' }), /reference input requires/);
  await assert.rejects(runReplay(set(), { ...o(m), requireRepoContext: true }), /needs a local lookup clone/);
  await assert.rejects(runReplay(set(), { ...o(m), lookupClone: '/unused', requireRepoContext: true }), /no valid repository revision/);
  assert.equal(m.calls, 0);
});

test('replay saves the experiment configuration and refuses unsupported context modes', async (t) => {
  const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { InstanceStorage } = await import('../src/storage/instance.ts');
  const cwd = mkdtempSync(join(tmpdir(), 'warden-replay-config-')); t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, '.github'));
  writeFileSync(join(cwd, '.github/warden.yml'), 'schemaVersion: 1\nrepository: a/b\nmaintainers: [m]\n');
  const home = join(cwd, 'state'); InstanceStorage.open(home, 'a/b', { create: true });
  const file = join(cwd, 'set.json'); writeFileSync(file, JSON.stringify(set()));
  const c = { cwd, env: { WARDEN_HOME: home }, now: Date.now };
  const flags = { set: file, 'context-limit': '128000', compaction: 'off' };
  const result = await replay({ ...c, flags });
  assert.equal(result.code, 0, result.text);
  const report = JSON.parse(readFileSync(String(result.data.reportFile), 'utf8'));
  assert.equal(report.execution.fileInput, 'inline');
  assert.equal(report.execution.compaction, 'off');
  assert.equal(report.execution.contextLimit, 128000);
  assert.equal(report.execution.outputLimit, null, 'no client output cap is recorded explicitly');
  assert.equal(report.execution.taskBudgets.review.maxToolCalls, null, 'JSON null represents an unbounded budget');
  assert.match(report.execution.setSha256, /^[0-9a-f]{64}$/);
  assert.equal(report.execution.maxAttempts, null, 'no attempt cap by default: JSON null');
  assert.match((await replay({ ...c, flags: { ...flags, 'file-input': 'reference' } })).text, /requires --lookup-clone and cannot be combined with --patch-only/);
  assert.match((await replay({ ...c, flags: { ...flags, 'patch-only': true, 'require-repo-context': true } })).text, /--patch-only contradicts --require-repo-context/);
  const po = await replay({ ...c, flags: { ...flags, 'patch-only': true } });
  assert.equal(po.code, 0, po.text); assert.equal(JSON.parse(readFileSync(String(po.data.reportFile), 'utf8')).execution.patchOnly, true);
  assert.equal(report.execution.patchOnly, false, 'tools on is the default');
  assert.match((await replay({ ...c, flags: { ...flags, 'file-input': 'unknown' } })).text, /must be inline or reference/);
  assert.match((await replay({ ...c, flags: { ...flags, compaction: 'unknown' } })).text, /must be auto or off/);
});

test('replay measures recall, false positives, accepted rate and triage accuracy per case against a simulated repository', async () => {
  const rep = await runReplay(set(), o(new Model(smart)));
  assert.equal(rep.metrics.recall, 1); assert.equal(rep.metrics.falsePositiveRate, 0); assert.equal(rep.metrics.acceptedRate, 1); assert.equal(rep.metrics.triageAccuracy, 1);
  assert.deepEqual(rep.results.map((x) => x.outcome), ['accepted', 'accepted', 'accepted', 'accepted']);
  assert.deepEqual(rep.results[2].triage?.evidence, [{ kind: 'reporter-claim', detail: 'Exits with code 1 when saving an empty document.' }], 'triage evidence is retained for diagnosis, not reduced to two labels');
});

test('a synthetic or too-small set can never qualify, however well the model does; activation is never performed', async () => {
  const rep = await runReplay(set(), o(new Model(smart)));
  assert.equal(rep.qualification.qualified, false); assert.match(rep.qualification.reasons.join(' '), /synthetic/); assert.match(rep.qualification.reasons.join(' '), /only 2 PR case/); assert.match(rep.activation, /separate, explicit owner step/);
});

test('a full-size, maintainer-curated set that the model handles well qualifies; thresholds are enforced (a noisy reviewer does not)', async () => {
  const big: ReplaySet = { name: 'real', curatedBy: 'maint', cases: [] };
  const pr = set().cases[0]; const iss = set().cases[2];
  for (let i = 0; i < 20; i++) { big.cases.push({ ...pr, id: `pr${i}` } as never, { ...iss, id: `is${i}` } as never); }
  assert.equal((await runReplay(big, o(new Model(smart)))).qualification.qualified, true);
  const noisy = new Model((r) => r.task === 'review' ? { verdict: 'changes needed', findings: [{ id: 'f1', severity: 'major', path: 'src/sum.js', line: 3, rationale: 'x', correction: 'y' }, { id: 'f2', severity: 'minor', path: 'src/sum.js', line: 99, rationale: 'x', correction: 'y' }, { id: 'f3', severity: 'minor', path: 'src/sum.js', line: 98, rationale: 'x', correction: 'y' }] } : smart(r));
  const bad = await runReplay(big, o(noisy)); assert.equal(bad.qualification.qualified, false); assert.match(bad.qualification.reasons.join(' '), /blocking-finding agreement/);
});

test('a stop mid-replay means the set is not qualified; malformed sets are rejected before any model call', async () => {
  const m = new Model(smart); let n = 0; const rep = await runReplay(set(), { ...o(m), stopped: () => n++ >= 1 });
  assert.ok(rep.results.some((x) => x.outcome.startsWith('not-run'))); assert.match(rep.qualification.reasons.join(' '), /stopped/);
  for (const bad of [{}, { name: 'x', cases: [{ id: 'a', kind: 'review', files: [], expect: { clean: true } }] }, { name: 'x', cases: [{ id: 'a', kind: 'triage', expect: {} }] }, { name: 'x', cases: [{ id: 'a', kind: 'zzz' }] }]) assert.ok(validateSet(bad));
  const mm = new Model(smart); await assert.rejects(runReplay({ name: 'x', curatedBy: 'm', cases: [{ id: 'a', kind: 'zzz' } as never] }, o(mm))); assert.equal(mm.calls, 0);
});

test('malformed expectations and unsafe case identifiers fail structural validation explicitly', () => {
  const pr = set().cases[0];
  for (const change of [{ id: '../outside' }, { id: 'bad\0id' }, { title: null }, { base: 42 }, { critical: 'false' }, { expect: {} }, { expect: { mustFind: null } }, { expect: { mustFind: [null] } }, { expect: { clean: true, mustFind: [{ path: 'a', lineMin: 1, lineMax: 1 }] } }, { expect: { clean: true, verifiedReal: [null] } }]) {
    assert.ok(validateSet({ name: 'invalid', cases: [{ ...pr, ...change }] }));
  }
  assert.ok(validateSet({ name: 'invalid', curatedBy: 42, cases: [pr] }));
  assert.ok(validateSet({ name: 'invalid', synthetic: 'false', cases: [pr] }));
});

test('case canaries reject unreachable defects and overbroad or invalid triage expectations before running a model', async () => {
  const s = set(); const pr = s.cases[0];
  if (pr.kind !== 'review') throw new Error('expected review fixture');
  const bad: ReplaySet = { ...s, cases: [
    { ...pr, id: 'missing-defect', critical: true, expect: { mustFind: [{ path: 'src/missing.js', lineMin: 1, lineMax: 1 }] } },
    { id: 'overbroad', kind: 'triage', title: 't', body: 'b', expect: { kind: ['bug', 'enhancement', 'feature', 'question', 'other'], outcome: ['not-actionable', 'needs-info', 'likely-bug', 'feature-proposal', 'escalate'] } },
    { id: 'invalid-kind', kind: 'triage', title: 't', body: 'b', expect: { kind: 'not-a-kind', outcome: 'needs-info' } },
    s.cases[2],
  ] };
  const model = new Model(smart); const rep = await runReplay(bad, o(model));
  assert.deepEqual(rep.rejected.map((x) => x.id), ['missing-defect', 'overbroad', 'invalid-kind']);
  assert.equal(rep.rejected[0].checks.find((x) => x.check === 'oracle_max')?.status, 'fail');
  assert.equal(rep.rejected[1].checks.find((x) => x.check === 'canary_floor')?.status, 'fail');
  assert.equal(rep.rejected[2].checks.find((x) => x.check === 'oracle_max')?.status, 'fail');
  assert.equal(rep.cases, 1); assert.equal(rep.issues, 1); assert.equal(rep.prs, 0); assert.equal(model.calls, 1);
  assert.match(rep.qualification.reasons.join(' '), /critical case\(s\) rejected.*missing-defect/);
});

test('a triage case may score one facet without asserting the other', () => {
  const allKinds = ['bug', 'enhancement', 'feature', 'question', 'other'];
  const allOutcomes = ['not-actionable', 'needs-info', 'likely-bug', 'feature-proposal', 'escalate'];
  const cases: ReplaySet = { name: 'facet controls', curatedBy: 'test', cases: [
    { id: 'outcome-only', kind: 'triage', title: 't', body: 'b', expect: { kind: allKinds, outcome: 'needs-info' } },
    { id: 'kind-only', kind: 'triage', title: 't', body: 'b', expect: { kind: 'bug', outcome: allOutcomes } },
  ] };
  for (const result of validateCases(cases)) assert.equal(result.checks.find((c) => c.check === 'canary_floor')?.status, 'pass');
});

test('validate-only reports failing case and check without starting a runner', async (t) => {
  const { mkdtempSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'warden-validation-command-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'set.json'); const s = set();
  s.cases = [{ id: 'bad-kind', kind: 'triage', title: 't', body: 'b', expect: { kind: 'invalid', outcome: 'needs-info' } }];
  writeFileSync(file, JSON.stringify(s));
  const result = await replay({ cwd: dir, env: {}, now: Date.now, flags: { set: file, 'validate-only': true } });
  assert.equal(result.code, 2);
  assert.match(result.text, /rejected bad-kind: oracle_max/);
  writeFileSync(file, JSON.stringify({ name: 'invalid' }));
  const invalidSplit = await replay({ cwd: dir, env: {}, now: Date.now, flags: { set: file, split: 'dev', 'validate-only': true } });
  assert.equal(invalidSplit.code, 2);
  assert.match(invalidSplit.text, /invalid set/);
});

test('canaries mark inapplicable controls and validate named revisions against the supplied clone', async (t) => {
  const { execFileSync } = await import('node:child_process');
  const { mkdtempSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'warden-case-validation-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q', dir]);
  writeFileSync(join(dir, 'a'), 'content\n'); execFileSync('git', ['-C', dir, 'add', 'a']);
  execFileSync('git', ['-C', dir, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'fixture']);
  const sha = execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const s = set(); const pr = s.cases[0];
  if (pr.kind !== 'review') throw new Error('expected review fixture');
  const cases: ReplaySet = { ...s, cases: [{ ...pr, head: sha }] };
  const unchecked = validateCases(cases)[0];
  assert.equal(unchecked.checks.find((x) => x.check === 'canary_floor')?.status, 'not-applicable');
  assert.equal(unchecked.checks.find((x) => x.check === 'episode_determinism')?.status, 'not-applicable');
  assert.equal(validateCases(cases, dir)[0].checks.find((x) => x.check === 'episode_determinism')?.status, 'pass');
  const missing: ReplaySet = { ...cases, cases: [{ ...pr, head: 'f'.repeat(40) }] };
  assert.equal(validateCases(missing, dir)[0].checks.find((x) => x.check === 'episode_determinism')?.status, 'fail');
  const model = new Model(smart); const rep = await runReplay(missing, { ...o(model), lookupClone: dir });
  assert.equal(model.calls, 0); assert.equal(rep.rejected[0].id, pr.id);
});

test('stopped cases remain in review and triage accuracy denominators', async () => {
  const rep = await runReplay(set(), { ...o(new Model(smart)), stopped: () => true });
  assert.deepEqual(rep.metrics.defectRecall, { num: 0, den: 1 });
  assert.deepEqual(rep.metrics.triageAgreement, { num: 0, den: 2 });
  assert.match(rep.qualification.reasons.join(' '), /stopped/);
});

test('a triage expectation may list several acceptable kinds and outcomes; an empty list is rejected', async () => {
  const { validateSet } = await import('../src/replay/replay.ts');
  assert.equal(validateSet({ name: 'x', curatedBy: 'm', cases: [{ id: 't1', kind: 'triage', title: 't', body: 'b', expect: { kind: ['bug', 'question'], outcome: ['needs-info'] } }] }), null);
  assert.match(String(validateSet({ name: 'x', curatedBy: 'm', cases: [{ id: 't1', kind: 'triage', title: 't', body: 'b', expect: { kind: [], outcome: 'needs-info' } }] })), /needs expect\.kind/);
});

test('the public-set builder preserves reproduction evidence near the end of a long issue body', async (t) => {
  const { execFileSync } = await import('node:child_process');
  const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'warden-set-builder-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, 'bin'); mkdirSync(bin);
  const body = 'Environment details. '.repeat(350) + '\nReproduction: save an empty document; expected success, actual exit code 1.';
  writeFileSync(join(bin, 'gh'), `#!/usr/bin/env node
const endpoint = process.argv.at(-1);
console.log(JSON.stringify(endpoint.includes('/issues/') ? { title: 'Crash', body: ${JSON.stringify(body)} }
  : endpoint.includes('/files?') ? [{ filename: 'src/file.js', status: 'modified', patch: '@@ -1 +1 @@\\n-before\\n+after' }]
  : { head: { sha: 'a'.repeat(40) }, base: { sha: 'b'.repeat(40) } }));
`, { mode: 0o755 });
  const output = join(dir, 'set.json');
  const refs = (name: string): { cases: Array<{ number: number }> } => JSON.parse(readFileSync(new URL(`../../../proof/p7/candidates/${name}.json`, import.meta.url), 'utf8'));
  const decisions = join(dir, 'decisions.json');
  writeFileSync(decisions, JSON.stringify({ drop: [...refs('issues').cases.slice(1).map((c) => `issue-${c.number}`), ...refs('prs').cases.map((c) => `pr-${c.number}`)] }));
  execFileSync(process.execPath, [new URL('../../../proof/p7/build-set.ts', import.meta.url).pathname, '--curated-by', 'synthetic-test', '--out', output, '--decisions', decisions], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
  const built: ReplaySet = JSON.parse(readFileSync(output, 'utf8'));
  const issues = built.cases.filter((c) => c.kind === 'triage');
  assert.ok(issues.length > 0);
  assert.ok(issues.every((c) => c.body === body), 'building a benchmark must not silently discard the reproduction');
});

test('the public-set builder carries a clean case\'s verified-real locations into the set, without the evidence notes (owner ruling 2026-12-14)', async (t) => {
  const { execFileSync } = await import('node:child_process');
  const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { validateSet } = await import('../src/replay/replay.ts');
  const dir = mkdtempSync(join(tmpdir(), 'warden-set-builder-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, 'bin'); mkdirSync(bin);
  writeFileSync(join(bin, 'gh'), `#!/usr/bin/env node
const endpoint = process.argv.at(-1);
console.log(JSON.stringify(endpoint.includes('/files?') ? [{ filename: 'src/file.js', status: 'modified', patch: '@@ -1 +1 @@\\n-before\\n+after' }]
  : { head: { sha: 'a'.repeat(40) }, base: { sha: 'b'.repeat(40) } }));
`, { mode: 0o755 });
  const prs = join(dir, 'prs.json');
  writeFileSync(prs, JSON.stringify({ repo: 'o/r', cases: [
    { number: 1, title: 'checked', kind: 'clean', verifiedReal: [{ path: 'src/file.js', lineMin: 3, lineMax: 5, evidence: 'comment contradicts the code' }, { path: 'docs/off-diff.md', lineMin: 9, lineMax: 9, evidence: 'stale doc line' }] },
    { number: 2, title: 'plain', kind: 'clean' }] }));
  const decisions = join(dir, 'decisions.json'); writeFileSync(decisions, JSON.stringify({ sourceCandidates: [prs] }));
  const output = join(dir, 'set.json');
  execFileSync(process.execPath, [new URL('../../../proof/p7/build-set.ts', import.meta.url).pathname, '--curated-by', 'synthetic-test', '--out', output, '--decisions', decisions], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
  const built: ReplaySet = JSON.parse(readFileSync(output, 'utf8'));
  assert.deepEqual(built.cases.map((c) => c.expect), [
    { clean: true, verifiedReal: [{ path: 'src/file.js', lineMin: 3, lineMax: 5 }, { path: 'docs/off-diff.md', lineMin: 9, lineMax: 9 }] },
    { clean: true }]);
  assert.equal(validateSet(built), null);
});

test('replay enforces the wall-time budget with a REAL clock (the fake world clock is frozen and must not disable the cap)', async () => {
  const runner = { name: 'slow', pinnedVersion: '0', async preflight() { return { ok: true, resolvedModel: 'local-default', isolation: 'seatbelt', failures: [] }; },
    async run(_req: unknown, signal: AbortSignal, mon: { observe(d: object): string | null }) { while (!signal.aborted) { mon.observe({}); await new Promise((r) => setTimeout(r, 20)); } return { outcome: 'interrupted' as const, usage: { toolCalls: 0, modelTurns: 0, wallMs: 0 } }; } };
  const set = { name: 's', curatedBy: 'x', synthetic: true, cases: [{ id: 'pr-1', kind: 'review' as const, title: 't', files: [{ path: 'a.ts', status: 'modified', patch: '@@ -1 +1 @@\n-a\n+b' }], expect: { clean: true as const } }] };
  const t0 = Date.now();
  const rep = await runReplay(set, { runner: runner as never, localModels: ['local-default'], maxAttempts: 3, budgets: { maxToolCalls: 5, maxModelTurns: 5, wallTimeMs: 150 } });
  assert.ok(Date.now() - t0 < 5000, 'the session was cut off by the budget instead of running forever');
  assert.equal(rep.results[0].outcome, 'timed-out', 'W-15: reported under its own name, not as a rejection; the case is not run again'); assert.match(rep.results[0].reason ?? '', /wall-time budget/);
});

test('a finding outside mustFind that evidence showed to be real is counted as a real extra, not a false positive; an unverified extra stays one', async () => {
  const base = set(); const pr = base.cases[0]; assert.equal(pr.kind, 'review');
  const noisy = new Model((r) => r.task === 'review' ? { verdict: 'changes needed', findings: [{ id: 'f1', severity: 'major', path: 'src/sum.js', line: 3, rationale: 'x', correction: 'y' }, { id: 'f2', severity: 'minor', path: 'src/sum.js', line: 99, rationale: 'x', correction: 'y' }, { id: 'f3', severity: 'minor', path: 'src/sum.js', line: 98, rationale: 'x', correction: 'y' }] } : smart(r));
  const withVerdict: ReplaySet = { ...base, cases: [{ ...pr, expect: { ...pr.expect, verifiedReal: [{ path: 'src/sum.js', lineMin: 99, lineMax: 99 }] } } as never] };
  const rep = await runReplay(withVerdict, o(noisy)); const r0 = rep.results[0];
  assert.equal(r0.findings, 3); assert.equal(r0.realExtras, 1); assert.equal(r0.falsePositives, 1); assert.ok(Math.abs((rep.metrics.falsePositiveRate ?? 0) - 1 / 3) < 1e-9);
  const without = await runReplay({ ...base, cases: [pr] }, o(noisy)); assert.equal(without.results[0].falsePositives, 2); assert.equal(without.results[0].realExtras, undefined);
});

test('one known defect can have curator-approved citations at either the changed function or its broken caller', async () => {
  const { mkdirSync, writeFileSync } = await import('node:fs');
  const base = set(); const pr = base.cases[0]; assert.equal(pr.kind, 'review');
  if (pr.kind !== 'review') throw new Error('expected review fixture');
  const expected = { path: 'src/sum.js', lineMin: 3, lineMax: 3, alsoAt: [{ path: 'src/caller.js', lineMin: 4, lineMax: 4 }] };
  const cases: ReplaySet = { ...base, cases: [{ ...pr, base: 'a'.repeat(40), expect: { mustFind: [expected] } }] };
  const caller = new Model(() => ({ verdict: 'changes needed', findings: [{ id: 'contract', severity: 'major', path: 'src/caller.js', line: 4, rationale: 'caller relies on inclusive sum', correction: 'restore the inclusive contract' }] }));
  const rep = await runReplay(cases, { ...o(caller), contextFor: (_rev, dest) => { mkdirSync(join(dest, 'src'), { recursive: true }); writeFileSync(join(dest, 'src/caller.js'), '\n\n\nsumTo(3);\n'); } });
  assert.equal(rep.results[0].hits, 1);
  assert.equal(rep.results[0].expected, 1, 'alternative citations are not additional defects');
  assert.equal(rep.results[0].falsePositives, 0);
  assert.deepEqual(rep.metrics.defectRecall, { num: 1, den: 1 });
  const locations = new Model(() => ({ verdict: 'changes needed', findings: [
    { id: 'function', severity: 'major', path: 'src/sum.js', line: 3, rationale: 'inclusive contract was changed', correction: 'restore the contract' },
    { id: 'caller', severity: 'major', path: 'src/caller.js', line: 4, rationale: 'caller relies on inclusive sum', correction: 'restore the contract' },
    { id: 'unapproved', severity: 'major', path: 'src/caller.js', line: 5, rationale: 'unrelated claim', correction: 'unrelated edit' },
  ] }));
  const repeated = await runReplay(cases, { ...o(locations), contextFor: (_rev, dest) => { mkdirSync(join(dest, 'src'), { recursive: true }); writeFileSync(join(dest, 'src/caller.js'), '\n\n\nsumTo(3);\n'); } });
  assert.equal(repeated.results[0].hits, 1, 'two approved citations still describe just one expected defect');
  assert.equal(repeated.results[0].falsePositives, 1, 'an unapproved line on the same caller is not excused');
  assert.deepEqual(repeated.metrics.findingPrecision, { num: 2, den: 3 });
  for (const alsoAt of [[], [{ path: '', lineMin: 1, lineMax: 1 }], [{ path: 'src/caller.js', lineMin: 4, lineMax: 3 }], [{ path: 'src/caller.js', lineMin: 0, lineMax: 1 }]]) {
    assert.match(String(validateSet({ ...cases, cases: [{ ...pr, expect: { mustFind: [{ ...expected, alsoAt }] } }] })), /alsoAt needs/);
  }
});

test('each replay case gets its own packet directory: one case never sees files left by the previous case', async () => {
  const seen: string[] = [];
  const spy = new Model((r) => { seen.push(r.packetDir); return r.task === 'review' ? { verdict: 'no findings', findings: [] } : { kind: 'question', outcome: 'needs-info', summary: 's', questions: ['q1?', 'q2?'] }; });
  const s = set(); const prs = s.cases.filter((c) => c.kind === 'review');
  await runReplay({ ...s, cases: prs }, o(spy));
  assert.equal(new Set(seen).size, prs.length); assert.ok(prs.length >= 2);
});

test('a replay case gets the live number of attempts, and every session is measured per task for setting budgets (audit 2026-11-29 items 6 and 7)', async () => {
  const seen: Array<{ task: string; turns: number }> = []; let n = 0;
  const runner: AgentRunner = { name: 'fake', pinnedVersion: '0', async preflight() { return GOOD; },
    async run(r: SessionRequest, _s: AbortSignal, mon: { observe(d: object): string | null }) {
      seen.push({ task: r.task, turns: r.budgets.maxModelTurns }); mon.observe({ modelTurns: 2, toolCalls: 3 });
      if (r.task === 'review' && ++n === 1) return done({ nonsense: true });   // the first attempt slips; live would retry it
      return done(smart(r));
    } };
  const rep = await runReplay(set(), { ...o(runner), budgets: { maxToolCalls: 50, maxModelTurns: 9, wallTimeMs: 60_000 }, taskBudgets: { review: { maxToolCalls: 50, maxModelTurns: 30, wallTimeMs: 60_000 }, triage: { maxToolCalls: 50, maxModelTurns: 7, wallTimeMs: 60_000 } } });
  const first = rep.results.find((x) => x.kind === 'review')!;
  assert.equal(first.outcome, 'accepted', 'the retry is accepted, as the next live run would be'); assert.equal(first.attempts, 2); assert.equal(first.sessions?.length, 2);
  assert.deepEqual([...new Set(seen.filter((x) => x.task === 'review').map((x) => x.turns))], [30]); assert.deepEqual([...new Set(seen.filter((x) => x.task === 'triage').map((x) => x.turns))], [7]);
  const m = rep.metrics.measured!; assert.equal(m.review!.sessions, seen.filter((x) => x.task === 'review').length); assert.deepEqual(m.review!.modelTurns, { median: 2, p95: 2, max: 2 }); assert.deepEqual(m.triage!.toolCalls, { median: 3, p95: 3, max: 3 }); assert.equal(m.review!.budgetHit, 0);
  // Owner ruling 2026-11-29: the prompt's length and the largest input and output per turn are measured where the harness reports them; findings and finding text are measured on accepted reviews.
  const sized: AgentRunner = { name: 'fake', pinnedVersion: '0', async preflight() { return GOOD; },
    async run(r: SessionRequest, _s: AbortSignal, mon: { observe(d: object): string | null }) { mon.observe({ modelTurns: 1 }); return { ...done(smart(r)), usage: { toolCalls: 0, modelTurns: 1, wallMs: 1, promptChars: 1234, maxInputTokens: 900, maxOutputTokens: 300 } }; } };
  const ms = (await runReplay(set(), o(sized))).metrics.measured!;
  assert.deepEqual(ms.review!.promptChars, { median: 1234, p95: 1234, max: 1234 }); assert.deepEqual(ms.triage!.inputTokens, { median: 900, p95: 900, max: 900 }); assert.deepEqual(ms.review!.outputTokens, { median: 300, p95: 300, max: 300 });
  assert.ok(ms.review!.findings && ms.review!.longestText, 'findings per accepted review and the longest finding text are measured'); assert.equal(m.review!.promptChars, undefined, 'a harness that reports no prompt length gives no number');
  const capped = await runReplay(set(), { ...o(new Model(() => ({ nonsense: true }))), maxAttempts: 1 });
  assert.ok(capped.results.every((x) => x.attempts === 1), 'maxAttempts caps it');
});

test('triage orientation (ladder arm B) needs the required repository snapshot and is refused without it', async () => {
  const m = new Model(smart);
  await assert.rejects(runReplay(set(), { ...o(m), orientation: true }), /orientation needs required repository context/);
  assert.equal(m.calls, 0);
});

// W-23 (issue 84): each `review.uncertainFindings` option is replayed through the replay harness, which applies it exactly as live posting does.
const uncertainCase = (): ReplaySet => {
  const base = set(); const pr = base.cases[0]; if (pr.kind !== 'review') throw new Error('expected review fixture');
  const other = { path: 'src/other.js', status: 'modified', patch: '@@ -1,3 +1,3 @@\n a\n-b\n+c\n d' };
  return { ...base, cases: [{ ...pr, files: [...pr.files, other] }] };
};
const confident = new Model(() => ({ verdict: 'changes needed', findings: [
  { id: 'real', severity: 'major', path: 'src/sum.js', line: 3, confidence: 0.9, rationale: 'off by one', correction: 'use <=' },
  { id: 'unsure', severity: 'minor', path: 'src/other.js', line: 2, confidence: 0.2, rationale: 'maybe wrong', correction: 'check it' },
  { id: 'edge', severity: 'minor', path: 'src/other.js', line: 3, confidence: 0.5, rationale: 'exactly at the minimum', correction: 'check it' },
  { id: 'silent', severity: 'minor', path: 'src/other.js', line: 1, rationale: 'reports no confidence', correction: 'check it' },
] }));

test('W-23 replay, no option given: every finding is scored and none is marked', async () => {
  const rep = await runReplay(uncertainCase(), o(confident));
  const r = rep.results[0]; assert.equal(r.findings, 4); assert.equal(r.uncertain, undefined); assert.ok(r.items!.every((i) => i.uncertain === undefined));
});

test('W-23 replay, maintainer-decides: every finding is surfaced and only the one below the minimum is marked, with the option recorded on it', async () => {
  const rep = await runReplay(uncertainCase(), { ...o(confident), uncertain: { option: 'maintainer-decides', minConfidence: 0.5 } });
  const r = rep.results[0];
  assert.equal(r.findings, 4, 'nothing is dropped'); assert.equal(r.hits, 1);
  assert.deepEqual(r.items!.filter((i) => i.uncertain).map((i) => i.id), ['unsure'], 'a finding AT the minimum, and one with no confidence, are untouched');
  assert.deepEqual(r.items!.find((i) => i.id === 'unsure')!.uncertain, { option: 'maintainer-decides', confidence: 0.2, minConfidence: 0.5 });
  assert.deepEqual(r.uncertain, { option: 'maintainer-decides', minConfidence: 0.5, flagged: 1, dropped: [] });
});

test('W-23 replay, drop-below-confidence: the below-minimum finding is not surfaced or scored, and is named with the option that dropped it', async () => {
  const rep = await runReplay(uncertainCase(), { ...o(confident), uncertain: { option: 'drop-below-confidence', minConfidence: 0.5 } });
  const r = rep.results[0];
  assert.equal(r.findings, 3); assert.deepEqual(r.items!.map((i) => i.id).sort(), ['edge', 'real', 'silent']); assert.ok(r.items!.every((i) => i.uncertain === undefined));
  assert.equal(r.falsePositives, 2, 'the dropped finding no longer counts as a false positive');
  assert.equal(r.uncertain!.option, 'drop-below-confidence'); assert.equal(r.uncertain!.flagged, 0);
  assert.equal(r.uncertain!.dropped.length, 1); assert.equal(r.uncertain!.dropped[0].confidence, 0.2); assert.match(r.uncertain!.dropped[0].fingerprint, /^[0-9a-f]{16}$/);
});

test('W-23: warden.yml selects each option and the replay command records the option it used', async (t) => {
  const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { InstanceStorage } = await import('../src/storage/instance.ts');
  const cwd = mkdtempSync(join(tmpdir(), 'warden-replay-uncertain-')); t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, '.github'));
  const home = join(cwd, 'state'); InstanceStorage.open(home, 'a/b', { create: true });
  const file = join(cwd, 'set.json'); writeFileSync(file, JSON.stringify(set()));
  for (const [review, want] of [['', { uncertainFindings: 'maintainer-decides', minConfidence: 0.5 }], ['review: { uncertainFindings: maintainer-decides, minConfidence: 0.3 }\n', { uncertainFindings: 'maintainer-decides', minConfidence: 0.3 }], ['review: { uncertainFindings: drop-below-confidence, minConfidence: 0.8 }\n', { uncertainFindings: 'drop-below-confidence', minConfidence: 0.8 }]] as const) {
    writeFileSync(join(cwd, '.github/warden.yml'), `schemaVersion: 1\nrepository: a/b\nmaintainers: [m]\n${review}`);
    const result = await replay({ cwd, env: { WARDEN_HOME: home }, now: Date.now, flags: { set: file } });
    assert.equal(result.code, 0, result.text);
    const report = JSON.parse(readFileSync(String(result.data.reportFile), 'utf8'));
    assert.equal(report.execution.uncertainFindings, want.uncertainFindings); assert.equal(report.execution.minConfidence, want.minConfidence);
  }
});

test('W-27: a replay report records how often test-dispute happened in Implement and Rework, with the attempts it is out of, and says so in its text', async (t) => {
  const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { InstanceStorage } = await import('../src/storage/instance.ts');
  const cwd = mkdtempSync(join(tmpdir(), 'warden-replay-trial-')); t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, '.github')); writeFileSync(join(cwd, '.github/warden.yml'), 'schemaVersion: 1\nrepository: a/b\nmaintainers: [m]\n');
  const home = join(cwd, 'state'); const st = InstanceStorage.open(home, 'a/b', { create: true });
  const file = join(cwd, 'set.json'); writeFileSync(file, JSON.stringify(set())); const c = { cwd, env: { WARDEN_HOME: home }, now: Date.now, flags: { set: file } };
  const empty = await replay(c); assert.match(empty.text, /test-dispute trial: no Implement or Rework attempt is on record yet/);
  assert.deepEqual(JSON.parse(readFileSync(String(empty.data.reportFile), 'utf8')).implementTrial.implement, { records: 0, attempts: 0, frozenAttempts: 0, disputedAttempts: 0, disputes: 0 });
  mkdirSync(st.path('implement')); mkdirSync(st.path('rework'));
  st.writeJson(st.path('implement', '7.json'), { v: 1, item: 7, log: [{ event: 'attempt-started' }, { event: 'tests-frozen' }, { event: 'test-dispute' }, { event: 'test-dispute' }] });
  st.writeJson(st.path('implement', '8.json'), { v: 1, item: 8, log: [{ event: 'attempt-started' }, { event: 'tests-frozen' }, { event: 'verified' }] });
  st.writeJson(st.path('rework', '9.json'), { v: 1, item: 9, started: 1, log: [{ event: 'attempt-started' }, { event: 'test-dispute' }] });
  const r = await replay({ ...c, now: () => Date.now() + 5000 }); const report = JSON.parse(readFileSync(String(r.data.reportFile), 'utf8'));
  assert.deepEqual(report.implementTrial.implement, { records: 2, attempts: 2, frozenAttempts: 2, disputedAttempts: 1, disputes: 2 }); assert.deepEqual(report.implementTrial.rework, { records: 1, attempts: 1, frozenAttempts: null, disputedAttempts: 1, disputes: 1 });
  assert.match(r.text, /test-dispute trial: Implement 1 of 2 attempt\(s\) that froze tests ended in a dispute \(2 dispute\(s\) over 2 attempt\(s\) started\); Rework 1 of 1 attempt\(s\) \(1 dispute\(s\)\)/);
});

test('replay sessions have the repository tools by default; patch-only is the explicit opt-out and gives the old surface', async () => {
  const seen: Array<{ task: string; allow: string[] }> = [];
  const spy = new Model((r) => { seen.push({ task: r.task, allow: [...r.tools.allow] }); return smart(r); });
  await runReplay(set(), o(spy));
  assert.ok(seen.length > 0);
  assert.ok(seen.every((x) => x.allow.join() === 'read,glob,grep,shell,subagent'), `default: every triage and review session has repository, shell and subagent tools, got ${JSON.stringify(seen.map((x) => x.allow))}`);
  seen.length = 0;
  await runReplay(set(), { ...o(spy), patchOnly: true });
  assert.deepEqual([...new Set(seen.filter((x) => x.task === 'review').map((x) => x.allow.join()))], ['read'], 'patch-only review: read on the packet');
  assert.deepEqual([...new Set(seen.filter((x) => x.task === 'triage').map((x) => x.allow.join()))], [''], 'patch-only triage: no tools');
  await assert.rejects(runReplay(set(), { ...o(spy), patchOnly: true, requireRepoContext: true }), /contradict/);
});

// ADR 0036 d4 / PRD section 11 evidence item 19: replay records an environmentProblem on a healthy case (a report nothing justifies: a finding about the prompt) and on a planted broken case (an input the task names that is not there).
test('replay records each case\'s environmentProblem reports, on a healthy case and on a planted missing-file case, and counts them by kind; a case with none has none', async () => {
  const s = set(); const vague = s.cases.find((c) => c.id === 'issue-vague')!; assert.equal(vague.kind, 'triage');
  s.cases.push({ ...JSON.parse(JSON.stringify(vague)), id: 'planted-missing-file', title: 'Planted: the attachment is missing', body: 'The log is in planted-missing.txt, attached to this issue.' });
  const m = new Model((r) => {
    const base = smart(r); const prompt = readPrompt(r);
    if (r.task === 'triage' && /planted-missing\.txt/.test(prompt) && !existsSync(join(r.packetDir, 'planted-missing.txt'))) return { ...base, environmentProblem: { kind: 'missing-input', detail: 'planted-missing.txt, named in the issue, is not in the packet' } };
    if (r.task === 'triage' && /Saving crashes/.test(prompt)) return { ...base, environmentProblem: { kind: 'environment', detail: 'everything felt slow' } };
    return base;
  });
  const rep = await runReplay(s, o(m)); const by = new Map(rep.results.map((x) => [x.id, x]));
  assert.deepEqual(by.get('planted-missing-file')!.environmentProblems, [{ kind: 'missing-input', detail: 'planted-missing.txt, named in the issue, is not in the packet' }], 'the broken case records the report');
  assert.deepEqual(by.get('issue-crash')!.environmentProblems, [{ kind: 'environment', detail: 'everything felt slow' }], 'a healthy case that reports anyway is recorded too');
  assert.equal(by.get('pr-off-by-one')!.environmentProblems, undefined); assert.equal(by.get('issue-vague')!.environmentProblems, undefined);
  assert.equal(by.get('issue-crash')!.outcome, 'accepted', 'a report is not an item failure'); assert.equal(by.get('planted-missing-file')!.outcome, 'accepted'); assert.equal(by.get('issue-crash')!.attempts, 1, 'and it uses no attempt');
  assert.deepEqual(rep.metrics.environmentProblems, { total: 2, byKind: { environment: 1, 'missing-input': 1, 'tool-failure': 0, 'contract-ambiguous': 0 } });
  const none = await runReplay(set(), o(new Model(smart))); assert.equal(none.metrics.environmentProblems, undefined, 'a replay with no report carries no count');
});

// ADR 0018 model scorecard (W-42): "The §11 replay corpus is split into a regression set ... and a capability set (hard cases)."
test('a case may name its tier, regression or capability; anything else is refused, and the tier is copied to the case result', async () => {
  const s = set(); const [a, b] = s.cases; (a as { tier?: string }).tier = 'regression'; (b as { tier?: string }).tier = 'capability'; assert.equal(validateSet(s), null);
  const bad = set(); (bad.cases[0] as { tier?: string }).tier = 'easy'; assert.match(validateSet(bad)!, /tier must be regression or capability/);
  const rep = await runReplay(s, o(new Model(smart))); const byId = new Map(rep.results.map((r) => [r.id, r.tier]));
  assert.equal(byId.get(a.id), 'regression'); assert.equal(byId.get(b.id), 'capability'); assert.ok(rep.results.filter((r) => r.id !== a.id && r.id !== b.id).every((r) => !('tier' in r)), 'a case with no tier gets none');
});

// Build replay (owner direction 2026-12-14): past issues run through Triage, Implement and Review, judged by the real fix's hidden tests.
test('build replay: a set must say how to run named test files, give full commits, and name the real fix\'s tests', async () => {
  const { validateBuildSet } = await import('../src/replay/build.ts');
  const repo = { testFiles: { id: 'files', kind: 'test', command: 'node', args: ['--test', '{files}'] } };
  const c = { id: 'i1', kind: 'build', issue: 1, title: 't', body: 'b', base: 'a'.repeat(40), fix: 'b'.repeat(40), hidden: ['test/x.test.js'] };
  assert.equal(validateBuildSet({ name: 's', curatedBy: 'm', kind: 'build', repo, cases: [c] }), null);
  assert.match(validateBuildSet({ name: 's', curatedBy: 'm', kind: 'build', repo: { testFiles: { ...repo.testFiles, args: ['--test'] } }, cases: [c] })!, /\{files\}/);
  assert.match(validateBuildSet({ name: 's', curatedBy: 'm', kind: 'build', repo, cases: [{ ...c, hidden: [] }] })!, /no test file/);
  assert.match(validateBuildSet({ name: 's', curatedBy: 'm', kind: 'build', repo, cases: [{ ...c, base: 'abc' }] })!, /full base and fix/);
  assert.match(validateBuildSet({ name: 's', curatedBy: 'm', kind: 'build', repo, cases: [{ ...c, hidden: ['../x.test.js'] }] })!, /relative/);
});

test('build replay: Triage decides the branch: a likely bug is a fix, a feature or enhancement is a build, anything else stops at Triage', async () => {
  const { workKindFromTriage } = await import('../src/replay/build.ts');
  assert.equal(workKindFromTriage({ kind: 'bug', outcome: 'likely-bug' }), 'bug');
  assert.equal(workKindFromTriage({ kind: 'feature', outcome: 'feature-proposal' }), 'feature');
  assert.equal(workKindFromTriage({ kind: 'enhancement', outcome: 'feature-proposal' }), 'enhancement');
  for (const t of [{ kind: 'bug', outcome: 'needs-info' }, { kind: 'question', outcome: 'not-actionable' }, { kind: 'other', outcome: 'escalate' }] as const) assert.equal(workKindFromTriage(t), null);
});

test('a check names the test files it runs with {files}: one argument per file, or joined inside a longer argument; a check without it is unchanged', async () => {
  const { withFiles } = await import('../src/verify/executor.ts');
  const [a, b, c] = withFiles([{ id: 'a', kind: 'test', command: 'node', args: ['--test', '{files}'] }, { id: 'b', kind: 'test', command: 'node', args: ['run.cjs', '--files={files}'] }, { id: 'c', kind: 'lint', command: 'eslint', args: ['.'] }], ['t/x.test.js', 't/y.test.js']);
  assert.deepEqual(a.args, ['--test', 't/x.test.js', 't/y.test.js']); assert.deepEqual(b.args, ['run.cjs', '--files=t/x.test.js t/y.test.js']); assert.deepEqual(c.args, ['.']);
});

test('dependencies are installed once per lockfile from the base revision, outside the workspace, and linked into each checkout where git ignores the link', async (t) => {
  const { mkdtempSync, rmSync, writeFileSync, mkdirSync, lstatSync, readFileSync: rf } = await import('node:fs');
  const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const { git, cloneBase, changes } = await import('../src/git/workspace.ts'); const { prepareDeps, linkDeps } = await import('../src/verify/prepare.ts');
  const root = mkdtempSync(join(tmpdir(), 'warden-deps-')); t.after(() => rmSync(root, { recursive: true, force: true }));
  const src = join(root, 'src'); git(null, ['init', '-q', '-b', 'main', src]); writeFileSync(join(src, 'package.json'), '{"name":"x"}'); writeFileSync(join(src, '.gitignore'), '');
  const id = { GIT_AUTHOR_NAME: 's', GIT_AUTHOR_EMAIL: 's@x.io', GIT_COMMITTER_NAME: 's', GIT_COMMITTER_EMAIL: 's@x.io' };
  git(src, ['add', '-A']); git(src, ['commit', '-q', '-m', 'no lock'], { env: id }); const noLock = git(src, ['rev-parse', 'HEAD']).trim();
  writeFileSync(join(src, 'package-lock.json'), '{"lockfileVersion":3}'); git(src, ['add', '-A']); git(src, ['commit', '-q', '-m', 'lock'], { env: id }); const base = git(src, ['rev-parse', 'HEAD']).trim();
  let installs = 0; const install = (d: string) => { installs++; mkdirSync(join(d, 'node_modules', 'dep'), { recursive: true }); writeFileSync(join(d, 'node_modules', 'dep', 'index.js'), 'module.exports = 1;'); };
  const cache = { root: join(root, 'cache'), install };
  assert.equal(prepareDeps(src, noLock, cache).prep, null, 'no recognised lockfile: nothing is installed, and it says so');
  const a = prepareDeps(src, base, cache); const b = prepareDeps(src, base, cache); assert.ok(a.prep); assert.equal(installs, 1, 'one install per lockfile'); assert.match(b.note, /reused/);
  const ws = join(root, 'ws'); cloneBase(src, ws, base); linkDeps(ws, a.prep!);
  assert.ok(lstatSync(join(ws, 'node_modules')).isSymbolicLink()); assert.equal(rf(join(ws, 'node_modules', 'dep', 'index.js'), 'utf8'), 'module.exports = 1;');
  assert.deepEqual(changes(ws, base), [], 'the link is never a change, a test or a patch');
});
