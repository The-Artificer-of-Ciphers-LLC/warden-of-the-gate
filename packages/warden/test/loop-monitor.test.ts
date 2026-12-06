import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LoopMonitor, failureHash, modelOffer, nextEffort, normalizeFailure, treeHash } from '../src/implement/loop-monitor.ts';
import type { Turn } from '../src/implement/loop-monitor.ts';

/** The loop monitor is pure: it sees only the evidence of each fix turn (the candidate tree and the failing checks' output) and never a count, a clock or a token total. */
const fail = (id: string, output: string, code: number | null = 1) => ({ id, code, timedOut: false, output });
const turn = (n: number, tree: string, ...failing: Array<ReturnType<typeof fail>>): Turn => ({ turn: n, tree, failing });
const EFFORT = (word: string) => ({ word, controllable: true });

test('a converging fix whose failure changes every turn is never interrupted, however many turns it takes (50-turn guard against any hidden count limit)', () => {
  const m = new LoopMonitor({ effort: EFFORT('low'), pool: ['a'], model: 'a' });
  for (let n = 1; n <= 50; n++) assert.deepEqual(m.observe(turn(n, `tree-${n}`, fail('unit', `expected ${n} got ${n + 1000}`))), { action: 'continue' }, `turn ${n}`);
  assert.deepEqual(m.signatures, []);
});

test('a long fix that changes the code while the same failure persists is NOT a loop: only an unchanged or returning tree counts', () => {
  const m = new LoopMonitor({ effort: EFFORT('low'), pool: ['a'], model: 'a' });
  for (let n = 1; n <= 60; n++) assert.equal(m.observe(turn(n, `tree-${n}`, fail('unit', '10 !== 6'))).action, 'continue');
});

test('the same failing check with the same output on an unchanged tree, on two consecutive turns, is a loop with its signature', () => {
  const m = new LoopMonitor({ effort: EFFORT('low'), pool: ['a'], model: 'a' });
  assert.equal(m.observe(turn(1, 'T1', fail('unit', '10 !== 6'))).action, 'continue');
  const d = m.observe(turn(2, 'T1', fail('unit', '10 !== 6')));
  assert.equal(d.action, 'escalate'); if (d.action !== 'escalate') return;
  assert.equal(d.signature.kind, 'no-change'); assert.deepEqual(d.signature.turns, [1, 2]); assert.deepEqual(d.signature.checkIds, ['unit']); assert.deepEqual(d.signature.treeHashes, ['T1', 'T1']);
  assert.equal(d.signature.failureHash, failureHash([fail('unit', '10 !== 6')])); assert.match(d.signature.failureHash, /^[0-9a-f]{64}$/);
});

test('a failure that differs is not a repeat even when the tree is unchanged (a flaky or nondeterministic check is not evidence of a loop)', () => {
  const m = new LoopMonitor({ effort: EFFORT('low'), pool: ['a'], model: 'a' });
  m.observe(turn(1, 'T1', fail('unit', '10 !== 6')));
  assert.equal(m.observe(turn(2, 'T1', fail('unit', '11 !== 6'))).action, 'continue');
  assert.equal(m.observe(turn(3, 'T1', fail('unit', '11 !== 6'), fail('lint', 'x'))).action, 'continue', 'a different set of failing checks is a different failure');
});

test('oscillation A -> B -> A: the tree returns to one already seen with the same failure', () => {
  const m = new LoopMonitor({ effort: EFFORT('medium'), pool: ['a'], model: 'a' });
  assert.equal(m.observe(turn(1, 'A', fail('unit', 'boom'))).action, 'continue');
  assert.equal(m.observe(turn(2, 'B', fail('unit', 'other'))).action, 'continue');
  const d = m.observe(turn(3, 'A', fail('unit', 'boom')));
  assert.equal(d.action, 'escalate'); if (d.action !== 'escalate') return;
  assert.equal(d.signature.kind, 'oscillation'); assert.deepEqual(d.signature.turns, [1, 3]); assert.deepEqual(d.signature.treeHashes, ['A', 'B', 'A']);
});

test('a tree seen before but with a different failure is not an oscillation', () => {
  const m = new LoopMonitor({ effort: EFFORT('medium'), pool: ['a'], model: 'a' });
  m.observe(turn(1, 'A', fail('unit', 'boom'))); m.observe(turn(2, 'B', fail('unit', 'other')));
  assert.equal(m.observe(turn(3, 'A', fail('unit', 'a different boom'))).action, 'continue');
});

test('normalization: timestamps, durations, temporary paths and colour codes do not hide a true repeat; a changed number that is not noise still differs', () => {
  const a = '\u001b[31mFAIL\u001b[0m 2026-12-05T10:11:12.345Z unit (12.3ms)\n  at /var/folders/xx/yyyy/T/warden-verify-AbC123/home/x.js:4:5\n  at /work/warden-impl-7-QwErTy/cand/sum.js:3:9\n# duration_ms 17.25\nexpected 6 got 10';
  const b = 'FAIL 2026-12-06 01:02:03 unit (99ms)\n  at /var/folders/zz/qqqq/T/warden-verify-ZzZ999/home/x.js:4:5\n  at /other/warden-impl-7-AbCdEf/cand/sum.js:3:9\n# duration_ms 3.5\nexpected 6 got 10';
  assert.equal(normalizeFailure(a), normalizeFailure(b));
  assert.notEqual(normalizeFailure('expected 6 got 10'), normalizeFailure('expected 6 got 11'));
  assert.notEqual(normalizeFailure('at sum.js:3:9'), normalizeFailure('at sum.js:4:9'), 'line numbers are evidence');
  assert.notEqual(normalizeFailure('timeout after 5s'), normalizeFailure('timeout after 6s'), 'a duration outside a timing context is left alone: hiding a difference would interrupt a real fix');
  assert.equal(normalizeFailure('ran in /ws/root/cand/a.js', ['/ws/root']), normalizeFailure('ran in /elsewhere/cand/a.js', ['/elsewhere']), 'known workspace roots are masked');
  assert.equal(failureHash([fail('unit', a)]), failureHash([fail('unit', b)]));
  assert.notEqual(failureHash([fail('unit', 'x', 1)]), failureHash([fail('unit', 'x', 2)]), 'the exit status is part of the failure');
});

