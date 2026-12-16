import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ajv } from '../src/config/schemas.ts';
import { ENVIRONMENT_PROBLEM_ACK, ENVIRONMENT_PROBLEM_KINDS, MARKS_FILE, OUTAGE_KINDS, countedWithOutage, environmentProblemSchema, marksById, problemConfiguration, problemId, problemLines, problemMetricLines, problemMetrics, problemOf, readMarks, readProblems, recordMark, recordProblem, splitByOutage, tallyProblems, withProblemReport } from '../src/runner/environment-problem.ts';
import { withOutageReport } from '../src/runner/forwarder.ts';
import type { Forwarder } from '../src/runner/forwarder.ts';
import { configurationKey } from '../src/config/profile.ts';
import { cliEnv } from './cli-env.ts';
import { reportRun } from '../src/commands/run.ts';
import { InstanceStorage } from '../src/storage/instance.ts';
import { triageResultSchema } from '../src/triage/schema.ts';
import { reviewResultSchema } from '../src/review/schema.ts';
import { retroResultSchema } from '../src/retro/slice.ts';
import { reworkResultSchema } from '../src/implement/rework.ts';
import { implFixSchema, implResultSchema, implTestSchema } from '../src/implement/slice.ts';
import { investigationSchema } from '../src/replay/investigation.ts';

// ADR 0036 d4: every task result may carry one optional environmentProblem (kind from a closed set, a detail the model writes). Every task result schema takes it.
const MINIMAL: Array<[string, object, unknown]> = [
  ['triage', triageResultSchema, { kind: 'question', outcome: 'needs-info', summary: 's' }], ['review', reviewResultSchema, { verdict: 'no findings', findings: [] }], ['retro', retroResultSchema, { proposals: [] }],
  ['rework', reworkResultSchema, { summary: 's', addressed: [] }], ['implement', implResultSchema, { summary: 's', approach: 'a', danger: { door: 'two-way', blastRadius: 'b', why: 'w' } }],
  ['implement test session', implTestSchema, { summary: 's' }], ['implement fix session', implFixSchema, { summary: 's', approach: 'a', danger: { door: 'two-way', blastRadius: 'b', why: 'w' } }], ['investigation', investigationSchema, { summary: 's', hypotheses: [], probes: [] }],
];

test('every task result schema accepts one optional environmentProblem of a closed kind and a non-empty detail, and nothing else in it', () => {
  for (const [name, schema, base] of MINIMAL) {
    const v = ajv.compile(schema); const props = (schema as { properties: Record<string, unknown>; required?: string[] });
    assert.deepEqual(props.properties.environmentProblem, environmentProblemSchema, name); assert.ok(!(props.required ?? []).includes('environmentProblem'), `${name}: the field is optional`);
    assert.equal(v(base), true, `${name}: valid without a report`);
    for (const kind of ENVIRONMENT_PROBLEM_KINDS) assert.equal(v({ ...(base as object), environmentProblem: { kind, detail: 'the file the task names is not in the packet' } }), true, `${name}: ${kind}`);
    assert.equal(v({ ...(base as object), environmentProblem: { kind: 'sad', detail: 'x' } }), false, `${name}: a kind outside the set`);
    assert.equal(v({ ...(base as object), environmentProblem: { kind: 'environment', detail: '' } }), false, `${name}: an empty detail`);
    assert.equal(v({ ...(base as object), environmentProblem: { kind: 'environment', detail: 'x', extra: 1 } }), false, `${name}: no extra property`);
    assert.equal(v({ ...(base as object), environmentProblem: [{ kind: 'environment', detail: 'x' }] }), false, `${name}: one report, not a list`);
  }
  assert.deepEqual([...ENVIRONMENT_PROBLEM_KINDS], ['environment', 'missing-input', 'tool-failure', 'contract-ambiguous']);
});

