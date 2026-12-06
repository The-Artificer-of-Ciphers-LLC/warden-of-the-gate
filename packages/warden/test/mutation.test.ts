import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changedLines, evaluateReport, mutantId, mutateArg, runMutation } from '../src/verify/mutation.ts';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { cloneBase } from '../src/git/workspace.ts';
import { buildProfile } from '../src/runner/seatbelt.ts';
import { runChecks } from '../src/verify/executor.ts';
import { existsSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { requireContainment } from '../src/runner/seatbelt.ts';
import { parseMaintainerCommand } from '../src/approvals/approvals.ts';
import { detectWeakening } from '../src/verify/executor.ts';
import { rig, OPERATOR } from './helpers.ts';
import { parseLedger, parseReceipt, LEDGER_MARK } from '../src/writer/protocol.ts';

/** ADR 0016: mutation evidence on changed code, judged from the report, with maintainer-only clearance of equivalent mutants. */
const patch = (...added: string[]) => `@@ -1,1 +1,${added.length} @@\n${added.map((l) => '+' + l).join('\n')}`;
const change = (path: string, p: string, status: 'A' | 'M' | 'D' = 'M') => ({ path, status, patch: p });
const M = (line: number, status: string, mutator = 'ArithmeticOperator', replacement = 't - i', endLine = line) => ({ id: `${line}${status}`, mutatorName: mutator, replacement, status, location: { start: { line, column: 1 }, end: { line: endLine, column: 9 } } });
const text = (_p: string, line: number) => `line ${line} text`;

test('changed lines are the added lines of non-test files; they become the --mutate ranges', () => {
  const ch = [change('src/a.js', patch('x', 'y', 'z')), change('test/a.test.js', patch('t')), change('src/gone.js', '', 'D'), change('src/b.js', '@@ -1,3 +1,4 @@\n a\n+b\n c\n d\n+e')];
  const m = changedLines(ch); assert.deepEqual([...m.keys()], ['src/a.js', 'src/b.js']); assert.deepEqual(m.get('src/a.js'), [1, 2, 3]); assert.deepEqual(m.get('src/b.js'), [2, 5]);
  assert.equal(mutateArg(m), 'src/a.js:1-3,src/b.js:2-2,src/b.js:5-5');
});

test('the report is judged by Warden: killed and timeout are detected, survived and no-coverage and ignored survive, errors are invalid, unchanged lines are not judged', () => {
  const changed = new Map([['src/a.js', [3, 4]]]);
  const report = { files: { 'src/a.js': { mutants: [M(3, 'Killed'), M(3, 'Timeout'), M(4, 'Survived'), M(4, 'NoCoverage', 'ConditionalExpression', 'false'), M(4, 'Ignored', 'StringLiteral', '""'), M(3, 'CompileError'), M(3, 'RuntimeError'), M(9, 'Survived'), M(1, 'Survived', 'X', 'y', 3)] }, 'src/other.js': { mutants: [M(3, 'Survived')] } } };
  const r = evaluateReport(report, changed, text); assert.equal(r.status, 'ok'); if (r.status !== 'ok') return;
  assert.equal(r.total, 6); assert.equal(r.killed, 2); assert.equal(r.invalid, 2); assert.deepEqual(r.survivors.map((s) => `${s.line}:${s.status}`), ['4:Survived', '4:NoCoverage', '4:Ignored', '1:Survived']); assert.equal(r.score, 33.3);
  assert.equal(evaluateReport({}, changed, text).status, 'failed-to-run'); assert.equal(evaluateReport(null, changed, text).status, 'failed-to-run');
});

test('a mutant id covers the mutated line\'s text, so a maintainer clearance lapses when that code changes; a cleared mutant stops blocking', () => {
  assert.equal(mutantId('a.js', 'Op', 'x', '  t += i;'), mutantId('a.js', 'Op', 'x', 't += i;'), 'indentation does not matter');
  assert.notEqual(mutantId('a.js', 'Op', 'x', 't += i;'), mutantId('a.js', 'Op', 'x', 't += i * 2;')); assert.notEqual(mutantId('a.js', 'Op', 'x', 'l'), mutantId('b.js', 'Op', 'x', 'l')); assert.notEqual(mutantId('a.js', 'Op', 'x', 'l'), mutantId('a.js', 'Op', 'y', 'l'));
  const changed = new Map([['a.js', [2]]]); const rep = { files: { 'a.js': { mutants: [M(2, 'Survived')] } } };
  const first = evaluateReport(rep, changed, () => 't += i;'); assert.equal(first.status === 'ok' && first.survivors.length, 1); const id = first.status === 'ok' ? first.survivors[0].id : '';
  const cleared = evaluateReport(rep, changed, () => 't += i;', { [id]: { by: 'm' } }); assert.equal(cleared.status === 'ok' && cleared.survivors.length, 0); assert.equal(cleared.status === 'ok' && cleared.cleared.length, 1);
  const lapsed = evaluateReport(rep, changed, () => 't += i + 1;', { [id]: { by: 'm' } }); assert.equal(lapsed.status === 'ok' && lapsed.survivors.length, 1, 'the code changed, so the old clearance no longer applies');
});

test('/warden clear-mutant needs ONE mutant id and a reason; an inline Stryker disable is a gate weakening', () => {
  assert.deepEqual(parseMaintainerCommand('/warden clear-mutant aaaabbbbcccc the loop bound is symmetric'), { kind: 'clear-mutant', payload: { mutant: 'aaaabbbbcccc', reason: 'the loop bound is symmetric' } });
  for (const bad of ['/warden clear-mutant aaaabbbbcccc', '/warden clear-mutant all because', '/warden clear-mutant aaaa reason', '/warden clear-mutant']) assert.equal(parseMaintainerCommand(bad), null, bad);
  assert.ok(detectWeakening([{ path: 'src/a.js', patch: patch('// Stryker disable next-line all') }]).some((w) => w.kind === 'suppression-added'));
});

test('clear-mutant: only a verified maintainer clears a mutant, once; the clearance lands in the item ledger', async () => {
  const r = rig({ mode: 'live' }); const n = r.world.addIssue({ title: 'bug', author: 'reporter' });
  const send = async (as: string, text: string, payload: Record<string, unknown>) => { const cid = await r.comment(as, n, text); await r.send({ kind: 'clear-mutant', item: n, itemKind: 'issue', origin: 'maintainer', actor: as, payload, source: { kind: 'gh-comment', id: String(cid), observedAt: new Date(r.world.now()).toISOString() } }); await r.writer().drain(); };
  const ledger = async () => parseLedger((await r.world.view('x').listComments(n)).filter((c) => c.body.startsWith(LEDGER_MARK))[0].body)!;
  const receipts = async () => (await r.world.view(OPERATOR).listComments(r.inbox)).map((c) => parseReceipt(c.body)).filter(Boolean);
  await send('rando', '/warden clear-mutant aaaabbbbcccc equivalent', { mutant: 'aaaabbbbcccc', reason: 'equivalent' }); assert.equal((await ledger().catch(() => ({ mutantClearances: undefined }))).mutantClearances, undefined); assert.ok((await receipts()).some((x) => x!.result === 'rejected' && /unauthorized-identity/.test(x!.reason ?? '')));
  await send(OPERATOR, '/warden clear-mutant aaaabbbbcccc equivalent', { mutant: 'aaaabbbbcccc', reason: 'equivalent' }); assert.equal((await ledger()).mutantClearances?.aaaabbbbcccc?.by, OPERATOR);
  await send(OPERATOR, '/warden clear-mutant aaaabbbbcccc again', { mutant: 'aaaabbbbcccc', reason: 'again' }); assert.ok((await receipts()).some((x) => /already-cleared/.test(x!.reason ?? '')));
});

test('W-32: the run time is bounded by the configured limit and recorded with the result and its note', async (t) => {
  try { await requireContainment(); } catch { t.skip('containment not available on this host'); return; }
  const ws = mkdtempSync(join(tmpdir(), 'warden-mut-')); t.after(() => rmSync(ws, { recursive: true, force: true })); writeFileSync(join(ws, 'sum.js'), 'x\n');
  const script = "const fs=require('fs');fs.mkdirSync('reports/mutation',{recursive:true});fs.writeFileSync('reports/mutation/mutation.json',JSON.stringify({files:{'sum.js':{mutants:[{id:'1',mutatorName:'A',replacement:'r',status:'Killed',location:{start:{line:1,column:1},end:{line:1,column:2}}}]}}}));";
  const r = await runMutation({ workspace: ws, changes: [change('sum.js', patch('x'))], cfg: { command: process.execPath, args: ['-e', script, '{mutate}'], reportPath: 'reports/mutation/mutation.json', timeoutMs: 60_000 } });
  assert.equal(r.status, 'ok'); if (r.status !== 'ok') return;
  assert.equal(typeof r.durationMs, 'number'); assert.ok((r.durationMs ?? -1) >= 0); assert.equal(r.limitMs, 60_000);
  assert.match(r.note, /run time \d+(\.\d+)?s \(limit 60s\)/);
});

test('W-32: a configured timeout stops a mutation tool that does not finish: the run is failed-to-run, never a pass', async (t) => {
  try { await requireContainment(); } catch { t.skip('containment not available on this host'); return; }
  const ws = mkdtempSync(join(tmpdir(), 'warden-mut-')); t.after(() => rmSync(ws, { recursive: true, force: true })); writeFileSync(join(ws, 'sum.js'), 'x\n');
  const t0 = Date.now(); const r = await runMutation({ workspace: ws, changes: [change('sum.js', patch('x'))], cfg: { command: process.execPath, args: ['-e', 'setTimeout(()=>{}, 600000)'], reportPath: 'reports/mutation/mutation.json', timeoutMs: 800 } });
  assert.equal(r.status, 'failed-to-run'); assert.match(r.status === 'failed-to-run' ? r.note : '', /timed out/); assert.ok(Date.now() - t0 < 30_000, 'the tool was killed at its limit, not left to run');
});

test('W-32: with no timeout configured the check does not invent one (owner rule: no limit until measured); the run time is still recorded', async (t) => {
  try { await requireContainment(); } catch { t.skip('containment not available on this host'); return; }
  const ws = mkdtempSync(join(tmpdir(), 'warden-mut-')); t.after(() => rmSync(ws, { recursive: true, force: true })); writeFileSync(join(ws, 'sum.js'), 'x\n');
  const script = "const fs=require('fs');fs.mkdirSync('reports/mutation',{recursive:true});fs.writeFileSync('reports/mutation/mutation.json',JSON.stringify({files:{}}));";
  const r = await runMutation({ workspace: ws, changes: [change('sum.js', patch('x'))], cfg: { command: process.execPath, args: ['-e', script], reportPath: 'reports/mutation/mutation.json' } });
  assert.equal(r.status, 'ok'); if (r.status !== 'ok') return; assert.equal(typeof r.durationMs, 'number'); assert.equal(r.limitMs, undefined); assert.doesNotMatch(r.note, /limit/);
});

test('W-32 fork-head path: a pull request head reachable only from refs/pull/N/head (a fork PR) checks out from a local --source clone; a commit the source lacks fails loudly', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'warden-fork-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const src = join(dir, 'source'); mkdirSync(src); const git = (...a: string[]) => execFileSync('git', ['-C', src, '-c', 'user.email=a@b.c', '-c', 'user.name=n', ...a], { encoding: 'utf8' }).trim();
  git('init', '-q'); git('commit', '-q', '--allow-empty', '-m', 'base'); writeFileSync(join(src, 'sum.js'), 'forked\n'); git('add', 'sum.js'); git('commit', '-q', '-m', 'fork head');
  const head = git('rev-parse', 'HEAD'); git('update-ref', 'refs/pull/7/head', head); git('reset', '-q', '--hard', 'HEAD~1'); git('gc', '-q', '--prune=now');
  assert.equal(git('branch', '--contains', head), '', 'no branch holds the fork head');
  const ws = join(dir, 'ws'); assert.equal(cloneBase(src, ws, head), head); assert.equal(execFileSync('cat', [join(ws, 'sum.js')], { encoding: 'utf8' }), 'forked\n');
  assert.throws(() => cloneBase(src, join(dir, 'ws2'), 'f'.repeat(40)));
});

