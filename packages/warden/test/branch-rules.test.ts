import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { branchRulesFromProtection, branchRulesFromRulesets, readBranchRules, evaluateMerge, linkedIssueResolution, bindingFor } from '../src/merge/gates.ts';
import type { BranchRules, MergeInput } from '../src/merge/gates.ts';
import { newLedger } from '../src/state/model.ts';
import { buildPolicy } from '../src/config/snapshot.ts';
import { wardenCfg, ORDERS, REPO } from './helpers.ts';
import type { PullInfo } from '../src/github/store.ts';

// W-47 (#107). The input is the `rules` array GitHub returns for a branch (GET /repos/{r}/rules/branches/{branch}) or the `rules` of a ruleset file.
const RULESET = JSON.parse(readFileSync(new URL('../../../.github/rulesets/main-protection.json', import.meta.url), 'utf8')) as { rules: unknown[] };
const CHECKS = ['Linux (Node 26)', 'Linux (Node 26.0.0)', 'macOS 27 (full test suite, Seatbelt)', 'Markdown links (local files)', 'Workflow audit (zizmor)', 'Analyze (javascript-typescript)'];
const who = { approvals: [] as Array<{ login: string }>, appLogin: 'warden-app[bot]', factoryLogins: ['warden-factory'] };
const pr = (count: number, extra: Record<string, unknown> = {}) => ({ type: 'pull_request', parameters: { required_approving_review_count: count, require_code_owner_review: false, require_last_push_approval: false, required_review_thread_resolution: false, ...extra } });

test('the repository ruleset yields its six required checks, the strict policy and zero approvals; nothing is unverifiable', () => {
  const r = branchRulesFromRulesets(RULESET.rules, who);
  assert.deepEqual([...r.requiredChecks!].sort(), [...CHECKS].sort()); assert.equal(r.strictUpToDate, true); assert.equal(r.requiredApprovals, 0); assert.deepEqual(r.unverifiable, []);
  assert.equal(r.appLogin, 'warden-app[bot]'); assert.deepEqual(r.factoryLogins, ['warden-factory']);
});
test('several rules take the strictest reading: the highest approval count, the union of checks, strict if any rule is strict', () => {
  const r = branchRulesFromRulesets([pr(1), pr(2), { type: 'required_status_checks', parameters: { strict_required_status_checks_policy: false, required_status_checks: [{ context: 'a' }] } }, { type: 'required_status_checks', parameters: { strict_required_status_checks_policy: true, required_status_checks: [{ context: 'b' }, { context: 'a' }] } }, { type: 'deletion' }], who);
  assert.equal(r.requiredApprovals, 2); assert.deepEqual([...r.requiredChecks!].sort(), ['a', 'b']); assert.equal(r.strictUpToDate, true);
});
test('a requirement Warden cannot observe is listed, never dropped; malformed input throws rather than reading as "no rules"', () => {
  const r = branchRulesFromRulesets([pr(0, { require_code_owner_review: true, require_last_push_approval: true, required_review_thread_resolution: true })], who);
  assert.deepEqual([...r.unverifiable!].sort(), ['code owner review', 'last-push approval', 'review thread resolution']);
  for (const bad of [null, {}, 'x', [null], [{ type: 'pull_request' }], [{ type: 'required_status_checks', parameters: { required_status_checks: 'a' } }]]) assert.throws(() => branchRulesFromRulesets(bad, who), /branch rules/i);
});

const cfg = wardenCfg(); const policy = buildPolicy(cfg, ORDERS); const NOW = Date.parse('2026-11-18T12:00:00Z');
const pull = (o: Partial<PullInfo> = {}): PullInfo => ({ merged: false, approvals: [], number: 7, head: 'headaaaa0000', base: 'basebbbb0000', title: 't', author: 'contrib1', draft: false, state: 'open', ci: 'passing', files: [{ path: 'docs/guide.md', status: 'modified' }], ...o });
const allPass = CHECKS.map((name) => ({ name, state: 'passing' as const }));
function input(rules: BranchRules, o: Partial<MergeInput> = {}): MergeInput {
  const l = newLedger(REPO, 7, 'pr'); l.state = 'merge-ready'; l.facets.risk = 'low'; l.facets.workKind = 'documentation'; const p = pull();
  return { ledger: l, pull: p, review: { head: p.head, severities: [], policyDigest: policy.digest }, gates: { blocker: true, major: true, minor: true, nit: true }, policy, rules, automationLogins: [], hold: false, stopped: false, now: NOW, policyDigest: policy.digest, checks: allPass, behindBase: false, ...o };
}
const rules = () => branchRulesFromRulesets(RULESET.rules, who);

