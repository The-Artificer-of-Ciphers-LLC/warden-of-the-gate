import { test } from 'node:test';
import assert from 'node:assert/strict';
import { citationProblem } from '../src/triage/snapshot.ts';

// #112 (repair prompts): the citation check accepts what resolves, and says what is valid when it does not.
test('citationProblem accepts a file with no extension, a ./repo/ or repo/ prefix, and ranges', () => {
  const idx = new Map([['gsd-core/bin/gsd_run', 12], ['gsd-core/bin/gsd-tools.cjs', 50], ['agents/a.md', 300]]);
  assert.equal(citationProblem("gsd-core/bin/gsd_run:2-7 — header: 'Claude Code runs each block in a separate process'", idx), null, 'an extensionless file that exists');
  assert.equal(citationProblem('gsd-core/bin/gsd_run:3 — header', idx), null);
  assert.equal(citationProblem('repo/gsd-core/bin/gsd-tools.cjs:5', idx), null);
  assert.equal(citationProblem('./repo/gsd-core/bin/gsd-tools.cjs:5-9', idx), null);
  assert.equal(citationProblem('agents/a.md:249 and :325 — both calls', idx), null);
  assert.match(citationProblem('gsd-core/bin/gsd_run:99 — header', idx)!, /past the end of the file \(12 lines\)/);
  assert.match(citationProblem('gsd-core/bin/gone — an extensionless file that is not there', idx)!, /gsd-core\/bin\/gone is not in the repository snapshot/, 'a missing extensionless path at the start is named as missing, not as "no path"');
  assert.match(citationProblem('the gsd_run helper in prose, with a and/or b', idx)!, /names no path/, 'prose with a slash is not a path');
});

test('a citation that is not in the snapshot is told the valid form and the files that do exist under that name', () => {
  const idx = new Map([['commands/gsd/plan-phase.md', 10], ['gsd-core/workflows/plan-phase.md', 10], ['gsd-core/bin/gsd-tools.cjs', 50], ['Docs/Readme.md', 3]]);
  const bare = citationProblem('plan-phase.md:3', idx)!;
  assert.match(bare, /citation plan-phase\.md is not in the repository snapshot; a citation names a file of the repository snapshot by its path from the repository root/);
  assert.match(bare, /Files with that name are: commands\/gsd\/plan-phase\.md, gsd-core\/workflows\/plan-phase\.md/, 'every candidate is listed');
  assert.match(citationProblem('bin/gsd-tools.cjs:1', idx)!, /The file with that name is: gsd-core\/bin\/gsd-tools\.cjs/, 'a path tail finds its file');
  assert.match(citationProblem('docs/readme.md:1', idx)!, /Docs\/Readme\.md/, 'a difference of case is named, not accepted');
  const none = citationProblem('.planning/state.json:1', idx)!;
  assert.match(none, /No file of the snapshot has that name/); assert.match(none, /reporter-claim or observation/);
});
