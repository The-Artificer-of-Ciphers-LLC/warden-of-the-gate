import type { AttentionClassCfg } from '../config/load.ts';
import { boundaryHits, pathMatches } from './boundary.ts';
import type { BoundaryFile } from './boundary.ts';

/** ADR 0020 (W-59): attention classes are path sets the maintainer names in `.github/ORDERS.yaml`, each with one mode. They describe what the maintainer wants to keep reading, not risk to others.
 *  - `read-before`: a change touching these paths floors at a maintainer decision, and the card shows the full diff of them.
 *  - `read-after`: no change to merge eligibility for a trusted source; the change goes into the weekly digest. A pull request from a source that is not trusted gets full review instead (owner decision 2026-11-28; maintainers are trusted, 2026-12-06).
 *  - `evidence-only`: today's behavior; adds nothing and removes nothing, so it can never weaken a merge gate.
 *  A path that a boundary class hits is left to the boundary handling and never appears here. Two classes naming one path: the stricter mode applies. */
export type AttentionMode = AttentionClassCfg['mode'];
export type SourceOrigin = 'contributor' | 'factory' | 'automation';
const STRICTNESS: Record<AttentionMode, number> = { 'read-before': 2, 'read-after': 1, 'evidence-only': 0 };

/** A trusted source is a verified factory or automation identity (the same verified origin the merge gates use; labels and PR text never decide it), or a pull request authored by a configured maintainer
 *  (owner decision 2026-12-06). Any other author is untrusted: GitHub's pull request facts Warden reads carry no fork flag, so what is not positively trusted is not trusted (fail closed). */
export const isTrustedSource = (origin: SourceOrigin, author: string, maintainers: readonly string[]): boolean => origin !== 'contributor' || maintainers.some((m) => m.toLowerCase() === author.toLowerCase());
/** Who made the change, as the gates know it: the verified origin, the PR author's login, and the approved maintainers. */
export interface Source { origin: SourceOrigin; author: string; maintainers: readonly string[] }

export interface AttentionHit { class: string; mode: AttentionMode; path: string }
export interface AttentionOutcome {
  /** `read-before` paths: floor at a maintainer decision, diff inline on the card. */
  before: AttentionHit[];
  /** `read-after` paths of a trusted source: merge eligibility unchanged; listed in the digest after merge. */
  after: AttentionHit[];
  /** `read-after` paths of a source that is not trusted: full review, which floors at a maintainer decision. */
  fullReview: AttentionHit[];
  /** `evidence-only` paths: nothing changes. */
  evidenceOnly: AttentionHit[];
}

export function attentionOutcome(files: ReadonlyArray<Pick<BoundaryFile, 'path'>>, classes: readonly AttentionClassCfg[] | undefined, src: Source, boundaryPaths: ReadonlySet<string> = new Set()): AttentionOutcome {
  const out: AttentionOutcome = { before: [], after: [], fullReview: [], evidenceOnly: [] };
  if (!classes?.length) return out;
  for (const f of files) {
    if (boundaryPaths.has(f.path)) continue;                                   // a boundary class wins
    let best: AttentionClassCfg | undefined;
    for (const c of classes) if (c.paths.some((g) => pathMatches(g, f.path)) && (!best || STRICTNESS[c.mode] > STRICTNESS[best.mode])) best = c;
    if (!best) continue;
    const hit: AttentionHit = { class: best.name, mode: best.mode, path: f.path };
    if (best.mode === 'read-before') out.before.push(hit);
    else if (best.mode === 'read-after') (isTrustedSource(src.origin, src.author, src.maintainers) ? out.after : out.fullReview).push(hit);
    else out.evidenceOnly.push(hit);
  }
  return out;
}

/** The outcome for a pull request's files against the approved attention classes, with the boundary classes applied first. */
export function attentionFor(files: ReadonlyArray<BoundaryFile>, classes: readonly AttentionClassCfg[] | undefined, boundaries: Readonly<Record<string, readonly string[]>> | undefined, src: Source): AttentionOutcome {
  if (!classes?.length) return attentionOutcome(files, classes, src);
  return attentionOutcome(files, classes, src, new Set(boundaryHits(files, boundaries).map((h) => h.path)));
}

const byClass = (hits: readonly AttentionHit[]): Map<string, string[]> => { const m = new Map<string, string[]>(); for (const h of hits) m.set(h.class, [...(m.get(h.class) ?? []), h.path]); return m; };
export const groupByClass = (hits: readonly AttentionHit[]): Array<{ class: string; paths: string[] }> => [...byClass(hits)].map(([c, paths]) => ({ class: c, paths }));

/** The reasons these hits floor a merge at a maintainer decision. Names classes and paths only (no file text), like the boundary reason. Nothing for `after` or `evidenceOnly`: they never floor. */
export function attentionFloors(o: AttentionOutcome): string[] {
  const out: string[] = [];
  for (const [c, paths] of byClass(o.before)) out.push(`attention class ${c} (read-before: ${paths.join(', ')}): the maintainer reads these paths before merge, so a maintainer decision is required`);
  for (const [c, paths] of byClass(o.fullReview)) out.push(`attention class ${c} (read-after: ${paths.join(', ')}) changed by a source that is not trusted: full review, so a maintainer decision is required`);
  return out;
}
