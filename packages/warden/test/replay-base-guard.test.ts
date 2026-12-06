import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { git } from '../src/git/workspace.ts';
import { assertContextCommit, guardContextBuilder } from '../src/replay/base-guard.ts';

// Restart plan row 8 (ADR 0028/0029, PRD [D] date cut): context built for a replay case is limited to the case's base commit. A commit that contains the fix
// (the case's head) or comes after it must be refused. No history builder exists yet; any future one is wrapped with guardContextBuilder.
function repo(t: { after: (f: () => void) => void }) {
  const dir = mkdtempSync(join(tmpdir(), 'warden-guard-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  git(dir, ['init', '-q', '-b', 'main']); git(dir, ['config', 'user.email', 't@e.x']); git(dir, ['config', 'user.name', 't']); git(dir, ['config', 'commit.gpgsign', 'false']);
  const commit = (name: string) => { writeFileSync(join(dir, 'f.txt'), name); git(dir, ['add', '.']); git(dir, ['commit', '-q', '-m', name]); return git(dir, ['rev-parse', 'HEAD']).trim(); };
  const old = commit('old'); const base = commit('base'); const head = commit('fix'); const later = commit('later');
  git(dir, ['checkout', '-q', '-b', 'side', base]); const side = commit('side'); git(dir, ['checkout', '-q', 'main']);
  return { dir, old, base, head, later, side };
}
test('the base commit and its ancestors are allowed', (t) => {
  const r = repo(t); for (const c of [r.base, r.old]) assert.doesNotThrow(() => assertContextCommit(r.dir, { base: r.base, head: r.head }, c));
});
test('the fix commit, a descendant of it, or a commit that is not an ancestor of base is refused', (t) => {
  const r = repo(t);
  assert.throws(() => assertContextCommit(r.dir, { base: r.base, head: r.head }, r.head), /contains the fix|descendant/i);
  assert.throws(() => assertContextCommit(r.dir, { base: r.base, head: r.head }, r.later), /contains the fix|descendant/i);
  assert.throws(() => assertContextCommit(r.dir, { base: r.base, head: r.head }, r.side), /not an ancestor of the case base/i);
});
test('a case without a base, or a commit that does not exist, is refused rather than guessed', (t) => {
  const r = repo(t);
  assert.throws(() => assertContextCommit(r.dir, { head: r.head }, r.old), /no base/i);
  assert.throws(() => assertContextCommit(r.dir, { base: r.base }, 'f'.repeat(40)), /unknown commit/i);
});
test('a triage case (base only) allows the base and refuses anything later', (t) => {
  const r = repo(t); assert.doesNotThrow(() => assertContextCommit(r.dir, { base: r.base }, r.base)); assert.throws(() => assertContextCommit(r.dir, { base: r.base }, r.later), /not an ancestor of the case base/i);
});
test('guardContextBuilder runs the builder only after the check passes', (t) => {
  const r = repo(t); const seen: string[] = []; const build = guardContextBuilder(r.dir, { base: r.base, head: r.head }, (commit: string) => { seen.push(commit); return `ctx@${commit}`; });
  assert.equal(build(r.base), `ctx@${r.base}`); assert.throws(() => build(r.head)); assert.throws(() => build(r.later)); assert.deepEqual(seen, [r.base]);
});
