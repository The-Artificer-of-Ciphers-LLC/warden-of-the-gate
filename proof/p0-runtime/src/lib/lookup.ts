// Compiler-backed lookup spike (TypeScript 7 `typescript/unstable/sync`, pinned 7.0.2) with revision-bound citations.
// Evidence harness, not a production module. TS 7 exposes the checker and find-all-references but no go-to-definition or go-to-implementation; those
// are the ones Warden rebuilt on it (packages/warden/src/lookup/ts7.ts, docs/research/TYPESCRIPT-7-MIGRATION-2026-12-05.md), reused here.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { version } from 'typescript';
import { API, type Diagnostic, type Project } from 'typescript/unstable/sync';
import { SyntaxKind, type Node } from 'typescript/unstable/ast';
import { Ls } from '../../../../packages/warden/src/lookup/ts7.ts';

export { version as tsVersion };
export interface Span { start: number; end: number; line: number; col: number }
export interface Citation {
  repo: string;
  commit: string | null;
  dirty: boolean;
  path: string;
  contentSha256: string;
  span: Span;
  text: string;
  kind: 'definition' | 'reference' | 'implementation';
  precision: 'precise' | 'heuristic';
  compiler: { typescript: string; tsconfigSha256: string; target: string; libs: string[]; allowJs: boolean };
}

export const sha256 = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
const git = (dir: string, args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' } }).trim();

export function repoRevision(dir: string): { commit: string | null; dirty: boolean } {
  try { return { commit: git(dir, ['rev-parse', 'HEAD']), dirty: git(dir, ['status', '--porcelain']).length > 0 }; } catch { return { commit: null, dirty: true }; }
}

export interface QueryResult { items: Citation[]; coverage: { complete: boolean; outsideProgram: string[] }; ms: number }

/** Line and column (1-based, UTF-16 like TypeScript) of a position in a text. */
function lineCol(text: string, pos: number) { const before = text.slice(0, pos); const nl = before.lastIndexOf('\n'); return { line: before.split('\n').length, col: pos - nl }; }

export class LookupService {
  readonly dir: string;
  readonly repo: string;
  private api: API;
  readonly project: Project;
  private ls: Ls;
  readonly rev: { commit: string | null; dirty: boolean };
  readonly tsconfigSha: string;

  constructor(dir: string, repoName: string) {
    this.dir = dir; this.repo = repoName;
    this.rev = repoRevision(dir);
    const cfgPath = path.join(dir, 'tsconfig.json');
    this.tsconfigSha = sha256(readFileSync(cfgPath));
    this.api = new API({ cwd: dir });
    try {
      const p = this.api.updateSnapshot({ openProjects: [cfgPath] }).getProject(cfgPath); if (!p) throw new Error(`no project for ${cfgPath}`);
      this.project = p; this.ls = new Ls(p);
    } catch (e) { this.api.close(); throw e; }
  }

  private abs(p: string) { return path.isAbsolute(p) ? p : path.join(this.dir, p); }
  private rel(p: string) { return path.relative(this.dir, p); }
  program() { return this.project.program; }
  inProgram(p: string) { return !!this.program().getSourceFile(this.abs(p)); }

  /** Source files (ts/tsx/js) in the repo that the compiler program does NOT cover - lookups cannot be complete for them. */
  outsideProgram(): string[] {
    const out: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        if (n === 'node_modules' || n === '.git') continue;
        const f = path.join(d, n);
        if (statSync(f).isDirectory()) walk(f);
        else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(n) && !this.inProgram(f)) out.push(this.rel(f));
      }
    };
    walk(this.dir);
    return out.sort();
  }

  /** Find the first identifier named `name` in a file whose parent satisfies `where` (AST, not text). */
  findIdentifier(file: string, name: string, where: (n: Node) => boolean = () => true): number {
    const sf = this.program().getSourceFile(this.abs(file));
    if (!sf) throw new Error(`file not in program: ${file}`);
    let pos = -1;
    const visit = (n: Node): void => {
      if (pos >= 0) return;
      if (n.kind === SyntaxKind.Identifier && (n as Node & { text: string }).text === name && where(n)) { pos = n.getStart(sf); return; }
      n.forEachChild(visit);
    };
    visit(sf);
    if (pos < 0) throw new Error(`identifier ${name} not found in ${file}`);
    return pos;
  }

  private cite(file: string, start: number, end: number, kind: Citation['kind']): Citation {
    const abs = this.abs(file);
    const bytes = readFileSync(abs);
    const text = bytes.toString('utf8');
    const lc = lineCol(text, start); const o = this.project.compilerOptions as { target?: unknown; lib?: unknown[]; allowJs?: boolean };
    return {
      repo: this.repo, commit: this.rev.commit, dirty: this.rev.dirty, path: this.rel(abs), contentSha256: sha256(bytes),
      span: { start, end, line: lc.line, col: lc.col }, text: text.slice(start, end), kind, precision: 'precise',
      compiler: { typescript: version, tsconfigSha256: this.tsconfigSha, target: String(o.target ?? ''), libs: (o.lib ?? []).map(String), allowJs: !!o.allowJs },
    };
  }

  private done(items: Citation[], t0: number): QueryResult {
    const outside = this.outsideProgram();
    return { items, coverage: { complete: outside.length === 0, outsideProgram: outside }, ms: Math.round(performance.now() - t0) };
  }

  definitions(file: string, pos: number): QueryResult {
    const t0 = performance.now();
    return this.done(this.ls.definitionsAt(this.abs(file), pos).map((d) => this.cite(d.fileName, d.start, d.end, 'definition')), t0);
  }
  implementations(file: string, pos: number): QueryResult {
    const t0 = performance.now();
    return this.done(this.ls.implementationsAt(this.abs(file), pos).map((d) => this.cite(d.fileName, d.start, d.end, 'implementation')), t0);
  }
  references(file: string, pos: number): QueryResult {
    const t0 = performance.now();
    const items: Citation[] = []; const seen = new Set<string>();
    for (const g of this.ls.referencesAt(this.abs(file), pos)) for (const r of g.references) {
      if (seen.has(`${r.fileName}:${r.start}`)) continue; seen.add(`${r.fileName}:${r.start}`);
      items.push(this.cite(r.fileName, r.start, r.end, r.isDefinition ? 'definition' : 'reference'));
    }
    return this.done(items, t0);
  }
  dispose() { this.api.close(); }
}

