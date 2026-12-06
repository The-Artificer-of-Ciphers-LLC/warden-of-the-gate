import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync, statSync, writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appendTally, loadHoldouts, promotionMet, readTally, runHoldouts, saveHoldouts, storeReach } from '../src/verify/holdout.ts';
import { parseMaintainerCommand } from '../src/approvals/approvals.ts';
import { cliEnv } from './cli-env.ts';
import { requireContainment, runContained } from '../src/runner/seatbelt.ts';
import { InstanceStorage } from '../src/storage/instance.ts';

test('the operator store is 0700/0600, skips unsafe names, and round-trips; the tally appends', (t) => {
  const d = mkdtempSync(join(tmpdir(), 'warden-hold-')); t.after(() => rmSync(d, { recursive: true, force: true })); const dir = join(d, 'store', '7');
  const ids = saveHoldouts(dir, [{ path: 'test/a.test.js', content: 'x' }, { path: '../escape.js', content: 'y' }, { path: '/abs.js', content: 'z' }]); assert.equal(ids.length, 1); assert.match(ids[0], /^[0-9a-f]{10}$/);
  assert.equal(statSync(dir).mode & 0o777, 0o700); assert.equal(statSync(join(dir, `${ids[0]}.json`)).mode & 0o777, 0o600); assert.deepEqual(loadHoldouts(dir), [{ id: ids[0], name: 'test/a.test.js', content: 'x' }]); assert.deepEqual(loadHoldouts(join(d, 'none')), []);
  const tally = join(d, 'pilot.json'); appendTally(tally, { item: 1, at: 'a', total: 2, failed: 1 }); appendTally(tally, { item: 2, at: 'b', total: 1, failed: 0 }); assert.equal(readTally(tally).length, 2); assert.deepEqual(readTally(join(d, 'missing.json')), []);
});
test('checks run on a COPY of the candidate: pass or fail per id, the candidate and the store stay untouched, nothing configured runs nothing (skipped where containment is unavailable)', async (t) => {
  try { await requireContainment(); } catch { t.skip('containment not available on this host'); return; }
  const d = mkdtempSync(join(tmpdir(), 'warden-hold-')); t.after(() => rmSync(d, { recursive: true, force: true })); const cand = join(d, 'cand'); mkdirSync(cand);
  const checks = [{ id: 'aaaaaaaaaa', name: 'holdout/ok.test.js', content: "require('node:test')('ok', () => {});\n" }, { id: 'bbbbbbbbbb', name: 'holdout/bad.test.js', content: "require('node:test')('bad', () => { throw new Error('no'); });\n" }];
  const r = await runHoldouts({ candidate: cand, checks, cfg: { enabled: true, command: process.execPath, args: ['--test', '{file}'], timeoutMs: 60_000 } }); assert.deepEqual(r, [{ id: 'aaaaaaaaaa', pass: true }, { id: 'bbbbbbbbbb', pass: false }]);
  assert.ok(!existsSync(join(cand, 'holdout')), 'the candidate workspace never receives a check'); assert.deepEqual(await runHoldouts({ candidate: cand, checks, cfg: { enabled: true, command: '', args: [], timeoutMs: 1000 } }), []);
});
test('/warden holdout needs one 10-hex check id and defect or wrong-check', () => {
  assert.deepEqual(parseMaintainerCommand('/warden holdout aaaaaaaaaa defect the spec says so'), { kind: 'holdout-verdict', payload: { check: 'aaaaaaaaaa', verdict: 'defect', reason: 'the spec says so' } }); assert.deepEqual(parseMaintainerCommand('/warden holdout aaaaaaaaaa wrong-check'), { kind: 'holdout-verdict', payload: { check: 'aaaaaaaaaa', verdict: 'wrong-check' } });
  for (const bad of ['/warden holdout aaaa defect', '/warden holdout aaaaaaaaaa maybe', '/warden holdout all defect']) assert.equal(parseMaintainerCommand(bad), null, bad);
});
test('metrics shows the pilot evidence against the owner\'s bar: runs from the tally, nothing promoted', async () => {
  const e = await cliEnv(); await e.json('status'); const st = InstanceStorage.open(e.home, 'acme/widgets', { create: false }); for (let k = 0; k < 3; k++) appendTally(st.path('holdouts', 'pilot.json'), { item: k + 1, at: 'x', total: 2, failed: 1 });
  const m = await e.json('metrics'); assert.equal(m.code, 0, m.out); assert.equal(m.data.holdoutPilot.runs, 3); assert.equal(m.data.holdoutPilot.failedChecksRun, 3); assert.equal(m.data.holdoutPilot.barMet, false); assert.deepEqual(m.data.holdoutPilot.bar, { minCatches: 3, minRuns: 60 }); assert.match((await e.run('metrics')).out, /hidden-checks pilot: 3 run\(s\)[^\n]*not met/);
});
test('W-33: the pilot shows its cost per item: executor run time per run and per check, tokens said to be not measured, runs recorded before timing existed left out', async () => {
  const e = await cliEnv(); await e.json('status'); const st = InstanceStorage.open(e.home, 'acme/widgets', { create: false }); const f = st.path('holdouts', 'pilot.json');
  appendTally(f, { item: 1, at: 'x', total: 2, failed: 0, ms: 4000 }); appendTally(f, { item: 2, at: 'x', total: 4, failed: 1, ms: 8000 }); appendTally(f, { item: 3, at: 'x', total: 1, failed: 0 });
  const m = await e.json('metrics'); assert.equal(m.code, 0, m.out);
  assert.deepEqual(m.data.holdoutPilot.cost, { timedRuns: 2, meanMsPerRun: 6000, meanMsPerCheck: 2000, authoring: { sessions: 0, meanWallMs: null, meanModelTurns: null, largestTurnInputTokens: null, largestTurnOutputTokens: null }, tokens: 'session totals not measured: the runner reports the largest single-turn counts only' });
  assert.match((await e.run('metrics')).out, /cost per run: 6s over 2 timed run\(s\), 2s per check; checks-writing session: none recorded yet; session token totals not measured/);
});
test('W-33: the cost of the session that wrote the checks (turns, wall time, largest single-turn tokens) is shown; a total of tokens is never invented', async () => {
  const e = await cliEnv(); await e.json('status'); const st = InstanceStorage.open(e.home, 'acme/widgets', { create: false }); const f = st.path('holdouts', 'pilot.json');
  appendTally(f, { item: 1, at: 'x', total: 2, failed: 0, ms: 1000, author: { toolCalls: 3, modelTurns: 4, wallMs: 20000, maxInputTokens: 900, maxOutputTokens: 70 } }); appendTally(f, { item: 2, at: 'x', total: 1, failed: 0, ms: 1000, author: { toolCalls: 1, modelTurns: 2, wallMs: 10000, maxInputTokens: 1200 } }); appendTally(f, { item: 3, at: 'x', total: 1, failed: 0, ms: 1000 });
  const m = await e.json('metrics'); assert.equal(m.code, 0, m.out); assert.deepEqual(m.data.holdoutPilot.cost.authoring, { sessions: 2, meanWallMs: 15000, meanModelTurns: 3, largestTurnInputTokens: 1200, largestTurnOutputTokens: 70 });
  assert.match((await e.run('metrics')).out, /checks-writing session: 2 session\(s\), mean 15s and 3 model turn\(s\), largest single turn 1200 input and 70 output tokens; session token totals not measured/);
});
test('ADR 0016 promotion bar (ruling 2026-11-27): met only at 3 confirmed catches and 60 runs with no wrong-check failure; one short of either, or one wrong check, is not met', () => {
  assert.equal(promotionMet({ catches: 3, runs: 60, wrongChecks: 0 }), true); assert.equal(promotionMet({ catches: 2, runs: 60, wrongChecks: 0 }), false); assert.equal(promotionMet({ catches: 3, runs: 59, wrongChecks: 0 }), false); assert.equal(promotionMet({ catches: 3, runs: 60, wrongChecks: 1 }), false); assert.equal(promotionMet({ catches: 0, runs: 0, wrongChecks: 0 }), false);
});
test('storeReach: a granted path that is the store, inside it, or one of its parents is a clash; an unrelated path is not', () => {
  const store = '/h/instances/a/holdouts'; assert.equal(storeReach(store, ['/opt/homebrew/bin', '/h/instances/a/implement']), null);
  for (const g of [store, store + '/7', '/h/instances/a', '/h', '/']) assert.equal(storeReach(store, ['/opt/x', g]), g, g); assert.equal(storeReach(store, []), null); assert.equal(storeReach(store, ['/h/instances/a/holdouts-other']), null);
});
test('ADR 0016 acceptance, live: a session contained as OpenCode contains it (workspace, scratch and read-only paths as the runner builds them) can neither read nor list the operator store, but does read its own workspace', async (t) => {
  try { await requireContainment(); } catch { t.skip('containment not available on this host'); return; }
  const d = realpathSync(mkdtempSync(join(tmpdir(), 'warden-hold-'))); t.after(() => rmSync(d, { recursive: true, force: true }));
  const store = join(d, 'instances', 'x', 'holdouts', '7'); const [id] = saveHoldouts(store, [{ path: 'test/secret.test.js', content: 'HIDDEN-CANARY' }]);
  const ws = join(d, 'instances', 'x', 'implement', 'work', '7'); mkdirSync(ws, { recursive: true }); writeFileSync(join(ws, 'mine.txt', ), 'WORKSPACE-OK'); const scratch = join(d, 'scratch'); mkdirSync(scratch);
  const probe = `const fs=require('fs');const t=(f)=>{try{return f();}catch(e){return e.code;}};console.log(JSON.stringify({own:t(()=>fs.readFileSync(process.argv[1],'utf8')),file:t(()=>fs.readFileSync(process.argv[2],'utf8')),list:t(()=>fs.readdirSync(process.argv[3])),parent:t(()=>fs.readdirSync(process.argv[4])),home:t(()=>fs.readdirSync(process.argv[5]))}));`;
  const r = await runContained({ workspace: ws, workspaceWritable: true, scratch }, process.execPath, ['-e', probe, join(ws, 'mine.txt'), join(store, `${id}.json`), store, join(d, 'instances', 'x', 'holdouts'), join(d, 'instances', 'x')], { timeoutMs: 60_000 });
  assert.equal(r.code, 0, r.stderr); const o = JSON.parse(r.stdout.trim()); assert.equal(o.own, 'WORKSPACE-OK', 'positive control: its own workspace is readable'); for (const k of ['file', 'list', 'parent', 'home']) assert.equal(o[k], 'EPERM', `${k} is refused`); assert.doesNotMatch(r.stdout + r.stderr, /HIDDEN-CANARY/);
});
void writeFileSync; void readFileSync;
