import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { executeVettedProbes, investigateReview } from '../src/replay/investigation.ts';
import { NO_BUDGETS, outputContract } from '../src/runner/agent-runner.ts';
import type { AgentRunner, SessionRequest } from '../src/runner/agent-runner.ts';
import type { ReplaySet, ReviewCase } from '../src/replay/replay.ts';
import type { CheckResult } from '../src/verify/executor.ts';
import { runPairedReview } from '../src/replay/paired-review.ts';

test('source-only investigation retains attempts without exposing the oracle or executing probes', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'warden-investigation-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fixture = join(dir, 'fixture');
  execFileSync(process.execPath, [new URL('../scripts/build-evaluation-fixtures.ts', import.meta.url).pathname, fixture]);
  const set: ReplaySet = JSON.parse(readFileSync(join(fixture, 'set.json'), 'utf8'));
  const review = set.cases[0] as ReviewCase;
  review.id = 'ORACLE-SECRET';
  review.expect.verifiedReal = [{ path: 'ORACLE-SECRET', lineMin: 1, lineMax: 1 }];
  const out = join(dir, 'trial'); let calls = 0;
  const answer = { summary: 'A contract changed', hypotheses: [{ claim: 'retry changed', support: 'source', counterevidence: 'unknown' }], probes: [{ scenario: 'temporary error', check: 'observe retry behavior', supports: 'second call succeeds', contradicts: 'one call' }] };
  const runner: AgentRunner = {
    name: 'fake', pinnedVersion: '1',
    async preflight() { return { ok: true, failures: [] }; },
    async run(req: SessionRequest) {
      calls++;
      const prompt = readFileSync(join(req.packetDir, 'prompt.txt'), 'utf8');
      assert.equal(readFileSync(join(out, 'initial-prompt.txt'), 'utf8'), [prompt, outputContract(req)].join('\n'));
      assert.ok(!prompt.includes('ORACLE-SECRET'));
      assert.ok(readFileSync(join(req.packetDir, 'repo', 'src', 'retry.cjs'), 'utf8').includes('return operation()'));
      assert.deepEqual(req.tools.allow, ['read', 'glob', 'grep']);
      return { outcome: 'completed', structuredOutput: calls === 1 ? { invalid: true } : answer, usage: { modelTurns: 1, toolCalls: 0, wallMs: 1 } };
    },
  };
  const opts = { review, clone: join(fixture, 'repo'), output: out, runner, model: 'test', budgets: NO_BUDGETS, stopped: () => false };
  const result = await investigateReview(opts);
  assert.equal(result.accepted, true); assert.equal(result.attempts, 2);
  const first = JSON.parse(readFileSync(join(out, 'attempt-1.json'), 'utf8'));
  const packet = JSON.parse(readFileSync(join(out, 'investigation.json'), 'utf8'));
  assert.equal(first.accepted, false);
  assert.deepEqual(packet.investigation, answer);
  assert.equal(packet.probesExecuted, false);
  assert.ok(!JSON.stringify(packet).includes('ORACLE-SECRET'));
  await assert.rejects(investigateReview(opts), /exist/i);
});

test('operator-vetted probes produce executor-owned base/head evidence', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'warden-probe-evidence-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fixture = join(dir, 'fixture');
  execFileSync(process.execPath, [new URL('../scripts/build-evaluation-fixtures.ts', import.meta.url).pathname, fixture]);
  const set: ReplaySet = JSON.parse(readFileSync(join(fixture, 'set.json'), 'utf8'));
  const review = set.cases[0] as ReviewCase;
  const seen: Array<{ workspace: string; revision: string }> = [];
  const packet = await executeVettedProbes({
    review, clone: join(fixture, 'repo'), output: join(dir, 'evidence'),
    probes: [{ id: 'retry-test', kind: 'test', command: process.execPath, args: ['--test', 'test/retry.test.cjs'], timeoutMs: 120000 }],
    execute: async (workspace, revision, checks) => {
      seen.push({ workspace, revision });
      const base = revision === review.base;
      return checks.map((check): CheckResult => ({
        id: check.id, kind: check.kind, command: check.command, args: check.args,
        code: base ? 0 : 1, timedOut: false, durationMs: 1,
        outputTail: base ? 'base passes' : 'TEMP recovery', outputSha256: base ? 'base-sha' : 'head-sha',
        revision, at: '2026-01-01T00:00:00Z', contained: true,
      }));
    },
  });
  assert.equal(packet.observations, 'executor-owned');
  assert.equal(packet.probes[0].relation, 'regression');
  assert.equal(packet.probes[0].base?.code, 0);
  assert.equal(packet.probes[0].head.code, 1);
  assert.equal(seen.length, 2);
  assert.match(seen[0].workspace, /base\/repo$/);
  assert.match(seen[1].workspace, /head\/repo$/);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'evidence', 'probe-evidence.json'), 'utf8')), packet);
});

