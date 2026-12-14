import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig, REPO, WRITER } from './helpers.ts';
import type { Rig } from './helpers.ts';
import { newLedger } from '../src/state/model.ts';
import type { Ledger } from '../src/state/model.ts';
import { encodeLedger, parseLedger, LEDGER_MARK } from '../src/writer/protocol.ts';
import { renderPrBody, validatePrBody } from '../src/factory/pr-body.ts';
import type { PrBody } from '../src/factory/pr-body.ts';
import { assertFactoryBranch, creditTrailers, hasSignOff, isExecutionSurface, uncredited } from '../src/factory/takeover.ts';

const seedPr = async (r: Rig, patch: Partial<Ledger> = {}) => { const n = r.world.addIssue({ isPr: true, title: 'factory pr', author: 'warden-factory' }); await r.world.view(WRITER).createComment(n, encodeLedger({ ...newLedger(REPO, n, 'pr'), state: 'needs-rework', ...patch })); return n; };
const ledgerOf = async (r: Rig, n: number) => parseLedger((await r.world.view('x').listComments(n)).filter((c) => c.body.startsWith(LEDGER_MARK))[0].body)!;
const attempt = (r: Rig, n: number, payload: Record<string, unknown>, id: string) => r.send({ kind: 'rework-attempt', item: n, itemKind: 'pr', origin: 'deterministic', actor: 'warden-runner', payload, source: { kind: 'run', id, observedAt: new Date(r.world.now()).toISOString() } });
const w = (r: Rig) => r.writer({ assignable: () => true });

test('with no clocks configured, the third unresolved rework cycle escalates and the second does not (owner ruling 2026-12-09; PRD §11 evidence item 15)', async () => {
  const two = rig(); const a = await seedPr(two, { attempts: { launchRetries: 0, reworkCycles: 1, contributorFixRounds: 0, review: 0 } });
  await attempt(two, a, { outcome: 'completed', openFindings: 2 }, 'c2'); await w(two).drain();
  assert.equal((await ledgerOf(two, a)).state, 'needs-review', 'cycle two of three goes back to Review');
  const three = rig(); const b = await seedPr(three, { attempts: { launchRetries: 0, reworkCycles: 2, contributorFixRounds: 0, review: 0 } });
  await attempt(three, b, { outcome: 'completed', openFindings: 2 }, 'c3'); await w(three).drain();
  const l = await ledgerOf(three, b); assert.equal(l.attempts.reworkCycles, 3); assert.equal(l.state, 'needs-decision', 'the default is three cycles, not unlimited');
});

test('rework accounting: three completed cycles (progress or not) are persisted; success returns to Review; unresolved after the last cycle escalates', async () => {
  const CAP3 = { clocks: { reworkCycles: 3 } }; const r = rig(CAP3); const n = await seedPr(r);
  await attempt(r, n, { outcome: 'completed', openFindings: 2 }, 'a1'); await w(r).drain();
  let l = await ledgerOf(r, n); assert.equal(l.state, 'needs-review'); assert.equal(l.attempts.reworkCycles, 1);
  for (const k of [2, 3]) { l.state = 'needs-rework'; r.world.issues.get(n); await r.world.view(WRITER).updateComment((await r.world.view('x').listComments(n)).find((c) => c.body.startsWith(LEDGER_MARK))!.id, encodeLedger(l)); await attempt(r, n, { outcome: 'completed', openFindings: 2 }, 'a' + k); r.world.clock = (r.world.clock ?? Date.now()) + 1000; await w(r).drain(); l = await ledgerOf(r, n); }
  assert.equal(l.attempts.reworkCycles, 3); assert.equal(l.state, 'needs-decision', 'unresolved after cycle three escalates, never retried automatically');
  const ok = rig(CAP3); const m = await seedPr(ok, { attempts: { launchRetries: 0, reworkCycles: 2, contributorFixRounds: 0, review: 0 } });
  await attempt(ok, m, { outcome: 'completed', openFindings: 0 }, 'z'); await w(ok).drain();
  const s = await ledgerOf(ok, m); assert.equal(s.state, 'needs-review', 'success on cycle three may proceed (Review then gates the merge)'); assert.equal(s.attempts.reworkCycles, 3);
});

test('launch failures use a separate persistent budget, never consume rework cycles, and exhaustion blocks for a maintainer', async () => {
  const r = rig({ runtime: { budgets: { maxOperationRetries: 5 } } }); const n = await seedPr(r);
  const max = r.policy.maxAttempts;
  for (let k = 0; k < max; k++) { await attempt(r, n, { outcome: 'launch-failed' }, 'f' + k); await w(r).drain(); }
  const l = await ledgerOf(r, n); assert.equal(l.attempts.launchRetries, max); assert.equal(l.attempts.reworkCycles, 0); assert.equal(l.state, 'blocked'); assert.equal(l.blocker?.resumeTo, 'needs-rework');
});