test('problemOf reads a valid report off a result and nothing else; the acknowledgment is one fixed text', () => {
  assert.deepEqual(problemOf({ environmentProblem: { kind: 'tool-failure', detail: 'grep returns nothing for a name that is in the file' } }), { kind: 'tool-failure', detail: 'grep returns nothing for a name that is in the file' });
  for (const v of [null, undefined, 'x', {}, { environmentProblem: null }, { environmentProblem: 'x' }, { environmentProblem: { kind: 'sad', detail: 'x' } }, { environmentProblem: { kind: 'environment', detail: '' } }, { environmentProblem: { kind: 'environment' } }]) assert.equal(problemOf(v), undefined);
  assert.equal(typeof ENVIRONMENT_PROBLEM_ACK, 'string'); assert.ok(ENVIRONMENT_PROBLEM_ACK.length > 0);
});

test('reports are recorded in the instance, with a detail that holds a secret withheld (the writer\'s own secret test); the tally groups by kind and identical detail', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'warden-envprob-')); t.after(() => rmSync(home, { recursive: true, force: true })); const st = InstanceStorage.open(home, 'acme/widgets', { create: true });
  assert.deepEqual(readProblems(st), [], 'no file yet: no reports');
  recordProblem(st, { task: 'triage', item: 4, kind: 'missing-input', detail: 'the packet names a repo file that is not there' }, '2026-12-09T10:00:00.000Z');
  recordProblem(st, { task: 'review', item: 9, kind: 'missing-input', detail: 'the packet names a repo file that is not there' }, '2026-12-09T10:05:00.000Z');
  recordProblem(st, { task: 'implement', item: 2, kind: 'tool-failure', detail: 'edit says ok and the file is unchanged' }, '2026-12-09T10:06:00.000Z');
  const secret = recordProblem(st, { task: 'implement', item: 2, kind: 'environment', detail: 'the token is ghp_' + 'a'.repeat(30) }, '2026-12-09T10:07:00.000Z');
  assert.equal(secret.detail, null); assert.match(secret.withheld!, /secret or credential-like/); assert.doesNotMatch(readFileSync(st.path('environment-problems.jsonl'), 'utf8'), /ghp_/, 'the secret is not stored');
  const all = readProblems(st); assert.equal(all.length, 4); assert.deepEqual(all[0], { at: '2026-12-09T10:00:00.000Z', task: 'triage', item: 4, kind: 'missing-input', detail: 'the packet names a repo file that is not there' });
  const tally = tallyProblems(all); assert.equal(tally.total, 4); assert.deepEqual(tally.byKind, { environment: 1, 'missing-input': 2, 'tool-failure': 1, 'contract-ambiguous': 0 });
  assert.deepEqual(tally.groups.find((g) => g.kind === 'missing-input'), { kind: 'missing-input', detail: 'the packet names a repo file that is not there', count: 2 });
  const lines = problemLines(tally).join('\n'); assert.match(lines, /4 environment problem report/); assert.match(lines, /missing-input 2/); assert.match(lines, /2x missing-input: the packet names a repo file/); assert.match(lines, /detail withheld/); assert.doesNotMatch(lines, /contract-ambiguous/, 'a kind with no report is not listed in the text');
  assert.deepEqual(problemLines(tallyProblems([])), [], 'no report: no line');
});

