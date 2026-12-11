import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lastSweepRecord, sweepHealth, sweepHealthLines } from '../src/sweep/last.ts';
test('the last-sweep record is written only for a sweep that ran to completion', () => {
  assert.deepEqual(lastSweepRecord({ now: Date.parse('2026-11-27T10:00:00Z'), clockActions: 2, deferred: 1, reconciles: 3, aborted: false }), { at: '2026-11-27T10:00:00.000Z', clockActions: 2, deferred: 1, reconciles: 3 });
  assert.equal(lastSweepRecord({ now: 1, clockActions: 0, deferred: 0, reconciles: 0, aborted: true }), null);
});

// W-16 (issue 77; PRD section 5 [R]): "GitHub disables scheduled workflows in a public repository after 60 days without repository activity [...] Sweep records each successful run; `warden status`
// shows the last one, and a missed schedule beyond a configured interval raises an alert rather than silently stopping clocks."
const NOW = Date.parse('2026-12-11T12:00:00Z'); const FILE = 'warden-sweep.yml';
const local = (at: string) => ({ at, clockActions: 1, deferred: 0, reconciles: 2 }); const run = (at: string) => ({ at, runId: 77, event: 'workflow_dispatch' });
test('the last sweep is the newer of this host\'s record and the newest successful Actions run', () => {
  const a = sweepHealth({ now: NOW, local: local('2026-12-11T06:00:00.000Z'), file: FILE, workflow: { state: 'active', lastSuccess: run('2026-12-11T10:00:00.000Z') } });
  assert.deepEqual(a.last, { at: '2026-12-11T10:00:00.000Z', runId: 77, event: 'workflow_dispatch', source: 'actions' }); assert.equal(a.ageHours, 2);
  const b = sweepHealth({ now: NOW, local: local('2026-12-11T11:00:00.000Z'), file: FILE, workflow: { state: 'active', lastSuccess: run('2026-12-11T10:00:00.000Z') } });
  assert.deepEqual(b.last, { at: '2026-12-11T11:00:00.000Z', clockActions: 1, deferred: 0, reconciles: 2, source: 'this-host' });
  assert.equal(sweepHealth({ now: NOW, local: null, file: FILE, workflow: null }).last, null); assert.equal(sweepHealth({ now: NOW, local: null, file: FILE, workflow: { state: 'active', lastSuccess: null } }).last, null);
});
test('no interval set: nothing is called missed for its age, and the status line says the schedule is not checked', () => {
  const h = sweepHealth({ now: NOW, local: local('2026-01-01T00:00:00.000Z'), file: FILE, workflow: { state: 'active', lastSuccess: null } });
  assert.equal(h.state, 'unset'); assert.deepEqual(h.reasons, []); assert.equal(h.missedAfterHours, null);
  const lines = sweepHealthLines(h); assert.match(lines[0], /^last sweep: 2026-01-01T00:00:00.000Z \(.* hour\(s\) ago; run on this host: 1 clock action\(s\), 0 deferred, 2 reconcile\(s\)\); workflow warden-sweep.yml is active$/); assert.match(lines[1], /not checked for a missed run \(sweep.missedAfterHours is not set\)/);
});
test('a sweep older than the configured interval is missed; one inside it is on time; exactly at the interval is on time', () => {
  const at = (hoursAgo: number) => sweepHealth({ now: NOW, local: null, file: FILE, workflow: { state: 'active', lastSuccess: run(new Date(NOW - hoursAgo * 3600_000).toISOString()) }, missedAfterHours: 12 });
  assert.equal(at(11).state, 'ok'); assert.equal(at(12).state, 'ok'); const late = at(13); assert.equal(late.state, 'missed'); assert.deepEqual(late.reasons, ['the last successful sweep was 13 hour(s) ago, more than sweep.missedAfterHours (12)']);
  assert.match(sweepHealthLines(late).join('\n'), /last sweep: .*GitHub Actions run 77, workflow_dispatch.*\nSWEEP MISSED: the last successful sweep was 13 hour\(s\) ago, more than sweep.missedAfterHours \(12\); clocks are not being enforced/);
  assert.match(sweepHealthLines(at(1))[1], /on time \(within sweep.missedAfterHours, 12\)/);
  const never = sweepHealth({ now: NOW, local: null, file: FILE, workflow: { state: 'active', lastSuccess: null }, missedAfterHours: 12 }); assert.equal(never.state, 'missed'); assert.match(never.reasons[0], /no successful sweep is recorded/); assert.match(sweepHealthLines(never)[0], /^last sweep: none recorded/);
});
test('a workflow GitHub disabled is missed whether or not an interval is set, and the inactivity case names the 60 days', () => {
  const fresh = run(new Date(NOW - 3600_000).toISOString());
  const off = sweepHealth({ now: NOW, local: null, file: FILE, workflow: { state: 'disabled_inactivity', lastSuccess: fresh } }); assert.equal(off.state, 'missed'); assert.match(off.reasons[0], /GitHub disabled the workflow warden-sweep.yml for inactivity .*60 days without repository activity/);
  const manual = sweepHealth({ now: NOW, local: null, file: FILE, workflow: { state: 'disabled_manually', lastSuccess: fresh }, missedAfterHours: 12 }); assert.deepEqual(manual.reasons, ['the workflow warden-sweep.yml is disabled_manually']);
  const both = sweepHealth({ now: NOW, local: null, file: FILE, workflow: { state: 'disabled_inactivity', lastSuccess: run('2026-10-01T00:00:00.000Z') }, missedAfterHours: 12 }); assert.equal(both.reasons.length, 2);
});
test('a workflow that cannot be read or is not installed is said so, and this host\'s record still decides', () => {
  const u = sweepHealth({ now: NOW, local: local(new Date(NOW - 3600_000).toISOString()), file: FILE, workflow: { unknown: 'HTTP 403' }, missedAfterHours: 12 }); assert.equal(u.state, 'ok'); assert.deepEqual(u.workflow, { file: FILE, state: 'unknown', reason: 'HTTP 403' });
  assert.match(sweepHealthLines(u)[0], /workflow warden-sweep.yml could not be read \(HTTP 403\), so only this host's record is known/);
  const none = sweepHealth({ now: NOW, local: null, file: FILE, workflow: null, missedAfterHours: 12 }); assert.equal(none.workflow.state, 'not-found'); assert.equal(none.state, 'missed'); assert.match(sweepHealthLines(none)[0], /workflow warden-sweep.yml is not installed in the repository/);
});
