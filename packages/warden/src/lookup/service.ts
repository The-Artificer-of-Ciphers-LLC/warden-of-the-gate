import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { version } from 'typescript';
import { API } from 'typescript/unstable/sync';
import type { Project } from 'typescript/unstable/sync';
import type { SourceFile } from 'typescript/unstable/ast';
import { Ls } from './ts7.ts';

/** Compiler-backed code lookup (P3 `AI-lookup`), lifted from the P0 lookup proof (`proof/p0-runtime/src/lib/lookup.ts`, ADR 0004 proof record) and widened to
 *  the files a review actually touches. Three tiers, always labeled:
 *  - `precise`: the repository's own tsconfig program in the pinned TypeScript;
 *  - `inferred`: a Warden-built allowJs program over JavaScript the tsconfig does not cover (how editors serve plain JS); compiler-derived but heuristic;
 *  - `text`: bounded exact-token search for everything else (Markdown, YAML, JSON, shell, files outside both programs).
 *  It is static only: no repository code, compiler plugin, lifecycle script or project reference build ever runs, and nothing outside the snapshot is read
 *  (symlinks and paths that resolve outside it are refused). A lookup answer is evidence for a reviewer, never authority.
 *
 *  TypeScript 7 (docs/research/TYPESCRIPT-7-MIGRATION-2026-12-05.md): the compiler is the native binary behind `typescript/unstable/sync`. It builds projects
 *  only from tsconfig files, so both tiers are opened from tsconfig files Warden synthesizes and serves through the API's file-system callbacks; every
 *  other read goes through the same callbacks and is answered from the snapshot (or refused), except the pinned compiler's own lib files. */
export type Tier = 'precise' | 'inferred' | 'text';
export const TS_VERSION = version;
export const sha256 = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

const CODE_EXT = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const JS_EXT = /\.(js|jsx|mjs|cjs)$/;
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', 'vendor']);
/** The pinned compiler's own lib directory: TypeScript 7 ships its lib files in the per-platform package, next to the native binary. */
const LIB_DIR = (() => {
  const req = createRequire(fileURLToPath(import.meta.resolve('typescript/package.json')));
  return path.join(path.dirname(req.resolve(`@typescript/typescript-${process.platform}-${process.arch}/package.json`)), 'lib');
})();
/** Options the `inferred` tier compiles plain JavaScript with. TypeScript 7 removed `moduleResolution: node10` (TS5108); `bundler` is the replacement,
 *  measured against node10 in the research note above. */
export const INFERRED_OPTIONS = { allowJs: true, checkJs: false, noEmit: true, target: 'ES2022', module: 'CommonJS', moduleResolution: 'bundler',
  maxNodeModuleJsDepth: 0, skipLibCheck: true, types: [] as string[], noResolve: false, resolveJsonModule: false };
/** Overrides on the repository's own options: compiler plugins and build settings are data, never loaded or built. `references` are not inherited through
 *  `extends`, so project references stay unbuilt and unloaded. */
const PRECISE_OVERRIDES = { plugins: [] as unknown[], noEmit: true, composite: false, incremental: false, tsBuildInfoFile: null, skipLibCheck: true };

export interface Snippet { path: string; startLine: number; endLine: number; text: string }
export interface Site { path: string; line: number; col: number; tier: Tier }

/** A read-only view of one materialized revision. Paths are repository-relative with forward slashes. */
export class CodeLookup {
  readonly dir: string; readonly commit: string;
  readonly hasTsconfig: boolean; readonly tsconfigSha?: string;
  private files: string[] = [];
  private textCache = new Map<string, string | null>();
  private virtual = new Map<string, string>();
  private api?: API;
  private precise?: { ls: Ls; names: Set<string> };
  private inferred?: { ls: Ls; names: Set<string> };

