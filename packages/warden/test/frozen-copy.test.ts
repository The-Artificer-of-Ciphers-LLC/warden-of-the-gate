import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freezeTests, overlayFrozen, snapshotFrozen, verifyFrozen } from '../src/verify/frozen.ts';

/** ADR 0014 layer 2: the executor runs its OWN copy of the frozen tests, taken at the freeze. */
const fixture = (t: { after: (f: () => void) => void }) => {
  const root = mkdtempSync(join(tmpdir(), 'warden-fcopy-')); t.after(() => rmSync(root, { recursive: true, force: true }));
  const ws = join(root, 'ws'); mkdirSync(join(ws, 'test/deep'), { recursive: true }); writeFileSync(join(ws, 'test/a.test.js'), 'A\n'); writeFileSync(join(ws, 'test/deep/b.test.js'), 'B\n'); writeFileSync(join(ws, 'src.js'), 'code\n');
  const frozen = freezeTests(ws, ['test/a.test.js', 'test/deep/b.test.js'], 'abc1234'); const copy = snapshotFrozen(ws, frozen, join(root, 'frozen'));
  const stage = (): string => { const d = join(root, `stage-${Math.random().toString(36).slice(2)}`); mkdirSync(d, { recursive: true }); return d; };
  return { root, ws, frozen, copy, stage };
};

test('the copy holds exactly the frozen bytes outside the workspace, and a later edit of the workspace does not reach it', (t) => {
  const f = fixture(t); assert.deepEqual(f.copy.files, ['test/a.test.js', 'test/deep/b.test.js']); assert.deepEqual(verifyFrozen(f.copy.dir, f.frozen), []);
  writeFileSync(join(f.ws, 'test/a.test.js'), 'EDITED\n'); rmSync(join(f.ws, 'test/deep'), { recursive: true });
  assert.equal(readFileSync(join(f.copy.dir, 'test/a.test.js'), 'utf8'), 'A\n'); assert.equal(readFileSync(join(f.copy.dir, 'test/deep/b.test.js'), 'utf8'), 'B\n');
  assert.equal(verifyFrozen(f.ws, f.frozen).length, 2, 'the workspace copy now differs from the record; the executor copy still matches it');
});

test('a copy is refused when the workspace already differs from the record', (t) => {
  const f = fixture(t); writeFileSync(join(f.ws, 'test/a.test.js'), 'EDITED\n');
  assert.throws(() => snapshotFrozen(f.ws, f.frozen, join(f.root, 'again')), /cannot copy the frozen tests: test\/a\.test\.js modified/);
});

test('the overlay puts the frozen files back over whatever is there: edited, deleted, replaced by a symlink, or under a directory that became a symlink; nothing is written through a link', (t) => {
  const f = fixture(t); const outside = join(f.root, 'outside'); mkdirSync(outside); writeFileSync(join(outside, 'target.js'), 'OUTSIDE\n'); writeFileSync(join(outside, 'b.test.js'), 'OUTSIDE-B\n');
  const d = f.stage(); mkdirSync(join(d, 'test'), { recursive: true });
  writeFileSync(join(d, 'test/a.test.js'), 'EDITED\n');                    // edited
  symlinkSync(outside, join(d, 'test/deep'));                            // the directory became a symlink to somewhere else
  overlayFrozen(f.copy, d);
  assert.equal(readFileSync(join(d, 'test/a.test.js'), 'utf8'), 'A\n'); assert.equal(readFileSync(join(d, 'test/deep/b.test.js'), 'utf8'), 'B\n'); assert.ok(!lstatSync(join(d, 'test/deep')).isSymbolicLink());
  assert.equal(readFileSync(join(outside, 'b.test.js'), 'utf8'), 'OUTSIDE-B\n', 'the symlink target was not written through');
  const e = f.stage(); mkdirSync(join(e, 'test/deep'), { recursive: true }); symlinkSync(join(outside, 'target.js'), join(e, 'test/a.test.js')); writeFileSync(join(e, 'test/deep/b.test.js'), 'X\n');   // a file replaced by a symlink; the other edited
  overlayFrozen(f.copy, e); assert.equal(readFileSync(join(e, 'test/a.test.js'), 'utf8'), 'A\n'); assert.ok(!lstatSync(join(e, 'test/a.test.js')).isSymbolicLink()); assert.equal(readFileSync(join(outside, 'target.js'), 'utf8'), 'OUTSIDE\n');
  const g = f.stage(); overlayFrozen(f.copy, g); assert.ok(existsSync(join(g, 'test/deep/b.test.js')), 'deleted files come back, with their directories');   // nothing was there at all
});
