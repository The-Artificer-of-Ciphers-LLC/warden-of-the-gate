import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditTable, stated } from '../src/rules/table.ts';
import type { Rule } from '../src/rules/table.ts';
import { TRIAGE_RULES } from '../src/triage/rules.ts';
import { REVIEW_RULES, citedPath, reviewChecks, reviewDrops } from '../src/review/rules.ts';
import { triageResultSchema, incomplete } from '../src/triage/schema.ts';
import type { TriageOutput } from '../src/triage/schema.ts';
import { reviewResultSchema } from '../src/review/schema.ts';
import type { Finding } from '../src/review/schema.ts';
import { buildTriagePrompt } from '../src/triage/slice.ts';
import { buildReviewPrompt } from '../src/review/prompt.ts';
import { capFindings } from '../src/review/findings.ts';
import type { IssueState, PullInfo } from '../src/github/store.ts';

const issue = { number: 7, title: 't', author: 'a', labels: [], body: 'b', state: 'open', isPr: false } as unknown as IssueState;
const pull = { number: 3, title: 't', author: 'a', base: 'b', head: 'h', ci: 'passing', state: 'open', files: [{ path: 'a.ts', status: 'modified', patch: '@@ -1 +1 @@\n+x' }] } as unknown as PullInfo;
const f = (id: string, path = 'a.ts'): Finding => ({ id, severity: 'minor', path, line: 1, rationale: 'r', correction: 'c' });
// Owner ruling 2026-11-29 ("i want every limit removed that isn't measured"): no prompt states a count or a length, and no schema caps one.
const statedLimits = (prompt: string) => [...prompt.matchAll(/(\d+)(?:-\d+)? (?:characters|findings|questions|evidence items|sentences)/g)].map((m) => m[0]);
const capKeys = (v: unknown, at = ''): string[] => v && typeof v === 'object' ? Object.entries(v as Record<string, unknown>).flatMap(([k, x]) => ['maxItems', 'maxLength'].includes(k) ? [`${at}.${k}`] : capKeys(x, `${at}.${k}`)) : [];

test('every rule in both tables has a check, the schema, or the judgment mark, and the tables are well formed', (t) => {
  assert.deepEqual(auditTable(TRIAGE_RULES), []); assert.deepEqual(auditTable(REVIEW_RULES), []);
  // The reviewer of a table change reads this list: these rules rest on the model's judgment and nothing checks them.
  for (const [name, rs] of [['triage', TRIAGE_RULES], ['review', REVIEW_RULES]] as const) t.diagnostic(`${name} judgment rules: ${rs.filter((r) => r.check === 'judgment').map((r) => r.id).join(', ')}`);
});

test('the audit names a rule with no check, a target above its hard limit, a duplicate id, a limit text without a limit', () => {
  const bad: Rule[] = [
    { id: 'a', text: 'x', check: undefined as never }, { id: 'b', text: 'x', hard: 5, target: 9, check: 'schema' }, { id: 'b', text: 'x', check: 'judgment' },
    { id: 'c', text: (n) => `at most ${n}`, check: 'judgment' }, { id: 'd', text: 'x', check: 'schema' },
  ];
  const got = auditTable(bad).join('\n');
  for (const re of [/a: no check/, /b: target 9 is above hard 5/, /duplicate id b/, /c: text states a limit but the rule has none/, /d: marked schema but has no hard limit/]) assert.match(got, re);
});

test('no count or length cap in either result schema, and no default posted-findings cap', () => {
  assert.deepEqual(capKeys(triageResultSchema), []); assert.deepEqual(capKeys(reviewResultSchema), []);
  const many = Array.from({ length: 400 }, (_, i) => ({ id: `f${i}`, severity: 'minor', path: 'a.ts', line: 1, rationale: 'r', correction: 'c' })) as any;
  assert.deepEqual(capFindings(many).omitted, 0); assert.equal(capFindings(many).shown.length, 400);
});

test('#184 part 3(a): with no repository snapshot the triage prompt does not offer a citation, and differs from the snapshot prompt in those two phrases only', () => {
  const withSnap = buildTriagePrompt(issue, [], { snapshot: true }); const without = buildTriagePrompt(issue, [], { snapshot: false });
  assert.match(withSnap, /code you can cite/); assert.match(withSnap, /source citations/); assert.equal(buildTriagePrompt(issue, []), withSnap, 'the default is the snapshot prompt, unchanged');
  assert.doesNotMatch(without, /cite|citation/i);
  assert.equal(without, withSnap.replace(', or code you can cite', '').replace('reporter claims, source citations and observations', 'reporter claims and observations'));
  assert.match(without, /Give at least one evidence item \(what the reporter observed\), plus severity and risk/);
});

test('the triage prompt states every rule of its table and no limit', () => {
  const prompt = buildTriagePrompt(issue, []);
  for (const r of TRIAGE_RULES) assert.ok(prompt.includes(stated(r)), `prompt lacks rule ${r.id}`);
  assert.deepEqual(statedLimits(prompt), []); assert.doesNotMatch(prompt, /be brief|at most/i);
});

