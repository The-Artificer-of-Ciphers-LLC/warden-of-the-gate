import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compare, detectWeakening, evidenceFor, runChecks } from '../src/verify/executor.ts';
import type { Check } from '../src/verify/executor.ts';
import { freezeTests, snapshotFrozen } from '../src/verify/frozen.ts';

/** The executor runs REAL commands inside the REAL Seatbelt boundary (macOS). Fixtures are tiny node:test projects. */
const proj = (testBody: string) => { const d = mkdtempSync(join(tmpdir(), 'warden-ex-')); mkdirSync(join(d, 'test')); writeFileSync(join(d, 'sum.js'), 'exports.sumTo = (n) => { let t = 0; for (let i = 1; i < n; i++) t += i; return t; };\n'); writeFileSync(join(d, 'test/sum.test.js'), testBody); return d; };
const BUG_TEST = "const { test } = require('node:test'); const assert = require('node:assert'); const { sumTo } = require('../sum.js'); test('sumTo(3) is 1+2', () => assert.strictEqual(sumTo(3), 3)); test('sumTo(4) is 1+2+3', () => assert.strictEqual(sumTo(4), 7));\n";
const checks: Check[] = [{ id: 'unit', kind: 'test', command: process.execPath, args: ['--test', 'test/sum.test.js'], timeoutMs: 60_000 }];

test('the executor runs checks inside the boundary, records command/revision/status/digest, and cannot reach the home directory or the network', async (t) => {
  const d = proj(BUG_TEST); t.after(() => rmSync(d, { recursive: true, force: true }));
  const [r] = await runChecks({ workspace: d, revision: 'cand123', checks });
  assert.equal(r.code, 1, 'the buggy fixture fails sumTo(4)'); assert.equal(r.revision, 'cand123'); assert.equal(r.contained, true); assert.match(r.outputSha256, /^[0-9a-f]{64}$/); assert.match(r.outputTail, /sumTo\(4\)|not ok|fail/);
  const escape = join(process.env.HOME ?? '/Users/nobody', '.warden-verify-escape-test');
  const [e] = await runChecks({ workspace: d, revision: 'x', checks: [{ id: 'esc', kind: 'build', command: process.execPath, args: ['-e', `try{require('fs').writeFileSync(${JSON.stringify(escape)},'x');console.log('WROTE')}catch(e){console.log('DENIED '+e.code)}; require('net').connect({host:'1.1.1.1',port:80}).on('error',e=>console.log('NET '+e.code)).on('connect',()=>console.log('NETOPEN'))`] }] });
  assert.ok(!existsSync(escape), 'nothing was written outside the workspace'); assert.match(e.outputTail, /DENIED/); assert.doesNotMatch(e.outputTail, /WROTE|NETOPEN/);
});

test('baseline separation: fail-before/pass-after is `fixed`; a failure present on the base stays a baseline failure; a new failure is a regression', async (t) => {
  const base = proj(BUG_TEST); t.after(() => rmSync(base, { recursive: true, force: true }));
  const fixed = proj(BUG_TEST); t.after(() => rmSync(fixed, { recursive: true, force: true }));
  // base: sumTo(3)=3, sumTo(4)=6 => the second assertion (7) fails. fixed: i<=n gives sumTo(3)=6 => the first assertion fails: change the tests to a matching contract instead
  writeFileSync(join(fixed, 'sum.js'), 'exports.sumTo = (n) => { let t = 0; for (let i = 1; i < n; i++) t += i; return t + (n > 3 ? 1 : 0); };\n');
  const b = await runChecks({ workspace: base, revision: 'base', checks }); const c = await runChecks({ workspace: fixed, revision: 'cand', checks });
  assert.equal(b[0].code, 1); assert.equal(c[0].code, 0);
  assert.equal(compare(b, c)[0].relation, 'fixed');
  assert.equal(compare(b, b)[0].relation, 'baseline-failure-persists'); assert.equal(compare(c, b)[0].relation, 'regression'); assert.equal(compare(c, c)[0].relation, 'passes-both'); assert.equal(compare([], c)[0].relation, 'baseline-missing');
  assert.equal(evidenceFor('bug', compare(b, c), []).sufficient, true);
  assert.equal(evidenceFor('bug', compare(c, c), []).sufficient, false, 'a bug fix with no failing-before test is not evidence');
  assert.equal(evidenceFor('bug', compare(b, c), [{ path: 'x', kind: 'skipped-test', detail: 'd' }]).sufficient, false, 'possible gate weakening blocks sufficiency');
  assert.equal(evidenceFor('feature', compare(c, c), []).sufficient, true); assert.equal(evidenceFor('bug', compare(c, b), []).sufficient, false);
});

