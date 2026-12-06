// W-32 proof (issue #92): drive Warden's mutation check against a REAL Stryker install (tap-runner, node:test).
// Two runs per scenario: UNCONTAINED (Stryker spawned directly with the argument Warden builds; its report judged by Warden's evaluateReport)
// and CONTAINED (Warden's own runMutation, inside the Seatbelt boundary). Run: `npm install && node run.ts` here (macOS, Node 26).
// It writes results/stryker-run.json. Evidence, not a product module.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { changedLines, evaluateReport, mutateArg, runMutation } from '../../packages/warden/src/verify/mutation.ts';

const here = dirname(fileURLToPath(import.meta.url));
const nodeModules = realpathSync(join(here, 'node_modules'));
const stryker = join(nodeModules, '@stryker-mutator', 'core', 'bin', 'stryker.js');
const version = (JSON.parse(readFileSync(join(nodeModules, '@stryker-mutator', 'core', 'package.json'), 'utf8')) as { version: string }).version;
const config = JSON.stringify({ testRunner: 'tap', plugins: [join(nodeModules, '@stryker-mutator', 'tap-runner', 'dist', 'src', 'index.js')], tap: { testFiles: ['test/**/*.test.ts'] }, reporters: ['json'], jsonReporter: { fileName: 'reports/mutation/mutation.json' }, coverageAnalysis: 'off' }, null, 2);

const SUM = readFileSync(join(here, 'fixture', 'src', 'sum.ts'), 'utf8');
const lines = (s: string) => s.replace(/\n$/, '').split('\n');
const addedPatch = (s: string) => `@@ -0,0 +1,${lines(s).length} @@\n${lines(s).map((l) => '+' + l).join('\n')}`;
const STRONG = `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sum } from '../src/sum.ts';

test('sum of nothing is zero', () => { assert.equal(sum([]), 0); });
test('sum adds', () => { assert.equal(sum([1, 2, 3]), 6); assert.equal(sum([-4, 4, 7]), 7); });
`;
const DISABLED = SUM.replace('    t += x;', '    // Stryker disable next-line all\n    t += x;');

async function scenario(name: string, o: { source?: string; test?: string; only?: number[] }) {
  const ws = mkdtempSync(join(tmpdir(), `warden-stryker-${name}-`));
  try {
    cpSync(join(here, 'fixture'), ws, { recursive: true });
    if (o.source) writeFileSync(join(ws, 'src', 'sum.ts'), o.source);
    if (o.test) writeFileSync(join(ws, 'test', 'sum.test.ts'), o.test);
    writeFileSync(join(ws, 'stryker.config.json'), config);
    const source = o.source ?? SUM;
    // `only`: pretend just these lines changed (a one-line change is what exposed the bare `file:N` range bug).
    const patch = o.only ? `@@ -0,0 +${o.only[0]},${o.only.length} @@\n${o.only.map((n) => '+' + lines(source)[n - 1]).join('\n')}` : addedPatch(source);
    const changes = [{ path: 'src/sum.ts', status: 'A' as const, patch }];
    const cfg = { command: process.execPath, args: [stryker, 'run', '--mutate', '{mutate}'], reportPath: 'reports/mutation/mutation.json' };
    const changed = changedLines(changes); const mutate = mutateArg(changed);
    const t0 = Date.now(); const run = spawnSync(process.execPath, [stryker, 'run', '--mutate', mutate], { cwd: ws, encoding: 'utf8' }); const wallMs = Date.now() - t0;
    const text = (_p: string, line: number) => lines(source)[line - 1] ?? '';
    const uncontained = { mutateArg: mutate, toolExit: run.status, wallMs, judged: evaluateReport(JSON.parse(readFileSync(join(ws, 'reports/mutation/mutation.json'), 'utf8')), changed, text) };
    rmSync(join(ws, 'reports'), { recursive: true, force: true });
    const contained = await runMutation({ workspace: ws, readonlyPaths: [nodeModules], changes, cfg });
    return { name, uncontained, contained };
  } finally { rmSync(ws, { recursive: true, force: true }); }
}

const results = [
  await scenario('weak-tests-survivors', {}),
  await scenario('strong-tests-no-survivors', { test: STRONG }),
  await scenario('inline-disable-counts-as-weakening', { source: DISABLED, test: STRONG }),
  await scenario('one-changed-line-is-mutated', { only: [4] }),
];
const out = { tool: `@stryker-mutator/core ${version} + tap-runner`, node: process.version, platform: process.platform, results };
mkdirSync(join(here, 'results'), { recursive: true });
writeFileSync(join(here, 'results', 'stryker-run.json'), JSON.stringify(out, null, 2) + '\n');
const brief = (r: { status: string } & Record<string, unknown>) => (r.status === 'ok' ? `ok survivors=${(r.survivors as unknown[]).length} total=${r.total} killed=${r.killed}` : `${r.status}: ${String(r.note).slice(0, 160)}`);
for (const r of results) console.log(`${r.name}\n  uncontained: exit ${r.uncontained.toolExit}, ${r.uncontained.wallMs} ms, --mutate ${r.uncontained.mutateArg} => ${brief(r.uncontained.judged)}\n  contained:   ${brief(r.contained)}`);