test('W-32 boundary: the loopback-services rules exist only when asked for; every other profile is byte-identical to the default and has none of them', () => {
  const ws = mkdtempSync(join(tmpdir(), 'warden-prof-')); const sc = mkdtempSync(join(tmpdir(), 'warden-prof-s-')); t_cleanup(() => { rmSync(ws, { recursive: true, force: true }); rmSync(sc, { recursive: true, force: true }); });
  const base = { workspace: ws, workspaceWritable: true, scratch: sc, readonlyPaths: [] as string[] };
  const plain = buildProfile(base); const off = buildProfile({ ...base, loopbackServices: false }); const on = buildProfile({ ...base, loopbackServices: true });
  assert.equal(off, plain, 'false is the same profile as unset');
  for (const rule of ['network-bind', 'network-inbound', 'network-outbound', 'opendirectoryd', '/etc/hosts']) { assert.ok(!plain.includes(rule), `default profile has no ${rule}`); assert.ok(on.includes(rule), `opted-in profile has ${rule}`); }
  assert.ok(plain.includes('(deny network*)') && on.includes('(deny network*)'));
  assert.deepEqual(on.split('\n').filter((l) => !plain.split('\n').includes(l)), [
    '(allow network-bind (local ip "localhost:*"))', '(allow network-inbound (local ip "localhost:*"))', '(allow network-outbound (remote ip "localhost:*"))',
    '(allow mach-lookup (global-name "com.apple.system.opendirectoryd.libinfo"))', '(allow file-read* (literal "/private/etc/hosts") (literal "/etc/hosts"))'], 'the only added lines are the five approved rules, loopback only');
});
const t_cleanup = (f: () => void) => { process.once('exit', f); };

