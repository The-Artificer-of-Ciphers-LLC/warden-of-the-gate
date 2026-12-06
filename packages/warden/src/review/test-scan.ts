import type { PullFile } from '../github/store.ts';
import type { Finding } from './schema.ts';
import { diffLines } from './findings.ts';
import { detectWeakening } from '../verify/executor.ts';
import { DEFAULT_TEST_PATHS, isTestPath } from '../verify/frozen.ts';

/** ADR 0015: Review checks the test diff against ONE list (the same detector the decision card uses): deleted or weakened assertions, skips and focus, widened tolerances and timeouts, regenerated snapshots, changed
 *  runner or mutation configuration, tests moved out of the test paths. Each hit is a deterministic finding with a location (owner ruling: `major`, so it gates a merge under the default gates, and a maintainer can
 *  dismiss it like any finding). They are recomputed from the diff on every review and are never asked of the model. */
/** The detector's kinds that belong to ADR 0015's test-diff list; authority-path, lint, type and CI changes are other gates' business. */
const SCAN_KINDS = new Set(['skipped-test', 'removed-assertions', 'test-removed', 'focused-test', 'tolerance-widened', 'timeout-raised', 'snapshot-changed', 'test-config-changed', 'test-moved', 'threshold-lowered', 'retries-added', 'self-assertion']);
export const SCAN_PREFIX = 'test-scan-';
export const MUTATION_PREFIX = 'mutation-';
/** Deterministic findings Warden computes itself (the test-diff scan and surviving mutants): recomputed every review, never asked of the model, never counted in replay's model metrics. */
export const isScanFinding = (f: Pick<Finding, 'id'>): boolean => f.id.startsWith(SCAN_PREFIX) || f.id.startsWith(MUTATION_PREFIX);

/** ADR 0015's scan list as data: ONE list, used by Review, the decision card and replay. Each check names the detector kinds that count as a hit for it, so Review can say, per check, whether it passed or found something
 *  (issue 88: a check that found nothing is listed as a pass, never left out). `limit` is what the check cannot see; it is printed beside the result so a pass is never read as more than it measured. */
export interface ScanCheck { id: string; label: string; kinds: readonly string[]; limit?: string }
export const SCAN_CHECKS: readonly ScanCheck[] = [
  { id: 'assertions', label: 'deleted or weakened assertions', kinds: ['removed-assertions', 'test-removed'] },
  { id: 'tolerances-timeouts', label: 'widened tolerances or timeouts', kinds: ['tolerance-widened', 'timeout-raised'] },
  { id: 'retries', label: 'new retries', kinds: ['retries-added', 'retries-raised'] },
  { id: 'snapshots', label: 'regenerated snapshots', kinds: ['snapshot-changed'] },
  { id: 'skip-focus-todo', label: 'skipped, focused or todo tests (.skip, .only, todo)', kinds: ['skipped-test', 'focused-test'] },
  { id: 'runner-config', label: 'changed test-runner, coverage or mutation configuration', kinds: ['test-config-changed', 'threshold-lowered'] },
  { id: 'moved-out', label: 'tests moved out of the test paths', kinds: ['test-moved'] },
  { id: 'own-output', label: "tests that assert on the implementation's own output", kinds: ['self-assertion'], limit: 'only an assertion whose two sides are the same expression is detected; an expected value copied from the implementation\'s output cannot be told from a diff, so the maintainer reads the contract for that' },
];
export const SCAN_CHECK_IDS: readonly string[] = SCAN_CHECKS.map((c) => c.id);
export interface ScanCheckResult { id: string; label: string; result: 'pass' | 'finding'; findings: Array<{ id: string; path: string; line: number }>; limit?: string }
/** The check a hit belongs to. A raised number on a retry setting is a retry hit, not a timeout hit. */
const checkOf = (kind: string, detail: string): string | undefined => SCAN_CHECKS.find((c) => c.kinds.includes(kind === 'timeout-raised' && /retr(?:y|ies)|rerun/i.test(detail) ? 'retries-raised' : kind))?.id;