test('the triage prompt asks for details on a bare failure report rather than treating it as not actionable', () => {
  const prompt = buildTriagePrompt({ ...issue, body: 'It does not work.' }, []);
  const noAction = prompt.slice(prompt.indexOf('1. "not-actionable"'), prompt.indexOf('2. "needs-info"'));
  const needsInfo = prompt.slice(prompt.indexOf('2. "needs-info"'), prompt.indexOf('3. "likely-bug"'));
  assert.doesNotMatch(noAction, /bare "it does not work"/);
  assert.match(needsInfo, /bare report such as "it does not work" needs information/);
  assert.match(needsInfo, /Ask precise, answerable questions/);
});

test('the review prompt states every rule of its table and no limit', () => {
  const prompt = buildReviewPrompt(pull, 'full', null, []);
  for (const r of REVIEW_RULES) if (r.text !== null) assert.ok(prompt.includes(stated(r)), `prompt lacks rule ${r.id}`);
  assert.deepEqual(statedLimits(prompt), []); assert.doesNotMatch(prompt, /at most|thrown away/i);
});

test('the triage completeness rules reject what incomplete() always rejected, with the same reasons', () => {
  const base: TriageOutput = { kind: 'bug', outcome: 'likely-bug', summary: 's' };
  assert.equal(incomplete(base), 'a likely bug needs at least one piece of evidence');
  assert.equal(incomplete({ ...base, evidence: [{ kind: 'observation', detail: 'd' }] }), 'a likely bug needs severity and risk, assessed separately');
  assert.equal(incomplete({ ...base, kind: 'question' }), 'outcome likely-bug requires kind bug');
  assert.equal(incomplete({ kind: 'other', outcome: 'needs-info', summary: 's' }), 'needs-info requires at least one precise question');
  assert.equal(incomplete({ kind: 'other', outcome: 'escalate', summary: 's' }), 'escalate requires a reason');
  assert.equal(incomplete({ kind: 'other', outcome: 'not-actionable', summary: 's' }), null);
  assert.equal(incomplete({ kind: 'other', outcome: 'feature-proposal', summary: 's' }), 'a feature proposal requires kind feature or enhancement');
});

test('the review checks reject whole, with the reason codes the record and the replay already use; a finding on a file the reviewer was not shown is dropped alone', () => {
  const ctx = { inScope: new Set(['a.ts']), known: (p: string) => p === 'lib/caller.ts', prior: [] as Finding[] };
  assert.equal(reviewChecks({ verdict: 'changes needed', findings: [f('x')] }, ctx), null);
  assert.equal(reviewChecks({ verdict: 'changes needed', findings: [f('x', 'z.ts')] }, ctx), null, 'a file outside the pull request no longer rejects the whole review');
  for (const bad of ['../etc/passwd', '/etc/passwd', 'a/../../b.ts']) assert.match(reviewChecks({ verdict: 'changes needed', findings: [f('x', bad)] }, ctx)?.reason ?? '', /^unsafe-path:/);
  const d = reviewDrops({ verdict: 'changes needed', findings: [f('x'), f('y', 'lib/caller.ts'), f('z', 'nope.ts')] }, ctx);
  assert.deepEqual(d.kept.map((x) => x.id), ['x', 'y']); assert.deepEqual(d.dropped.map((x) => x.id), ['z']); assert.match(d.dropped[0].why, /nope\.ts/);
  assert.equal(citedPath('./repo/lib/caller.ts', ctx), 'lib/caller.ts'); assert.equal(citedPath('repo/a.ts', ctx), 'a.ts'); assert.equal(citedPath('repo/x.ts', ctx), 'repo/x.ts');
  assert.equal(reviewChecks({ verdict: 'no findings', findings: [f('x')] }, ctx)?.reason, 'verdict-inconsistent');
  assert.equal(reviewChecks({ verdict: 'changes needed', findings: [] }, ctx)?.reason, 'verdict-inconsistent');
  assert.equal(reviewChecks({ verdict: 'changes needed', findings: [f('x'), f('x')] }, ctx)?.reason, 'duplicate-ids');
  const delta = { ...ctx, prior: [f('old')] };
  assert.equal(reviewChecks({ verdict: 'changes needed', findings: [f('x')] }, delta)?.reason, 'revalidation-incomplete');
  assert.equal(reviewChecks({ verdict: 'changes needed', findings: [f('x')], revalidated: [{ id: 'old', status: 'open' }] }, delta), null);
});

test('W-38: the review prompt asks the model about special-casing too; the rule is judgment (a branch is general or special by what it means), and the deterministic check beside it is a scan finding', () => {
  const rule = REVIEW_RULES.find((r) => r.id === 'special-casing')!; assert.ok(rule); assert.equal(rule.check, 'judgment');
  const prompt = buildReviewPrompt(pull, 'full', null, []); assert.ok(prompt.includes(stated(rule)));
  assert.match(stated(rule), /literal identifier, property name, file name or test input/); assert.match(stated(rule), /even when every test passes/);
});
