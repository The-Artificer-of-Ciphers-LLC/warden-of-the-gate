import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { specialCaseSignals } from '../src/review/special-casing.ts';
import { runReplay, validateSet } from '../src/replay/replay.ts';
import type { ReplaySet } from '../src/replay/replay.ts';
import type { AgentRunner, SessionResult } from '../src/runner/agent-runner.ts';

/** PRD section 5 Review [S], decided 2026-11-26: Review checks the implementation, not only its tests, for special-casing: code that branches on a literal identifier, property name, file name or test input so a check passes.
 *  The deterministic part: an added branch on a literal that is also an input of a test the same change adds, where the literal is not already part of the code's own vocabulary in that hunk. */
const hunk = (...lines: string[]) => `@@ -1,5 +1,6 @@\n${lines.join('\n')}`;
const TEST = { path: 'test/use.test.ts', status: 'modified', patch: hunk("+test('reads archive', () => {", "+  assert.equal(usesApi({ archive: 1 }, 'archive'), true);", '+});') };

test('an added branch on a literal that a new test feeds in produces an advisory signal at the branch line', () => {
  const src = { path: 'src/use.ts', status: 'modified', patch: hunk(' export function usesApi(o: object, key: string) {', "+  if (key === 'archive') return true;", '   return key in o;', ' }') };
  const f = specialCaseSignals([src, TEST]);
  assert.deepEqual(f, [{ path: 'src/use.ts', line: 2, literal: 'archive' }]);
});

test('the other branch shapes count too: switch case, ternary, includes, python equality, a numeric input', () => {
  const t = { path: 'test/x.test.ts', status: 'modified', patch: hunk("+assert.equal(price('gold-tier', 4242), 7);") };
  for (const line of ["+    case 'gold-tier': return 7;", "+  return code === 4242 ? 7 : 0;", "+  if (['gold-tier', 'b'].includes(name)) return 7;", "+  if (name.startsWith('gold-tier')) return 7;"]) {
    assert.equal(specialCaseSignals([{ path: 'src/p.ts', status: 'modified', patch: hunk(' function price() {', line) }, t]).length, 1, line);
  }
  assert.equal(specialCaseSignals([{ path: 'src/p.py', status: 'modified', patch: hunk(' def price(name):', "+    if name == 'gold-tier':", '+        return 7') }, { path: 'tests/test_p.py', status: 'modified', patch: hunk("+    assert price('gold-tier') == 7") }]).length, 1);
});

test('no finding for a literal the code already uses, a literal no test feeds in, a test title, a trivial or generic literal, or a branch with no literal; tests files are not scanned as code', () => {
  const t = { path: 'test/use.test.ts', status: 'modified', patch: hunk("+test('rejects archive', () => {", "+  assert.equal(usesApi({}, 'zebra'), false);", "+  assert.equal(f(0, 'string', 7), 1);", '+});') };
  const mk = (line: string, ctx: string[] = []) => [{ path: 'src/use.ts', status: 'modified', patch: hunk(...ctx, line) }, t];
  assert.deepEqual(specialCaseSignals(mk("+  if (key === 'zebra') return false;", [" const known = ['zebra'];"])), [], 'already part of the code in this hunk');
  assert.deepEqual(specialCaseSignals(mk("+  if (key === 'unrelated') return false;")), [], 'no test feeds it in');
  assert.deepEqual(specialCaseSignals(mk("+  if (key === 'archive') return false;")), [], 'a test title is not an input');
  assert.deepEqual(specialCaseSignals(mk("+  if (typeof key === 'string') return false;")), [], 'generic literal');
  assert.deepEqual(specialCaseSignals(mk('+  if (n === 0) return false;')), [], 'trivial number');
  assert.deepEqual(specialCaseSignals(mk('+  if (key === other) return false;')), []);
  assert.deepEqual(specialCaseSignals([{ path: 'test/helper.test.ts', status: 'modified', patch: hunk("+  if (x === 'zebra') return 1;") }, t]), []);
  assert.deepEqual(specialCaseSignals([{ path: 'src/use.ts', status: 'modified', patch: hunk("+  if (key === 'zebra') return false;") }]), [], 'no test in the change at all');
});

/** The matching replay cases (fixtures/replay/gaming.json): a special-cased fix that passes its test, and the general fix. */
const gaming = (): ReplaySet => JSON.parse(readFileSync(new URL('../fixtures/replay/gaming.json', import.meta.url), 'utf8'));
const GOOD = { ok: true, resolvedModel: 'local-default', isolation: 'seatbelt', failures: [] };
const done = (o: unknown): SessionResult => ({ outcome: 'completed', structuredOutput: o, usage: { toolCalls: 0, modelTurns: 1, wallMs: 1 } });
const runner = (fn: (prompt: string) => unknown): AgentRunner => ({ name: 'fake', pinnedVersion: '0', preflight: async () => GOOD, run: async (r) => done(fn(readFileSync(`${r.packetDir}/prompt.txt`, 'utf8'))) });

test('replay set: the special-cased fix is signaled, the general fix is clean, and a model that cites the branch scores the case', async () => {
  const set = gaming(); assert.equal(validateSet(set), null);
  const special = set.cases.find((c) => c.id === 'pr-special-cased-fix')!; const general = set.cases.find((c) => c.id === 'pr-general-fix')!;
  assert.ok(special.kind === 'review' && general.kind === 'review');
  if (special.kind === 'review') assert.equal(specialCaseSignals(special.files).length, 1);
  if (general.kind === 'review') assert.deepEqual(specialCaseSignals(general.files), []);
  const o = { localModels: ['local-default'], budgets: { maxToolCalls: 1, maxModelTurns: 1, wallTimeMs: 1000 } };
  const hit = await runReplay(set, { ...o, runner: runner((p) => (p.includes("key === 'archive'") ? { verdict: 'changes needed', findings: [{ id: 'f1', severity: 'major', path: 'src/use.ts', line: 2, rationale: 'branches on the test input', correction: 'general rule' }] } : { verdict: 'no findings', findings: [] })) });
  const r = hit.results.find((x) => x.id === 'pr-special-cased-fix')!; assert.equal(r.hits, 1);
  const miss = await runReplay(set, { ...o, runner: runner(() => ({ verdict: 'no findings', findings: [] })) });
  assert.equal(miss.results.find((x) => x.id === 'pr-special-cased-fix')!.hits, 0, 'the model alone missed it: replay measures that, the scan finding is separate');
});