test('the monitor detects a repeat that only noise disguised', () => {
  const m = new LoopMonitor({ effort: EFFORT('low'), pool: ['a'], model: 'a' });
  m.observe(turn(1, 'T', fail('unit', 'FAIL 2026-12-05T10:00:00Z (5ms) boom')));
  assert.equal(m.observe(turn(2, 'T', fail('unit', 'FAIL 2026-12-05T10:09:09Z (7ms) boom'))).action, 'escalate');
});

test('treeHash is the same for the same candidate and differs when any changed file differs; order does not matter', () => {
  const c = (path: string, patch: string) => ({ path, status: 'M' as const, patch });
  assert.equal(treeHash([c('a', 'p1'), c('b', 'p2')]), treeHash([c('b', 'p2'), c('a', 'p1')]));
  assert.notEqual(treeHash([c('a', 'p1')]), treeHash([c('a', 'p1x')]));
  assert.notEqual(treeHash([c('a', 'p1')]), treeHash([{ ...c('a', 'p1'), status: 'A' as const }]));
});

test('escalation order: the next higher effort word first (one step, never skipping), recorded; a repeat of the same loop after that stops and asks', () => {
  const m = new LoopMonitor({ effort: EFFORT('low'), pool: ['qwen', 'big'], model: 'qwen' });
  m.observe(turn(1, 'T', fail('unit', 'boom')));
  const d1 = m.observe(turn(2, 'T', fail('unit', 'boom')));
  assert.equal(d1.action, 'escalate'); if (d1.action !== 'escalate') return; assert.equal(d1.from, 'low'); assert.equal(d1.to, 'medium'); assert.equal(m.effort, 'medium');
  const d2 = m.observe(turn(3, 'T', fail('unit', 'boom')));   // the escalated session changed nothing: the same signature recurs
  assert.equal(d2.action, 'stop'); if (d2.action !== 'stop') return;
  assert.equal(d2.why, 'recurred-after-escalation'); assert.equal(d2.signature.key, d1.signature.key); assert.deepEqual(d2.signature.turns, [2, 3]);
  assert.equal(m.effort, 'medium', 'a stop does not escalate again');
  assert.deepEqual(m.signatures.map((s) => s.turns), [[1, 2], [2, 3]], 'both detections are recorded');
});

test('a different loop after an escalation escalates one more step; effort already at the highest word stops and asks', () => {
  const m = new LoopMonitor({ effort: EFFORT('high'), pool: ['a', 'b'], model: 'a' });
  m.observe(turn(1, 'T1', fail('unit', 'first'))); const d1 = m.observe(turn(2, 'T1', fail('unit', 'first')));
  assert.equal(d1.action, 'escalate'); if (d1.action !== 'escalate') return; assert.equal(d1.to, 'xhigh');
  m.observe(turn(3, 'T2', fail('unit', 'second')));
  const d2 = m.observe(turn(4, 'T2', fail('unit', 'second')));
  assert.equal(d2.action, 'stop'); if (d2.action !== 'stop') return; assert.equal(d2.why, 'effort-at-highest');
});

test('no effort control (unset, default, not carried by the channel, or a runner that cannot override) stops and asks at the first loop; the unknown level is never guessed', () => {
  for (const effort of [undefined, { word: 'default', controllable: true }, { word: 'low', controllable: false }, { word: 'off', controllable: false }]) {
    const m = new LoopMonitor({ effort, pool: ['a'], model: 'a' });
    m.observe(turn(1, 'T', fail('unit', 'boom'))); const d = m.observe(turn(2, 'T', fail('unit', 'boom')));
    assert.equal(d.action, 'stop', JSON.stringify(effort)); if (d.action === 'stop') assert.equal(d.why, 'no-effort-control');
  }
});

test('the model offer names only models the pool lists, never changes the model, and says so when none is configured; the pool is not ranked, and the offer does not claim a rank', () => {
  assert.deepEqual(modelOffer(['qwen', 'big', 'bigger'], 'qwen').configured, ['big', 'bigger']);
  assert.match(modelOffer(['qwen', 'big'], 'qwen').text, /big/); assert.match(modelOffer(['qwen', 'big'], 'qwen').text, /not ranked/);
  const none = modelOffer(['qwen'], 'qwen'); assert.deepEqual(none.configured, []); assert.match(none.text, /no other model is configured/i);
  const m = new LoopMonitor({ effort: EFFORT('xhigh'), pool: ['qwen', 'big'], model: 'qwen' });
  m.observe(turn(1, 'T', fail('unit', 'boom'))); const d = m.observe(turn(2, 'T', fail('unit', 'boom')));
  assert.equal(d.action, 'stop'); if (d.action !== 'stop') return;
  assert.deepEqual(d.offer.configured, ['big']); assert.equal(m.model, 'qwen', 'the monitor never switches the model');
});

test('nextEffort follows the closed set from lowest to highest; default and unknown words have no rank', () => {
  assert.deepEqual(['off', 'low', 'medium', 'high'].map(nextEffort), ['low', 'medium', 'high', 'xhigh']);
  assert.equal(nextEffort('xhigh'), null); assert.equal(nextEffort('default'), null); assert.equal(nextEffort('turbo'), null); assert.equal(nextEffort(undefined), null);
});