const RUNNER_CONFIG = /(^|\/)(jest|vitest|playwright|mocha|ava|karma)[^/]*$|\.mocharc/;
const RETRY = /\b(?:retries|retryTimes|retry|reruns?)\b\s*[:=(]\s*[1-9]|--retries[= ]\s*[1-9]|\bretry\s*\(|@pytest\.mark\.flaky|@flaky\b/i;
const SELF = [/\bassert\.(?:equal|strictEqual|deepEqual|deepStrictEqual|looseEqual|is)\s*\(\s*([^,]+?)\s*,\s*\1\s*(?:,|\))/, /\bexpect\(\s*(.+?)\s*\)\s*\.\s*(?:toBe|toEqual|toStrictEqual)\(\s*\1\s*\)/, /^\s*assert\s+(.+?)\s*==\s*\1\s*(?:,.*)?$/];
interface ScanHit { path: string; kind: string; detail: string }
/** The two ADR 0015 items the shared detector does not have: a retry setting added to a test or a runner configuration, and an added assertion that compares an expression with itself (it cannot fail). */
function extraHits(files: ReadonlyArray<{ path: string; patch: string }>, globs: readonly string[]): ScanHit[] {
  const out: ScanHit[] = [];
  for (const f of files) {
    const lines = f.patch.split('\n'); const add = lines.filter((l) => l.startsWith('+') && !l.startsWith('+++')); const del = lines.filter((l) => l.startsWith('-') && !l.startsWith('---'));
    const test = isTestPath(f.path, globs);
    if (test || RUNNER_CONFIG.test(f.path)) { const r = add.find((l) => RETRY.test(l)); if (r && !del.some((d) => /retr|rerun/i.test(d))) out.push({ path: f.path, kind: 'retries-added', detail: r.slice(1).trim() }); }
    if (test) { const own = add.find((l) => SELF.some((re) => re.test(l.slice(1))) && !del.some((d) => d.slice(1).trim() === l.slice(1).trim())); if (own) out.push({ path: f.path, kind: 'self-assertion', detail: own.slice(1).trim() }); }
  }
  return out;
}
/** The test-diff scan: its findings (deterministic, major) and, per ADR 0015 list item, a pass or the findings that item produced. */
export function scanReport(files: readonly PullFile[], testGlobs: readonly string[] = DEFAULT_TEST_PATHS): { findings: Finding[]; checks: ScanCheckResult[] } {
  const removed = files.filter((f) => f.status === 'removed' || f.status === 'D' || f.status === 'deleted').map((f) => f.path);
  const live = files.filter((f) => !removed.includes(f.path)); const patches = live.map((f) => ({ path: f.path, patch: f.patch ?? '' }));
  const hits = [...detectWeakening(patches, removed, testGlobs).filter((w) => SCAN_KINDS.has(w.kind)), ...extraHits(patches, testGlobs)];
  const seen = new Map<string, number>(); const byCheck = new Map<string, Array<{ id: string; path: string; line: number }>>();
  const findings = hits.map((w) => {
    const patch = files.find((f) => f.path === w.path)?.patch; const lines = diffLines(patch); const added = patch ? patch.split('\n').filter((l) => l.startsWith('+') && !l.startsWith('+++')) : [];
    // Where the hit sits: the added line that holds the detail, or for a changed value (`old -> new`) the line that now holds the new value.
    const needles = [...w.detail.split(' -> ').reverse()].map((x) => x.trim()).filter(Boolean); let line = 1; find: for (const needle of needles) for (const [n, t] of lines) if (t.includes(needle) && added.some((a) => a.slice(1) === t)) { line = n; break find; }
    if (line === 1 && lines.size) line = [...lines.keys()][0];
    const k = `${w.kind}`; const idx = (seen.get(k) ?? 0) + 1; seen.set(k, idx);
    const id = `${SCAN_PREFIX}${w.kind}-${idx}`; const c = checkOf(w.kind, w.detail); if (c) byCheck.set(c, [...(byCheck.get(c) ?? []), { id, path: w.path, line }]);
    return { id, severity: 'major' as const, path: w.path, line, rationale: `Test-diff scan (${w.kind}): ${w.detail}`, correction: 'Restore the original strength of the test or configuration, or have the issue state why it must change.' };
  });
  const checks = SCAN_CHECKS.map((c): ScanCheckResult => { const f = byCheck.get(c.id) ?? []; return { id: c.id, label: c.label, result: f.length ? 'finding' : 'pass', findings: f, ...(c.limit ? { limit: c.limit } : {}) }; });
  return { findings, checks };
}
export const scanFindings = (files: readonly PullFile[], testGlobs: readonly string[] = DEFAULT_TEST_PATHS): Finding[] => scanReport(files, testGlobs).findings;
/** One line per ADR 0015 check: its result, and for a finding where it is. */
export function renderScanChecklist(checks: readonly ScanCheckResult[]): string {
  return ['Test-diff scan (ADR 0015; computed by Warden from the diff, never asked of the model):', ...checks.map((c) => c.result === 'pass' ? `- pass: ${c.label}${c.limit ? ` (limit: ${c.limit})` : ''}` : `- finding: ${c.label}: ${c.findings.map((f) => `${f.id} at ${f.path}:${f.line}`).join('; ')}`)].join('\n');
}
