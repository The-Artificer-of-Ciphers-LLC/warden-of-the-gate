import { sha256 } from '../util.ts';
import type { IntentCore } from '../writer/protocol.ts';
import type { Marker } from './slice.ts';
import { capFindings } from './findings.ts';

/** The proposal an ACCEPTED review hands to the serialized writer so the ledger can record it (`review-record`, origin `ai`). It carries severities only, never finding text. The writer already refuses
 *  every AI-origin intent in shadow mode, and the caller only submits in live mode, so a shadow run records nothing remote. Same review, same intent: the identity comes from the head, the base,
 *  the policy digest and the findings' fingerprints, so a repeated submission is recognised as a duplicate. */
export function reviewRecordIntent(o: { repo: string; item: number; marker: Marker; actor?: string }): IntentCore {
  const m = o.marker; const fp = m.findings.map((f) => f.fingerprint ?? `${f.path}:${f.line}:${f.id}`).sort().join(',');
  return { v: 1, kind: 'review-record', repo: o.repo, item: o.item, itemKind: 'pr', origin: 'ai', actor: o.actor ?? 'warden-review',
    source: { kind: 'review-accepted', id: `${m.head}:${sha256([m.base, m.policyDigest ?? '', m.verdict, fp].join('|')).slice(0, 16)}`, observedAt: m.acceptedAt },
    payload: { head: m.head, base: m.base, verdict: m.verdict, severities: m.findings.map((f) => f.severity), ...(m.findings.every((f) => f.fingerprint) ? { fingerprints: m.findings.map((f) => f.fingerprint) } : {}), ...(m.policyDigest ? { policyDigest: m.policyDigest } : {}), ...(m.provenance ? { provenance: m.provenance } : {}) } };
}

/** W-23, the one place the `review.uncertainFindings` option is applied (live posting and replay both call it). A finding that REPORTS a confidence under the minimum is the affected one; a finding with no confidence is never affected.
 *  `drop-below-confidence`: affected findings leave `kept` and are returned in `dropped`. `maintainer-decides`: every finding stays in `kept` and the affected ones are flagged by `affected`. */
export type UncertainSetting = { option: 'maintainer-decides' | 'drop-below-confidence'; minConfidence: number };
export function applyUncertain<F extends { confidence?: number }>(findings: readonly F[], u?: UncertainSetting): { kept: F[]; dropped: F[]; affected: (f: F) => boolean } {
  const affected = (f: F) => !!u && f.confidence !== undefined && f.confidence < u.minConfidence;
  const drop = u?.option === 'drop-below-confidence';
  return { kept: drop ? findings.filter((f) => !affected(f)) : [...findings], dropped: drop ? findings.filter(affected) : [], affected };
}

/** The proposal that carries a recorded review to GitHub (`review-post`): the most severe findings first, capped only when a cap is configured (the ledger keeps the full list), each whole. `causalAfter` is the `review-record` it must follow. */
export function reviewPostIntent(o: { repo: string; item: number; marker: Marker; causalAfter?: string; cap?: number; actor?: string; /** `review.uncertainFindings` and `review.minConfidence` (W-23). A finding that REPORTS a confidence under the minimum is the affected one; a finding with no confidence is never affected. `drop-below-confidence`: it is not posted (it stays in the ledger) and is named in `payload.dropped`. `maintainer-decides`: it is posted, marked unconfirmed for the maintainer's go or no-go. Either way the option is recorded with the finding. */ uncertain?: UncertainSetting }): IntentCore {
  const m = o.marker; const u = o.uncertain;
  const { kept, dropped, affected } = applyUncertain(m.findings, u);
  const { shown, omitted } = capFindings(kept, o.cap ?? Infinity);
  const findings = shown.map((f) => ({ severity: f.severity, path: f.path, line: f.line, inline: f.inline === true, rationale: f.rationale, correction: f.correction, ...(f.fingerprint ? { fingerprint: f.fingerprint } : {}), ...(affected(f) ? { uncertain: { option: u!.option, confidence: f.confidence!, minConfidence: u!.minConfidence } } : {}) }));
  const fp = m.findings.map((f) => f.fingerprint ?? `${f.path}:${f.line}:${f.id}`).sort().join(',');
  return { v: 1, kind: 'review-post', repo: o.repo, item: o.item, itemKind: 'pr', origin: 'ai', actor: o.actor ?? 'warden-review', ...(o.causalAfter ? { causalAfter: o.causalAfter } : {}),
    source: { kind: 'review-accepted', id: `${m.head}:${sha256([m.base, m.policyDigest ?? '', m.verdict, fp, 'post'].join('|')).slice(0, 16)}`, observedAt: m.acceptedAt },
    payload: { head: m.head, verdict: m.verdict, omitted, findings, ...(dropped.length ? { dropped: dropped.map((f) => ({ fingerprint: f.fingerprint ?? `${f.path}:${f.line}:${f.id}`, confidence: f.confidence!, option: u!.option, minConfidence: u!.minConfidence })) } : {}) } };
}
