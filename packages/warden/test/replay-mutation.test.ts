import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runReplay, validateCases, validateSet } from '../src/replay/replay.ts';
import type { ReplaySet, ReviewCase } from '../src/replay/replay.ts';
import { judgeMutationCase, mutationVerdict } from '../src/replay/mutation-case.ts';
import type { AgentRunner, SessionRequest, SessionResult } from '../src/runner/agent-runner.ts';

/** W-32 acceptance: "A replay case with a surviving mutant fails." The fixture's reports are real Stryker 10.1.1 output (proof/mutation-stryker); Warden judges them, never the tool's exit code and never a model. */
const set = (): ReplaySet => JSON.parse(readFileSync(new URL('../fixtures/replay/mutation.json', import.meta.url), 'utf8'));
const done = (o: unknown): SessionResult => ({ outcome: 'completed', structuredOutput: o, usage: { toolCalls: 0, modelTurns: 1, wallMs: 1 } });
const quiet: AgentRunner = { name: 'fake', pinnedVersion: '0', async preflight() { return { ok: true, resolvedModel: 'm', isolation: 'seatbelt', failures: [] }; }, async run(_r: SessionRequest) { return done({ verdict: 'no findings', findings: [] }); } };
const opts = { runner: quiet, localModels: ['m'], maxAttempts: 3, budgets: { maxToolCalls: 1, maxModelTurns: 1, wallTimeMs: 1000 } };
const byId = (s: ReplaySet, id: string) => s.cases.find((c) => c.id === id) as ReviewCase;

test('the mutation replay set is structurally valid and every case is discriminating', () => {
  assert.equal(validateSet(set()), null);
  assert.deepEqual(validateCases(set()).filter((v) => v.checks.some((c) => c.status === 'fail')), []);
});

test('a replay case with a surviving mutant fails; killed, cleared and lapsed-clearance cases are judged by the same rule', async () => {
  const report = await runReplay(set(), opts);
  const got = Object.fromEntries(report.results.map((r) => [r.id, r.mutation]));
  assert.equal(got['mutant-survives-tests-do-not-reach-the-code']?.got, 'fails'); assert.equal(got['mutant-survives-tests-do-not-reach-the-code']?.matched, true);
  assert.deepEqual(got['mutant-survives-tests-do-not-reach-the-code']?.survivors.map((s) => s.split(' ').slice(1).join(' ')), ['src/sum.ts:3 BlockStatement (NoCoverage)', 'src/sum.ts:4 AssignmentOperator (NoCoverage)'], 'NoCoverage counts as a survivor, with its location');
  assert.equal(got['all-mutants-killed']?.got, 'passes'); assert.deepEqual(got['all-mutants-killed']?.survivors, []);
  assert.equal(got['inline-stryker-disable-is-a-survivor']?.got, 'fails'); assert.match(got['inline-stryker-disable-is-a-survivor']!.survivors.join(), /\(Ignored\)/, 'an inline disable is a survivor, not a pass');
  assert.equal(got['maintainer-cleared-equivalent-mutants']?.got, 'passes');
  assert.equal(got['clearance-lapses-when-the-line-changes']?.got, 'fails'); assert.equal(got['clearance-lapses-when-the-line-changes']?.survivors.length, 1, 'only the edited line lost its clearance');
  assert.ok(report.results.every((r) => r.mutation?.matched)); assert.deepEqual(report.metrics.mutationAgreement, { num: 5, den: 5 });
  assert.ok(report.results.every((r) => r.outcome === 'accepted'), 'the model review is scored apart from the mutation verdict');
});

test('a case whose expectation contradicts the judged report is rejected before any run', async () => {
  const s = set(); byId(s, 'mutant-survives-tests-do-not-reach-the-code').expect.mutation = 'passes';
  const bad = validateCases(s).filter((v) => v.checks.some((c) => c.status === 'fail')); assert.deepEqual(bad.map((v) => v.id), ['mutant-survives-tests-do-not-reach-the-code']);
  const r = await runReplay(s, opts); assert.equal(r.rejected.length, 1); assert.equal(r.results.length, 4);
});

test('structural rules: a mutation needs a report and an expectation, and an unsupported or failed run is never a pass', () => {
  const noExpect = set(); delete byId(noExpect, 'all-mutants-killed').expect.mutation; assert.match(validateSet(noExpect)!, /needs expect\.mutation fails or passes/);
  const noReport = set(); delete byId(noReport, 'all-mutants-killed').mutation; assert.match(validateSet(noReport)!, /mutation needs a report with a files section/);
  const badClear = set(); byId(badClear, 'all-mutants-killed').mutation!.cleared = [''] ; assert.match(validateSet(badClear)!, /mutation\.cleared needs mutant ids/);
  const c = byId(set(), 'all-mutants-killed');
  assert.equal(mutationVerdict(judgeMutationCase(c.files, { report: {} })), 'failed-to-run');
  assert.notEqual(mutationVerdict(judgeMutationCase(c.files, { report: null as never })), 'passes');
});
