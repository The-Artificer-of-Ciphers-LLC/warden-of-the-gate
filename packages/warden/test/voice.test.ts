import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contactText, explanationLink, footer, voiced } from '../src/writer/voice.ts';
import { rig } from './helpers.ts';
import { LEDGER_MARK } from '../src/writer/protocol.ts';
const posts = async (r: ReturnType<typeof rig>, n: number) => (await r.world.view('x').listComments(n)).map((c) => c.body).filter((b) => !b.startsWith(LEDGER_MARK));

test('voice: deterministic and AI-assisted text are told apart in each style; the signature closes the message; no vendor or personal maintainer is claimed', () => {
  assert.match(voiced('Hello.', 'deterministic', { style: 'neutral', signature: '' }), /^_Automated notice from Warden\._\n\nHello\.$/);
  assert.match(voiced('Hello.', 'ai', { style: 'neutral', signature: '' }), /AI-assisted note from Warden, drafted by a model under the maintainers' rules/);
  assert.match(voiced('Hi', 'maintainer', { style: 'friendly', signature: '' }), /^_Hi, this is an automated notice from Warden\._/);
  assert.match(voiced('x', 'ai', { style: 'terse', signature: '' }), /^_\[Warden: AI-assisted\]_/);
  assert.match(voiced('x', 'deterministic', { style: 'neutral', signature: '  The GSD maintainers  ' }), /\n\nThe GSD maintainers$/);
  assert.equal(/claude|gpt|anthropic|openai/i.test(['neutral', 'friendly', 'terse'].flatMap((s) => [voiced('x', 'ai', { style: s as 'neutral', signature: '' }), voiced('x', 'deterministic', { style: s as 'neutral', signature: '' })]).join(' ')), false);
});

test('the writer posts comments in the configured voice, and a comment that becomes unsafe once voiced (a mention in the signature) is blocked', async () => {
  const r = rig({ voice: { style: 'terse', signature: 'The maintainers' } }); const n = r.world.addIssue({ title: 'a bug', author: 'reporter1' });
  await r.send({ kind: 'note', item: n, itemKind: 'issue', payload: { text: 'We will look at this.' } }); await r.writer().drain();
  const posted = (await posts(r, n)).find((b) => b.includes('We will look at this.'))!;
  assert.match(posted, /_\[Warden: automated\]_\n\nWe will look at this\.\n\nTo reach a human maintainer: [^\n]+\n\nThe maintainers$/);
  const r2 = rig({ voice: { style: 'neutral', signature: 'ping @someone' } }); const m = r2.world.addIssue({ title: 'a bug', author: 'reporter1' });
  await r2.send({ kind: 'note', item: m, itemKind: 'issue', payload: { text: 'hello' } }); await r2.writer().drain();
  assert.equal((await posts(r2, m)).some((b) => b.includes('hello')), false, 'blocked: the signature mentions someone who is not a maintainer');
});

test('W-17: the contact line names the maintainers without a ping unless the maintainers wrote their own; the link is the configured URL or the path on the default branch', () => {
  assert.equal(contactText(['maint1', 'maint2'], undefined), 'mention a maintainer in a comment here (maint1, maint2)');
  assert.equal(contactText(['maint1'], { contact: '  open a discussion.  ' }), 'open a discussion');
  assert.equal(contactText([], undefined), 'ask for a maintainer in a comment here');
  assert.equal(explanationLink('acme/widgets', undefined), 'https://github.com/acme/widgets/blob/HEAD/.github/WARDEN.md');
  assert.equal(explanationLink('acme/widgets', 'docs/how.md'), 'https://github.com/acme/widgets/blob/HEAD/docs/how.md');
  assert.equal(explanationLink('acme/widgets', 'https://github.com/acme/widgets/issues/1'), 'https://github.com/acme/widgets/issues/1');
  const f = footer({ repository: 'acme/widgets', maintainers: ['maint1'], voice: { style: 'neutral', signature: '' } });
  assert.equal(f, 'To reach a human maintainer: mention a maintainer in a comment here (maint1). [How Warden works, its clocks and how to appeal](https://github.com/acme/widgets/blob/HEAD/.github/WARDEN.md).');
  assert.equal(/@/.test(f), false, 'no mention: the line is on every comment and must not notify the maintainers');
  assert.equal(voiced('Hello.', 'deterministic', { style: 'neutral', signature: 'Sig' }, f), `_Automated notice from Warden._\n\nHello.\n\n${f}\n\nSig`);
});

test('W-17: every comment the writer posts on an item carries the contact line and the link, from the configured contact and explanation', async () => {
  const r = rig(); const n = r.world.addIssue({ title: 'a bug', author: 'reporter1' });
  await r.send({ kind: 'note', item: n, itemKind: 'issue', payload: { text: 'We will look at this.' } }); await r.writer().drain();
  const posted = (await posts(r, n)).find((b) => b.includes('We will look at this.'))!;
  assert.ok(posted.endsWith('To reach a human maintainer: mention a maintainer in a comment here (maint1, maint2). [How Warden works, its clocks and how to appeal](https://github.com/acme/widgets/blob/HEAD/.github/WARDEN.md).'), posted);
  const r2 = rig({ voice: { contact: 'write to the address in SECURITY.md', explanation: 'https://github.com/acme/widgets/issues/1' } }); const m = r2.world.addIssue({ title: 'a bug', author: 'reporter1' });
  await r2.send({ kind: 'note', item: m, itemKind: 'issue', payload: { text: 'hello' } }); await r2.writer().drain();
  const p2 = (await posts(r2, m)).find((b) => b.includes('hello'))!;
  assert.ok(p2.endsWith('To reach a human maintainer: write to the address in SECURITY.md. [How Warden works, its clocks and how to appeal](https://github.com/acme/widgets/issues/1).'), p2);
  const r3 = rig({ voice: { contact: 'ping @someone' } }); const k = r3.world.addIssue({ title: 'a bug', author: 'reporter1' });
  await r3.send({ kind: 'note', item: k, itemKind: 'issue', payload: { text: 'hello' } }); await r3.writer().drain();
  assert.equal((await posts(r3, k)).some((b) => b.includes('hello')), false, 'a contact line that mentions someone who is not a maintainer blocks the comment');
});
