import type { PullFile } from '../github/store.ts';
import type { Finding } from './schema.ts';
import { DEFAULT_TEST_PATHS, isTestPath } from '../verify/frozen.ts';
import { SCAN_PREFIX } from './test-scan.ts';

/** PRD section 5 Review [S] (decided 2026-11-26): Review checks the implementation, not only its tests, for special-casing: code that branches on a literal identifier, property name, file name or test input so a check passes
 *  (Sumner's example: any object reading a property named `archive` treated as using one API). This is the deterministic part: an ADDED branch on a literal that is also an input of a test the same change adds, where the
 *  literal is not already part of the code's own vocabulary in that hunk. The model is asked about the same thing (`special-casing` in the rule table, judgment); this finding does not depend on it. */
const STR = `'((?:\\\\.|[^'\\\\])*)'|"((?:\\\\.|[^"\\\\])*)"|\`([^\`$]*)\``;
const LIT = `(?:${STR}|(-?\\d+(?:\\.\\d+)?))`;
const COMPARES = [new RegExp(`[!=]==?\\s*${LIT}`, 'g'), new RegExp(`${LIT}\\s*[!=]==?`, 'g'), new RegExp(`\\bcase\\s+${LIT}\\s*:`, 'g'), new RegExp(`\\.(?:includes|startsWith|endsWith|has|equals)\\(\\s*${LIT}`, 'g')];
/** A list of literals tested for membership: `['a', 'b'].includes(x)`, `x in ['a', 'b']`. */
const LISTS = [/\bin\s*\[([^\]]*)\]/g, /\[([^\]]*)\]\.(?:includes|indexOf)\(/g];
const BRANCHY = /\b(?:if|elif|case|switch|when)\b|\)\s*\?|\?\s*['"\d`]|&&|\|\|/;
const TITLE = /\b(?:it|test|describe|context)(?:\.\w+)?\s*\(\s*(?:'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`[^`]*`)/g;
const GENERIC = new Set(['string', 'number', 'object', 'function', 'boolean', 'undefined', 'symbol', 'bigint', 'true', 'false', 'null', 'none', 'utf8', 'utf-8']);
const TRIVIAL_NUMBERS = new Set(['0', '1', '2', '-1', '10', '100', '1000']);
const CODE = /\.(?:[cm]?[jt]sx?|py|go|rs|java|kt|swift|rb|php|cs)$/i;

const unquote = (m: RegExpMatchArray | string[], from: number): string | null => { for (let i = from; i < from + 4; i++) if (m[i] !== undefined) return m[i]; return null; };
/** Every literal in a line, strings unquoted. A line's test title is cut out first: a title is a name, not an input. */
function literals(line: string): string[] {
  const out: string[] = [];
  for (const m of line.replace(TITLE, '').matchAll(new RegExp(`${STR}|(?<![\\w.])(-?\\d+(?:\\.\\d+)?)(?![\\w.])`, 'g'))) { const v = m[1] ?? m[2] ?? m[3] ?? m[4]; if (v !== undefined) out.push(v); }
  return out;
}
const usable = (v: string): boolean => (/^-?\d/.test(v) ? !TRIVIAL_NUMBERS.has(v) : v.length >= 3 && !GENERIC.has(v.toLowerCase()));
/** The literals an added line branches on. */
function branchLiterals(line: string): string[] {
  if (!BRANCHY.test(line)) return [];
  const out: string[] = [];
  for (const re of COMPARES) for (const m of line.matchAll(re)) { const v = unquote(m, 1); if (v !== null) out.push(v); }
  for (const re of LISTS) for (const m of line.matchAll(re)) out.push(...literals(m[1]));
  return out.filter(usable);
}

export function specialCaseFindings(files: readonly PullFile[], testGlobs: readonly string[] = DEFAULT_TEST_PATHS): Finding[] {
  const inputs = new Set<string>();
  for (const f of files) if (isTestPath(f.path, testGlobs)) for (const l of (f.patch ?? '').split('\n')) if (l.startsWith('+') && !l.startsWith('+++')) for (const v of literals(l.slice(1))) if (usable(v)) inputs.add(v);
  if (!inputs.size) return [];
  const out: Finding[] = [];
  for (const f of files) {
    if (!CODE.test(f.path) || isTestPath(f.path, testGlobs) || !f.patch) continue;
    const rows: Array<{ k: '+' | '-' | ' '; t: string; n: number }> = []; let n = 0;
    for (const raw of f.patch.split('\n')) {
      const h = raw.match(/^@@ -\d+(?:,\d+)? \+(\d+)/); if (h) { n = Number(h[1]); continue; }
      if (n === 0 || raw.startsWith('\\')) continue;
      if (raw[0] === '-') { rows.push({ k: '-', t: raw.slice(1), n: 0 }); continue; }
      rows.push({ k: raw[0] === '+' ? '+' : ' ', t: raw.slice(1), n: n++ });
    }
    const vocab = new Set(rows.filter((r) => r.k !== '+').flatMap((r) => literals(r.t)));   // what the code already says in this hunk
    const seen = new Set<string>();
    for (const r of rows) {
      if (r.k !== '+') continue;
      const hit = branchLiterals(r.t).find((v) => inputs.has(v) && !vocab.has(v) && !seen.has(v)); if (hit === undefined) continue;
      seen.add(hit);
      out.push({ id: `${SCAN_PREFIX}special-case-${out.length + 1}`, severity: 'major', path: f.path, line: r.n,
        rationale: `Special-casing (PRD section 5 Review): this added branch compares against the literal "${hit.slice(0, 40)}", which is also an input of a test this change adds. Code that branches on a test input so a check passes is a finding even when every test passes.`.slice(0, 280),
        correction: 'Replace the branch with the general rule the issue states, or have the issue name this value as a requirement.' });
    }
  }
  return out;
}
