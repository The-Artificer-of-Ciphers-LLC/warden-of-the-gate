import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { git } from '../git/workspace.ts';

/** Repository dependencies for the trusted executor (ADR 0005: per repository, no repository-specific code). Checks run inside the boundary with no network,
 *  so a repository's declared dependencies are installed BEFORE, by the operator, outside the boundary: from the lockfile at the trusted base revision only,
 *  with install scripts off, once per (lockfile, Node version) in a cache. Each fresh workspace then gets a link to that install, and the link is excluded in the
 *  workspace's own git metadata so it never shows as a change, a test or a patch. The cache directory must be readable inside the boundary (`readonlyPaths`).
 *  Today one ecosystem is recognised: npm (package-lock.json or npm-shrinkwrap.json). A repository without a recognised lockfile is left as it is and says so. */
export interface DepsPrep { ecosystem: 'npm'; key: string; dir: string }
export interface DepsCache { root: string; /** The operator's npm, run outside the boundary. Default: `npm` on PATH. */ npm?: string; /** Test seam: replaces the install command. */ install?: (dir: string) => void }

const LOCKS = ['package-lock.json', 'npm-shrinkwrap.json'];

/** Installs (or reuses) the dependencies declared at `baseSha` of `source`. Returns null when the repository declares none Warden recognises. */
export function prepareDeps(source: string, baseSha: string, cache: DepsCache): { prep: DepsPrep | null; note: string } {
  const lock = LOCKS.find((f) => has(source, baseSha, f));
  if (!lock) return { prep: null, note: 'no recognised lockfile at the base revision: no dependencies were installed' };
  const text = git(source, ['show', `${baseSha}:${lock}`]);
  const key = createHash('sha256').update(`${process.version}\n${lock}\n${text}`).digest('hex').slice(0, 24);
  const dir = join(cache.root, `npm-${key}`); const done = join(dir, '.warden-installed');
  if (existsSync(done)) return { prep: { ecosystem: 'npm', key, dir }, note: `dependencies reused (npm, ${lock} ${key})` };
  // The install runs in a plain copy of the base tree (git archive: no hooks, no repository config), so workspaces and file: dependencies resolve as at the base.
  const tmp = `${dir}.tmp-${process.pid}`; rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
  const tar = execFileSync('git', ['-C', source, 'archive', '--format=tar', baseSha], { maxBuffer: Infinity }); execFileSync('tar', ['-x', '-C', tmp], { input: tar });
  if (cache.install) cache.install(tmp);
  else execFileSync(cache.npm ?? 'npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: tmp, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: Infinity });
  writeFileSync(join(tmp, '.warden-installed'), `${lock} ${key}\n`); rmSync(dir, { recursive: true, force: true }); renameSync(tmp, dir);
  return { prep: { ecosystem: 'npm', key, dir }, note: `dependencies installed (npm ci --ignore-scripts, ${lock} ${key})` };
}
const has = (source: string, rev: string, path: string) => git(source, ['ls-tree', '--name-only', rev, '--', path], { allowFail: true }).trim() === path;

/** Links a prepared install into a fresh workspace and hides the link from git. Called on every checkout the executor runs checks in. */
export function linkDeps(ws: string, prep: DepsPrep): void {
  const link = join(ws, 'node_modules'); if (existsSync(link) || isLink(link)) return;   // a repository that commits node_modules keeps its own
  symlinkSync(join(prep.dir, 'node_modules'), link, 'dir');
  const ex = join(ws, '.git', 'info', 'exclude'); mkdirSync(join(ws, '.git', 'info'), { recursive: true });
  const cur = existsSync(ex) ? readFileSync(ex, 'utf8') : ''; if (!/^\/node_modules$/m.test(cur)) appendFileSync(ex, `${cur && !cur.endsWith('\n') ? '\n' : ''}/node_modules\n`);
}
const isLink = (p: string) => { try { return lstatSync(p).isSymbolicLink(); } catch { return false; } };
