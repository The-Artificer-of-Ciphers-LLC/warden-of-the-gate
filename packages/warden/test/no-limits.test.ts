import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_WARDEN, SESSION_ATTEMPTS } from '../src/config/defaults.ts';
import { select } from '../src/scan/select.ts';
import type { Candidate } from '../src/scan/select.ts';
import { vetChanges } from '../src/factory/vet.ts';
import { buildPolicy } from '../src/config/snapshot.ts';
import { gatherRetro } from '../src/retro/gather.ts';
import { FakeWorld } from '../src/github/fake.ts';
import { InstanceStorage } from '../src/storage/instance.ts';
import { renderApprovalCard, DISCORD_EMBED } from '../src/discord/cards.ts';
import { CredentialController } from '../src/credentials/controller.ts';
import { ScriptedIssuer } from '../src/credentials/fake-issuer.ts';
import type { AuthorityCeiling, CredentialRequest } from '../src/credentials/types.ts';
import { encodeIntent, makeIntent, DEFAULT_MAX_INTENT_BYTES } from '../src/writer/protocol.ts';
import { wardenCfg, ORDERS } from './helpers.ts';

const REQ: CredentialRequest = { operation: 'write', repository: 'acme/widgets', permissions: { issues: 'write' } };
const CEIL: AuthorityCeiling = { repositories: ['acme/widgets'], maxPermissions: { issues: 'write' }, automation: 'enabled' };

// Owner ruling 2026-12-05: no limit exists unless the model defines it (window or output limit from the profile or a flag),
// or an external system imposes it. These tests pin the defaults to "none" and show that a configured value still applies.

test('no default cap on items, retries, PRs, closures, loop turns, retention, replay window, expiry or findings; the two ruled escalations default to three', () => {
  const d = DEFAULT_WARDEN;
  for (const v of [d.sweep.maxClosuresPerRun, d.sweep.maxClosuresPerDay, d.runtime.budgets.maxItems, d.runtime.budgets.maxOperationRetries, d.runtime.budgets.maxFactoryImplementationPrs,
    d.verification.loopTurns, d.retention.transcriptDays, d.retention.securityAuditDays, d.inbox.dedupeHorizon, d.inbox.maxIntentAgeHours,
    d.approvals.actionExpiryHours, d.review.maxPostedFindings, d.verification.holdouts.timeoutMs, d.verification.mutation.timeoutMs]) assert.equal(v, undefined);
  assert.equal(SESSION_ATTEMPTS, Infinity);
  const p = buildPolicy(wardenCfg(), ORDERS);
  assert.equal(p.maxAttempts, Infinity); assert.equal(p.dedupeHorizon, Infinity); assert.equal(p.maxIntentAgeMs, Infinity);
  // Owner ruling 2026-12-09, "Keep them at three": a limit a rule requires stays (PRD §5 Claim and Rework). A configured value still wins.
  assert.equal(d.clocks.contributorFixRounds, 3); assert.equal(d.clocks.reworkCycles, 3); assert.equal(p.sweep!.contributorFixRounds, 3); assert.equal(p.sweep!.reworkCycles, 3);
  const five = buildPolicy(wardenCfg({ clocks: { contributorFixRounds: 5, reworkCycles: 2 } }), ORDERS); assert.equal(five.sweep!.contributorFixRounds, 5); assert.equal(five.sweep!.reworkCycles, 2);
  const q = buildPolicy(wardenCfg({ runtime: { budgets: { maxOperationRetries: 4 } }, inbox: { dedupeHorizon: 20, maxIntentAgeHours: 2 } }), ORDERS);
  assert.equal(q.maxAttempts, 4); assert.equal(q.dedupeHorizon, 20); assert.equal(q.maxIntentAgeMs, 2 * 3600_000);
});

test('scan selection: with no caps every eligible item runs; configured caps still defer the excess', () => {
  const cands: Candidate[] = Array.from({ length: 60 }, (_, i) => ({ item: i + 1, kind: 'issue', ageHours: i, factoryImplementation: true }));
  const open = select(cands, { maxItems: Infinity, starveAfterHours: Infinity, maxFactoryImplementationPrs: Infinity, openFactoryImplementationPrs: 0 });
  assert.equal(open.run.length, 60); assert.equal(open.deferred.length, 0);
  const capped = select(cands, { maxItems: 5, starveAfterHours: Infinity, maxFactoryImplementationPrs: 2, openFactoryImplementationPrs: 0 });
  assert.equal(capped.run.length, 2); assert.equal(capped.deferred.length, 58);
});

