import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { cliEnv } from './cli-env.ts';
import type { Env } from './cli-env.ts';
import { main } from '../src/cli.ts';
import { loadWarden } from '../src/config/load.ts';
import { openSim } from '../src/github/filesim.ts';
import { OpenCodeRunner } from '../src/runner/opencode.ts';
import { git } from '../src/git/workspace.ts';
import { encodeLedger } from '../src/writer/protocol.ts';

/** W-37 (#97, ADR 0017): `run --task review --item N --source DIR` through the real CLI builds the differential hook from `verification.differential` in the repository's config. The model endpoint is a fake fetch
 *  (the same seam as model-endpoint.test.ts) and the OpenCode session is a stand-in that returns "no findings", so what the card says about the differential can only have come from the hook `commands/run.ts` built.
 *  The two tests that run the executor need /usr/bin/sandbox-exec (the Seatbelt boundary) and report themselves skipped without it; the macOS job runs them. */
const SANDBOX = { skip: existsSync('/usr/bin/sandbox-exec') ? false : 'needs /usr/bin/sandbox-exec (macOS job)' };
const LOCAL = { id: 'e1', apiStyle: 'openai-chat-completions', baseUrl: 'http://127.0.0.1:9999/v1', tier: 'local', models: ['m1'] };
const J = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const goodChat = (async (_u: string | URL | Request, init?: RequestInit) => {
  const b = init?.body ? JSON.parse(String(init.body)) : undefined;
  if (!b) return J({ data: [{ id: 'm1' }] });
  if (b.tools) return J({ choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ function: { name: 'warden_probe', arguments: '{"value":"x"}' } }] } }] });
  return J({ choices: [{ message: { role: 'assistant', content: 'ok' } }] });
}) as typeof fetch;

const RUN = "const n = Number(process.argv[2]); process.stdout.write(String(n % 3 === 0 ? n * 2 : n + 1));\n";
const node = process.execPath;
function sourceRepo(head: string) {
  const src = mkdtempSync(join(tmpdir(), 'warden-diff-cli-src-')); git(null, ['init', '-q', '-b', 'main', src]);
  const id = { GIT_AUTHOR_NAME: 's', GIT_AUTHOR_EMAIL: 's@x.io', GIT_COMMITTER_NAME: 's', GIT_COMMITTER_EMAIL: 's@x.io' };
  writeFileSync(join(src, 'run.js'), RUN); writeFileSync(join(src, 'plant.js'), "const fs = require('fs'); fs.writeFileSync('run.js', fs.readFileSync('run.js', 'utf8').replace('n * 2', 'n * 2 + 1'));\n");
  writeFileSync(join(src, 'multiples.js'), "console.log(['3', '6', '9'].join('\\n'));\n"); writeFileSync(join(src, 'others.js'), "console.log(['1', '2', '4'].join('\\n'));\n");
  git(src, ['add', '-A']); git(src, ['commit', '-q', '-m', 'base'], { env: id }); const base = git(src, ['rev-parse', 'HEAD']).trim();
  writeFileSync(join(src, 'run.js'), head); git(src, ['commit', '-qam', 'head'], { env: id }); return { src, base, head: git(src, ['rev-parse', 'HEAD']).trim() };
}
async function rig(t: { after: (f: () => void) => void; mock: any }, differential: Record<string, unknown> | undefined, head: string, opts: { state?: string } = {}) {
  const e = await cliEnv(); const cfg = loadWarden(e.repo).value!; const r = sourceRepo(head);
  t.after(() => { rmSync(e.dir, { recursive: true, force: true }); rmSync(r.src, { recursive: true, force: true }); });
  e.write('.github/warden.yml', stringify({ ...cfg, runtime: { ...cfg.runtime, endpoints: [LOCAL], defaultEndpoint: 'e1', modelPool: ['m1'] }, verification: { ...cfg.verification, ...(differential ? { differential } : {}) } }));
  const { world, save } = openSim(e.world, 'contributor1');
  const n = world.addIssue({ isPr: true, title: 'Refactor the runner', author: 'outside' });
  world.issues.get(n)!.pull = { head: r.head, base: r.base, ci: 'passing', files: [{ path: 'run.js', status: 'modified', patch: '@@ -1 +1 @@\n-a\n+b' }, { path: 'test/run.test.js', status: 'modified', patch: '' }] };
  const led = { v: 1, kind: 'pr', state: opts.state ?? 'open', owner: null, seq: 1, facets: { workKind: 'refactor' } } as unknown as Parameters<typeof encodeLedger>[0];
  await world.view('warden-writer').createComment(n, encodeLedger(led)); save();
  t.mock.method(OpenCodeRunner.prototype, 'preflight', async () => ({ ok: true, resolvedModel: 'm1', isolation: 'seatbelt', failures: [] }));
  t.mock.method(OpenCodeRunner.prototype, 'run', async () => ({ outcome: 'completed', structuredOutput: { verdict: 'no findings', findings: [] }, usage: { toolCalls: 0, modelTurns: 1, wallMs: 1 } }));
  return { e, n, ...r };
}
const review = async (e: Env, n: number, ...extra: string[]) => {
  let out = ''; let err = '';
  const code = await main(['run', '--task', 'review', '--item', String(n), '--runner', 'opencode', '--context-limit', '8192', ...extra, '--repo-dir', e.repo, '--home', e.home, '--backend', `sim:${e.world}`, '--json'], { cwd: e.dir, env: { ...e.envVars } as NodeJS.ProcessEnv, out: (s) => (out += s + '\n'), err: (s) => (err += s + '\n'), now: () => e.clock.now, fetch: goodChat });
  return { code, out, err };
};
const enabled = (over: Record<string, unknown> = {}) => ({ enabled: true, command: node, args: ['run.js'], generators: [{ id: 'multiples', command: node, args: ['multiples.js'] }, { id: 'others', command: node, args: ['others.js'] }], plant: { command: node, args: ['plant.js'] }, ...over });

