import { createHash } from 'node:crypto';
import { SEVERITIES } from './schema.ts';
import type { Finding, Severity } from './schema.ts';
import type { PullFile } from '../github/store.ts';

/** PRD section 5 Review [R]: each finding gets a stable fingerprint (rule, anchor, normalized location) so a repeated finding is recognised instead of duplicated; findings per review are
 *  ranked by severity and capped only when `review.maxPostedFindings` is set (no cap by default) while the ledger keeps the full list; every inline position is validated against the reviewed diff before anything is posted inline. */

/** The patch as the reviewer reads it: every context and added line carries its new-file number at the left, so a model cites a line by copying it instead of counting from the hunk header.
 *  Removed lines get a blank number (they have none in the new file); hunk headers and "\\ No newline" markers are kept as they are. */
export function numberPatch(patch: string | undefined): string {
  if (!patch) return patch ?? '';
  const lines = patch.split('\n'); let n = 0; const width = String(Math.max(1, ...hunkRanges(patch).map((r) => r.to))).length;
  return lines.map((raw) => {
    const h = raw.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (h) { n = Number(h[1]); return raw; }
    if (n === 0 || raw.startsWith('\\')) return raw;
    if (raw.startsWith('-')) return `${' '.repeat(width)} |${raw}`;
    return `${String(n++).padStart(width)} |${raw}`;
  }).join('\n');
}

/** The changed file as the reviewer reads it (owner ruling 2026-11-28: "the reviewer should always have the whole changed file"): the file at the pull request head as one
 *  unified diff, every line present, the change marked as in the patch (`+` added, `-` removed, a space for unchanged). `context` limits the unchanged lines kept around each
 *  change when the whole file does not fit the prompt; Infinity keeps the whole file. Returns null when the head text does not match the patch (the patch then stays as it is). */
export function expandPatch(patch: string | undefined, headText: string, context = Infinity): string | null {
  if (!patch) return null;
  const head = headText.split('\n'); if (head.length && head[head.length - 1] === '') head.pop();
  const lines = patch.split('\n'); if (lines.length && lines[lines.length - 1] === '') lines.pop();
  const added = new Set<number>(); const before = new Map<number, string[]>(); let n = 0; let hunks = 0;
  for (const raw of lines) {
    const h = raw.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (h) { n = Math.max(1, Number(h[1])); hunks++; continue; }
    if (!hunks || raw.startsWith('\\')) continue;
    if (raw.startsWith('-')) { const b = before.get(n) ?? []; b.push(raw.slice(1)); before.set(n, b); continue; }
    if (head[n - 1] !== raw.slice(1)) return null;   // the head text is not the file this patch was made against
    if (raw.startsWith('+')) added.add(n);
    n++;
  }
  if (!hunks) return null;
  const rows: Array<{ k: ' ' | '+' | '-'; t: string }> = [];
  for (let i = 1; i <= head.length + 1; i++) {
    for (const t of before.get(i) ?? []) rows.push({ k: '-', t });
    if (i <= head.length) rows.push({ k: added.has(i) ? '+' : ' ', t: head[i - 1] });
  }
  const keep = rows.map(() => context === Infinity);
  if (context !== Infinity) rows.forEach((r, j) => { if (r.k !== ' ') for (let x = Math.max(0, j - context); x <= Math.min(rows.length - 1, j + context); x++) keep[x] = true; });
  const out: string[] = []; let o = 1; let nn = 1;
  for (let j = 0; j < rows.length;) {
    if (!keep[j]) { if (rows[j].k !== '+') o++; if (rows[j].k !== '-') nn++; j++; continue; }
    const os = o; const ns = nn; const body: string[] = [];
    for (; j < rows.length && keep[j]; j++) { const r = rows[j]; body.push(r.k + r.t); if (r.k !== '+') o++; if (r.k !== '-') nn++; }
    const ol = body.filter((b) => b[0] !== '+').length; const nl = body.filter((b) => b[0] !== '-').length;
    out.push(`@@ -${ol ? os : os - 1},${ol} +${nl ? ns : ns - 1},${nl} @@`, ...body);
  }
  return out.length ? out.join('\n') : null;
}

/** The new-file line numbers a unified diff shows (context and added lines), mapped to the line's text. Deleted lines have no new-file number. */
export function diffLines(patch: string | undefined): Map<number, string> {
  const out = new Map<number, string>(); if (!patch) return out;
  let n = 0;
  for (const raw of patch.split('\n')) {
    const h = raw.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (h) { n = Number(h[1]); continue; }
    if (n === 0) continue;                                   // before the first hunk
    if (raw.startsWith('-') || raw.startsWith('\\')) continue; // deleted line, or "\ No newline at end of file"
    out.set(n, raw.startsWith('+') || raw.startsWith(' ') ? raw.slice(1) : raw); n++;
  }
  return out;
}

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
/** The model's id with every trailing counter removed: "race-1", "race-2" and "race-2-3" are the same rule; an id that is only digits keeps itself. */
export function ruleOf(id: string): string {
  const low = id.toLowerCase(); const isDigit = (c: string) => c >= '0' && c <= '9';
  let end = low.length;   // linear scan from the right: each trailing counter is a run of digits with at most one '-' or '_' before it
  for (;;) {
    let start = end; while (start > 0 && isDigit(low[start - 1])) start--;
    if (start === end) break;
    if (start > 0 && (low[start - 1] === '-' || low[start - 1] === '_')) start--;
    end = start;
  }
  return low.slice(0, end) || low;
}

