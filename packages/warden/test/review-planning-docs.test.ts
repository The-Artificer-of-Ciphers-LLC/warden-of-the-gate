import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planningDocBlocks, planningDocFindings, planningDocs } from '../src/review/planning-docs.ts';
import { isScanFinding } from '../src/review/test-scan.ts';

/** PRD section 5 Implement [S], decided 2026-11-26: factory PRs add no planning or design documents unless the issue asks for them; adding them is scope expansion. Only ADDED files count: a changed existing doc is not new planning. */
const add = (path: string) => ({ path, status: 'added', patch: '@@ -0,0 +1 @@\n+text' });

test('planning and design documents are recognised by name and by folder; ordinary docs, source and changed files are not', () => {
  const yes = ['PLAN.md', 'IMPLEMENTATION_PLAN.md', 'docs/plans/auth.md', 'docs/design/cache.md', 'DESIGN.md', '.planning/ROADMAP.md', 'docs/adr/0042-cache.md', 'notes/TODO.md', 'docs/auth-design.md', 'rfcs/0001-x.md', 'specs/login.md', 'PROPOSAL.md'];
  const no = ['README.md', 'CHANGELOG.md', 'docs/usage.md', 'docs/api/reference.md', 'src/plan.ts', 'src/design/render.ts', 'test/plan.test.ts', 'docs/guide/designing-tests.png'];
  assert.deepEqual(planningDocs(yes.map(add)), yes); assert.deepEqual(planningDocs(no.map(add)), []);
  assert.deepEqual(planningDocs([{ path: 'PLAN.md', status: 'modified', patch: '@@ -1 +1 @@\n-a\n+b' }]), [], 'an existing file is not new planning');
});

test('a factory PR that adds a planning doc gets a major scan finding unless the issue asked for it; a contributor PR is not this check\'s business', () => {
  const files = [add('PLAN.md'), { path: 'src/a.ts', status: 'modified', patch: '@@ -1 +1 @@\n-a\n+b' }];
  const f = planningDocFindings(files, { factory: true, asked: false });
  assert.equal(f.length, 1); assert.equal(f[0].severity, 'major'); assert.equal(f[0].path, 'PLAN.md'); assert.ok(isScanFinding(f[0])); assert.match(f[0].rationale, /scope expansion/i);
  assert.deepEqual(planningDocFindings(files, { factory: true, asked: true }), []);
  assert.deepEqual(planningDocFindings(files, { factory: false, asked: false }), []);
  assert.deepEqual(planningDocFindings([add('docs/usage.md')], { factory: true, asked: false }), []);
});

test('the merge-gate reason names the files and says why; none when nothing applies', () => {
  const r = planningDocBlocks([add('PLAN.md'), add('docs/design/x.md')]); assert.equal(r.length, 1); assert.match(r[0], /factory pull request adds planning or design documents/); assert.match(r[0], /PLAN\.md, docs\/design\/x\.md/); assert.match(r[0], /scope expansion/);
  assert.deepEqual(planningDocBlocks([add('docs/usage.md')]), []);
});
