import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ajv } from '../src/config/schemas.ts';
import { ENVIRONMENT_PROBLEM_ACK, ENVIRONMENT_PROBLEM_KINDS, environmentProblemSchema, problemLines, problemOf, readProblems, recordProblem, tallyProblems, withProblemReport } from '../src/runner/environment-problem.ts';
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
  ['implement test session', implTestSchema, { summary: 's' }], ['implement fix session', implFixSchema, { summary: 's' }], ['investigation', investigationSchema, { summary: 's', hypotheses: [], probes: [] }],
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