  constructor(dir: string, commit: string) {
    this.dir = realpathSync(dir); this.commit = commit;
    this.walk(this.dir);
    const cfgPath = path.join(this.dir, 'tsconfig.json');
    this.hasTsconfig = this.files.includes('tsconfig.json');
    try {
      if (this.hasTsconfig) {
        this.tsconfigSha = sha256(readFileSync(cfgPath));
        const wrapper = this.virtualPath('tsconfig.warden-precise.json');
        this.virtual.set(wrapper, JSON.stringify({ extends: './tsconfig.json', compilerOptions: PRECISE_OVERRIDES }));
        const proj = this.open(wrapper);
        // An unparseable tsconfig (a JSON syntax error, TS1xxx) leaves the repository without a precise tier, as before.
        const syntax = proj.program.getConfigFileParsingDiagnostics().some((d) => d.fileName === cfgPath && d.code < 2000);
        const names = proj.rootFiles.filter((f) => this.inside(f));
        if (!syntax && names.length) this.precise = { ls: new Ls(proj), names: new Set(names) };
      }
      const js = this.files.filter((f) => JS_EXT.test(f)).map((f) => path.join(this.dir, f)).filter((f) => !this.precise?.names.has(f));
      if (js.length) {
        const cfg = this.virtualPath('tsconfig.warden-inferred.json');
        this.virtual.set(cfg, JSON.stringify({ compilerOptions: INFERRED_OPTIONS, files: js }));
        this.inferred = { ls: new Ls(this.open(cfg)), names: new Set(js) };
      }
    } catch (e) { this.dispose(); throw e; }
  }

  /** Every regular file in the snapshot (no symlinks, no skipped directories), repository-relative. */
  listFiles(): readonly string[] { return this.files; }

  /** Which tier can answer for this file. */
  tierOf(rel: string): Tier {
    const abs = path.join(this.dir, rel);
    if (this.precise?.names.has(abs)) return 'precise';
    if (this.inferred?.names.has(abs)) return 'inferred';
    return 'text';
  }

  /** File text, or null when the file is missing, too large, binary, a symlink or outside the snapshot. */
  text(rel: string): string | null { return this.read(path.join(this.dir, rel)); }

  lines(rel: string, start: number, end: number): Snippet | null {
    const t = this.text(rel); if (t === null) return null; const ls = t.split('\n');
    const s = Math.max(1, start); const e = Math.min(ls.length, end); if (s > e) return null;
    return { path: rel, startLine: s, endLine: e, text: ls.slice(s - 1, e).join('\n') };
  }

  contentSha(rel: string): string | null { const t = this.text(rel); return t === null ? null : sha256(t); }

  sourceFile(rel: string): { sf: SourceFile; tier: Tier } | null {
    const src = this.program(rel); return src ? { sf: src.sf, tier: src.tier } : null;
  }

  /** Definitions of the symbol at (line, col) inside the snapshot (library and node_modules declarations are left out). */
  definitions(rel: string, pos: number): Site[] {
    const src = this.program(rel); if (!src) return [];
    return src.ls.definitionsAt(path.join(this.dir, rel), pos).flatMap((d) => this.site(d.fileName, d.start, src.tier));
  }

  /** References to the symbol at `pos`, definitions excluded. */
  references(rel: string, pos: number, limit = Infinity): Site[] {
    const src = this.program(rel); if (!src) return [];
    const out: Site[] = []; const seen = new Set<string>();
    // TS 7 can return one reference in two groups (an alias chain TS 6 merged into one group); it is listed once, as TS 6 did.
    for (const g of src.ls.referencesAt(path.join(this.dir, rel), pos)) for (const r of g.references) {
      if (r.isDefinition || seen.has(`${r.fileName}:${r.start}`)) continue; seen.add(`${r.fileName}:${r.start}`);
      out.push(...this.site(r.fileName, r.start, src.tier)); if (out.length >= limit) return out;
    }
    return out;
  }

  /** Exact-token search over text files. `exclude` drops files (usually the changed file itself). */
  search(token: string, o: { limit?: number; exclude?: Set<string> } = {}): Site[] {
    const out: Site[] = []; const limit = o.limit ?? Infinity;
    for (const f of this.files) {
      if (o.exclude?.has(f)) continue; const t = this.text(f); if (t === null) continue;
      let i = t.indexOf(token);
      while (i >= 0) {
        const lc = lineCol(t, i); out.push({ path: f, line: lc.line, col: lc.col, tier: 'text' });
        if (out.length >= limit) return out;
        i = t.indexOf(token, i + token.length);
      }
    }
    return out;
  }

  /** Stops the compiler process. Every CodeLookup must be disposed. */
  dispose() { const api = this.api; this.api = undefined; this.precise = undefined; this.inferred = undefined; api?.close(); }

  // ---------- internals ----------
  private program(rel: string): { sf: SourceFile; ls: Ls; tier: Tier } | null {
    const abs = path.join(this.dir, rel); const tier = this.tierOf(rel); const prog = tier === 'precise' ? this.precise : tier === 'inferred' ? this.inferred : undefined;
    const sf = prog?.ls.sourceFile(abs); return sf && prog ? { sf, ls: prog.ls, tier } : null;
  }