test('a check can run the system shell and its standard tools inside the boundary, as test suites do (bash -c "ls | grep | wc -l", sh, git)', async (t) => {
  const d = proj(BUG_TEST); t.after(() => rmSync(d, { recursive: true, force: true }));
  // Spawned by name through PATH, the way a repository's own test helpers spawn them; each prints what it saw so a failure names the tool.
  const probe = String.raw`const { spawnSync } = require('node:child_process'); const run = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: 'utf8' }); return { status: r.status, out: (r.stdout || '').trim(), err: r.error ? r.error.code : (r.stderr || '').trim().slice(0, 200) }; };
console.log(JSON.stringify({ bash: run('bash', ['-c', "(ls *.js 2>/dev/null || true) | grep -v '^x' | wc -l"]), sh: run('sh', ['-c', 'echo ok']), env: run('env', []).status, uname: run('uname', ['-s']), git: run('git', ['init', '-q', 'gitprobe']).status === 0 ? run('git', ['-C', 'gitprobe', 'rev-parse', '--is-inside-work-tree']) : run('git', ['init', '-q', 'gitprobe']) }));`;
  const [r] = await runChecks({ workspace: d, revision: 'x', checks: [{ id: 'tools', kind: 'test', command: process.execPath, args: ['-e', probe], timeoutMs: 60_000 }] });
  const seen = JSON.parse(r.outputTail.trim().split('\n')[0]) as { bash: { status: number; out: string }; sh: { status: number; out: string }; env: number; uname: { status: number; out: string }; git: { status: number; out: string } };
  assert.deepEqual({ bash: [seen.bash.status, seen.bash.out], sh: [seen.sh.status, seen.sh.out], env: seen.env, uname: [seen.uname.status, seen.uname.out], git: [seen.git.status, seen.git.out] }, { bash: [0, '1'], sh: [0, 'ok'], env: 0, uname: [0, 'Darwin'], git: [0, 'true'] }, r.outputTail);
  assert.doesNotMatch(r.outputTail, /Operation not permitted/, 'no tool was refused a read it needs');
});

test('a timeout is a failure with timedOut recorded, never a pass', async (t) => {
  const d = proj(BUG_TEST); t.after(() => rmSync(d, { recursive: true, force: true }));
  const [r] = await runChecks({ workspace: d, revision: 'x', checks: [{ id: 'hang', kind: 'test', command: process.execPath, args: ['-e', 'setInterval(()=>{},1000)'], timeoutMs: 1500 }] });
  assert.equal(r.timedOut, true); assert.notEqual(r.code, 0); assert.equal(compare([r], [r])[0].candidate, 'fail');
});

test('gate-weakening detection flags skipped tests, removed assertions, suppressions, disabled lint rules, lowered strictness and thresholds, changed check scripts, CI edits and deleted tests; ordinary changes pass clean', () => {
  const f = (path: string, patch: string) => ({ path, patch });
  const w = detectWeakening([
    f('test/a.test.js', "-  assert.strictEqual(a, 1);\n-  assert.ok(b);\n+  it.skip('later', () => {});"),
    f('src/x.ts', '+  // eslint-disable-next-line no-explicit-any\n+  const y = z as any;'),
    f('.eslintrc.json', '-  "no-eval": "error"\n+  "no-eval": "off",'),
    f('tsconfig.json', '-  "strict": true\n+  "strict": false'),
    f('package.json', '-  "test": "node --test"\n+  "test": "node --test || true"'),
    f('jest.config.js', '-  lines: 90\n+  lines: 60'),
    f('.github/workflows/ci.yml', '+  - run: echo skip'),
  ], ['test/old.test.js']);
  const kinds = new Set(w.map((x) => x.kind));
  for (const k of ['skipped-test', 'removed-assertions', 'suppression-added', 'lint-rule-disabled', 'strictness-lowered', 'check-script-changed', 'threshold-lowered', 'ci-changed', 'test-removed']) assert.ok(kinds.has(k as never), k);
  assert.deepEqual(detectWeakening([f('src/feature.ts', '+export const a = 1;\n-export const a = 0;'), f('test/feature.test.js', "+  assert.strictEqual(a, 1);\n+  assert.strictEqual(b, 2);")]), []);
});

