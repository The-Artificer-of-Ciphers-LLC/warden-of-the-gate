import { loadConfigs, openBackend, openStorage, str } from './common.ts';
import { Journal, submit } from '../writer/journal.ts';
import { makeIntent } from '../writer/protocol.ts';
import { buildPolicy } from '../config/snapshot.ts';
import { cardIntent } from '../factory/post-card.ts';
import { writerDrain } from './writer.ts';
import type { Ctx, Result } from './common.ts';
import { LEDGER_MARK, parseLedger } from '../writer/protocol.ts';
import type { Ledger } from '../state/model.ts';
import { fileKV } from '../review/slice.ts';
import { renderDecisionCard } from '../factory/decision-card.ts';
import { redact } from '../util.ts';
import { originOf } from '../merge/gates.ts';

/** `warden decision-card --item N [--json] [--post [--drain]]`: the card a maintainer reads before deciding on implementation work (ADR 0015). Without `--post` it is read-only: it reads GitHub and local state, writes nothing and posts nothing.
 *  With `--post` the card (patches and issue text linked, not repeated) goes to the maintainer as a comment on the pull request, through the writer. */
export async function decisionCard(c: Ctx): Promise<Result> {
  const item = Number(str(c.flags, 'item')); if (!Number.isInteger(item) || item < 1) return { code: 2, data: {}, text: 'decision-card: --item N (a pull request number) is required' };
  const cfgs = loadConfigs(c); if (!('warden' in cfgs)) return { code: 1, data: { errors: cfgs.errors }, text: 'decision-card: configuration invalid:\n' + cfgs.errors.join('\n') };
  const cfg = cfgs.warden; let st; try { st = openStorage(c, cfg.repository); } catch (e) { return { code: 1, data: { error: String(e) }, text: `decision-card: ${(e as Error).message}` }; }
  const be = openBackend(c, cfg); const store = be.open('operator'); if (!store) return { code: 4, data: { reachable: false }, text: `decision-card: the remote is unreachable (${be.unavailable})` };
  try {
    const pr = await store.getPull(item); const l = (await store.listComments(item)).filter((x) => x.body.startsWith(LEDGER_MARK)).map((x) => parseLedger(x.body)).find(Boolean) as Ledger | undefined;
    if (!l || l.kind !== 'pr') return { code: 4, data: { item }, text: `decision-card: #${item} is not a pull request with Warden state` };
    const issue = l.linked.length ? await store.getIssue(l.linked[0]).catch(() => undefined) : undefined;
    const rec = fileKV(st).read(item); const findings = rec?.marker && rec.marker.head === pr.head ? rec.marker.findings : undefined;
    const post = c.flags.post === true; const text = renderDecisionCard({ repo: cfg.repository, pr, ledger: l, issue, findings, boundaries: cfg.boundaries.classes, testGlobs: cfg.verification.testPaths, attention: cfgs.orders?.attention, source: { origin: originOf(pr, cfg.merge.automationLogins, { requiredApprovals: 0, approvals: [], factoryLogins: cfg.merge.factoryLogins }), maintainers: cfg.maintainers } , posted: post });
    if (!post) return { code: 0, data: { item, card: text, posted: false }, text };
    const s = be.open('submit'); if (!s) return { code: 4, data: { item, card: text, posted: false }, text: `decision-card: cannot post: ${be.unavailable}` };
    const intent = makeIntent(cardIntent({ repo: cfg.repository, item, itemKind: 'pr', card: 'decision', head: pr.head, text, actor: s.actor(), observedAt: new Date(c.now()).toISOString(), sourceKind: 'cli' }));
    let j: Journal | null = null; try { j = new Journal(st.journalPath); } catch { /* no local state: Actions-side */ }
    const { commentId } = await submit(s, cfg.inbox.inboxIssue, intent, j, undefined, buildPolicy(cfg, cfgs.orders).maxIntentBytes);
    const drained = c.flags.drain ? (await writerDrain(c)).data : undefined;
    return { code: 0, data: { item, card: text, posted: true, opid: intent.opid, inboxCommentId: commentId, drained }, text: `${text}

decision-card: submitted for posting on #${item} (intent ${intent.opid}); the writer posts it and rejects it with a reason if it fails the outgoing checks.` };
  } catch (e) { return { code: 4, data: { item }, text: `decision-card: ${redact(String((e as Error).message))}` }; }
}