test('a replacement PR inherits the replaced PR accounting (read by the writer, not trusted from the intent); a fresh PR never resets cycles', async () => {
  const r = rig(); const old = await seedPr(r, { attempts: { launchRetries: 2, reworkCycles: 2, contributorFixRounds: 0, review: 0 } });
  const fresh = await seedPr(r, { state: 'needs-review' });
  await r.send({ kind: 'carry-accounting', item: fresh, itemKind: 'pr', origin: 'deterministic', actor: 'warden-runner', payload: { replaces: old, reworkCycles: 0 }, source: { kind: 'run', id: 'c1', observedAt: new Date(r.world.now()).toISOString() } });
  await w(r).drain(); const l = await ledgerOf(r, fresh); assert.deepEqual([l.attempts.reworkCycles, l.attempts.launchRetries], [2, 2]); assert.ok(l.linked.includes(old));
});

test('critical escape pauses the item, preserves evidence, alerts maintainers; only notes and a verified maintainer resume are accepted while paused', async () => {
  const r = rig(); const n = await seedPr(r, { state: 'needs-review' });
  await r.send({ kind: 'critical-escape', item: n, itemKind: 'pr', origin: 'deterministic', actor: 'warden-detector', payload: { summary: 'merged a head that was never reviewed', evidence: ['merge op op_x at head h1', 'review marker head h0'] } });
  await w(r).drain(); let l = await ledgerOf(r, n); assert.equal(l.paused?.evidence.length, 2);
  assert.ok((await r.world.view('x').listComments(n)).some((c) => c.body.includes('CRITICAL') && c.body.includes('@maint1')));
  await r.send({ kind: 'claim', item: n, itemKind: 'pr', actor: 'contrib1', payload: { claimant: { kind: 'contributor', id: 'contrib1' } } });
  const rep = await w(r).drain(); assert.ok(rep.processed.some((p) => p.reason === 'scope-paused'));
  const cid = await r.comment('maint1', n, '/warden resume-scope reviewed the evidence and the remediation');
  await r.send({ kind: 'resume-scope', item: n, itemKind: 'pr', origin: 'maintainer', actor: 'maint1', payload: { reason: 'reviewed the evidence and the remediation' }, source: { kind: 'gh-comment', id: String(cid), observedAt: new Date(r.world.now()).toISOString() } });
  await w(r).drain(); l = await ledgerOf(r, n); assert.equal(l.paused, undefined);
  const forged = await seedPr(r, { paused: { reason: 'x', at: 'now', evidence: ['e'] } });
  await r.send({ kind: 'resume-scope', item: forged, itemKind: 'pr', origin: 'maintainer', actor: 'maint1', payload: { reason: 'forged source' }, source: { kind: 'gh-comment', id: '424242', observedAt: new Date(r.world.now()).toISOString() } });
  await w(r).drain(); assert.ok((await ledgerOf(r, forged)).paused, 'a forged source cannot resume a paused scope');
});

test('PR body: scope, approach, evidence, attribution and Merge Danger are mandatory; it claims no review or merge; takeover credits ported work and writes only to factory branches', () => {
  const body: PrBody = { scope: 'Fix token refresh race', approach: 'Serialize refresh per token', evidence: ['failing test now passes: test/refresh.test.ts'], attribution: { aiAssisted: true, model: 'local-default', harness: 'opencode 2.2.7', credited: ['contrib1'] }, danger: { door: 'two-way', blastRadius: 'auth refresh path only', why: 'No data or interface change; revertable.' }, closes: [12] };
  const text = renderPrBody(body); assert.match(text, /Merge Danger:\*\* two-way door/); assert.match(text, /Builds on work by @contrib1/); assert.match(text, /nothing here claims a review or a merge/); assert.match(text, /resolved only after the merged scope is confirmed/);
  for (const bad of [{ ...body, scope: ' ' }, { ...body, evidence: [] }, { ...body, attribution: { ...body.attribution, model: '' } }, { ...body, danger: { ...body.danger, why: '' } }]) assert.ok(validatePrBody(bad as PrBody));
  assert.throws(() => renderPrBody({ ...body, evidence: [] }), /evidence is required/);
  assert.throws(() => assertFactoryBranch('feature/contrib', 'feature/contrib'), /warden\/\*/); assert.throws(() => assertFactoryBranch('warden/x', 'warden/x'), /never writes to the contributor branch/); assert.doesNotThrow(() => assertFactoryBranch('warden/fix-12', 'feature/contrib'));
  const commits = [{ sha: '1', authorLogin: 'contrib1', authorId: 101, authorName: 'Contrib One', authorEmail: 'c1@x.io', subject: 'a', ported: true }, { sha: '2', authorLogin: 'contrib1', authorId: 101, authorName: 'Contrib One', authorEmail: 'C1@x.io', subject: 'b', ported: true }, { sha: '3', authorLogin: 'dependabot[bot]', authorId: 9, authorName: 'bot', authorEmail: 'b@x.io', subject: 'c', ported: true }, { sha: '4', authorLogin: 'contrib2', authorId: 102, authorName: 'Two', authorEmail: 'c2@x.io', subject: 'd', ported: false }];
  assert.deepEqual(creditTrailers(commits), ['Co-authored-by: contrib1 <101+contrib1@users.noreply.github.com>'], 'W-18: the trailer holds the login and the GitHub noreply address, never the name or email written in the commit');
  // W-18: a commit GitHub linked to no account gets no trailer (its name and email are the author's own text), and is reported; a login that is not a GitHub login is refused; the factory itself is not credited.
  const loose = [{ sha: 'aaa', authorLogin: 'Private Person', authorName: 'Private Person\nCo-authored-by: Mallory <m@evil.example>', authorEmail: 'private@home.example', subject: 'x', ported: true }, { sha: 'bbb', authorLogin: 'bad login>', authorId: 5, authorName: 'n', authorEmail: 'e@x.io', subject: 'y', ported: true }, { sha: 'ccc', authorLogin: 'warden-factory', authorId: 7, authorName: 'f', authorEmail: 'f@x.io', subject: 'z', ported: true }, { sha: 'ddd', authorLogin: 'contrib3', authorId: 103, authorName: 'Three', authorEmail: 'three@home.example', subject: 'w', ported: true }];
  assert.deepEqual(creditTrailers(loose, ['warden-factory']), ['Co-authored-by: contrib3 <103+contrib3@users.noreply.github.com>']); assert.deepEqual(uncredited(loose, ['warden-factory']), ['aaa', 'bbb']);
  assert.ok(hasSignOff('Fix x\n\nSigned-off-by: A Person <a@x.io>\n') && hasSignOff('s\n\nsigned-off-by: a <b>')); assert.ok(!hasSignOff('Fix x\n\nI will add Signed-off-by: later') && !hasSignOff('Signed-off-by: nobody'));
  assert.ok(isExecutionSurface('.husky/pre-commit') && isExecutionSurface('package.json') && isExecutionSurface('scripts/x.sh') && !isExecutionSurface('src/a.ts'));
});

