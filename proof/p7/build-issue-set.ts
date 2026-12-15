// Builds a LOCAL build-replay set (src/replay/build.ts) from the references in candidates/build-issues.json. The set holds third-party issue text (the source repository
// has no license), so it is written OUTSIDE this repository and never committed.
// Usage: node --experimental-strip-types proof/p7/build-issue-set.ts --lookup-clone /abs/clone --out /abs/path/build-set.json [--curated-by NAME] [--only ISSUE[,ISSUE]]
// Each case is the issue AS FILED (title and body; no labels or comments, which can carry the later diagnosis or a link to the fix) at the fix commit's first parent.
// Its hidden checks are the test files the fix added or changed (fixtures included); the files the check runs are the ones named like tests (*.test.* / *.spec.*).
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { isTestPath } from '../../packages/warden/src/verify/frozen.ts';
const arg = (k: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : undefined; };
const out = arg('out'); const clone = arg('lookup-clone'); if (!out || !clone) throw new Error('--out and --lookup-clone are required');
const repoRoot = resolve(new URL('../..', import.meta.url).pathname);
if (!relative(repoRoot, resolve(out)).startsWith('..')) throw new Error('refusing to write the set inside the repository: it contains third-party text');
const refs = JSON.parse(readFileSync(new URL('./candidates/build-issues.json', import.meta.url), 'utf8')) as { repository: string; repo: { testPaths?: string[] } & Record<string, unknown>; cases: Array<{ issue: number; fix: string }> };
const only = arg('only')?.split(',').map(Number);
const git = (a: string[]) => execFileSync('git', ['-C', clone, ...a], { encoding: 'utf8', maxBuffer: Infinity });
const gh = (path: string) => JSON.parse(execFileSync('gh', ['api', path], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
const globs = refs.repo.testPaths;
const cases = refs.cases.filter((r) => !only || only.includes(r.issue)).map((r) => {
  const parents = git(['rev-list', '--parents', '-n', '1', r.fix]).trim().split(' ').slice(1); if (parents.length !== 1) throw new Error(`fix ${r.fix} of #${r.issue} is not a single-parent commit`);
  const changed = git(['diff', '--name-status', '--no-renames', parents[0], r.fix]).split('\n').filter(Boolean).map((l) => l.split('\t')).filter(([s]) => s !== 'D').map(([, p]) => p);
  const hidden = changed.filter((p) => isTestPath(p, globs)); const run = hidden.filter((p) => isTestPath(p, ['*.test.*', '*.spec.*']));
  const it = gh(`repos/${refs.repository}/issues/${r.issue}`) as { title: string; body: string | null };
  return { id: `issue-${r.issue}`, kind: 'build', issue: r.issue, title: it.title, body: it.body ?? '', base: parents[0], fix: git(['rev-parse', r.fix]).trim(), hidden, run };
});
const curatedBy = arg('curated-by') ?? 'agent-decided';
mkdirSync(dirname(resolve(out)), { recursive: true });
writeFileSync(out, JSON.stringify({ name: `${refs.repository} build replay`, curatedBy, kind: 'build', repo: refs.repo, cases }, null, 2));
process.stdout.write(`wrote ${cases.length} case(s) to ${out}: ${cases.map((c) => `${c.id} (${c.run.length} test file(s))`).join(', ')}\n`);
