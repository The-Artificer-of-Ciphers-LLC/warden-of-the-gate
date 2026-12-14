import type { Origin } from './protocol.ts';

/** ADR 0003: contributor-facing text comes from the configured App, says whether it is deterministic housekeeping or AI-assisted (drafted by a model under the maintainers' rules), and never poses as a
 *  personal message from a maintainer. The configured style picks the wording; the contact line and the explanation link follow the text (W-17); the configured signature, when there is one, closes the message. Applied when a comment is posted, so the ledger keeps the plain text. */
export interface Voice { style: 'neutral' | 'friendly' | 'terse'; signature: string; /** W-17: how to reach a human maintainer, in the maintainers' words. Not set: the line names the configured maintainers. */ contact?: string; /** W-17: the explanation every comment links: an https URL (a pinned issue, say) or a path in the repository. */ explanation?: string }
/** W-17: where `warden setup --create-explanation` writes the starter explanation, and what a comment links when `voice.explanation` is not set. */
export const DEFAULT_EXPLANATION = '.github/WARDEN.md';
export const isUrl = (s: string) => /^https:\/\//.test(s);
/** A path is linked on the default branch (`blob/HEAD` resolves to it on github.com), so the link shows the committed explanation, never a pull request's copy. */
export const explanationLink = (repository: string, explanation: string | undefined): string => { const e = explanation?.trim() || DEFAULT_EXPLANATION; return isUrl(e) ? e : `https://github.com/${repository}/blob/HEAD/${e.replace(/^\/+/, '')}`; };
/** The maintainers are named without `@`: every Warden comment carries this line, and it must not notify them each time. */
export const contactText = (maintainers: readonly string[], v: Pick<Voice, 'contact'> | undefined): string => v?.contact?.trim().replace(/\.+$/, '') || (maintainers.length ? `mention a maintainer in a comment here (${maintainers.join(', ')})` : 'ask for a maintainer in a comment here');
/** PRD section 5 [R] (W-17): every Warden comment says how to reach a human maintainer and links the one explanation of how Warden works, its clocks and how to appeal. */
export function footer(p: { repository: string; maintainers: readonly string[]; voice?: Voice }): string {
  return `To reach a human maintainer: ${contactText(p.maintainers, p.voice)}. [How Warden works, its clocks and how to appeal](${explanationLink(p.repository, p.voice?.explanation)}).`;
}
const HEAD: Record<Voice['style'], { auto: string; ai: string }> = {
  neutral: { auto: 'Automated notice from Warden.', ai: "AI-assisted note from Warden, drafted by a model under the maintainers' rules. A maintainer decides." },
  friendly: { auto: 'Hi, this is an automated notice from Warden.', ai: "Hi, this is an AI-assisted note from Warden (drafted by a model under the maintainers' rules). A maintainer decides." },
  terse: { auto: '[Warden: automated]', ai: '[Warden: AI-assisted]' },
};
export function voiced(text: string, origin: Origin, v: Voice | undefined, foot?: string): string {
  const style = v?.style ?? 'neutral'; const head = origin === 'ai' ? HEAD[style].ai : HEAD[style].auto;
  return `_${head}_\n\n${text}${foot ? `\n\n${foot}` : ''}${v?.signature?.trim() ? `\n\n${v.signature.trim()}` : ''}`;
}