const LOOPBACK = "const net=require('net');const s=net.createServer(()=>{}).listen(0,()=>{const c=net.connect(s.address().port,'localhost',()=>{console.log('LOOPBACK-OK');c.destroy();s.close()});c.on('error',e=>{console.log('LOOPBACK-FAIL '+e.code);process.exit(3)})});s.on('error',e=>{console.log('LOOPBACK-FAIL '+e.code);process.exit(3)})";
test('W-32 boundary: a tool inside the mutation check can listen on an ephemeral loopback port and connect to `localhost`; the ordinary checks still cannot', async (t) => {
  try { await requireContainment(); } catch { t.skip('containment not available on this host'); return; }
  const ws = mkdtempSync(join(tmpdir(), 'warden-mut-')); t.after(() => rmSync(ws, { recursive: true, force: true })); writeFileSync(join(ws, 'sum.js'), 'x\n');
  const [plain] = await runChecks({ workspace: ws, revision: 'c', checks: [{ id: 'p', kind: 'test', command: process.execPath, args: ['-e', LOOPBACK] }] });
  assert.match(plain.outputTail, /LOOPBACK-FAIL/); assert.notEqual(plain.code, 0);
  const [widened] = await runChecks({ workspace: ws, revision: 'c', loopbackServices: true, checks: [{ id: 'm', kind: 'test', command: process.execPath, args: ['-e', LOOPBACK] }] });
  assert.match(widened.outputTail, /LOOPBACK-OK/); assert.equal(widened.code, 0);
  // still no way out: a non-loopback address stays denied under the widened profile
  const out = await runChecks({ workspace: ws, revision: 'c', loopbackServices: true, checks: [{ id: 'x', kind: 'test', command: process.execPath, args: ['-e', "require('net').connect(80,'93.184.216.34').on('error',e=>{console.log('DENIED '+e.code);process.exit(0)}).on('connect',()=>{console.log('REACHED');process.exit(0)})"] }] });
  assert.match(out[0].outputTail, /DENIED/); assert.doesNotMatch(out[0].outputTail, /REACHED/);
});

