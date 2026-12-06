import { test } from 'node:test';
import assert from 'node:assert/strict';
import { annotate, capFindings, diffLines, expandPatch, fingerprint, isInlineable, numberPatch, ruleOf } from '../src/review/findings.ts';
import { fileViews } from '../src/review/slice.ts';
import { buildReviewPrompt } from '../src/review/prompt.ts';
import type { Finding } from '../src/review/schema.ts';

const PATCH = '@@ -10,4 +10,6 @@ function f() {\n   const a = 1;\n-  const b = 2;\n+  const b = 3;\n+  const c = 4;\n   return a;\n }\n@@ -40,2 +42,3 @@\n   x();\n+  y();\n   z();';
const FILES = [{ path: 'src/a.ts', status: 'modified', patch: PATCH }];
const F = (o: Partial<Finding>): Finding => ({ id: 'f1', severity: 'major', path: 'src/a.ts', line: 12, rationale: 'r', correction: 'c', ...o });

test('diffLines maps new-file line numbers to text; deleted lines and lines outside the hunks are absent', () => {
  const m = diffLines(PATCH);
  assert.equal(m.get(10), '  const a = 1;'); assert.equal(m.get(11), '  const b = 3;'); assert.equal(m.get(12), '  const c = 4;'); assert.equal(m.get(13), '  return a;');
  assert.equal(m.get(43), '  y();'); assert.equal(m.has(20), false); assert.equal(m.has(9), false); assert.equal(diffLines(undefined).size, 0);
});

test('review prompt distinguishes trusted execution evidence from model assertions', () => {
  const evidence = { investigation: { base: 'a'.repeat(40), head: 'b'.repeat(40), inputSha256: 'digest', investigation: { summary: 'test', hypotheses: [], probes: [] }, probesExecuted: false as const } };
  const prompt = buildReviewPrompt({ number: 1, title: 't', base: 'b', head: 'h', files: FILES } as never, 'full', null, [], 'head', undefined, undefined, undefined, evidence);
  assert.match(prompt, /DIAGNOSTIC HANDOFF/);
  assert.match(prompt, /model-generated hypotheses/);
  assert.match(prompt, /"probesExecuted":false/);
  assert.match(prompt, /not by itself proof of a defect/);
});

test('numberPatch prints each added and unchanged line\'s new-file number, the same numbers diffLines reads; removed lines get none', () => {
  const out = numberPatch(PATCH).split('\n');
  assert.equal(out[0], '@@ -10,4 +10,6 @@ function f() {'); assert.equal(out[1], '10 |   const a = 1;'); assert.equal(out[2], '   |-  const b = 2;'); assert.equal(out[3], '11 |+  const b = 3;');
  assert.equal(out[7], '@@ -40,2 +42,3 @@'); assert.equal(out[9], '43 |+  y();');
  for (const [n, text] of diffLines(PATCH)) assert.ok(out.some((l) => l.startsWith(`${n} |`) && l.slice(`${n} |`.length + 1) === text), `line ${n}`);
  assert.equal(numberPatch(''), ''); assert.equal(numberPatch('\\ No newline at end of file'), '\\ No newline at end of file');
  const prompt = buildReviewPrompt({ number: 1, title: 't', base: 'b', head: 'h', files: FILES } as never, 'full', null, []);
  assert.ok(prompt.includes('43 |+  y();'), 'the reviewer reads the numbered patch'); assert.match(prompt, /printed at the left/);
});

