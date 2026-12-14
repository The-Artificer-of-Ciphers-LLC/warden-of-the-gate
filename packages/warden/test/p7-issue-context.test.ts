import assert from 'node:assert/strict';
import { test } from 'node:test';
import { issueTimeContext } from '../../../proof/p7/context.ts';

// Events and comments in the shape of the GitHub REST API (issue events, issue comments). The rule is in docs/research/QWEN4-TRIAGE-CONTEXT-112-2026-12-07.md section 1.
const ev = (created_at: string, event: 'labeled' | 'unlabeled', actor: string, label: string) => ({ created_at, event, actor: { login: actor }, label: { name: label } });
const cm = (created_at: string, login: string, body: string, type = 'User') => ({ created_at, body, user: { login, type } });
const decision = { label: 'confirmed-bug', by: 'maint', on: '2026-09-21' };

test('labels are those standing just before the decision, without the predicted label or any label the decision run set', () => {
  const events = [ev('2026-09-19T05:00:00Z', 'labeled', 'github-actions[bot]', 'needs-triage'), ev('2026-09-20T01:00:00Z', 'labeled', 'maint', 'type: chore'), ev('2026-09-20T01:00:07Z', 'labeled', 'github-actions[bot]', 'possible-duplicate'),
    ev('2026-09-21T00:20:05Z', 'labeled', 'maint', 'bug'), ev('2026-09-21T00:20:06Z', 'unlabeled', 'maint', 'needs-triage'), ev('2026-09-21T00:20:06Z', 'labeled', 'maint', 'confirmed-bug'),
    ev('2026-09-21T00:20:07Z', 'labeled', 'github-actions[bot]', 'later')];
  const r = issueTimeContext(events, [], decision);
  assert.ok(r.ok); assert.equal(r.at, '2026-09-21T00:20:06Z');
  assert.deepEqual(r.labels, ['needs-triage', 'possible-duplicate', 'type: chore']);   // 'bug' was set in the decision run one second earlier; needs-triage still stood strictly before the decision instant
});

test('a run of the labeller\'s changes ends at another actor\'s event, so an earlier maintainer label stays visible', () => {
  const events = [ev('2026-09-20T01:00:00Z', 'labeled', 'maint', 'area: x'), ev('2026-09-20T02:00:00Z', 'labeled', 'github-actions[bot]', 'needs-triage'), ev('2026-09-21T00:20:06Z', 'labeled', 'maint', 'confirmed-bug')];
  const r = issueTimeContext(events, [], decision); assert.ok(r.ok); assert.deepEqual(r.labels, ['area: x', 'needs-triage']);
});

test('comments are those created strictly before the decision, by humans, not machinery', () => {
  const events = [ev('2026-09-21T00:20:06Z', 'labeled', 'maint', 'confirmed-bug')];
  const comments = [cm('2026-09-20T10:00:00Z', 'reporter', 'steps'), cm('2026-09-20T11:00:00Z', 'github-actions[bot]', 'welcome', 'Bot'), cm('2026-09-20T11:30:00Z', 'someone', 'x', 'Bot'),
    cm('2026-09-20T12:00:00Z', 'warden', '<!-- warden-receipt:v1 -->\nx'), cm('2026-09-20T12:30:00Z', 'maint', 'body <!-- warden-effect {} -->'),
    cm('2026-09-21T00:20:06Z', 'maint', 'at the instant'), cm('2026-09-21T01:00:00Z', 'reporter', 'after')];
  const r = issueTimeContext(events, comments, decision); assert.ok(r.ok);
  assert.deepEqual(r.comments, [{ author: 'reporter', body: 'steps', createdAt: '2026-09-20T10:00:00Z' }]);
});

test('comments come back in time order whatever order the API listed them in', () => {
  const events = [ev('2026-09-21T00:20:06Z', 'labeled', 'maint', 'confirmed-bug')];
  const r = issueTimeContext(events, [cm('2026-09-20T12:00:00Z', 'b', '2'), cm('2026-09-20T10:00:00Z', 'a', '1')], decision); assert.ok(r.ok); assert.deepEqual(r.comments.map((c) => c.body), ['1', '2']);
});

test('with several labelings of the predicted label by the labeller on the named day, the earliest is the decision', () => {
  const events = [ev('2026-09-21T01:00:00Z', 'labeled', 'maint', 'confirmed-bug'), ev('2026-09-21T09:00:00Z', 'unlabeled', 'maint', 'confirmed-bug'), ev('2026-09-21T10:00:00Z', 'labeled', 'maint', 'confirmed-bug'), ev('2026-09-22T10:00:00Z', 'labeled', 'maint', 'confirmed-bug')];
  const r = issueTimeContext(events, [], decision); assert.ok(r.ok); assert.equal(r.at, '2026-09-21T01:00:00Z');
});

