import { createHash } from 'node:crypto';
import { criteriaOf } from '../factory/decision-card.ts';

/** The approved acceptance criteria as one text: the `criteriaOf(body)` section only (never the whole issue body), lines joined by a newline, exactly as extracted. This is the preimage of `criteriaDigestOf`. */
export const criteriaTextOf = (body: string): string => criteriaOf(body).join('\n');
/** Owner ruling (2026-12-05): the criteria digest is sha256 hex (the repo's convention) over the criteria text with no extra framing. Approvals (the writer) and the spec-citation resolver both use this one function. */
export const criteriaDigestOf = (text: string): string => createHash('sha256').update(text).digest('hex');
/** The bound on criteria text carried in an intent payload and kept on the ledger Evidence (criteriaOf yields at most 12 lines of 200 characters). Over-cap input is rejected, never clipped. */
export const MAX_CRITERIA_CHARS = 4000;

/** The spec texts the criteria pin yields for a spec citation: the stored text when it exists and hashes to the recorded digest, else an `unavailable` reason (an unpinned, missing or mismatched pin resolves nothing; the live issue is never read). */
export function pinnedCriteriaSources(ev: { criteriaDigest?: string; criteriaText?: string } | undefined): { spec: string[] } | { unavailable: string } {
  if (!ev?.criteriaDigest) return { unavailable: 'the feature has no approved criteria digest, so a spec quotation cannot be checked' };
  if (typeof ev.criteriaText !== 'string' || !ev.criteriaText || ev.criteriaText.length > MAX_CRITERIA_CHARS) return { unavailable: 'the approved criteria text is not recorded (the digest was set without its text), so a spec quotation cannot be checked' };
  if (criteriaDigestOf(ev.criteriaText) !== ev.criteriaDigest) return { unavailable: 'the recorded criteria text does not match the approved criteria digest, so a spec quotation cannot be checked' };
  return { spec: [ev.criteriaText] };
}