test('W-32: Warden judges the report, not the tool exit code (exit 0 with a survivor fails; exit 1 with every mutant killed passes)', async (t) => {
  try { await requireContainment(); } catch { t.skip('containment not available on this host'); return; }
  const run = async (status: string, exit: number) => {
    const ws = mkdtempSync(join(tmpdir(), 'warden-mut-')); t.after(() => rmSync(ws, { recursive: true, force: true })); writeFileSync(join(ws, 'sum.js'), 'x\n');
    const script = `const fs=require('fs');fs.mkdirSync('reports/mutation',{recursive:true});fs.writeFileSync('reports/mutation/mutation.json',JSON.stringify({files:{'sum.js':{mutants:[{id:'1',mutatorName:'A',replacement:'r',status:'${status}',location:{start:{line:1,column:1},end:{line:1,column:2}}}]}}}));process.exit(${exit})`;
    return runMutation({ workspace: ws, changes: [change('sum.js', patch('x'))], cfg: { command: process.execPath, args: ['-e', script], reportPath: 'reports/mutation/mutation.json' } });
  };
  const surv = await run('Survived', 0); assert.equal(surv.status === 'ok' && surv.survivors.length, 1);
  const ok = await run('Killed', 1); assert.equal(ok.status === 'ok' && ok.survivors.length, 0);
});