test('a run result gains the report counts only when a report was made, and keeps its own code and text', () => {
  const r = { code: 0, data: { task: 'triage', outcome: 'accepted' }, text: 'task triage #4: ACCEPTED: x' };
  assert.deepEqual(withProblemReport(r, []), r, 'no report: the result is untouched');
  const seen = [{ at: 'a', task: 'triage', item: 4, kind: 'environment' as const, detail: 'the model server answered 503 twice' }];
  const w = withProblemReport(r, seen); assert.equal(w.code, 0, 'a report never changes the exit code'); const tally = (w.data as Record<string, unknown>).environmentProblems as { total: number; byKind: Record<string, number> }; assert.equal(tally.total, 1); assert.equal(tally.byKind.environment, 1);
  assert.match(w.text, /^task triage #4: ACCEPTED: x\n1 environment problem report/);
});

// ADR 0036 d4: "A `tool-failure` or `environment` report on a run where the endpoint also failed is counted with the outage (PRD section 9 [R]), not as a separate problem."
test('on a run where the endpoint also failed, tool-failure and environment reports are counted with the outage and the other kinds stay their own count', () => {
  const seen = [{ kind: 'tool-failure' as const, detail: 'read returns nothing' }, { kind: 'environment' as const, detail: 'the model server answered 503' }, { kind: 'missing-input' as const, detail: 'the log the issue names is not in the packet' }, { kind: 'contract-ambiguous' as const, detail: 'two rules contradict' }];
  assert.deepEqual([...OUTAGE_KINDS], ['environment', 'tool-failure']);
  assert.deepEqual(splitByOutage(seen, false), { own: seen, withOutage: [] }, 'no outage: every report is the run\'s own');
  const { own, withOutage } = splitByOutage(seen, true); assert.deepEqual(own.map((p) => p.kind), ['missing-input', 'contract-ambiguous']); assert.deepEqual(withOutage.map((p) => p.kind), ['tool-failure', 'environment']);
  const failed = { stats: () => ({ requests: 5, failures: 2, lastFailure: 'connect ECONNREFUSED' }) } as unknown as Forwarder; const clean = { stats: () => ({ requests: 5, failures: 0 }) } as unknown as Forwarder;
  const base = { code: 0, data: { task: 'triage' } as Record<string, unknown>, text: 'task triage #4: ACCEPTED: x' };
  const r = withOutageReport(withProblemReport(base, own), [failed], withOutage); assert.equal(r.code, 0);
  assert.deepEqual((r.data.environmentProblems as { total: number; byKind: Record<string, number> }).byKind, { environment: 0, 'missing-input': 1, 'tool-failure': 0, 'contract-ambiguous': 1 }, 'the run\'s own count leaves out the two counted with the outage');
  assert.deepEqual(r.data.endpointOutage, { failures: 2, requests: 5, reason: 'connect ECONNREFUSED', environmentReports: { total: 2, byKind: { environment: 1, 'missing-input': 0, 'tool-failure': 1, 'contract-ambiguous': 0 } } });
  assert.match(r.text, /2 environment problem report\(s\): missing-input 1, contract-ambiguous 1/); assert.match(r.text, /endpoint outage: 2 of 5 request/); assert.match(r.text, /2 environment report\(s\) from this run's sessions counted with the outage, not as a separate problem: environment 1, tool-failure 1/);
  const none = withOutageReport(base, [failed]); assert.deepEqual(none.data.endpointOutage, { failures: 2, requests: 5, reason: 'connect ECONNREFUSED' }, 'an outage with no such report keeps its record as it was');
  assert.equal(withOutageReport(base, [clean], withOutage), base, 'no outage: nothing is added, whatever is passed');
});

// PRD section 11 [U] metrics line: "counts `environmentProblem` reports per kind and per configuration, with how many the maintainer judged real".
test('stored reports are counted per kind and per configuration with the maintainer\'s judgments; a report marked with an outage is counted there only; the latest judgment stands', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'warden-envprob-')); t.after(() => rmSync(home, { recursive: true, force: true })); const st = InstanceStorage.open(home, 'acme/widgets', { create: true });
  const profile = { reasoning: { effort: 'high' as const, sentVia: 'reasoning_effort' as const, perTask: { triage: 'low' as const } } };
  const high = problemConfiguration({ model: 'm1', harnessName: 'opencode', harnessVersion: '2.4.1', profile, task: 'review' }); const low = problemConfiguration({ model: 'm1', harnessName: 'opencode', harnessVersion: '2.4.1', profile, task: 'triage' });
  assert.deepEqual({ model: high.model, effort: high.effort, structuredOutput: high.structuredOutput }, { model: 'm1', effort: 'high', structuredOutput: 'prompt-only' }); assert.equal(low.effort, 'low', 'the effort word is the one the task was sent'); assert.notEqual(high.key, low.key);
  assert.equal(high.key, configurationKey({ model: 'm1', harnessName: 'opencode', harnessVersion: '2.4.1', profile: { reasoning: { effort: 'high', sentVia: 'reasoning_effort' } } }).digest, 'the key is the one configurationKey function\'s digest');
  assert.equal(problemConfiguration({ model: 'm2', task: 'triage' }).effort, null, 'no profile: the effort is unset, not guessed');
  const a = recordProblem(st, { task: 'review', item: 9, kind: 'missing-input', detail: 'd1' }, '2026-12-10T10:00:00.000Z', high); const b = recordProblem(st, { task: 'review', item: 9, kind: 'tool-failure', detail: 'd2' }, '2026-12-10T10:01:00.000Z', high);
  const c = recordProblem(st, { task: 'triage', item: 4, kind: 'missing-input', detail: 'd3' }, '2026-12-10T10:02:00.000Z', low); const d = recordProblem(st, { task: 'triage', item: 5, kind: 'environment', detail: 'd4' }, '2026-12-10T10:03:00.000Z'); const e = recordProblem(st, { task: 'triage', item: 6, kind: 'tool-failure', detail: 'd5' }, '2026-12-10T10:04:00.000Z', low);
  assert.deepEqual(a.configuration, high); assert.equal('configuration' in d, false, 'no configuration given: none is stored'); assert.deepEqual(readProblems(st)[0].configuration, high);
  assert.match(problemId(a), /^[0-9a-f]{12}$/); assert.equal(new Set([a, b, c, d, e].map(problemId)).size, 5); assert.equal(problemId({ ...a }), problemId(a), 'the id comes from the record');
  assert.deepEqual(readMarks(st), [], 'no file yet: no marks');
  const none = problemMetrics(readProblems(st), []); assert.equal(none.total, 5); assert.equal(none.notJudged, 5); assert.equal(none.countedWithOutage, 0); assert.equal(none.byConfiguration.length, 3);
  recordMark(st, { at: 't1', id: problemId(a), real: true }); recordMark(st, { at: 't2', id: problemId(c), real: true }); recordMark(st, { at: 't3', id: problemId(c), real: false }); recordMark(st, { at: 't4', id: problemId(e), outage: 'connect ECONNREFUSED' });
  assert.match(readFileSync(st.path(MARKS_FILE), 'utf8'), /"outage":"connect ECONNREFUSED"/); assert.deepEqual(marksById(readMarks(st)).get(problemId(c)), { real: false }, 'the latest judgment stands');
  const m = problemMetrics(readProblems(st), readMarks(st));
  assert.deepEqual({ total: m.total, byKind: m.byKind, judgedReal: m.judgedReal, judgedNotReal: m.judgedNotReal, notJudged: m.notJudged, countedWithOutage: m.countedWithOutage }, { total: 4, byKind: { environment: 1, 'missing-input': 2, 'tool-failure': 1, 'contract-ambiguous': 0 }, judgedReal: 1, judgedNotReal: 1, notJudged: 2, countedWithOutage: 1 });
  assert.deepEqual(m.byConfiguration.map((g) => [g.configuration?.key ?? null, g.total, g.judgedReal, g.judgedNotReal, g.notJudged]), [[high.key, 2, 1, 0, 1], [low.key, 1, 0, 1, 0], [null, 1, 0, 0, 1]]);
  const lines = problemMetricLines(m).join('\n'); assert.match(lines, /environment problem reports: 4 \(environment 1, missing-input 2, tool-failure 1\); judged real 1, judged not real 1, not judged 2; 1 more counted with an endpoint outage, not as a separate problem/);
  assert.match(lines, /m1, effort high, structured output prompt-only \(configuration [0-9a-f]{12}\): 2 \(missing-input 1, tool-failure 1\); judged real 1, judged not real 0, not judged 1/); assert.match(lines, /configuration not recorded: 1 \(environment 1\)/);
  assert.deepEqual(problemMetricLines(problemMetrics([], [])), ['environment problem reports: none recorded']);
});