test('with every required check passing and the branch current, the PR is eligible', () => { assert.equal(evaluateMerge(input(rules())).action, 'merge'); });
test('a required check with no result, a failing one or a pending one never reads as eligible, and the reason names the check', () => {
  const missing = evaluateMerge(input(rules(), { checks: allPass.slice(1) })); assert.equal(missing.action, 'wait'); assert.match((missing as { reasons: string[] }).reasons.join(), /Linux \(Node 26\)/);
  for (const state of ['failing', 'pending'] as const) { const v = evaluateMerge(input(rules(), { checks: allPass.map((c, i) => (i === 3 ? { ...c, state } : c)) })); assert.equal(v.action, 'wait'); assert.match((v as { reasons: string[] }).reasons.join(), /Markdown links/); }
});
test('required checks that were not observed at all wait; an aggregate ci of "passing" does not stand in for named checks', () => {
  const v = evaluateMerge(input(rules(), { checks: undefined })); assert.equal(v.action, 'wait'); assert.match((v as { reasons: string[] }).reasons.join(), /not observed/);
});
test('the strict policy: a branch behind its base, or one whose position is unknown, waits', () => {
  for (const behindBase of [true, undefined]) { const v = evaluateMerge(input(rules(), { behindBase })); assert.equal(v.action, 'wait'); assert.match((v as { reasons: string[] }).reasons.join(), /up to date/); }
  assert.equal(evaluateMerge(input({ ...rules(), strictUpToDate: false }, { behindBase: undefined })).action, 'merge');
});
test('a required review Warden cannot check (code owner, last push, thread resolution) escalates instead of reading as eligible', () => {
  const v = evaluateMerge(input(branchRulesFromRulesets([pr(0, { require_code_owner_review: true })], who))); assert.equal(v.action, 'escalate'); assert.match((v as { reasons: string[] }).reasons.join(), /code owner review/);
});
test('the approvals the ruleset asks for are enforced from independent humans', () => {
  const r = branchRulesFromRulesets([pr(1)], { ...who, approvals: [{ login: 'warden-factory' }] }); assert.equal(evaluateMerge(input(r, { checks: undefined })).action, 'escalate');
  assert.equal(evaluateMerge(input({ ...r, approvals: [{ login: 'maint1' }] }, { checks: undefined })).action, 'merge');
});
test('rules without introspection fields behave exactly as before (existing callers keep working)', () => {
  assert.equal(evaluateMerge(input({ requiredApprovals: 0, approvals: [] }, { checks: undefined, behindBase: undefined })).action, 'merge');
});

test('a linked issue is resolved only after the merge is confirmed at the head the merge was bound to; a partly merged change leaves it open', () => {
  const i = input(rules()); const v = evaluateMerge(i); assert.equal(v.action, 'merge'); const b = bindingFor(i, v as Extract<typeof v, { action: 'merge' }>);
  const ok = linkedIssueResolution([3, 4], { merged: true, head: b.expectedHead }, b); assert.deepEqual(ok.resolve, [3, 4]); assert.deepEqual(ok.keepOpen, []);
  const notMerged = linkedIssueResolution([3], { merged: false, head: b.expectedHead }, b); assert.deepEqual(notMerged.resolve, []); assert.equal(notMerged.keepOpen[0].issue, 3); assert.match(notMerged.keepOpen[0].reason, /not merged/);
  const moved = linkedIssueResolution([3], { merged: true, head: 'otherhead000' }, b); assert.deepEqual(moved.resolve, []); assert.match(moved.keepOpen[0].reason, /head/);
});

