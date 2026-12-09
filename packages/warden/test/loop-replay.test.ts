import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { cliEnv } from './cli-env.ts';
import { InstanceStorage } from '../src/storage/instance.ts';
import { loopReplayLine, replayLoops } from '../src/replay/loop.ts';
import type { LoopTurn } from '../src/implement/slice.ts';

/** W-31 (#91, ADR 0016): the verify-and-continue loop is replayed from the turns the Implement slice recorded; the slice's own run is asserted in implement-slice.test.ts. */
const T = (turn: number, over: Partial<LoopTurn> = {}): LoopTurn => ({ attempt: 1, turn, at: '2026-12-06T00:00:00.000Z', failing: ['unit'], limit: 3, limitReached: turn >= 3, ...over });

test('replay: a loop that reaches its limit shows the last turn at the limit and the named outcome', () => {
  const [r] = replayLoops({ turns: [T(1), T(2), T(3, { outcome: 'insufficient-evidence' })] });
  assert.deepEqual(r, { attempt: 1, evaluations: 3, fixSessions: 3, limit: 3, passed: false, stoppedAtLimit: true, outcome: 'insufficient-evidence', consistent: true, problems: [] });
  assert.match(loopReplayLine(r), /3 fix session\(s\), limit 3, stopped at the limit, outcome insufficient-evidence/);
});
test('replay: checks passing on a later turn is a pass, not a stop; no limit is shown as none; attempts replay separately', () => {
  const rs = replayLoops({ turns: [T(1, { limit: null, limitReached: false }), T(2, { limit: null, limitReached: false, failing: [], outcome: 'opened' }), T(1, { attempt: 2, outcome: 'rejected' })] });
  assert.deepEqual(rs.map((r) => [r.attempt, r.fixSessions, r.limit, r.passed, r.stoppedAtLimit, r.outcome, r.consistent]), [[1, 2, null, true, false, 'opened', true], [2, 1, 3, false, false, 'rejected', true]]);
  assert.deepEqual(replayLoops({}), []);
});
test('replay: a record that contradicts the loop rules is reported as inconsistent, never silently accepted', () => {
  assert.match(replayLoops({ turns: [T(1), T(2), T(3), T(4, { outcome: 'insufficient-evidence' })] })[0].problems.join(';'), /turn 4 ran past the limit of 3/);
  assert.match(replayLoops({ turns: [T(1), T(2), T(3)] })[0].problems.join(';'), /stopped at its limit with no named outcome/);
  assert.match(replayLoops({ turns: [T(1, { failing: [] }), T(2, { outcome: 'x' })] })[0].problems.join(';'), /turn 1 passed but the loop went on/);
  assert.match(replayLoops({ turns: [T(2, { outcome: 'x' })] })[0].problems.join(';'), /recorded as turn 2/);
  assert.match(replayLoops({ turns: [T(1, { limitReached: true }), T(2, { outcome: 'x' })] })[0].problems.join(';'), /limitReached disagrees/);
  assert.equal(replayLoops({ turns: [T(1, { limit: 2 }), T(2, { outcome: 'x' })] })[0].consistent, false);
});
test('metrics: fix sessions per attempt come from the Implement records on disk; a record without a turn log is counted as predating it; the not-tracked list no longer names the turns', async () => {
  const e = await cliEnv(); await e.json('status');
  const st = InstanceStorage.open(e.home, 'acme/widgets', { create: false }); mkdirSync(st.path('implement'), { recursive: true });
  writeFileSync(st.path('implement', '7.json'), JSON.stringify({ v: 1, item: 7, attempts: { completed: 1, launchRetries: 0 }, log: [], turns: [T(1), T(2), T(3, { outcome: 'insufficient-evidence' })] }));
  writeFileSync(st.path('implement', '8.json'), JSON.stringify({ v: 1, item: 8, attempts: { completed: 1, launchRetries: 0 }, log: [] }));
  const m = await e.json('metrics'); assert.equal(m.code, 0, m.out);
  assert.equal(m.data.verifyLoop.attempts, 1); assert.equal(m.data.verifyLoop.stoppedAtLimit, 1); assert.equal(m.data.verifyLoop.inconsistent, 0); assert.equal(m.data.verifyLoop.recordsWithoutTurnLog, 1);
  assert.equal(m.data.verifyLoop.perAttempt[0].fixSessions, 3); assert.equal(m.data.verifyLoop.perAttempt[0].outcome, 'insufficient-evidence');
  assert.ok(!m.data.notTracked.some((x: string) => /verify-and-continue/.test(x)));
  const t = (await e.run('metrics')).out; assert.match(t, /verify-and-continue loop: 1 attempt\(s\) with a turn log, fix sessions per attempt #7\.1=3; 1 stopped at the limit; 0 inconsistent; 1 record\(s\) predate the turn log/); assert.match(t, /#7 attempt 1: 3 fix session\(s\), limit 3, stopped at the limit, outcome insufficient-evidence/);
});
