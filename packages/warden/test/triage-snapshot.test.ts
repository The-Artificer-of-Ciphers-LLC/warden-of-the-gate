import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildOrientation, citationProblem, snapshotIndex } from '../src/triage/snapshot.ts';
import { incomplete } from '../src/triage/schema.ts';
import type { TriageOutput } from '../src/triage/schema.ts';

function repo(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'warden-snap-'));
  for (const [p, body] of Object.entries(files)) { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), body); }
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}
const bug = (detail: string): TriageOutput => ({ kind: 'bug', outcome: 'likely-bug', summary: 's', severity: 'major', risk: 'low', evidence: [{ kind: 'citation', detail }] });

test('snapshotIndex maps repository paths to line counts and skips .git and node_modules', (t) => {
  const r = repo({ 'src/a.ts': 'one\ntwo\nthree\n', 'README.md': '# T\n', '.git/HEAD': 'x', 'node_modules/p/i.js': 'x' }); t.after(r.cleanup);
  const idx = snapshotIndex(r.dir);
  assert.deepEqual([...idx.entries()].sort(), [['README.md', 1], ['src/a.ts', 3]]);
});

test('citationProblem: a cited path and line must resolve in the snapshot', () => {
  const idx = new Map([['src/a.ts', 3], ['docs/x.md', 10]]);
  assert.equal(citationProblem('src/a.ts:2 swallows the error', idx), null);
  assert.equal(citationProblem('see ./src/a.ts and docs/x.md:10', idx), null);
  assert.equal(citationProblem('src/a.ts:1-3', idx), null);
  assert.match(citationProblem('src/missing.ts:2 does it', idx)!, /src\/missing\.ts is not in the repository snapshot/);
  assert.match(citationProblem('src/a.ts:4 does it', idx)!, /src\/a\.ts:4 is past the end of the file \(3 lines\)/);
  assert.match(citationProblem('src/a.ts:0', idx)!, /line 0/);
  assert.match(citationProblem('the handler swallows the error', idx)!, /names no path/);
  assert.match(citationProblem('src/a.ts:2 and lib/gone.ts', idx)!, /lib\/gone\.ts/);   // every cited path must resolve, not just one
});

test('incomplete() checks citation evidence against the snapshot only when one exists', () => {
  const idx = new Map([['src/a.ts', 3]]);
  assert.equal(incomplete(bug('src/a.ts:2'), { snapshot: idx }), null);
  assert.match(incomplete(bug('src/nope.ts:2'), { snapshot: idx })!, /not in the repository snapshot/);
  assert.equal(incomplete(bug('src/nope.ts:2')), null);   // no snapshot: nothing to resolve against
  const mixed: TriageOutput = { ...bug('src/a.ts:1'), evidence: [{ kind: 'reporter-claim', detail: 'crashes (no path here)' }, { kind: 'citation', detail: 'src/a.ts:1' }] };
  assert.equal(incomplete(mixed, { snapshot: idx }), null);   // only citation items are checked
});

test('buildOrientation: top-level layout, README headings and convention-file paths, built without a model', (t) => {
  const r = repo({ 'README.md': '# Project\ntext\n## Install\n```\n# not a heading\n```\n### Use\n', 'AGENTS.md': 'a', 'CLAUDE.md': 'c', 'docs/README.md': 'idx', 'src/a.ts': 'x', 'package.json': '{}', '.git/HEAD': 'x' }); t.after(r.cleanup);
  const o = buildOrientation(r.dir);
  assert.match(o, /^REPOSITORY ORIENTATION/);
  assert.match(o, /docs\/\n/); assert.match(o, /src\/\n/); assert.match(o, /package\.json\n/); assert.doesNotMatch(o, /\.git/);
  assert.match(o, /# Project\n/); assert.match(o, /## Install\n/); assert.match(o, /### Use\n/); assert.doesNotMatch(o, /not a heading/);
  assert.match(o, /AGENTS\.md/); assert.match(o, /CLAUDE\.md/); assert.match(o, /docs\/README\.md/); assert.doesNotMatch(o, /REVIEW\.md/);   // absent files are not listed
  assert.equal(buildOrientation(r.dir), o);   // deterministic
});