test('a removed named test is not hidden by adding unrelated assertions', () => {
  const patch = [
    "-  test('original behavior', () => {",
    '-    assert.ok(original);',
    '-  });',
    "+  test('different behavior', () => {",
    '+    assert.ok(other);',
    '+    assert.ok(extra);',
    '+  });',
  ].join('\n');
  assert.ok(detectWeakening([{ path: 'tests/example.test.cjs', patch }]).some((w) => w.kind === 'test-removed'));
  const moved = [
    { path: 'tests/old.test.cjs', patch: "-  test('original behavior', () => {" },
    { path: 'tests/new.test.cjs', patch: "+  it('original behavior', () => {" },
  ];
  assert.ok(!detectWeakening(moved).some((w) => w.kind === 'test-removed'));
});

const PASSING_TEST = "const { test } = require('node:test'); test('always passes', () => {});\n";
test('ADR 0014 layer 2: the executor runs its own frozen copy, so its result does not change if the workspace copy of the frozen test is altered, deleted or turned into a symlink', async (t) => {
  const d = proj(BUG_TEST); t.after(() => rmSync(d, { recursive: true, force: true })); const other = mkdtempSync(join(tmpdir(), 'warden-ex-other-')); t.after(() => rmSync(other, { recursive: true, force: true }));
  const frozen = freezeTests(d, ['test/sum.test.js'], 'base000'); const copy = snapshotFrozen(d, frozen, join(other, 'frozen'));
  const run = async () => { const [r] = await runChecks({ workspace: d, revision: 'cand', checks, frozen: copy }); return { code: r.code, tail: r.outputTail.replace(/\d+(\.\d+)?ms/g, 'Nms').replace(/\/(private\/)?var\/[^\s:)]+/g, 'PATH') }; };
  const clean = await run(); assert.equal(clean.code, 1, 'the frozen test fails against this code');
  writeFileSync(join(d, 'test/sum.test.js'), PASSING_TEST);   // the workspace copy is altered so that it passes
  assert.equal((await runChecks({ workspace: d, revision: 'cand', checks }))[0].code, 0, 'without the executor copy the altered test would give a pass');
  assert.equal((await run()).code, clean.code, 'with it the result is the unaltered result'); assert.match((await run()).tail, /sumTo\(4\) is 1\+2\+3/, 'the frozen test is what ran');
  rmSync(join(d, 'test/sum.test.js')); assert.equal((await run()).code, clean.code, 'deleted');
  rmSync(join(d, 'test'), { recursive: true }); symlinkSync(other, join(d, 'test')); assert.equal((await run()).code, clean.code, 'the directory replaced by a symlink');
  assert.ok(!existsSync(join(other, 'sum.test.js')), 'nothing was written through the symlink'); assert.ok(existsSync(join(other, 'frozen/test/sum.test.js')), 'the executor copy is intact');
});

test('the executor stage is removed after the run, and the workspace itself is never written by it', async (t) => {
  const d = proj(BUG_TEST); t.after(() => rmSync(d, { recursive: true, force: true })); const other = mkdtempSync(join(tmpdir(), 'warden-ex-other-')); t.after(() => rmSync(other, { recursive: true, force: true }));
  const copy = snapshotFrozen(d, freezeTests(d, ['test/sum.test.js'], 'base000'), join(other, 'frozen')); writeFileSync(join(d, 'test/sum.test.js'), PASSING_TEST);
  const { readdirSync } = await import('node:fs'); const priv = mkdtempSync(join(tmpdir(), 'warden-ex-tmp-')); t.after(() => rmSync(priv, { recursive: true, force: true }));
  const saved = process.env.TMPDIR; process.env.TMPDIR = priv; t.after(() => { if (saved === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = saved; });   // a private temp directory, so concurrent runs cannot be mistaken for a leak
  await runChecks({ workspace: d, revision: 'cand', checks: [{ id: 'mk', kind: 'build', command: process.execPath, args: ['-e', "require('fs').writeFileSync('built.txt','x')"] }], frozen: copy });
  assert.deepEqual(readdirSync(priv), [], 'no scratch left behind'); assert.ok(!existsSync(join(other, 'stage')), 'no stage left behind'); assert.ok(!existsSync(join(d, 'built.txt')), 'what the checks wrote went to the stage, not to the workspace');
  assert.equal((await import('node:fs')).readFileSync(join(d, 'test/sum.test.js'), 'utf8'), PASSING_TEST, 'the workspace copy is left as it was (the digest check, not the executor, judges it)');
});
