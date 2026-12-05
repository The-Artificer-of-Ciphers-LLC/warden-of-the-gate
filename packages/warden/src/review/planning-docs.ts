import type { PullFile } from '../github/store.ts';
import type { Finding } from './schema.ts';
import { SCAN_PREFIX } from './test-scan.ts';

/** PRD section 5 Implement [S] (decided 2026-11-26, @trek-e): factory PRs add no planning or design documents unless the issue asks for them; adding them is scope expansion. Only files the change ADDS count, recognised
 *  by name (plan, design, roadmap, todo, rfc, proposal, spec, notes, tasks) or by folder (plans, design, planning, adr, rfcs, specs, notes); an ordinary doc, a changed file or source code is not a planning document. */
const DOC = /\.(?:md|mdx|markdown|txt|rst|adoc)$/i;
const NAMES = /^(?:[a-z0-9]+[-_ .])*(?:plans?|planning|design|designs|roadmap|todo|todos|rfc|proposal|proposals|specs?|notes|tasks|architecture)(?:[-_ .][a-z0-9]+)*\.[a-z]+$/i;
const FOLDERS = new Set(['plans', 'plan', 'planning', '.planning', 'design', 'designs', 'adr', 'adrs', 'rfcs', 'rfc', 'specs', 'proposals', 'notes']);

/** The paths a change adds that are planning or design documents. */
export function planningDocs(files: readonly PullFile[]): string[] {
  return files.filter((f) => f.status === 'added' && DOC.test(f.path) && (NAMES.test(f.path.split('/').pop() ?? '') || f.path.split('/').slice(0, -1).some((d) => FOLDERS.has(d.toLowerCase())))).map((f) => f.path);
}

/** Scan findings (recomputed every review, never asked of the model) for a factory PR: one per planning document added, major, unless the issue asked for them. */
export function planningDocFindings(files: readonly PullFile[], o: { factory: boolean; asked: boolean }): Finding[] {
  if (!o.factory || o.asked) return [];
  return planningDocs(files).map((path, i) => ({ id: `${SCAN_PREFIX}planning-doc-${i + 1}`, severity: 'major' as const, path, line: 1,
    rationale: 'A factory pull request adds a planning or design document the issue did not ask for. That is scope expansion (PRD section 5 Implement).',
    correction: 'Remove the document from this pull request, or have the issue ask for it.' }));
}

/** The merge-gate reason, or []: a factory PR adding planning documents is a maintainer decision (an approval clears it) unless the issue asked for them. */
export function planningDocBlocks(files: readonly PullFile[]): string[] {
  const docs = planningDocs(files);
  return docs.length ? [`a factory pull request adds planning or design documents the issue did not ask for (${docs.slice(0, 8).join(', ')}${docs.length > 8 ? `, and ${docs.length - 8} more` : ''}): scope expansion, a maintainer decision is required`] : [];
}
