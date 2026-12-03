import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateCases, validateSet } from '../src/replay/replay.ts';
import type { ReplaySet } from '../src/replay/replay.ts';

test('synthetic development fixture preserves a verified cross-file regression and a clean control', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'warden-synthetic-eval-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const out = join(dir, 'fixture');
  execFileSync(process.execPath, [new URL('../scripts/build-evaluation-fixtures.ts', import.meta.url).pathname, out]);
  const set: ReplaySet = JSON.parse(readFileSync(join(out, 'set.json'), 'utf8'));
  const evidence = JSON.parse(readFileSync(join(out, 'evidence.json'), 'utf8'));
  assert.equal(set.synthetic, true);
  assert.equal(evidence.developmentOnly, true);
  assert.equal(validateSet(set), null);
  assert.equal(validateCases(set, join(out, 'repo')).some((v) => v.checks.some((c) => c.status === 'fail')), false);
  for (const [revision, expected] of [[evidence.base, 0], [evidence.head, 1], [evidence.cleanHead, 0]] as const) {
    const snapshot = join(dir, revision); mkdirSync(snapshot);
    const archive = execFileSync('git', ['-C', join(out, 'repo'), 'archive', '--format=tar', revision]);
    execFileSync('tar', ['-x', '-C', snapshot], { input: archive });
    const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;
    const result = spawnSync(process.execPath, ['--test', 'test/retry.test.cjs'], { cwd: snapshot, encoding: 'utf8', env });
    assert.equal(result.status, expected, result.stdout + result.stderr);
    assert.match(result.stdout + result.stderr, /TEMP recovery/);
  }
  assert.throws(() => execFileSync(process.execPath, [new URL('../scripts/build-evaluation-fixtures.ts', import.meta.url).pathname, out], { stdio: 'pipe' }), /EEXIST/);
});
