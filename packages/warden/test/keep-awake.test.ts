import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAFFEINATE, keepAwake } from '../src/storage/keep-awake.ts';
import type { AwakeChild } from '../src/storage/keep-awake.ts';

// W-15 (issue 76; PRD section 9 [R]): "Keep the host awake during a scan where the OS allows it."
const fakeChild = () => { const c = { killed: 0, unrefd: 0, onError: undefined as ((e: Error) => void) | undefined, pid: 4242, kill() { c.killed++; return true; }, on(_e: 'error', l: (e: Error) => void) { c.onError = l; }, unref() { c.unrefd++; } }; return c; };

test('macOS: caffeinate is started against this process and holds until release, which ends it once', () => {
  const child = fakeChild(); const calls: Array<[string, string[]]> = [];
  const k = keepAwake({ platform: 'darwin', pid: 777, spawn: (cmd, args) => { calls.push([cmd, args]); return child as AwakeChild; } });
  assert.deepEqual(calls, [[CAFFEINATE, ['-i', '-w', '777']]], 'prevent idle sleep, and exit by itself when process 777 exits'); assert.equal(CAFFEINATE, '/usr/bin/caffeinate');
  assert.equal(k.state, 'on'); assert.equal(k.via, '/usr/bin/caffeinate -i -w 777'); assert.equal(child.unrefd, 1, 'the helper never keeps the command from exiting'); assert.equal(child.killed, 0);
  k.release(); k.release(); assert.equal(child.killed, 1);
});

test('another platform: reported as unsupported, nothing is started', () => {
  let started = 0; const k = keepAwake({ platform: 'linux', spawn: () => { started++; return fakeChild() as AwakeChild; } });
  assert.equal(k.state, 'unsupported'); assert.match(k.reason!, /no keep-awake is implemented for linux/); assert.equal(started, 0); k.release();
});

test('a helper that cannot start is reported as failed with the reason, and never throws into the scan', () => {
  const thrown = keepAwake({ platform: 'darwin', spawn: () => { throw new Error('spawn EPERM'); } }); assert.equal(thrown.state, 'failed'); assert.equal(thrown.reason, 'spawn EPERM'); thrown.release();
  const child = fakeChild(); const late = keepAwake({ platform: 'darwin', spawn: () => child as AwakeChild }); assert.equal(late.state, 'on');
  child.onError!(new Error('spawn /usr/bin/caffeinate ENOENT')); assert.equal(late.state, 'failed'); assert.equal(late.reason, 'spawn /usr/bin/caffeinate ENOENT'); assert.equal(late.via, undefined); late.release();
});

test('on this host: the real helper starts where the platform has one, and release ends it', { skip: process.platform !== 'darwin' }, async () => {
  const k = keepAwake(); assert.equal(k.state, 'on'); await new Promise((ok) => setTimeout(ok, 50)); assert.equal(k.state, 'on', 'caffeinate is running'); k.release();
});