test('no matching event: the expectation date cannot be established, and no context is returned', () => {
  assert.deepEqual(issueTimeContext([ev('2026-09-21T00:20:06Z', 'labeled', 'other', 'confirmed-bug')], [], decision), { ok: false, reason: 'no labeled event for confirmed-bug by maint on 2026-09-21' });
  assert.deepEqual(issueTimeContext([ev('2026-09-22T00:20:06Z', 'labeled', 'maint', 'confirmed-bug')], [], decision), { ok: false, reason: 'no labeled event for confirmed-bug by maint on 2026-09-21' });
  assert.equal(issueTimeContext('not events' as never, [], decision).ok, false);
});

// W-53 (issue 113): "Every label is marked agent-decided, and each label the owner changes on a spot-check is recorded with the change." The decided set also carries each kept case's tier (ADR 0018 model scorecard).
test('the decided set is marked agent-decided on every label, records each owner change against a case it holds, and gives every kept case a tier', async () => {
  const { readFileSync } = await import('node:fs'); const { CASE_TIERS } = await import('../src/replay/replay.ts');
  const d = JSON.parse(readFileSync(new URL('../../../proof/p7/decisions.proposed.json', import.meta.url), 'utf8')) as { status: string; curatedBy: string; drop: string[]; ownerChanges: Array<{ id: string; on: string; change: string; before: string; after: string }>; holdout: { clean: boolean }; cases: Array<{ id: string; proposal: string; labelledBy: string; ownerReviewed: boolean; tier?: string }> };
  assert.match(d.status, /^AGENT-DECIDED/); assert.equal(d.curatedBy, 'agent-decided'); assert.ok(d.cases.every((c) => c.labelledBy === 'agent-decided' && c.ownerReviewed === false));
  const ids = new Set(d.cases.map((c) => c.id)); assert.ok(d.ownerChanges.length > 0 && d.ownerChanges.every((o) => ids.has(o.id) && o.change && o.before && o.after && !Number.isNaN(Date.parse(o.on))));
  const kept = d.cases.filter((c) => c.proposal === 'keep'); assert.ok(kept.every((c) => (CASE_TIERS as readonly string[]).includes(c.tier ?? '')), 'every kept case has a tier'); assert.ok(d.cases.filter((c) => c.proposal === 'drop').every((c) => c.tier === undefined && d.drop.includes(c.id)));
  assert.equal(d.holdout.clean, false, 'every kept case has been run: the file must not claim a clean holdout');
});

// W-53: the MVP plan (2026-12-09) asks for "a clean holdout". Clean means no model has been given the case, so the holdout may share no case with the main set or with any stored result.
test('the holdout shares no case with the main set or any stored result, is marked agent-decided with a decision for each case, and claims to be clean only while it records no run', async () => {
  const { readFileSync, readdirSync } = await import('node:fs'); const p7 = (f: string) => new URL(`../../../proof/p7/${f}`, import.meta.url);
  const h = JSON.parse(readFileSync(p7('holdout/decisions.json'), 'utf8')) as { curatedBy: string; clean: boolean; runs: unknown[]; withoutCommentsBy: string[]; cases: Array<{ id: string; labelledBy: string; ownerReviewed: boolean; tier?: string; provenance: { number: number; expectationLabelledBy: { label: string; by: string; on: string } } }> };
  const cand = JSON.parse(readFileSync(p7('holdout/issues.json'), 'utf8')) as { cases: Array<{ number: number }> }; const main = JSON.parse(readFileSync(p7('candidates/issues.json'), 'utf8')) as { cases: Array<{ number: number }> };
  assert.equal(h.curatedBy, 'agent-decided'); assert.ok(h.cases.length >= 20); assert.deepEqual(h.cases.map((c) => c.provenance.number).sort(), cand.cases.map((c) => c.number).sort());
  assert.ok(h.cases.every((c) => c.labelledBy === 'agent-decided' && c.ownerReviewed === false && c.tier === undefined && c.provenance.expectationLabelledBy.label && !Number.isNaN(Date.parse(c.provenance.expectationLabelledBy.on))));
  const seen = new Set(main.cases.map((c) => `issue-${c.number}`)); const stored = [readFileSync(p7('decisions.proposed.json'), 'utf8'), ...readdirSync(p7('results')).map((f) => readFileSync(p7(`results/${f}`), 'utf8'))].join('\n');
  for (const c of h.cases) { assert.ok(!seen.has(c.id), `${c.id} is in the main set`); assert.ok(!new RegExp(`"${c.id}"`).test(stored), `${c.id} appears in a stored result`); }
  assert.equal(h.clean, h.runs.length === 0, 'clean exactly while no run is recorded'); assert.ok(h.cases.every((c) => h.withoutCommentsBy.includes(c.provenance.expectationLabelledBy.by)), "the labelling account's comments are left out of the context");
});
