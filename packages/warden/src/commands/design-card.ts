import { loadConfigs, openBackend, openStorage, str } from './common.ts';
import { Journal, submit } from '../writer/journal.ts';
import { makeIntent } from '../writer/protocol.ts';
import { buildPolicy } from '../config/snapshot.ts';
import { cardIntent } from '../factory/post-card.ts';
import { writerDrain } from './writer.ts';
import type { Ctx, Result } from './common.ts';
import { LEDGER_MARK, parseLedger } from '../writer/protocol.ts';
import type { Ledger } from '../state/model.ts';
import { likelyClasses, renderDesignCard } from '../factory/design-card.ts';
import { redact } from '../util.ts';

/** `warden design-card --item N [--json] [--post [--drain]]`: the proposed design a maintainer answers before Warden builds work that crosses a boundary class (ADR 0015). Without `--post` it is read-only: reads GitHub, posts and writes nothing.
 *  With `--post` it goes to the maintainer as a comment on the issue, through the writer, when the issue points at a class that has no answer yet. */
export async function designCard(c: Ctx): Promise<Result> {
  const item = Number(str(c.flags, 'item')); if (!Number.isInteger(item) || item < 1) return { code: 2, data: {}, text: 'design-card: --item N (an issue number) is required' };
  const cfgs = loadConfigs(c); if (!('warden' in cfgs)) return { code: 1, data: { errors: cfgs.errors }, text: 'design-card: configuration invalid:\n' + cfgs.errors.join('\n') };
  const cfg = cfgs.warden; const be = openBackend(c, cfg); const store = be.open('operator'); if (!store) return { code: 4, data: { reachable: false }, text: `design-card: the remote is unreachable (${be.unavailable})` };
  try {
    const issue = await store.getIssue(item); if (issue.isPr) return { code: 4, data: { item }, text: `design-card: #${item} is a pull request; a design card is for an issue` };
    const l = (await store.listComments(item)).filter((x) => x.body.startsWith(LEDGER_MARK)).map((x) => parseLedger(x.body)).find(Boolean) as Ledger | undefined;
    const post = c.flags.post === true; const text = renderDesignCard({ repo: cfg.repository, issue, ledger: l, classes: cfg.boundaries.classes, posted: post });
    if (!post) return { code: 0, data: { item, card: text, posted: false }, text };
    const open = likelyClasses(issue, cfg.boundaries.classes).filter((x) => !l?.designDecisions?.[x.class]);
    if (!open.length) return { code: 0, data: { item, card: text, posted: false }, text: `${text}\n\ndesign-card: nothing to post: no boundary class is left unanswered for #${item}` };
    const s = be.open('submit'); if (!s) return { code: 4, data: { item, card: text, posted: false }, text: `design-card: cannot post: ${be.unavailable}` };
    const intent = makeIntent(cardIntent({ repo: cfg.repository, item, itemKind: 'issue', card: 'design', text, actor: s.actor(), observedAt: new Date(c.now()).toISOString(), sourceKind: 'cli' }));
    let j: Journal | null = null; try { j = new Journal(openStorage(c, cfg.repository).journalPath); } catch { /* no local state: Actions-side */ }
    const { commentId } = await submit(s, cfg.inbox.inboxIssue, intent, j, undefined, buildPolicy(cfg, cfgs.orders).maxIntentBytes);
    const drained = c.flags.drain ? (await writerDrain(c)).data : undefined;
    return { code: 0, data: { item, card: text, posted: true, opid: intent.opid, inboxCommentId: commentId, drained }, text: `${text}\n\ndesign-card: submitted for posting on #${item} (intent ${intent.opid}); the writer posts it and rejects it with a reason if it fails the outgoing checks.` };
  } catch (e) { return { code: 4, data: { item }, text: `design-card: ${redact(String((e as Error).message))}` }; }
}