// WP-8: ADR 0015 amendment (proposed 2026-12-04) / PRD [F]: a model-written blast radius is that session's claim; Warden's derived boundary reach is shown beside it; missing derivation is 'unavailable', never 'none'.
const claimBody = (reach?: PrBody['danger']['reach']): PrBody => ({ scope: 's', approach: 'a', evidence: ['e'], attribution: { aiAssisted: true, model: 'm', harness: 'h' }, danger: { door: 'two-way', blastRadius: 'auth refresh path only', why: 'revertable', ...(reach ? { reach } : {}) } });

test('PR body labels the model-written blast radius as a claim and shows the derived boundary reach separately', () => {
  const text = renderPrBody(claimBody({ classes: ['database-schema'], hits: [{ class: 'database-schema', path: 'migrations/001.sql', why: 'touches database-schema' }] }));
  assert.match(text, /Blast radius \(the model session's claim, not checked by Warden\):\*\* auth refresh path only/);
  assert.doesNotMatch(text, /(^|\n)[^\n]*Blast radius: auth refresh/, 'the unlabelled form is gone');
  assert.match(text, /Derived boundary reach \(computed by Warden from the changed paths\):\*\*\n- database-schema: `migrations\/001\.sql`/);
  assert.ok(text.indexOf('Blast radius (the model') < text.indexOf('Derived boundary reach'), 'claim and derived reach are separate lines');
});

test('PR body with no derived reach says unavailable, never none; a derivation that found nothing says what it found', () => {
  const none = renderPrBody(claimBody());
  assert.match(none, /Derived boundary reach \(computed by Warden from the changed paths\):\*\* unavailable/);
  assert.doesNotMatch(none.split('Derived boundary reach')[1].split('\n')[0], /\bnone\b/i);
  const empty = renderPrBody(claimBody({ classes: [], hits: [] }));
  assert.match(empty, /Derived boundary reach[^\n]*:\*\* no changed path falls in a configured boundary class/);
  assert.doesNotMatch(empty, /Derived boundary reach[^\n]*:\*\* unavailable/);
});

test('neither the claim nor the derived reach is a gate: validation ignores reach and the door line is unchanged', () => {
  assert.equal(validatePrBody(claimBody()), null); assert.equal(validatePrBody(claimBody({ classes: ['x'], hits: [] })), null);
  for (const r of [undefined, { classes: ['database-schema'], hits: [] }] as Array<PrBody['danger']['reach']>) assert.match(renderPrBody(claimBody(r)), /Merge Danger:\*\* two-way door\. /);
});

test('doorFor output carries the boundary hits (path, class, why) and the door is unchanged by adding them', async () => {
  const { doorFor } = await import('../src/implement/slice.ts');
  const d = doorFor([{ path: 'migrations/001.sql', status: 'added' } as never, { path: 'src/a.ts', status: 'modified' } as never], 'two-way');
  assert.equal(d.door, 'one-way'); assert.equal(d.floor, true); assert.deepEqual(d.classes, ['database-schema']);
  assert.deepEqual(d.hits.map((h) => [h.class, h.path]), [['database-schema', 'migrations/001.sql']]);
  const e = doorFor([{ path: 'src/a.ts', status: 'modified' } as never], 'one-way'); assert.equal(e.door, 'two-way'); assert.deepEqual(e.hits, []);
});