/** Fingerprint = rule + path + the anchor line's text (whitespace-normalised), not its number: the same finding on the same code survives a line shift. When the line is not in the diff the
 *  anchor is the number itself, so such a finding still gets a stable, if less shift-proof, identity. */
export function fingerprint(f: Pick<Finding, 'id' | 'path' | 'line'>, files: readonly PullFile[]): string {
  const patch = files.find((x) => x.path === f.path)?.patch; const text = diffLines(patch).get(f.line);
  const anchor = text !== undefined && norm(text) ? 'text:' + norm(text) : 'line:' + f.line;
  return createHash('sha256').update([ruleOf(f.id), f.path, anchor].join('\n')).digest('hex').slice(0, 16);
}

/** Patch equivalence (W-21, the interdiff): a digest of WHAT a pull request changes, with every position stripped. Per file (by path, with its status and previous path) it covers the added and removed
 *  lines in order, exactly, whitespace included; hunk headers and context lines are left out, so a rebase that only moves the change or alters its surroundings gives the same digest and any change to an
 *  added or removed line gives another. Null when a file's patch is not available (GitHub omits it for very large or binary files): equivalence cannot then be shown, so the caller reviews. */
export function patchId(files: readonly PullFile[]): string | null {
  const h = createHash('sha256');
  for (const f of [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    if (f.patch === undefined) return null;
    h.update(JSON.stringify([f.path, f.previousPath ?? null, f.status]) + '\n');
    for (const raw of f.patch.split('\n')) if (raw.startsWith('+') || raw.startsWith('-') || raw.startsWith('\\')) h.update(raw + '\n');
    h.update('\u0000');
  }
  return h.digest('hex').slice(0, 32);
}

/** True when GitHub could place a review comment at this path and line (the line is part of the diff). */
export const isInlineable = (f: Pick<Finding, 'path' | 'line'>, files: readonly PullFile[]): boolean => diffLines(files.find((x) => x.path === f.path)?.patch).has(f.line);

const RANK = new Map<Severity, number>(SEVERITIES.map((s, i) => [s, i]));
/** Fingerprints and inline flags on a review's findings; a second finding with the same fingerprint is the same finding, and the more severe one is kept. The full result stays in the ledger. */
export function annotate(findings: readonly Finding[], files: readonly PullFile[]): Finding[] {
  const byFp = new Map<string, Finding>(); const order: string[] = [];
  for (const f of findings) {
    const fp = fingerprint(f, files); const cur = byFp.get(fp);
    const next: Finding = { ...f, fingerprint: fp, inline: isInlineable(f, files) };
    if (!cur) { byFp.set(fp, next); order.push(fp); } else if ((RANK.get(next.severity) ?? 9) < (RANK.get(cur.severity) ?? 9)) byFp.set(fp, next);
  }
  return order.map((fp) => byFp.get(fp)!);
}

/** What one review shows: the most severe findings first (ties keep the model's order), at most `cap` when one is given (none by default); `omitted` counts the rest, which stay in the ledger. */
export function capFindings(findings: readonly Finding[], cap = Infinity): { shown: Finding[]; omitted: number } {
  const ranked = findings.map((f, i) => ({ f, i })).sort((a, b) => (RANK.get(a.f.severity)! - RANK.get(b.f.severity)!) || (a.i - b.i)).map((x) => x.f);
  const n = Math.max(0, Math.floor(cap)); return { shown: ranked.slice(0, n), omitted: Math.max(0, ranked.length - n) };
}

/** The new-file line ranges of a unified diff's hunks (context and changed lines both count: the hunk is the place a reviewer looks at). */
export function hunkRanges(patch: string | undefined): Array<{ from: number; to: number }> {
  const out: Array<{ from: number; to: number }> = []; if (!patch) return out;
  for (const raw of patch.split('\n')) { const h = raw.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))?\s*@@/); if (h) { const from = Number(h[1]); const len = h[2] === undefined ? 1 : Number(h[2]); out.push({ from, to: from + Math.max(len, 1) - 1 }); } }
  return out;
}
/** Are two new-file lines of the same diff in the same hunk? (A finding "hits" a known defect by same file and same changed hunk, not only by exact line: owner ruling 2026-11-27.) */
export function sameHunk(patch: string | undefined, a: number, b: number): boolean { return hunkRanges(patch).some((r) => a >= r.from && a <= r.to && b >= r.from && b <= r.to); }