test('A/B/C reviews isolate the baseline and send the same investigation only to B and C', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'warden-paired-review-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fixture = join(dir, 'fixture');
  execFileSync(process.execPath, [new URL('../scripts/build-evaluation-fixtures.ts', import.meta.url).pathname, fixture]);
  const set: ReplaySet = JSON.parse(readFileSync(join(fixture, 'set.json'), 'utf8'));
  const review = set.cases[0] as ReviewCase;
  const clone = join(fixture, 'repo');
  const prompts: string[] = [];
  const runner: AgentRunner = {
    name: 'fake', pinnedVersion: '1',
    async preflight() { return { ok: true, resolvedModel: 'test', isolation: 'seatbelt', failures: [] }; },
    async run(req) {
      if (req.task === 'investigate-review') return { outcome: 'completed', structuredOutput: { summary: 'Inspect retry', hypotheses: [], probes: [] }, usage: { modelTurns: 1, toolCalls: 0, wallMs: 1 } };
      prompts.push(readFileSync(join(req.packetDir, 'prompt.txt'), 'utf8'));
      assert.equal(req.repoContext, true);
      assert.match(readFileSync(join(req.packetDir, 'repo', 'src', 'retry.cjs'), 'utf8'), /return operation\(\)/);
      return { outcome: 'completed', structuredOutput: { verdict: 'no findings', findings: [] }, usage: { modelTurns: 1, toolCalls: 0, wallMs: 1 } };
    },
  };
  const inv = await investigateReview({ review, clone, output: join(dir, 'investigation'), runner, model: 'test', budgets: NO_BUDGETS, stopped: () => false });
  assert.ok(inv.packetPath);
  const evidence = await executeVettedProbes({ review, clone, output: join(dir, 'probe'), probes: [] });
  const out = join(dir, 'paired');
  const opts = { review, clone, investigationFile: inv.packetPath, execution: evidence, output: out, order: ['A', 'B', 'C'] as Array<'A' | 'B' | 'C'>, runner, model: 'test', budgets: NO_BUDGETS, configuration: {}, stopped: () => false };
  await runPairedReview(opts);
  assert.equal(prompts.length, 6, 'each arm runs independent code and security sessions');
  for (const [i, arm] of (['A', 'B', 'C'] as const).entries()) {
    const block = prompts.slice(i * 2, i * 2 + 2);
    assert.ok(block.some((p) => p.startsWith('CODE REVIEW PASS:')));
    assert.ok(block.some((p) => p.startsWith('SECURITY REVIEW PASS:')));
    for (const prompt of block) {
      assert.doesNotMatch(prompt, /"mustFind"/);
      if (arm === 'A') assert.doesNotMatch(prompt, /DIAGNOSTIC HANDOFF|Inspect retry|executor-owned/);
      else {
        assert.match(prompt, /Inspect retry/);
        assert.match(prompt, /"probesExecuted":false/);
        if (arm === 'B') assert.doesNotMatch(prompt, /executor-owned/);
        else {
          assert.match(prompt, /executor-owned/);
          assert.match(prompt, /No probes were approved or executed/);
        }
      }
    }
  }
  for (const session of [1, 2]) {
    assert.match(readFileSync(join(out, '002-B', `attempt-${session}-prompt.txt`), 'utf8'), /Inspect retry/);
    assert.match(readFileSync(join(out, '003-C', `attempt-${session}-prompt.txt`), 'utf8'), /executor-owned/);
  }
  const report = JSON.parse(readFileSync(join(out, '003-C', 'report.json'), 'utf8'));
  assert.equal(report.qualification.qualified, false);
  assert.equal(JSON.parse(readFileSync(join(out, 'status.json'), 'utf8')).state, 'completed');
  await assert.rejects(runPairedReview({ ...opts, output: join(dir, 'invalid'), review: { ...review, title: 'different' } }), /does not match/);
  await assert.rejects(runPairedReview({ ...opts, output: join(dir, 'invalid'), order: ['A', 'B', 'B'] }), /A\/B\/C blocks/);
  await assert.rejects(runPairedReview({ ...opts, output: join(dir, 'invalid'), execution: { ...evidence, head: '0'.repeat(40) } }), /does not match/);
  const stoppedOut = join(dir, 'stopped-pair');
  await runPairedReview({ ...opts, output: stoppedOut, stopped: () => true });
  assert.equal(JSON.parse(readFileSync(join(stoppedOut, 'status.json'), 'utf8')).state, 'stopped');
  assert.equal(prompts.length, 6, 'stop prevents new review sessions');
  const failedOut = join(dir, 'failed-pair');
  const unavailable: AgentRunner = { name: 'unavailable', pinnedVersion: '1', async preflight() { return { ok: false, failures: ['unavailable'] }; }, async run() { throw new Error('must not run'); } };
  await runPairedReview({ ...opts, output: failedOut, order: ['B', 'C'], runner: unavailable });
  const failed = JSON.parse(readFileSync(join(failedOut, 'status.json'), 'utf8'));
  assert.equal(failed.state, 'completed-with-failures');
  assert.deepEqual(failed.failed.map((item: { arm: string; outcome: string }) => [item.arm, item.outcome]), [['B', 'blocked'], ['C', 'blocked']]);
});

