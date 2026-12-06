import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** ADR 0028 proposal 3: what Triage may cite is what is in its read-only snapshot. Everything here is plain file reading: no model, no persistent store. */
const SKIP = new Set(['.git', 'node_modules']);
const lineCount = (text: string) => (text === '' ? 0 : text.split('\n').length - (text.endsWith('\n') ? 1 : 0));

/** Repository-relative path (forward slashes) to line count, for every file in the snapshot. Binary or unreadable files count as 0 lines. */
export function snapshotIndex(root: string): Map<string, number> {
  const out = new Map<string, number>();
  const walk = (rel: string) => {
    for (const e of readdirSync(join(root, rel), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (SKIP.has(e.name)) continue;
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) { try { const b = readFileSync(join(root, p)); out.set(p, b.includes(0) ? 0 : lineCount(b.toString('utf8'))); } catch { out.set(p, 0); } }
    }
  };
  walk('');
  return out;
}

/** A path-looking token: has a directory separator or a :line suffix, and an extension. Optional `:line` or `:from-to`. */
const CITED = /(?<![\w@.\/-])((?:\.\/)?[\w@.-]+(?:\/[\w@.-]+)*\.[A-Za-z0-9]+)(?::(\d+)(?:-(\d+))?)?/g;
/** Why a citation's detail does not resolve in the snapshot, or null when it does. Every cited path must exist; a cited line must be inside the file. */
export function citationProblem(detail: string, index: ReadonlyMap<string, number>): string | null {
  const found: Array<{ path: string; line?: number; to?: number }> = [];
  for (const m of detail.matchAll(CITED)) {
    const path = m[1].replace(/^\.\//, '');
    if (!path.includes('/') && m[2] === undefined && !index.has(path)) continue;   // "e.g." and similar prose, not a cited path
    found.push({ path, line: m[2] ? Number(m[2]) : undefined, to: m[3] ? Number(m[3]) : undefined });
  }
  if (!found.length) return 'a citation names no path; cite a file in the repository snapshot';
  for (const f of found) {
    const lines = index.get(f.path);
    if (lines === undefined) return `citation ${f.path} is not in the repository snapshot`;
    for (const n of [f.line, f.to]) {
      if (n === undefined) continue;
      if (n < 1) return `citation ${f.path} has line ${n}; lines start at 1`;
      if (n > lines) return `citation ${f.path}:${n} is past the end of the file (${lines} lines)`;
    }
  }
  return null;
}

const CONVENTION_FILES = ['AGENTS.md', 'CLAUDE.md', 'REVIEW.md'];
const DOCS_INDEX = ['docs/README.md', 'docs/index.md'];
/** Orientation block (ladder arm B): the repository's top-level layout, README headings and the paths of AGENTS.md, CLAUDE.md, REVIEW.md and the docs index where they exist. Deterministic; built by Warden from the snapshot. */
export function buildOrientation(root: string): string {
  const top = readdirSync(root, { withFileTypes: true }).filter((e) => !SKIP.has(e.name)).sort((a, b) => a.name.localeCompare(b.name)).map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
  const readme = readdirSync(root).filter((n) => /^readme(\.md)?$/i.test(n)).sort()[0];
  const headings: string[] = [];
  if (readme) { let fence = false; for (const l of readFileSync(join(root, readme), 'utf8').split('\n')) { if (/^\s*```/.test(l)) { fence = !fence; continue; } if (!fence && /^#{1,6}\s+\S/.test(l)) headings.push(l.trimEnd()); } }
  const present = (paths: string[]) => paths.filter((p) => existsSync(join(root, p)) && statSync(join(root, p)).isFile());
  return [
    'REPOSITORY ORIENTATION (built by Warden from the snapshot under ./repo, not by a model; a map, not evidence: verify with read, glob and grep).',
    'Top-level layout:', ...top,
    ...(headings.length ? [`${readme} headings:`, ...headings] : []),
    ...(present([...CONVENTION_FILES, ...DOCS_INDEX]).length ? ['Convention and index files present:', ...present([...CONVENTION_FILES, ...DOCS_INDEX])] : []),
  ].join('\n') + '\n';
}