// #107: classic branch protection (GET /repos/{r}/branches/{branch}/protection). Shape from the GitHub REST docs.
test('classic protection yields its checks (contexts and checks[]), strict policy, approval count and unobservable requirements', () => {
  const r = branchRulesFromProtection({ url: 'u', required_status_checks: { strict: true, contexts: ['a'], checks: [{ context: 'a', app_id: null }, { context: 'b', app_id: 5 }] }, required_pull_request_reviews: { required_approving_review_count: 2, require_code_owner_reviews: true, require_last_push_approval: true, dismiss_stale_reviews: false }, required_conversation_resolution: { enabled: true }, enforce_admins: { enabled: true } }, who);
  assert.deepEqual([...r.requiredChecks!].sort(), ['a', 'b']); assert.equal(r.strictUpToDate, true); assert.equal(r.requiredApprovals, 2); assert.deepEqual([...r.unverifiable!].sort(), ['code owner review', 'last-push approval', 'review thread resolution']);
});
test('classic protection that sets nothing Warden models, or null (404 not protected), requires nothing; malformed input throws', () => {
  for (const p of [{}, null]) { const r = branchRulesFromProtection(p, who); assert.deepEqual(r.requiredChecks, []); assert.equal(r.requiredApprovals, 0); assert.equal(r.strictUpToDate, false); }
  for (const p of ['x', [], { required_status_checks: { contexts: 'a' } }, { required_status_checks: { checks: [{}] } }, { required_pull_request_reviews: {} }]) assert.throws(() => branchRulesFromProtection(p, who), /branch rules/i);
});
test('readBranchRules: classic-only, ruleset-only and both; an error on either side throws; neither observed is undefined', () => {
  const classic = { protection: { required_status_checks: { strict: true, contexts: ['c'] }, required_pull_request_reviews: { required_approving_review_count: 1 } } };
  const ruleset = { rules: [pr(0, { require_code_owner_review: true }), { type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'r' }] } }] };
  const c = readBranchRules({ branchRules: { rules: [] }, branchProtection: classic }, who)!; assert.deepEqual(c.requiredChecks, ['c']); assert.equal(c.requiredApprovals, 1); assert.equal(c.strictUpToDate, true);
  const r = readBranchRules({ branchRules: ruleset, branchProtection: { protection: null } }, who)!; assert.deepEqual(r.requiredChecks, ['r']); assert.equal(r.strictUpToDate, false); assert.deepEqual(r.unverifiable, ['code owner review']);
  const b = readBranchRules({ branchRules: ruleset, branchProtection: classic }, who)!; assert.deepEqual([...b.requiredChecks!].sort(), ['c', 'r']); assert.equal(b.requiredApprovals, 1); assert.equal(b.strictUpToDate, true); assert.deepEqual(b.unverifiable, ['code owner review']);
  assert.throws(() => readBranchRules({ branchRules: ruleset, branchProtection: { error: 'boom' } }, who), /boom/);
  assert.throws(() => readBranchRules({ branchProtection: { error: 'boom' } }, who), /boom/);
  assert.equal(readBranchRules({}, who), undefined);
});

// #107: GitHub always returns required_approving_review_count in a review requirement (live: 1 on a classic-protected sandbox branch, 2 on a sandbox ruleset). A review object without a usable count is not a response Warden understands, so the decision is to fail closed: it throws, and the merge is rejected as unreadable. It never reads as zero approvals.
test('#107: a review requirement with no usable approval count is unreadable (fail closed), in classic protection and in a ruleset', () => {
  const who = { approvals: [] };
  for (const reviews of [{}, { required_approving_review_count: null }, { required_approving_review_count: '1' }, { required_approving_review_count: -1 }, { required_approving_review_count: 1.5 }, { require_code_owner_reviews: false }]) {
    assert.throws(() => branchRulesFromProtection({ required_pull_request_reviews: reviews }, who), /no review count \(GitHub always returns one\)/, JSON.stringify(reviews));
    assert.throws(() => branchRulesFromRulesets([{ type: 'pull_request', parameters: reviews }], who), /no review count \(GitHub always returns one\)/, JSON.stringify(reviews));
  }
  assert.throws(() => branchRulesFromRulesets([{ type: 'pull_request' }], who), /no review count/);
  assert.equal(branchRulesFromProtection({ required_pull_request_reviews: { required_approving_review_count: 0 } }, who).requiredApprovals, 0);
  assert.equal(branchRulesFromProtection({ required_pull_request_reviews: null }, who).requiredApprovals, 0, 'no review requirement at all (the object itself is null) is no approval requirement');
});

test('#107: a PR is partly merged, and its issue stays open, while another pull request linked to that issue is still open', () => {
  const pull = { merged: true, head: 'a'.repeat(40) }; const b = { expectedHead: 'a'.repeat(40) };
  const r = linkedIssueResolution([5, 6], pull, b, new Map([[5, [9]]]));
  assert.deepEqual(r.resolve, [6]); assert.equal(r.keepOpen.length, 1); assert.equal(r.keepOpen[0].issue, 5); assert.match(r.keepOpen[0].reason, /partly merged.*#9.*still open/);
  assert.deepEqual(linkedIssueResolution([5], pull, b, new Map()).resolve, [5]);
  assert.deepEqual(linkedIssueResolution([5], { merged: false, head: pull.head }, b, new Map()).resolve, []);
});