test('probe timeouts are inconclusive and interrupted execution preserves the base result', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'warden-probe-failure-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fixture = join(dir, 'fixture');
  execFileSync(process.execPath, [new URL('../scripts/build-evaluation-fixtures.ts', import.meta.url).pathname, fixture]);
  const set: ReplaySet = JSON.parse(readFileSync(join(fixture, 'set.json'), 'utf8'));
  const review = set.cases[0] as ReviewCase;
  const probe = { id: 'check', kind: 'test' as const, command: 'node', args: ['test.js'] };
  let executions = 0;
  const execute = async (_workspace: string, revision: string): Promise<CheckResult[]> => {
    executions++;
    return [{ id: 'check', kind: 'test', command: 'node', args: ['test.js'], code: revision === review.head ? null : 0,
      timedOut: revision === review.head, durationMs: 1, outputTail: '', outputSha256: 'hash', revision, at: '2026-01-01', contained: true }];
  };
  const common = { review, clone: join(fixture, 'repo'), probes: [probe], execute };
  const packet = await executeVettedProbes({ ...common, output: join(dir, 'timeout') });
  assert.equal(packet.probes[0].relation, 'inconclusive');
  executions = 0;
  const output = join(dir, 'stopped');
  await assert.rejects(executeVettedProbes({ ...common, output, stopped: () => executions > 0 }), /stopped before head/);
  assert.equal(executions, 1);
  assert.equal(JSON.parse(readFileSync(join(output, 'base-results.json'), 'utf8'))[0].revision, review.base);
  assert.equal(JSON.parse(readFileSync(join(output, 'status.json'), 'utf8')).state, 'error');
});

test('investigation stops on failed preflight and refuses missing revisions before creating output', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'warden-investigation-stop-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fixture = join(dir, 'fixture');
  execFileSync(process.execPath, [new URL('../scripts/build-evaluation-fixtures.ts', import.meta.url).pathname, fixture]);
  const set: ReplaySet = JSON.parse(readFileSync(join(fixture, 'set.json'), 'utf8'));
  const review = set.cases[0] as ReviewCase;
  let preflights = 0;
  const runner: AgentRunner = { name: 'fake', pinnedVersion: '1', async preflight() { preflights++; return { ok: false, failures: ['unavailable'] }; }, async run() { throw new Error('must not run'); } };
  const opts = { review, clone: join(fixture, 'repo'), output: join(dir, 'trial'), runner, model: 'test', budgets: NO_BUDGETS, stopped: () => false };
  const result = await investigateReview(opts);
  assert.equal(result.accepted, false); assert.equal(result.attempts, 1); assert.equal(preflights, 1);
  assert.match(readFileSync(join(opts.output, 'attempt-1.json'), 'utf8'), /preflight failed/);
  await assert.rejects(investigateReview({ ...opts, output: join(dir, 'missing'), review: { ...review, head: undefined } }), /requires named base and head/);
});
