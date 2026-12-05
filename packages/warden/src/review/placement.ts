import type { PullFile } from '../github/store.ts';
import type { Finding } from './schema.ts';
import { DEFAULT_TEST_PATHS, isTestPath } from '../verify/frozen.ts';
import { SCAN_PREFIX } from './test-scan.ts';

/** ADR 0017 (decided 2026-11-26): new behavior is a new case in the existing test file for that code, leaving old cases alone; a new test file, harness or fixture set is allowed only for a new unit (function, module or class)
 *  with no test home yet. The owner: "The goal is to not have test proliferation every time a feature is added." The Implement prompts say it (`TEST_PLACEMENT_RULE`); this module is the Review check.
 *  Where Warden cannot tell the test home, it reports nothing rather than a sprawl finding (the ADR's own consequence). */
export const TEST_PLACEMENT_RULE = 'Tests for new behavior go as new cases in the existing test file for the code you change, reusing its fixtures and helpers; do not edit existing cases. Create a new test file only for a new function, module or class that has no test file yet.';

const CODE = /\.(?:[cm]?[jt]sx?|py|go|rs|java|kt|swift|rb|php|cs)$/i;
const split = (p: string) => { const i = p.lastIndexOf('/'); const dir = i < 0 ? '' : p.slice(0, i); const file = p.slice(i + 1); const d = file.lastIndexOf('.'); return { dir, name: d < 0 ? file : file.slice(0, d), ext: d < 0 ? '' : file.slice(d + 1) }; };

/** Where a repository usually keeps the tests of `src`: a test directory, beside the file, or a `__tests__` folder; with or without the folder name as a prefix (`review/slice.ts` -> `review-slice`). */
export function testHomeCandidates(src: string): string[] {
  const { dir, name, ext } = split(src); const tail = dir.split('/').pop() ?? ''; const names = [name, ...(tail ? [`${tail}-${name}`] : [])];
  const out: string[] = [];
  if (ext === 'py') { for (const d of ['tests', 'test', dir]) for (const f of [`test_${name}.py`, `${name}_test.py`]) out.push(d ? `${d}/${f}` : f); return [...new Set(out)]; }
  if (ext === 'go') return [dir ? `${dir}/${name}_test.go` : `${name}_test.go`];
  for (const n of names) for (const kind of ['test', 'spec']) for (const d of ['test', 'tests', '__tests__', dir, dir ? `${dir}/__tests__` : '__tests__']) out.push(d ? `${d}/${n}.${kind}.${ext}` : `${n}.${kind}.${ext}`);
  return [...new Set(out)];
}

/** For each source path: the existing test file at the base revision (the first candidate that exists), `null` when none exists, `undefined` when the probe itself failed (unknown). */
export async function findTestHomes(sources: readonly string[], probe: (path: string) => Promise<string | null>): Promise<Map<string, string | null | undefined>> {
  const out = new Map<string, string | null | undefined>();
  for (const s of sources) {
    let home: string | null | undefined = null;
    try { for (const c of testHomeCandidates(s)) if ((await probe(c)) !== null) { home = c; break; } } catch { home = undefined; }
    out.set(s, home);
  }
  return out;
}

const importsOf = (patch: string | undefined): string[] => [...(patch ?? '').matchAll(/(?:from\s+|import\s*\(\s*|require\s*\(\s*|^\+\s*import\s+)['"]([^'"]+)['"]/gm)].map((m) => m[1]);
/** Does a module specifier written in a test name this source file (with or without its extension)? */
const names = (spec: string, src: string): boolean => {
  if (!spec.startsWith('.')) return false;   // a package, not a file of this repository
  const s = spec.replace(/\.[cm]?[jt]sx?$/, '').replace(/^(\.{1,2}\/)+/, ''); const t = src.replace(/\.[^./]+$/, '');
  return t === s || t.endsWith('/' + s);
};

/** Test support, not a test: a file under the test paths that holds fixtures, helpers, a harness or mocks. Snapshots are the test-diff scan's business, and a test file is judged by the rule above. */
const SUPPORT_DIR = /^(?:__?fixtures?__?|fixtures?|helpers?|harness(?:es)?|support|__?mocks?__?|mocks?)$/i;
const SUPPORT_NAME = /(?:fixture|harness|helper|support|mock)/i;
const TEST_FILE = /(?:\.(?:test|spec)\.|(?:^|\/)test_[^/]*$|_test\.[^/.]+$)/;
export function isTestSupport(path: string, testGlobs: readonly string[] = DEFAULT_TEST_PATHS): boolean {
  if (!isTestPath(path, testGlobs) || TEST_FILE.test(path) || /\.snap$/.test(path) || path.split('/').includes('__snapshots__')) return false;
  const parts = path.split('/'); return parts.slice(0, -1).some((d) => SUPPORT_DIR.test(d)) || SUPPORT_NAME.test(parts[parts.length - 1]);
}

/** The sprawl findings of a change: a NEW test file, harness or fixture set for code that already has a test home, when the change adds no new source file (no new unit). `homeOf` is `findTestHomes`' answer.
 *  A new test file is judged by what it imports; a new harness or fixture file imports nothing the check can follow, so it is tied to the first changed source file whose home is known. Where no home is known, nothing is reported.
 *  A test that merely repeats another is NOT a finding (ADR 0017, 2026-11-27: shown on the card only). Deterministic, recomputed each review, never asked of the model (`test-scan-` ids). */
export function placementFindings(files: readonly PullFile[], homeOf: (sourcePath: string) => string | null | undefined, testGlobs: readonly string[] = DEFAULT_TEST_PATHS): Finding[] {
  const isTest = (p: string) => isTestPath(p, testGlobs);
  if (files.some((f) => f.status === 'added' && !isTest(f.path) && CODE.test(f.path))) return [];   // a new unit may bring its own test file
  const changed = files.filter((f) => f.status !== 'added' && f.status !== 'removed' && !isTest(f.path) && CODE.test(f.path)).map((f) => f.path);
  const out: Finding[] = [];
  for (const t of files.filter((f) => f.status === 'added' && isTest(f.path) && CODE.test(f.path) && !isTestSupport(f.path, testGlobs))) {
    const specs = importsOf(t.patch);
    for (const src of changed) {
      const home = homeOf(src); if (!home || !specs.some((s) => names(s, src))) continue;
      out.push({ id: `${SCAN_PREFIX}new-test-file-${out.length + 1}`, severity: 'minor', path: t.path, line: 1,
        rationale: `Test placement (ADR 0017): this change adds a new test file for ${src}, which already has a test file (${home}). New behavior belongs as new cases in the existing file.`.slice(0, 280),
        correction: `Move these cases into the existing test file ${home}, reusing its fixtures, and leave its old cases untouched. Add a new test file only for a new function, module or class.` });
      break;
    }
  }
  const tie = changed.map((src) => ({ src, home: homeOf(src) })).find((x): x is { src: string; home: string } => !!x.home);
  if (tie) for (const t of files.filter((f) => f.status === 'added' && isTestSupport(f.path, testGlobs))) {
    out.push({ id: `${SCAN_PREFIX}new-test-support-${out.length + 1}`, severity: 'minor', path: t.path, line: 1,
      rationale: `Test placement (ADR 0017): this change adds a new fixture or harness file while changing ${tie.src}, which already has a test file (${tie.home}). Fixtures and helpers belong with the existing suite.`.slice(0, 280),
      correction: `Reuse the fixtures and helpers of the existing test file ${tie.home}, or add them there. Add a new harness or fixture set only for a new function, module or class.` });
  }
  return out;
}
