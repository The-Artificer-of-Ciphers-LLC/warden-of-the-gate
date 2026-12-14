import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pinLedgerAuthors, splitLookalikes } from '../src/github/ledger-trust.ts';
import type { Lookalike } from '../src/github/ledger-trust.ts';
import { fakeUserId } from '../src/github/fake.ts';
import { Writer } from '../src/writer/writer.ts';
import { encodeLedger, encodeReceipt, LEDGER_MARK, parseLedger, parseReceipt } from '../src/writer/protocol.ts';
import { newLedger } from '../src/state/model.ts';
import { SUBMIT_LOGIN, WRITER_LOGIN } from '../src/commands/common.ts';
import { InstanceStorage } from '../src/storage/instance.ts';
import { rig, WRITER } from './helpers.ts';
import { cliEnv } from './cli-env.ts';

// W-13 (issue 74). PRD section 4 [R]: "Trust a ledger comment only when its author is the configured App's numeric ID; a look-alike comment from anyone else is ignored and reported."
const forged = (n: number, state = 'done') => encodeLedger({ ...newLedger('acme/widgets', n, 'issue'), state: state as never, seq: 99 });

test('a ledger or receipt comment by any other numeric id is left out and reported once; everything else passes through', async () => {
  const r = rig(); const n = r.world.addIssue({ title: 'a bug', author: 'reporter1' });
  const fake = await r.comment('warden-wr1ter', n, forged(n)); const chat = await r.comment('reporter1', n, 'plain talk'); const real = await r.comment(WRITER, n, encodeLedger(newLedger('acme/widgets', n, 'issue')));
  const fakeReceipt = await r.comment('reporter1', n, encodeReceipt({ intentCommentId: 1, opid: 'op_x', item: n, result: 'applied', epoch: 1, seq: 1, by: 'x' }));
  const seen: Lookalike[] = []; const store = pinLedgerAuthors(r.world.view('reader'), [r.world.userId(WRITER)], (l) => seen.push(l));
  assert.deepEqual((await store.listComments(n)).map((c) => c.id), [chat, real]); await store.listComments(n);
  assert.deepEqual(seen, [{ issue: n, commentId: fake, mark: 'ledger', author: 'warden-wr1ter', authorId: fakeUserId('warden-wr1ter') }, { issue: n, commentId: fakeReceipt, mark: 'receipt', author: 'reporter1', authorId: fakeUserId('reporter1') }], 'each look-alike reported once, with who wrote it');
  assert.equal(store.actor(), 'reader'); assert.equal((await store.getIssue(n)).title, 'a bug'); const made = await store.createComment(n, 'x'); assert.equal(made.author, 'reader');
  assert.equal((await r.world.view('reader').listComments(n)).length, 5, 'the underlying store is unchanged');
});

test('trust goes by the numeric id, not the login: the same login under another id is a look-alike, and so is a comment with no id', () => {
  const body = forged(7); const c = (o: object) => ({ id: 1, body, author: 'warden-app[bot]', createdAt: 't', updatedAt: 't', ...o });
  assert.equal(splitLookalikes(7, [c({ authorId: 500 })], new Set([500])).lookalikes.length, 0);
  assert.deepEqual(splitLookalikes(7, [c({ authorId: 501 })], new Set([500])).lookalikes.map((l) => [l.author, l.authorId]), [['warden-app[bot]', 501]]);
  assert.equal(splitLookalikes(7, [c({})], new Set([500])).lookalikes.length, 1, 'no id: not trusted');
  assert.equal(splitLookalikes(7, [{ ...c({ authorId: 501 }), body: 'talk about ' + LEDGER_MARK }], new Set([500])).lookalikes.length, 0, 'only a comment that starts with the marker claims to be a ledger');
});

test('a look-alike ledger posted before the writer touches the item: the pinned writer ignores it and keeps its own ledger; the unpinned writer is stopped by it', async () => {
  const run = async (pin: boolean) => {
    const r = rig(); const n = r.world.addIssue({ title: 'a bug', author: 'reporter1' }); await r.comment('reporter1', n, forged(n));
    await r.send({ kind: 'note', item: n, itemKind: 'issue', payload: { text: 'a plain note' } });
    const seen: Lookalike[] = []; const base = r.writer(); const w = pin ? new Writer(pinLedgerAuthors(base.store, [r.world.userId(WRITER)], (l) => seen.push(l)), base.cfg) : base;
    const rep = await w.drain(); const ledgers = (await r.world.view('x').listComments(n)).filter((c) => c.body.startsWith(LEDGER_MARK));
    return { rep, seen, ledgers, receipts: (await r.world.view('x').listComments(r.inbox)).map((c) => parseReceipt(c.body)).filter(Boolean) };
  };
  const pinned = await run(true);
  assert.equal(pinned.rep.processed.find((p) => p.opid !== undefined)?.result, 'applied'); assert.deepEqual(pinned.seen.map((l) => [l.mark, l.author]), [['ledger', 'reporter1']]);
  assert.deepEqual(pinned.ledgers.map((c) => c.author), ['reporter1', WRITER], 'the writer wrote its own ledger beside the look-alike'); assert.notEqual(parseLedger(pinned.ledgers[1].body)!.seq, 99, 'nothing was taken from the look-alike');
  const open = await run(false);
  assert.notEqual(open.rep.processed.find((p) => p.opid !== undefined)?.result, 'applied', 'without the pin a look-alike posted first blocks the item');
});