const STRYKER_PROOF = fileURLToPath(new URL('../../../proof/mutation-stryker/', import.meta.url));
test('W-32: REAL Stryker inside Seatbelt writes a complete report that Warden judges (needs `npm install` in proof/mutation-stryker; skipped otherwise, and recorded in results/stryker-run.json)', async (t) => {
  if (!existsSync(join(STRYKER_PROOF, 'node_modules', '@stryker-mutator', 'core'))) { t.skip('Stryker is not installed in proof/mutation-stryker'); return; }
  try { await requireContainment(); } catch { t.skip('containment not available on this host'); return; }
  const nm = realpathSync(join(STRYKER_PROOF, 'node_modules'));
  const ws = mkdtempSync(join(tmpdir(), 'warden-real-stryker-')); t.after(() => rmSync(ws, { recursive: true, force: true }));
  const { cpSync } = await import('node:fs'); cpSync(join(STRYKER_PROOF, 'fixture'), ws, { recursive: true });
  writeFileSync(join(ws, 'stryker.config.json'), JSON.stringify({ testRunner: 'tap', plugins: [join(nm, '@stryker-mutator/tap-runner/dist/src/index.js')], tap: { testFiles: ['test/**/*.test.ts'] }, reporters: ['json'], jsonReporter: { fileName: 'reports/mutation/mutation.json' }, coverageAnalysis: 'off' }));
  const src = readFileSyncUtf8(join(ws, 'src/sum.ts')); const n = src.trimEnd().split('\n').length;
  const r = await runMutation({ workspace: ws, readonlyPaths: [nm], changes: [change('src/sum.ts', `@@ -0,0 +1,${n} @@\n${src.trimEnd().split('\n').map((l) => '+' + l).join('\n')}`, 'A')], cfg: { command: process.execPath, args: [join(nm, '@stryker-mutator/core/bin/stryker.js'), 'run', '--mutate', '{mutate}'], reportPath: 'reports/mutation/mutation.json' } });
  assert.equal(r.status, 'ok', JSON.stringify(r)); if (r.status !== 'ok') return;
  assert.equal(r.total, 3); assert.equal(r.killed, 1); assert.equal(r.survivors.length, 2, 'the fixture test never reaches the loop: two survivors, found from the report'); assert.equal(typeof r.durationMs, 'number');
});
import { readFileSync as readFileSyncUtf8_ } from 'node:fs';
const readFileSyncUtf8 = (p: string) => readFileSyncUtf8_(p, 'utf8');
