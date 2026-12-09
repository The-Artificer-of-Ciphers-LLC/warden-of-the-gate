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
