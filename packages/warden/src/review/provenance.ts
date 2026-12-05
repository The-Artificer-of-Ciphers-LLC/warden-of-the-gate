import type { PullFile } from '../github/store.ts';
import { DEFAULT_TEST_PATHS, isTestPath } from '../verify/frozen.ts';

/** ADR 0017 (decided 2026-11-26): Warden records, per test the change touches, whether it is `preexisting` (byte-identical on the trusted base), `modified`, `deleted` or `added`. It is computed from the pull request's
 *  diff and never reported by the model. A pre-existing test the change edits or deletes is not evidence for the change and blocks auto-merge; unclear counts as edited (the ADR: where Warden cannot tell, it does not trust).
 *  First version: names are read from the diff (JS/TS `test(`/`it(`, Python `def test_`, Go `func Test`); only tests the diff shows are listed, so a test in a file the change never touches is not (no base listing). */
export type TestLabel = 'preexisting' | 'modified' | 'deleted' | 'added';
export interface TestEntry { label: TestLabel; path: string; test: string }
export const WHOLE_FILE = '(whole file)';
export const UNATTRIBUTED = '(unattributed change)';

const DECL = [/\b(?:it|test)(?:\.(?:only|skip|todo|concurrent))?\s*\(\s*(['"`])((?:\\.|(?!\1).)*)\1/, /^\s*(?:async\s+)?def\s+(test_\w*)\s*\(/, /^\s*func\s+(Test\w*)\s*\(/];
const nameOf = (line: string): string | null => { for (const re of DECL) { const m = line.match(re); if (m) return m[2] ?? m[1]; } return null; };
const removedStatus = (s: string) => s === 'removed' || s === 'D' || s === 'deleted';

function fromPatch(path: string, status: string, patch: string): TestEntry[] {
  const order: string[] = []; const ctx = new Set<string>(); const added = new Set<string>(); const removed = new Set<string>(); const touched = new Set<string>(); let unattributed = false;
  const see = (n: string) => { if (!order.includes(n)) order.push(n); };
  let current: string | null = null; let group: Array<{ k: '+' | '-'; t: string }> = [];
  const flush = () => {
    // Lines of a change group before its first declaration belong to the test above (context) only when the group removes something; added-only lines there are new code, never an edit.
    let at = current;
    for (const g of group) {
      const n = nameOf(g.t);
      if (n) { see(n); (g.k === '+' ? added : removed).add(n); at = n; continue; }
      if (!g.t.trim()) continue;
      if (g.k === '+' && at === current && group.some((x) => nameOf(x.t))) continue;
      if (at) touched.add(at); else unattributed = true;
    }
    current = at; group = [];
  };
  for (const raw of patch.split('\n')) {
    if (raw.startsWith('@@')) { flush(); current = null; continue; }
    if (raw.startsWith('\\') || raw.startsWith('+++') || raw.startsWith('---')) continue;
    if (raw[0] === '+' || raw[0] === '-') { group.push({ k: raw[0] as '+' | '-', t: raw.slice(1) }); continue; }
    flush(); const n = raw.startsWith(' ') ? nameOf(raw.slice(1)) : null; if (n) { see(n); ctx.add(n); current = n; }
  }
  flush();
  const out: TestEntry[] = order.map((test) => {
    const a = added.has(test); const r = removed.has(test);
    const label: TestLabel = a && r ? 'modified' : a ? 'added' : r ? 'deleted' : touched.has(test) ? 'modified' : 'preexisting';
    return { label, path, test };
  });
  if (unattributed || (!order.length && status !== 'added' && !removedStatus(status))) out.push({ label: 'modified', path, test: UNATTRIBUTED });
  if (!order.length && status === 'added') out.push({ label: 'added', path, test: WHOLE_FILE });
  return out;
}

/** The provenance of every test the pull request's test files show, in file order. `testGlobs`: `verification.testPaths` (defaults when unset). */
export function testProvenance(files: readonly PullFile[], testGlobs: readonly string[] = DEFAULT_TEST_PATHS): TestEntry[] {
  const out: TestEntry[] = [];
  for (const f of files) {
    if (!isTestPath(f.path, testGlobs)) continue;
    if (removedStatus(f.status)) { const e = f.patch ? fromPatch(f.path, f.status, f.patch).filter((x) => x.label === 'deleted') : []; out.push(...(e.length ? e : [{ label: 'deleted' as const, path: f.path, test: WHOLE_FILE }])); continue; }
    if (!f.patch) { out.push({ label: f.status === 'added' ? 'added' : 'modified', path: f.path, test: f.status === 'added' || !CODE.test(f.path) ? WHOLE_FILE : UNATTRIBUTED }); continue; }
    const e = fromPatch(f.path, f.status, f.patch);
    if (f.status === 'added') { for (const x of e) out.push({ ...x, label: 'added' }); continue; }
    // A file that holds no test code (a snapshot, a fixture) takes one label for the whole file.
    out.push(...(CODE.test(f.path) ? e : e.map((x) => (x.test === UNATTRIBUTED ? { ...x, test: WHOLE_FILE } : x))));
  }
  return out;
}

/** ADR 0017: why an edited or deleted pre-existing test blocks auto-merge, or []. One reason, naming every test. */
export function provenanceBlocks(entries: readonly TestEntry[]): string[] {
  const hit = entries.filter((e) => e.label === 'modified' || e.label === 'deleted');
  if (!hit.length) return [];
  return [`a pre-existing test was edited or deleted (${hit.slice(0, 8).map((e) => `${e.path}: ${e.label === 'modified' ? 'edited' : 'deleted'} ${e.test}`).join('; ')}${hit.length > 8 ? `; and ${hit.length - 8} more` : ''}): a maintainer decision is required, and that test is no evidence for the change`];
}

const ORDER: TestLabel[] = ['preexisting', 'modified', 'deleted', 'added'];
/** The lines the review card shows: every test the diff touches with its label, the older ones first (ADR 0017: "always show it ... lists their evidence first"). */
export function renderProvenance(entries: readonly TestEntry[]): string {
  if (!entries.length) return 'Test provenance (computed by Warden from the diff): no test files changed.';
  const rows = [...entries].sort((a, b) => ORDER.indexOf(a.label) - ORDER.indexOf(b.label));
  return ['Test provenance (computed by Warden from the diff; tests in files this change does not touch are not listed):', ...rows.map((e) => `- ${e.label} ${e.path}: ${e.test}`)].join('\n');
}

/** Source files whose change a bug fix or refactor must have a pre-existing test over: not tests, not docs or data. */
const CODE = /\.(?:[cm]?[jt]sx?|py|go|rs|java|kt|swift|rb|php|cs|c|cc|cpp|h|hpp|scala|sh)$/i;
export const changedCode = (files: readonly PullFile[], testGlobs: readonly string[] = DEFAULT_TEST_PATHS): string[] => files.filter((f) => !isTestPath(f.path, testGlobs) && CODE.test(f.path)).map((f) => f.path);
