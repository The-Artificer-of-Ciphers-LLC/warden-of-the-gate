import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { disputeLine, disputeTrial, readDisputeTrial } from '../src/implement/dispute-trial.ts';

/** W-27 (ADR 0014 owner ruling "For now, yes, will need to test"): how often a frozen test is disputed, with its denominator, from the logs Implement and Rework keep. */
const log = (...events: string[]) => ({ log: events.map((event) => ({ event })) });

test('disputes are counted per attempt and in all; the denominator for Implement is the attempts that froze tests, for Rework the attempts started', () => {
  const t = disputeTrial({
    implement: [
      log('attempt-started', 'tests-frozen', 'verified'),                                         // froze, no dispute
      log('attempt-started', 'tests-frozen', 'test-dispute', 'tests-frozen', 'test-dispute'),     // two disputes in one attempt
      log('attempt-started', 'blocked'),                                                          // started, never froze (the test session failed)
      log('attempt-started', 'tests-frozen', 'test-dispute', 'attempt-started', 'tests-frozen'),  // a dispute in attempt 1, a clean attempt 2
    ],
    rework: [log('attempt-started', 'test-dispute'), log('attempt-started', 'reworked'), log('blocked')],
  });
  assert.deepEqual(t.implement, { records: 4, attempts: 5, frozenAttempts: 4, disputedAttempts: 2, disputes: 3 });
  assert.deepEqual(t.rework, { records: 3, attempts: 2, frozenAttempts: null, disputedAttempts: 1, disputes: 1 });
  assert.match(disputeLine(t), /Implement 2 of 4 attempt\(s\) that froze tests ended in a dispute \(3 dispute\(s\) over 5 attempt\(s\) started\); Rework 1 of 2 attempt\(s\) \(1 dispute\(s\)\)\. No threshold is applied/);
});

test('with nothing on record the line says so, and a record with no log is not counted as an attempt', () => {
  const t = disputeTrial({ implement: [{}], rework: [] }); assert.deepEqual(t.implement, { records: 1, attempts: 0, frozenAttempts: 0, disputedAttempts: 0, disputes: 0 });
  assert.match(disputeLine(t), /no Implement or Rework attempt is on record yet/);
});

test('the trial is read from the implement/ and rework/ directories of the instance; other files and unreadable records are skipped', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'warden-trial-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'implement')); mkdirSync(join(dir, 'rework'));
  writeFileSync(join(dir, 'implement', '12.json'), JSON.stringify(log('attempt-started', 'tests-frozen', 'test-dispute'))); writeFileSync(join(dir, 'implement', 'notes.txt'), 'x'); writeFileSync(join(dir, 'implement', '13.json'), '{ not json');
  writeFileSync(join(dir, 'rework', '40.json'), JSON.stringify(log('attempt-started')));
  const st = { path: (...p: string[]) => join(dir, ...p), readJson: <T>(f: string): T | null => { try { return JSON.parse(readFileSync(f, 'utf8')) as T; } catch { return null; } } };
  const r = readDisputeTrial(st); assert.deepEqual(r.implement, { records: 1, attempts: 1, frozenAttempts: 1, disputedAttempts: 1, disputes: 1 }); assert.deepEqual(r.rework, { records: 1, attempts: 1, frozenAttempts: null, disputedAttempts: 0, disputes: 0 });
  assert.equal(readDisputeTrial({ path: (...p: string[]) => join(dir, 'absent', ...p), readJson: () => null }).implement.records, 0);
});