test('CLI: with verification.differential absent (off by default) the review card says nothing about differential checks, even given --source', async (t) => {
  const r = await rig(t, undefined, RUN.replace('n * 2', 'n * 3')); const o = await review(r.e, r.n, '--source', r.src);
  assert.equal(o.code, 0, o.out + o.err); assert.doesNotMatch(o.out, /differential/i);
});
test('CLI: enabled, a refactor PR whose head changes behavior gets the major differential finding and "changes needed"; a generator that misses the planted defect is on the card as ineffective, not used', SANDBOX, async (t) => {
  const r = await rig(t, enabled(), RUN.replace('n * 2', 'n * 3')); const o = await review(r.e, r.n, '--source', r.src);
  assert.equal(o.code, 0, o.out + o.err);
  assert.match(o.out, /test-scan-differential-1/); assert.match(o.out, /changes needed/); assert.match(o.out, /differential: 3 difference\(s\)/);
  assert.match(o.out, /others: ineffective, not used/);
});
test('CLI: enabled but no --source, the card says differential is unsupported (never a pass, never silent)', async (t) => {
  const r = await rig(t, enabled(), RUN.replace('n * 2', 'n * 3')); const o = await review(r.e, r.n);
  assert.equal(o.code, 0, o.out + o.err); assert.match(o.out, /differential: unsupported \(no --source/); assert.doesNotMatch(o.out, /test-scan-differential/);
});
test('CLI: enabled but the PR is not behavior-preserving work (kinds does not list its work kind): nothing is said', async (t) => {
  const r = await rig(t, enabled({ kinds: ['port'] }), RUN.replace('n * 2', 'n * 3')); const o = await review(r.e, r.n, '--source', r.src);
  assert.equal(o.code, 0, o.out + o.err); assert.doesNotMatch(o.out, /differential/i);
});
test('CLI: a scan (no --item) builds the same hook: the recorded review of the PR carries the differential finding', SANDBOX, async (t) => {
  const r = await rig(t, enabled(), RUN.replace('n * 2', 'n * 3'), { state: 'needs-review' });
  let out = ''; const code = await main(['run', '--task', 'review', '--runner', 'opencode', '--context-limit', '8192', '--source', r.src, '--repo-dir', r.e.repo, '--home', r.e.home, '--backend', `sim:${r.e.world}`, '--json'], { cwd: r.e.dir, env: { ...r.e.envVars } as NodeJS.ProcessEnv, out: (s) => (out += s + '\n'), err: () => {}, now: () => r.e.clock.now, fetch: goodChat });
  const rep = JSON.parse(out); assert.equal(code, 0, out); assert.deepEqual(rep.completed.map((x: { item: number; outcome: string }) => [x.item, x.outcome]), [[r.n, 'accepted']]);
  const found = (readdirSync(r.e.home, { recursive: true }) as string[]).map((f) => join(r.e.home, String(f))).filter((f) => { try { return readFileSync(f, 'utf8').includes('test-scan-differential-1'); } catch { return false; } });
  assert.ok(found.length > 0, 'the scan recorded the differential finding for the PR');
});
