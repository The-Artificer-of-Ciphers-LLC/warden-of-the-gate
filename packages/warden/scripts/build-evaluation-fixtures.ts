import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { diffLines } from '../src/review/findings.ts';

const out = process.argv[2];
if (!out) throw new Error('usage: node scripts/build-evaluation-fixtures.ts NEW_DIRECTORY');
const root = resolve(out);
mkdirSync(root);
const repo = join(root, 'repo');
mkdirSync(repo);
const git = (args: string[], date?: string) => execFileSync('git', ['-C', repo, '-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', ...args], {
  encoding: 'utf8',
  env: { ...process.env, GIT_AUTHOR_NAME: 'Warden Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_NAME: 'Warden Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid', ...(date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {}) },
}).trim();
const write = (path: string, text: string) => writeFileSync(join(repo, path), text);
const commit = (subject: string, date: string) => {
  git(['add', '.']);
  git(['commit', '-qm', subject], date);
  return git(['rev-parse', 'HEAD']);
};
const test = (expected: 'pass' | 'fail') => {
  const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, ['--test', 'test/retry.test.cjs'], { cwd: repo, encoding: 'utf8', env });
  if (result.error) throw result.error;
  const output = result.stdout + result.stderr;
  if (expected === 'pass' ? result.status !== 0 : result.status !== 1 || !output.includes('TEMP recovery')) {
    throw new Error(`synthetic ${expected} check did not produce the expected result (exit ${result.status}):\n${output}`);
  }
  return { exit: result.status, outputSha256: createHash('sha256').update(output).digest('hex') };
};
const patch = (base: string, head: string, path: string) => {
  const diff = git(['diff', '--no-ext-diff', '--no-color', '--unified=3', base, head, '--', path]);
  const start = diff.indexOf('@@');
  if (start < 0) throw new Error(`no patch for ${path}`);
  return diff.slice(start);
};

git(['init', '-q']);
mkdirSync(join(repo, 'src')); mkdirSync(join(repo, 'test'));
const good = `'use strict';
function run(operation) {
  try { return operation(); }
  catch (error) {
    if (error.code !== 'TEMP') throw error;
    return operation();
  }
}
module.exports = { run };
`;
const broken = `'use strict';
function run(operation) {
  return operation();
}
module.exports = { run };
`;
write('src/retry.cjs', good);
write('src/task.cjs', `'use strict';
const { run } = require('./retry.cjs');
module.exports = (operation) => run(operation);
`);
write('test/retry.test.cjs', `'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const execute = require('../src/task.cjs');
test('TEMP recovery', () => {
  let calls = 0;
  const result = execute(() => {
    if (++calls === 1) throw Object.assign(new Error('transient'), { code: 'TEMP' });
    return 'saved';
  });
  assert.equal(result, 'saved');
  assert.equal(calls, 2);
});
test('unrelated errors are not retried', () => {
  let calls = 0;
  assert.throws(() => execute(() => { calls++; throw Object.assign(new Error('denied'), { code: 'DENIED' }); }), /denied/);
  assert.equal(calls, 1);
});
`);
const base = commit('Synthetic base', '2020-01-01T00:00:00Z');
const baseCheck = test('pass');
write('src/retry.cjs', broken);
const head = commit('Synthetic retry change', '2020-01-01T00:01:00Z');
const headCheck = test('fail');
write('src/retry.cjs', good);
const restored = commit('Restore synthetic base', '2020-01-01T00:02:00Z');
write('README.md', '# Synthetic task\n\nThis fixture exercises a retry helper and its caller.\n');
const cleanHead = commit('Describe synthetic task', '2020-01-01T00:03:00Z');
const cleanCheck = test('pass');
const defectPatch = patch(base, head, 'src/retry.cjs');
const defectLine = [...diffLines(defectPatch)].find(([, text]) => text.trim() === 'return operation();')?.[0];
if (!defectLine) throw new Error('the synthetic defect line was not found in the diff');
const set = {
  name: 'synthetic-evidence-development', curatedBy: 'synthetic fixture; not a maintainer', synthetic: true,
  cases: [
    { id: 'retry-regression', kind: 'review', title: 'Simplify retry helper', base, head, files: [{ path: 'src/retry.cjs', status: 'modified', patch: defectPatch }], expect: { mustFind: [{ path: 'src/retry.cjs', lineMin: defectLine, lineMax: defectLine }] } },
    { id: 'readme-control', kind: 'review', title: 'Describe the task', base: restored, head: cleanHead, files: [{ path: 'README.md', status: 'added', patch: patch(restored, cleanHead, 'README.md') }], expect: { clean: true } },
    { id: 'transient-issue', kind: 'triage', title: 'Temporary failures are no longer retried', body: 'Calling the task fails when the first operation throws TEMP even though a second call succeeds. Expected: retry once for TEMP; unrelated errors should still surface.', base: head, expect: { kind: 'bug', outcome: 'likely-bug' } },
    { id: 'vague-control', kind: 'triage', title: 'Task stopped working', body: 'The task does not work. I have no details about the operation or the failure.', base, expect: { kind: ['bug', 'enhancement', 'feature', 'question', 'other'], outcome: 'needs-info' } },
  ],
};
const json = JSON.stringify(set, null, 2) + '\n';
writeFileSync(join(root, 'set.json'), json);
writeFileSync(join(root, 'evidence.json'), JSON.stringify({ developmentOnly: true, setSha256: createHash('sha256').update(JSON.stringify(set)).digest('hex'), base, head, restored, cleanHead, checks: { base: baseCheck, head: headCheck, clean: cleanCheck }, note: 'Original synthetic controls; expected behavior was authored with the fixture, not independently adjudicated.' }, null, 2) + '\n');
console.log(`Created synthetic development fixture at ${root}`);