test('warden problems lists the stored reports and records a judgment; status leaves out a report counted with an outage; metrics shows the counts', async () => {
  const e = await cliEnv(); const st = InstanceStorage.open(e.home, 'acme/widgets', { create: false });
  assert.match((await e.run('problems', 'list')).out, /no environment problem report recorded/); assert.equal((await e.run('problems')).code, 2); assert.match((await e.run('metrics')).out, /environment problem reports: none recorded/);
  const conf = problemConfiguration({ model: 'm1', harnessName: 'opencode', harnessVersion: '2.4.1', task: 'triage' });
  const a = recordProblem(st, { task: 'triage', item: 3, kind: 'missing-input', detail: 'the issue names a log that is not in the packet' }, '2026-12-10T09:00:00.000Z', conf); const b = recordProblem(st, { task: 'review', item: 8, kind: 'tool-failure', detail: 'grep returns nothing for a name in the diff' }, '2026-12-10T09:20:00.000Z', conf);
  recordMark(st, { at: '2026-12-10T09:21:00.000Z', id: problemId(b), outage: 'connect ECONNREFUSED' });
  const list = await e.json('problems', 'list'); assert.equal(list.code, 0, list.out); assert.deepEqual(list.data.reports.map((r: { id: string; judged: string | null; countedWithOutage?: string }) => [r.id, r.judged, r.countedWithOutage ?? null]), [[problemId(a), null, null], [problemId(b), null, 'connect ECONNREFUSED']]);
  const text = (await e.run('problems', 'list')).out; assert.match(text, new RegExp(`${problemId(a)} 2026-12-10T09:00:00.000Z triage #3 missing-input \\[m1, effort unset\\]: the issue names a log that is not in the packet; not judged`)); assert.match(text, /counted with an endpoint outage/);
  assert.equal((await e.run('problems', 'judge', '--id', problemId(a))).code, 2, 'a verdict is required'); assert.equal((await e.run('problems', 'judge', '--id', problemId(a), '--verdict', 'maybe')).code, 2); assert.equal((await e.run('problems', 'judge', '--id', 'ffffffffffff', '--verdict', 'real')).code, 1, 'an id no report has is refused');
  assert.deepEqual(readMarks(st).length, 1, 'a refused judgment records nothing');
  const j = await e.run('problems', 'judge', '--id', problemId(a), '--verdict', 'real'); assert.equal(j.code, 0, j.out + j.err); assert.match(j.out, /judged real/);
  assert.equal((await e.json('problems', 'list')).data.reports[0].judged, 'real');
  const s = await e.json('status'); assert.equal(s.data.environmentProblems.total, 1); assert.equal(s.data.environmentProblems.countedWithOutage, 1); assert.equal(s.data.environmentProblems.byKind['tool-failure'], 0);
  assert.match((await e.run('status')).out, /1 environment problem report\(s\): missing-input 1/); assert.match((await e.run('status')).out, /1 environment report\(s\) counted with an endpoint outage, not as a separate problem/);
  const m = await e.json('metrics'); assert.equal(m.code, 0, m.out); assert.equal(m.data.environmentProblems.total, 1); assert.equal(m.data.environmentProblems.judgedReal, 1); assert.equal(m.data.environmentProblems.countedWithOutage, 1); assert.equal(m.data.environmentProblems.byConfiguration[0].configuration.key, conf.key);
  assert.match((await e.run('metrics')).out, /environment problem reports: 1 \(missing-input 1\); judged real 1, judged not real 0, not judged 0; 1 more counted with an endpoint outage/);
});

