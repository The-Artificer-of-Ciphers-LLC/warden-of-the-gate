import type { ApprovalRec } from '../state/model.ts';
import { checkOutgoingText } from '../writer/outgoing.ts';

/** Discord approval CARDS are notifications, never decisions. A decision is accepted only from a verified maintainer comment on GitHub (the writer verifies the
 *  comment's author and edit state). A card therefore carries the exact command to paste on GitHub and a link button, and NEVER an approve/deny button: nothing
 *  that happens in Discord can record, imply or replace a decision. */
export interface Card { key: string; state: ApprovalRec['status']; title: string; description: string; fields: Array<{ name: string; value: string }>; linkUrl: string; color: number }
const COLORS: Record<string, number> = { pending: 0xf0b232, approved: 0x23a55a, denied: 0xda373c, expired: 0x80848e, invalidated: 0x80848e };
const safe = (s: string) => s.replace(/[`*_~|>@#\\]/g, ' ').replace(/\s+/g, ' ').trim();
/** Imposed by Discord (https://discord.com/developers/docs/resources/message#embed-object-embed-limits; the API answers HTTP 400 over them): embed title 256, description 4096, field name 256, field value 1024 characters. These numbers are the only caps here. */
export const DISCORD_EMBED = { title: 256, description: 4096, fieldName: 256, fieldValue: 1024 } as const;
const fit = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n - 1) + '\u2026');

export function renderApprovalCard(a: ApprovalRec, o: { repo: string; item: number; itemUrl: string; now: number }): Card {
  const expired = a.status === 'pending' && !!a.expiresAt && o.now >= Date.parse(a.expiresAt); const state = expired ? 'expired' : a.status;
  const live = state === 'pending';
  const cmd = `/warden approve ${a.id} bind=${a.bindingDigest}`; const deny = `/warden deny ${a.id} bind=${a.bindingDigest}`;
  return {
    key: `${a.id}:${a.bindingDigest}`, state, color: COLORS[state] ?? 0x80848e, linkUrl: o.itemUrl,
    title: fit(`${state === 'pending' ? 'Approval needed' : `Approval ${state}`}: ${safe(a.action)} on #${o.item}`, DISCORD_EMBED.title),
    description: fit(live
      ? `A maintainer decides on GitHub, never here. Comment on ${o.repo}#${o.item}:\n\`${cmd}\`\nor \`${deny}\`. Silence and expiry grant nothing.`
      : `This approval is ${state}${a.decidedBy ? ` (decided by ${safe(a.decidedBy)} on GitHub)` : ''}${a.invalidReason ? `: ${safe(a.invalidReason)}` : ''}. This card grants nothing.`, DISCORD_EMBED.description),
    fields: [{ name: 'Type', value: fit(safe(a.type), DISCORD_EMBED.fieldValue) }, { name: 'Binding', value: `\`${a.bindingDigest}\`` }, { name: 'Expires', value: a.expiresAt ?? 'persists until materially changed' }],
  };
}

/** PRD section 3 [R] (W-12, issue 73): a card is checked before it is posted or edited, by the same rules as a comment (writer/outgoing.ts): each part within Discord's own limit for it, no secret or credential-like string,
 *  no @mention except a configured maintainer, no external image; and the link button must open the item on GitHub. Returns the reason the card must not go out, or null. Nothing is trimmed or rewritten here: a card that fails is not sent. */
export function checkCard(card: Card, o: { mentionable: ReadonlySet<string>; itemUrl: string }): string | null {
  const parts: Array<[string, string, number]> = [['title', card.title, DISCORD_EMBED.title], ['description', card.description, DISCORD_EMBED.description], ...card.fields.flatMap((f, i): Array<[string, string, number]> => [[`field ${i + 1} name`, f.name, DISCORD_EMBED.fieldName], [`field ${i + 1} value`, f.value, DISCORD_EMBED.fieldValue]])];
  for (const [what, text, max] of parts) { const why = checkOutgoingText(text, { maxChars: max, mentionable: o.mentionable, labels: new Set() }); if (why) return `${what}: ${why}`; }
  if (card.linkUrl !== o.itemUrl || !/^https:\/\/[^\s/]+\/\S*$/.test(card.linkUrl)) return 'link: the button does not open the item it is about over https';
  return null;
}
