import type { IntentCore } from '../writer/protocol.ts';
import { sha256 } from '../util.ts';

/** ADR 0015: a boundary card is sent to the maintainer as a comment on the item, through the writer (a deterministic `note` intent), never straight to GitHub. The comment passes the writer's outgoing checks
 *  (mentions, secrets, images) like every other Warden comment, so a card that fails them is rejected with the reason, not trimmed. The source id is the item, the head it describes and a digest of the exact
 *  text, so submitting the same card twice posts once and a card for a new head or new facts posts again. */
export function cardIntent(o: { repo: string; item: number; itemKind: 'issue' | 'pr'; card: 'decision' | 'design'; head?: string; text: string; actor: string; observedAt: string; sourceKind: string }): IntentCore {
  return { v: 1, kind: 'note', repo: o.repo, item: o.item, itemKind: o.itemKind, origin: 'deterministic', source: { kind: o.sourceKind, id: `${o.card}-card:${o.item}:${o.head ?? ''}:${sha256(o.text).slice(0, 16)}`, observedAt: o.observedAt }, actor: o.actor, payload: { text: o.text } };
}

/** In the posted form every piece of untrusted text (titles, paths, dependency names, criteria, finding text) has its @names put in code spans: a code span is not a mention, and the writer's outgoing check (which reads a name after a backtick as code) would reject the whole comment for the bare `@types/node` of a manifest line. */
export const codeAts = (t: string): string => t.replace(/(?<!`)@[A-Za-z0-9][\w.\/-]*/g, '`$&`');