/** Diagnostics of a program built from compiler options and root files (of one file when `file` is given; program-wide kinds ignore it). TS 7 builds projects only from a tsconfig, so one is synthesized and served
 *  through the API's filesystem callbacks (the route typescript-go's own API tests use); every other path falls back to the real filesystem. */
export function optionsDiagnostics(dir: string, compilerOptions: Record<string, unknown>, files: string[], kinds: Array<'syntactic' | 'semantic' | 'suggestion' | 'program' | 'global'>, file?: string): Array<{ code: number; text: string }> {
  let cfg = path.join(dir, 'tsconfig.options.json'); for (let i = 1; statExists(cfg); i++) cfg = path.join(dir, `tsconfig.options.${i}.json`);
  const json = JSON.stringify({ compilerOptions, files });
  const api = new API({ cwd: dir, fs: { readFile: (p) => (p === cfg ? json : undefined), fileExists: (p) => (p === cfg ? true : undefined) } });
  try {
    const prog = api.updateSnapshot({ openProjects: [cfg] }).getProject(cfg)?.program; if (!prog) throw new Error(`no project for ${cfg}`);
    const all: Diagnostic[] = [];
    for (const k of kinds) all.push(...(k === 'syntactic' ? prog.getSyntacticDiagnostics(file) : k === 'semantic' ? prog.getSemanticDiagnostics(file) : k === 'suggestion' ? prog.getSuggestionDiagnostics(file) : k === 'program' ? prog.getProgramDiagnostics() : prog.getGlobalDiagnostics()));
    return all.map((d) => ({ code: d.code, text: d.text }));
  } finally { api.close(); }
}
function statExists(p: string) { try { statSync(p); return true; } catch { return false; } }

// ---------- citation verification (consumer side: never trust a citation, re-read the bytes) ----------
export type Verification = { status: 'verified' | 'stale' | 'mismatch' | 'unverifiable'; reason?: string };

/** Re-reads the cited bytes (at the cited commit when given, else the working tree) and checks hash + span text. */
export function verifyCitation(dir: string, c: Citation, against: 'cited-revision' | 'current-worktree'): Verification {
  let bytes: Buffer;
  try {
    bytes = against === 'cited-revision' && c.commit
      ? execFileSync('git', ['show', `${c.commit}:${c.path}`], { cwd: dir, maxBuffer: 64 * 1024 * 1024 })
      : readFileSync(path.join(dir, c.path));
  } catch (e) { return { status: 'unverifiable', reason: `cannot read ${c.path} @ ${against}: ${(e as Error).message.split('\n')[0]}` }; }
  if (sha256(bytes) !== c.contentSha256) return { status: 'stale', reason: `content hash changed for ${c.path}` };
  if (bytes.toString('utf8').slice(c.span.start, c.span.end) !== c.text) return { status: 'mismatch', reason: 'span text differs from cited text' };
  return { status: 'verified' };
}