test('vetting: no default file-count or patch-size refusal; a configured one still refuses', () => {
  const policy = buildPolicy(wardenCfg(), ORDERS);
  const changes = Array.from({ length: 300 }, (_, i) => ({ path: `src/f${i}.ts`, status: 'A', patch: '+x\n'.repeat(5000) })) as never;
  assert.equal(vetChanges({ changes, policy, task: 'implement', kind: 'bug' }).ok, true);
  const r = vetChanges({ changes, policy, task: 'implement', kind: 'bug', maxFiles: 40 }); assert.equal(r.ok, false); assert.equal((r as { reason: string }).reason, 'diff-too-large');
});

test('retro reads the whole history unless a lookback is asked for', async (t) => {
  const NOW = Date.parse('2026-11-18T12:00:00Z');
  const home = mkdtempSync(join(tmpdir(), 'warden-nolimit-')); t.after(() => rmSync(home, { recursive: true, force: true }));
  const st = InstanceStorage.open(home, 'acme/widgets', { create: true }); const w = new FakeWorld(); w.clock = NOW;
  writeFileSync(st.decisionsPath, [{ approvalId: 'a1', item: 5, decision: 'approved', action: 'merge', by: 'm', at: '2025-01-01T00:00:00Z' }, { approvalId: 'a2', item: 6, decision: 'approved', action: 'merge', by: 'm', at: '2026-11-10T00:00:00Z' }].map((x) => JSON.stringify(x)).join('\n') + '\n');
  const all = await gatherRetro(st, w.view('operator'), { now: NOW }); assert.equal(all.decisions.length, 2); assert.equal(all.window.from, null); assert.equal(all.window.days, null);
  const recent = await gatherRetro(st, w.view('operator'), { now: NOW, windowDays: 30 }); assert.equal(recent.decisions.length, 1);
});

test('Discord cards keep only Discord\'s own embed limits', () => {
  const a = { id: 'apr_1', type: 'x'.repeat(5000), action: 'a'.repeat(5000), bindingDigest: 'd', status: 'pending', requestedBy: 'm', requestedAt: 't' } as never;
  const c = renderApprovalCard(a, { repo: 'a/b', item: 1, itemUrl: 'u', now: 0 });
  assert.equal(c.title.length, DISCORD_EMBED.title); assert.equal(c.fields[0].value.length, DISCORD_EMBED.fieldValue);
  const short = renderApprovalCard({ ...(a as object), action: 'merge-it-now-with-a-long-action-name-over-sixty-characters-for-sure-yes', type: 't' } as never, { repo: 'a/b', item: 1, itemUrl: 'u', now: 0 });
  assert.match(short.title, /merge-it-now-with-a-long-action-name-over-sixty-characters-for-sure-yes/, 'the earlier 60-character trim is gone');
});

test('an intent may be as large as GitHub allows a comment, and no larger', () => {
  assert.equal(DEFAULT_MAX_INTENT_BYTES, 65_536);
  const mk = (n: number) => makeIntent({ v: 1, kind: 'note', repo: 'a/b', item: 1, itemKind: 'issue', origin: 'deterministic', source: { kind: 'x', id: 'y', observedAt: 't' }, actor: 'a', payload: { text: 'x'.repeat(n) } } as never);
  assert.ok(encodeIntent(mk(60_000)).length > 60_000);
  assert.throws(() => encodeIntent(mk(70_000)), /exceeds 65536 bytes/);
});

test('credential backoff has no default ceiling and no consecutive-failure suspension', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'warden-backoff-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const clock = { now: 1_000_000 };
  const issuer = new ScriptedIssuer(Array.from({ length: 40 }, () => ({ fail: 'unavailable' as const })), () => clock.now);
  const c = new CredentialController({ issuer, ceiling: CEIL, stateDir: dir, now: () => clock.now });
  let last = 0;
  for (let k = 0; k < 20; k++) {
    await c.token(REQ).catch(() => undefined);
    const st = JSON.parse(readFileSync(join(dir, 'credentials-state.json'), 'utf8'))['write@acme/widgets'] as { nextAttemptAt: number; state: string };
    assert.equal(st.state, 'backoff'); assert.ok(st.nextAttemptAt > last); last = st.nextAttemptAt; clock.now = st.nextAttemptAt + 1;
  }
  assert.ok(last - 1_000_000 > 24 * 3600_000, 'the delay kept doubling past any former ceiling');
});