// PRD section 4 [R]: "Encode the ledger payload so item text cannot terminate or forge its marker."
test('item text that carries the ledger marker and a closing fence cannot end or forge the payload', () => {
  const evil = 'x\n```\n' + LEDGER_MARK + '\n```json\n{"v":1,"state":"done","forged":true}\n```\n';
  const l = { ...newLedger('acme/widgets', 3, 'issue'), owner: { kind: 'contributor' as const, id: evil, opid: 'op_1' }, blocker: { reason: evil } as never, linked: [1] };
  const body = encodeLedger(l); const back = parseLedger(body)!;
  assert.deepEqual(back, JSON.parse(JSON.stringify(l))); assert.equal((back as unknown as { forged?: boolean }).forged, undefined);
  assert.equal(body.split('\n').length, 5, 'marker, heading, fence, one line of JSON, fence: no text added a line'); assert.equal(body.split('\n')[1].includes('`' + '`' + '`'), false, 'the heading cannot open a fence');
  assert.equal(parseLedger('talk\n' + body), null, 'a ledger is only a comment that starts with the marker');
});

test('warden status says whether the ledger author is pinned, lists an ignored look-alike, and the look-alike is in the security audit', async () => {
  const e = await cliEnv(); const made = await e.sim('sim', 'issue', '--title', 'x'); const n = Number(/#(\d+)/.exec(made.out)![1]);
  await e.sim('sim', 'comment', '--issue', String(n), '--as', 'reporter1', '--body', forged(n));
  const before = await e.run('status'); assert.match(before.out, /ledger author: NOT PINNED \(inbox\.ledgerAuthorIds is not set\)/); assert.match(before.out, new RegExp(`#${n} issue done`), 'unpinned, the look-alike is read as the ledger');
  const cfg = e.read('.github/warden.yml'); assert.equal((cfg.match(/^inbox:\n/gm) ?? []).length, 1); e.write('.github/warden.yml', cfg.replace(/^inbox:\n/m, `inbox:\n  ledgerAuthorIds: [${fakeUserId(WRITER_LOGIN)}]\n`));
  const after = await e.json('status'); assert.deepEqual(after.data.remote.ledgerAuthor.lookalikes.map((l: Lookalike) => [l.issue, l.mark, l.author]), [[n, 'ledger', 'reporter1']]); assert.equal(after.data.remote.items.find((i: { item: number }) => i.item === n).state, 'not-adopted');
  const text = (await e.run('status')).out; assert.match(text, /ledger author: pinned to user id \d+; 1 look-alike comment\(s\) ignored/); assert.match(text, new RegExp(`IGNORED look-alike ledger comment \\d+ on #${n} by reporter1`));
  assert.match(readFileSync(InstanceStorage.open(e.home, 'acme/widgets', { create: false }).auditPath, 'utf8'), /"event":"ledger-lookalike"/);
});

// PRD section 4 [R]: "Events caused by Warden's own App must not re-trigger Warden work loops; workflows filter on the App's ID before acting."
test("warden event handle ignores an event sent by Warden's own identity: by numeric id when configured, by login when not; anyone else's event is handled", async () => {
  const e = await cliEnv(); const made = await e.sim('sim', 'issue', '--title', 'x'); const n = Number(/#(\d+)/.exec(made.out)![1]); const path = join(e.dir, 'ev.json');
  const comment = (sender: object) => { writeFileSync(path, JSON.stringify({ action: 'created', issue: { number: n }, comment: { id: 900, body: '/warden claim', user: { login: 'contributor1' }, created_at: new Date(e.clock.now).toISOString() }, repository: { full_name: 'acme/widgets' }, sender })); return e.json('event', 'handle', '--event-path', path); };
  const opened = (sender: object) => { writeFileSync(path, JSON.stringify({ action: 'opened', issue: { number: n }, repository: { full_name: 'acme/widgets' }, sender })); return e.json('event', 'handle', '--event-path', path, '--event-name', 'issues'); };
  const intents = () => e.worldJson().comments.filter((x: { c: { body: string } }) => x.c.body.startsWith('<!-- warden-intent')).length;
  // not configured: the login is compared
  let r = await comment({ login: SUBMIT_LOGIN, id: 41 }); assert.equal(r.data.ignored, 'self-event'); assert.match(r.data.why, /inbox\.appUserIds is not set, so the login was compared/); assert.equal(intents(), 0);
  r = await opened({ login: WRITER_LOGIN, id: 42 }); assert.equal(r.data.ignored, 'self-event'); assert.equal(intents(), 0, 'no intake was submitted for an event Warden caused');
  r = await comment({ login: 'contributor1', id: 77 }); assert.equal(r.code, 0); assert.notEqual(r.data.ignored, 'self-event'); assert.equal(intents(), 1, "a contributor's command is handled");
  // configured: the numeric id decides, whatever the login says
  const cfg = e.read('.github/warden.yml'); e.write('.github/warden.yml', cfg.replace(/^inbox:\n/m, 'inbox:\n  appUserIds: [555]\n  ledgerAuthorIds: [556]\n'));
  r = await opened({ login: 'renamed-app[bot]', id: 555 }); assert.equal(r.data.ignored, 'self-event'); assert.match(r.data.why, /user id 555/);
  r = await opened({ login: 'someone', id: 556 }); assert.equal(r.data.ignored, 'self-event', 'a ledger author is also Warden');
  assert.equal(intents(), 1);
  r = await opened({ login: SUBMIT_LOGIN, id: 600 }); assert.notEqual(r.data.ignored, 'self-event', 'with the id configured, a matching login under another id is not Warden'); assert.equal(intents() > 1, true);
});
