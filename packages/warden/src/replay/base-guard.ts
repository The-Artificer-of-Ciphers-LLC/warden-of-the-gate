import { git } from '../git/workspace.ts';

/** Restart plan row 8 (ADR 0028/0029, PRD [D] date cut): any context built for a replay case is limited to that case's base commit. A commit that contains the fix (the case's
 *  head) or comes after it would leak the answer. Cases carry `base`/`head` (`ReviewCase`, `TriageCase`). Throws; never guesses. */
export interface CaseRefs { base?: string; head?: string }
/** `git merge-base --is-ancestor` exits 1 for "no"; git() throws on any failure, so a throw reads as false (callers check the commits exist first). */
function isAncestor(dir: string, a: string, b: string) { try { git(dir, ['merge-base', '--is-ancestor', a, b]); return true; } catch { return false; } }
function known(dir: string, c: string) { try { git(dir, ['cat-file', '-e', `${c}^{commit}`]); return true; } catch { return false; } }
export function assertContextCommit(dir: string, c: CaseRefs, commit: string): void {
  if (!c.base) throw new Error('replay context refused: the case has no base commit to limit it to');
  if (!known(dir, commit)) throw new Error(`replay context refused: unknown commit ${commit.slice(0, 12)}`);
  if (c.head && known(dir, c.head) && isAncestor(dir, c.head, commit)) throw new Error(`replay context refused: commit ${commit.slice(0, 12)} contains the fix (it is the case head ${c.head.slice(0, 12)} or a descendant of it)`);
  if (!known(dir, c.base)) throw new Error(`replay context refused: unknown base commit ${c.base.slice(0, 12)}`);
  if (!isAncestor(dir, commit, c.base)) throw new Error(`replay context refused: commit ${commit.slice(0, 12)} is not an ancestor of the case base ${c.base.slice(0, 12)}`);
}
/** Wrap any context builder: it runs only for a commit the guard accepts. */
export function guardContextBuilder<T>(dir: string, c: CaseRefs, build: (commit: string) => T): (commit: string) => T {
  return (commit) => { assertContextCommit(dir, c, commit); return build(commit); };
}
