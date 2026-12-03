import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { investigateReview } from '../src/replay/investigation.ts';
import { NO_BUDGETS, outputContract } from '../src/runner/agent-runner.ts';
import type { AgentRunner, SessionRequest } from '../src/runner/agent-runner.ts';
import type { ReplaySet, ReviewCase } from '../src/replay/replay.ts';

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