  private open(cfg: string): Project {
    this.api ??= new API({ cwd: this.dir, fs: this.fsCallbacks() });
    const proj = this.api.updateSnapshot({ openProjects: [cfg] }).getProject(cfg);
    if (!proj) throw new Error(`TypeScript did not open ${path.basename(cfg)}`);
    return proj;
  }

  /** A path for a Warden-synthesized tsconfig in the snapshot root that no snapshot file uses. */
  private virtualPath(name: string): string {
    let n = name; for (let i = 1; this.files.includes(n) || this.virtual.has(path.join(this.dir, n)); i++) n = name.replace(/\.json$/, `.${i}.json`);
    return path.join(this.dir, n);
  }

  /** The containment boundary as TypeScript 7 file-system callbacks: snapshot files are answered from the snapshot view (no symlinks, nothing resolving outside),
   *  the pinned lib directory falls through to the real file system (`undefined`), everything else does not exist (`null`/`false`/empty). */
  private fsCallbacks() {
    const lib = (f: string) => path.resolve(f).startsWith(LIB_DIR + path.sep);
    const isRoot = (d: string) => path.resolve(d) === this.dir;
    return {
      readFile: (f: string): string | null | undefined => this.virtual.get(path.resolve(f)) ?? (this.inside(f) ? this.read(f) : lib(f) ? undefined : null),
      fileExists: (f: string): boolean | undefined => (this.virtual.has(path.resolve(f)) ? true : this.inside(f) ? this.read(f) !== null : lib(f) ? undefined : false),
      directoryExists: (d: string): boolean | undefined => (isRoot(d) || (this.inside(d) && lstatSync(d).isDirectory()) ? true : lib(d) || path.resolve(d) === LIB_DIR ? undefined : false),
      getAccessibleEntries: (d: string) => {
        if (lib(d) || path.resolve(d) === LIB_DIR) return undefined;
        const files: string[] = []; const directories: string[] = [];
        if (isRoot(d) || this.inside(d)) {
          try {
            for (const n of readdirSync(d).sort()) {
              const f = path.join(d, n); if (!this.inside(f)) continue; const st = lstatSync(f);
              if (st.isDirectory()) directories.push(n); else if (st.isFile()) files.push(n);
            }
          } catch { /* unreadable: empty */ }
          if (isRoot(d)) for (const v of this.virtual.keys()) if (path.dirname(v) === this.dir) files.push(path.basename(v));
        }
        return { files, directories };
      },
      realpath: (p: string): string | undefined => (lib(p) ? undefined : path.resolve(p)),
    };
  }

  private site(fileName: string, start: number, tier: Tier): Site[] {
    if (!this.inside(fileName)) return []; const rel = path.relative(this.dir, fileName).split(path.sep).join('/');
    if (rel.split('/').some((s) => SKIP_DIRS.has(s))) return [];
    const t = this.text(rel); if (t === null) return []; const lc = lineCol(t, start); return [{ path: rel, line: lc.line, col: lc.col, tier }];
  }

  private inside(p: string): boolean {
    const abs = path.resolve(p); if (abs !== this.dir && !abs.startsWith(this.dir + path.sep)) return false;
    try { if (lstatSync(abs).isSymbolicLink()) return false; return realpathSync(abs).startsWith(this.dir + path.sep); } catch { return false; }
  }

  private read(abs: string): string | null {
    if (this.textCache.has(abs)) return this.textCache.get(abs)!;
    let v: string | null = null;
    if (this.inside(abs)) {
      try { const st = lstatSync(abs); if (st.isFile()) { const b = readFileSync(abs); if (!b.subarray(0, 8000).includes(0)) v = b.toString('utf8'); } } catch { v = null; }
    }
    this.textCache.set(abs, v); return v;
  }

  private walk(d: string) {
    for (const n of readdirSync(d).sort()) {
      if (SKIP_DIRS.has(n)) continue; const f = path.join(d, n); const st = lstatSync(f);
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) this.walk(f); else if (st.isFile()) this.files.push(path.relative(this.dir, f).split(path.sep).join('/'));
    }
  }
}

export function lineCol(text: string, offset: number): { line: number; col: number } {
  let line = 1, last = -1; for (let i = 0; i < offset && i < text.length; i++) if (text.charCodeAt(i) === 10) { line++; last = i; }
  return { line, col: offset - last };
}
export const isCode = (p: string) => CODE_EXT.test(p);