test('a run whose endpoint failed marks its tool-failure and environment reports in the stored record, so status and metrics count them with the outage; a mark that cannot be written does not fail the run', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'warden-envprob-')); t.after(() => rmSync(home, { recursive: true, force: true })); const st = InstanceStorage.open(home, 'acme/widgets', { create: true });
  const seen = [recordProblem(st, { task: 'triage', item: 4, kind: 'tool-failure', detail: 'read returns nothing' }, '2026-12-10T11:00:00.000Z'), recordProblem(st, { task: 'triage', item: 4, kind: 'missing-input', detail: 'the log is not in the packet' }, '2026-12-10T11:01:00.000Z')];
  const failed = { stats: () => ({ requests: 3, failures: 1, lastFailure: 'socket hang up' }) } as unknown as Forwarder; const base = { code: 0, data: { task: 'triage' }, text: 'task triage #4: ACCEPTED: x' };
  const mark = (p: (typeof seen)[number], reason: string) => recordMark(st, { at: '2026-12-10T11:02:00.000Z', id: problemId(p), outage: reason });
  const clean = reportRun(base, seen, [], [], [], mark); assert.equal((clean.data.environmentProblems as { total: number }).total, 2); assert.equal('endpointOutage' in clean.data, false); assert.deepEqual(readMarks(st), [], 'no outage: nothing is marked');
  const r = reportRun(base, seen, [], [failed], [], mark); assert.equal(r.code, 0);
  assert.equal((r.data.environmentProblems as { total: number }).total, 1); assert.equal((r.data.endpointOutage as { environmentReports: { total: number } }).environmentReports.total, 1);
  assert.deepEqual(readMarks(st), [{ at: '2026-12-10T11:02:00.000Z', id: problemId(seen[0]), outage: 'socket hang up' }]);
  const m = problemMetrics(readProblems(st), readMarks(st)); assert.equal(m.total, 1); assert.equal(m.countedWithOutage, 1); assert.equal(m.byKind['tool-failure'], 0);
  const thrown = reportRun(base, seen, [], [failed], [], () => { throw new Error('disk full'); }); assert.equal(thrown.code, 0); assert.equal((thrown.data.endpointOutage as { environmentReports: { total: number } }).environmentReports.total, 1);
});