test('the whole changed file: every head line once, the change marked as in the patch, the same new-file numbers; a head that does not match the patch gives null', async () => {
  const head = Array.from({ length: 50 }, (_, i) => `l${i + 1}`); head[9] = '  const a = 1;'; head[10] = '  const b = 3;'; head[11] = '  const c = 4;'; head[12] = '  return a;'; head[13] = '}';
  head[41] = '  x();'; head[42] = '  y();'; head[43] = '  z();';
  const whole = expandPatch(PATCH, head.join('\n') + '\n')!;
  assert.deepEqual(diffLines(whole).get(43), '  y();'); assert.equal(diffLines(whole).size, 50, 'every line of the head file has its number');
  for (const [n, t] of diffLines(PATCH)) assert.equal(diffLines(whole).get(n), t, `line ${n} keeps its number`);
  const rows = whole.split('\n'); assert.equal(rows[0], '@@ -1,48 +1,50 @@'); assert.ok(rows.includes('-  const b = 2;') && rows.includes('+  const b = 3;') && rows.includes('+  y();') && rows.includes(' l1'));
  assert.equal(rows.indexOf('-  const b = 2;') + 1, rows.indexOf('+  const b = 3;'), 'a removed line sits where it was, before its replacement');
  assert.equal(expandPatch(PATCH, head.join('\n').replace('  y();', '  w();')), null); assert.equal(expandPatch(undefined, 'x'), null);
  const small = expandPatch(PATCH, head.join('\n'), 1)!; assert.match(small, /^@@ -10,3 \+10,4 @@\n   const a = 1;/); assert.ok(!small.includes(' l1\n'));
  // fileViews: whole when it can be read and matches; the patch, labeled why, when not; over the prompt room the largest whole file goes as its patch, never cut
  const pull = { files: [{ path: 'src/a.ts', status: 'modified', patch: PATCH }, { path: 'gone.ts', status: 'removed', patch: '@@ -1 +0,0 @@\n-x' }, { path: 'bin', status: 'modified' }] } as never;
  const v = await fileViews(pull, async () => head.join('\n'), 100_000, true);
  assert.deepEqual(v.map((x) => x.view), ['whole', 'patch', 'patch']); assert.match(v[1].why!, /removed/); assert.match(v[2].why!, /no patch text/);
  const tight = await fileViews(pull, async () => head.join('\n'), 200, true); assert.equal(tight[0].view, 'patch'); assert.match(tight[0].why!, /do not fit the configured prompt limit.*read it whole at \.\/repo\/src\/a\.ts/);
  const off = await fileViews(pull, async () => 'something else', 100_000, false); assert.match(off[0].why!, /does not match the patch/);
  const prompt = buildReviewPrompt({ number: 1, title: 't', base: 'b', head: 'h', files: (pull as { files: never[] }).files } as never, 'full', null, [], 'head', undefined, undefined, v);
  assert.match(prompt, /CHANGED FILES \(each one whole/); assert.match(prompt, /=== FILE 0: src\/a\.ts \(modified; whole file at the head\) ===\n@@ -1,48 \+1,50 @@\n 1 \| l1/);
  assert.match(prompt, /=== FILE 1: gone\.ts \(removed; patch only: the file is removed at the head\) ===/); assert.match(prompt, /AT THE PULL REQUEST HEAD/); assert.doesNotMatch(prompt, /sparingly/);
});

test('inline position: only a line the diff shows can be commented on inline', () => {
  assert.equal(isInlineable(F({ line: 12 }), FILES), true); assert.equal(isInlineable(F({ line: 20 }), FILES), false); assert.equal(isInlineable(F({ path: 'other.ts' }), FILES), false);
});

test('fingerprint: stable across a line shift, whitespace changes and a trailing counter in the id; different for different code, path or rule', () => {
  const base = fingerprint(F({}), FILES);
  const shifted = [{ path: 'src/a.ts', status: 'modified', patch: PATCH.replace('@@ -10,4 +10,6', '@@ -30,4 +30,6') }];
  assert.equal(fingerprint(F({ line: 32 }), shifted), base, 'same anchor text at a new line number');
  assert.equal(fingerprint(F({ id: 'F1-2' }), FILES), base, 'rule ignores case and a trailing counter');
  assert.equal(ruleOf('race-condition-3'), 'race-condition');
  assert.equal(ruleOf('Race-2-3'), 'race'); assert.equal(ruleOf('a_1_2'), 'a'); assert.equal(ruleOf('a--1'), 'a-'); assert.equal(ruleOf('12'), '12'); assert.equal(ruleOf('x7y'), 'x7y');
  // a long run of digits that does not end the id was exponential under the old nested-quantifier regex; the linear scan returns at once
  assert.equal(ruleOf('0'.repeat(64) + '!'), '0'.repeat(64) + '!');
  assert.notEqual(fingerprint(F({ line: 11 }), FILES), base); assert.notEqual(fingerprint(F({ path: 'src/b.ts' }), FILES), base); assert.notEqual(fingerprint(F({ id: 'other' }), FILES), base);
});

test('annotate: adds fingerprint and inline flag, and collapses a repeated finding to the more severe one', () => {
  const out = annotate([F({ id: 'race-1', severity: 'minor' }), F({ id: 'race-2', severity: 'blocker' }), F({ id: 'edge', line: 43 }), F({ id: 'far', line: 99 })], FILES);
  assert.equal(out.length, 3); assert.equal(out[0].severity, 'blocker'); assert.equal(out[0].inline, true); assert.match(out[0].fingerprint!, /^[0-9a-f]{16}$/);
  assert.equal(out.find((x) => x.id === 'far')!.inline, false);
});

test('capFindings: most severe first, ties keep the model order, the rest are counted as omitted', () => {
  const fs = [F({ id: 'a', severity: 'nit' }), F({ id: 'b', severity: 'major' }), F({ id: 'c', severity: 'blocker' }), F({ id: 'd', severity: 'major' })];
  const r = capFindings(fs, 3); assert.deepEqual(r.shown.map((x) => x.id), ['c', 'b', 'd']); assert.equal(r.omitted, 1);
  assert.deepEqual(capFindings(fs, 0), { shown: [], omitted: 4 }); assert.equal(capFindings(fs).omitted, 0);
});