test('a replay report whose endpoint failed counts tool-failure and environment reports in its outage record and keeps the rest in its metrics', () => {
  const reports = [{ kind: 'tool-failure' as const, detail: 'a' }, { kind: 'missing-input' as const, detail: 'b' }]; const outage = { failures: 1, requests: 9, reason: 'socket hang up' };
  assert.deepEqual(countedWithOutage(reports, undefined), { own: { total: 2, byKind: { environment: 0, 'missing-input': 1, 'tool-failure': 1, 'contract-ambiguous': 0 } } }, 'no outage: every report stays in the metrics');
  assert.deepEqual(countedWithOutage(reports, outage), { own: { total: 1, byKind: { environment: 0, 'missing-input': 1, 'tool-failure': 0, 'contract-ambiguous': 0 } }, outage: { ...outage, environmentReports: { total: 1, byKind: { environment: 0, 'missing-input': 0, 'tool-failure': 1, 'contract-ambiguous': 0 } } } });
  assert.deepEqual(countedWithOutage([reports[0]], outage), { outage: { ...outage, environmentReports: { total: 1, byKind: { environment: 0, 'missing-input': 0, 'tool-failure': 1, 'contract-ambiguous': 0 } } } }, 'nothing stays: the metrics carry no count');
  assert.deepEqual(countedWithOutage([reports[1]], outage), { own: { total: 1, byKind: { environment: 0, 'missing-input': 1, 'tool-failure': 0, 'contract-ambiguous': 0 } }, outage }, 'no such report: the outage record is as it was');
  assert.deepEqual(countedWithOutage([], undefined), {});
});
