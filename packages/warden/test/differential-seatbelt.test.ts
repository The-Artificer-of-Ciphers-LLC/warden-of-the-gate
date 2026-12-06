import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_DIFFERENTIAL_RUN, differentialCheck } from '../src/verify/differential-run.ts';
import type { DifferentialRunCfg } from '../src/verify/differential-run.ts';
import { git } from '../src/git/workspace.ts';

/** W-37 (#97): the executor side of differential checks against a real git repository INSIDE the macOS Seatbelt boundary. Needs /usr/bin/sandbox-exec, so CI excludes this file from the Linux job by name
 *  (like verify-executor.test.ts) and the macOS job runs it. */
// ---- the executor side, against a real git repository and the real boundary ----
const RUN = "const n = Number(process.argv[2]); process.stdout.write(String(n % 3 === 0 ? n * 2 : n + 1));\n";
function repo(head: string) {
  const root = mkdtempSync(join(tmpdir(), 'warden-diff-repo-')); const src = join(root, 'src'); mkdirSync(src); git(null, ['init', '-q', '-b', 'main', src]);
  const id = { GIT_AUTHOR_NAME: 's', GIT_AUTHOR_EMAIL: 's@x.io', GIT_COMMITTER_NAME: 's', GIT_COMMITTER_EMAIL: 's@x.io' };
  writeFileSync(join(src, 'run.js'), RUN); writeFileSync(join(src, 'plant.js'), "const fs = require('fs'); fs.writeFileSync('run.js', fs.readFileSync('run.js', 'utf8').replace('n * 2', 'n * 2 + 1'));\n");
  writeFileSync(join(src, 'multiples.js'), "console.log(['3', '6', '9'].join('\\n'));\n"); writeFileSync(join(src, 'others.js'), "console.log(['1', '2', '4'].join('\\n'));\n"); writeFileSync(join(src, 'broken.js'), 'process.exit(3);\n');
  git(src, ['add', '-A']); git(src, ['commit', '-q', '-m', 'base'], { env: id }); const base = git(src, ['rev-parse', 'HEAD']).trim();
  writeFileSync(join(src, 'run.js'), head); git(src, ['commit', '-qam', 'head'], { env: id }); return { root, src, base, head: git(src, ['rev-parse', 'HEAD']).trim(), done: () => rmSync(root, { recursive: true, force: true }) };
}
const node = process.execPath;
const must = <T>(v: T | null): T => { assert.ok(v, 'a result was expected'); return v; };
const cfg = (over: Partial<DifferentialRunCfg> = {}): DifferentialRunCfg => ({ ...DEFAULT_DIFFERENTIAL_RUN, enabled: true, command: node, args: ['run.js'], plant: { command: node, args: ['plant.js'] }, generators: [], ...over });
const CHANGED = RUN.replace('n + 1', 'n + 2');   // changes the behavior for every input that is not a multiple of 3


test('a generator that reaches the planted defect is used and the behavior change is found; one that misses it is ineffective, not used, and finds nothing even though the head differs', async (t) => {
  const r = repo(CHANGED); t.after(r.done);
  const res = must(await differentialCheck({ cfg: cfg({ generators: [{ id: 'multiples', command: node, args: ['multiples.js'] }, { id: 'others', command: node, args: ['others.js'] }] }), workKind: 'refactor', source: r.src, base: r.base, head: r.head }));
  assert.equal(res.status, 'ok'); if (res.status !== 'ok') return;
  // `multiples` (3, 6, 9) reaches the planted defect (n * 2 + 1) but the head does not change those inputs; `others` (1, 2, 4) misses the planted defect, though the head changes them.
  assert.deepEqual(res.generators.map((g) => [g.id, g.state]), [['multiples', 'used'], ['others', 'ineffective']]); assert.equal(res.differences.length, 0);
});
test('a used generator that reaches both the planted defect and the head change reports the differences; a recorded generator needs no planted proof', async (t) => {
  const r = repo(RUN.replace('n * 2', 'n * 3')); t.after(r.done);   // the head changes the multiples of 3, which the planted defect also reaches
  const res = must(await differentialCheck({ cfg: cfg({ generators: [{ id: 'multiples', command: node, args: ['multiples.js'] }] }), workKind: 'refactor', source: r.src, base: r.base, head: r.head }));
  assert.equal(res.status, 'ok'); if (res.status !== 'ok') return; assert.equal(res.differences.length, 3); assert.deepEqual(res.differences.map((d) => d.input), ['3', '6', '9']);
  const rec = must(await differentialCheck({ cfg: cfg({ plant: { command: '', args: [] }, generators: [{ id: 'fixtures', kind: 'recorded', command: node, args: ['multiples.js'] }, { id: 'unproven', command: node, args: ['multiples.js'] }] }), workKind: 'refactor', source: r.src, base: r.base, head: r.head }));
  if (rec.status !== 'ok') return assert.fail(rec.note); assert.deepEqual(rec.generators.map((g) => [g.id, g.state]), [['fixtures', 'used'], ['unproven', 'ineffective']]); assert.equal(rec.differences.length, 3, 'only the recorded generator is used');
});
test('a generator whose command fails is reported as failed, and with no generators the result is unsupported, never a pass', async (t) => {
  const r = repo(CHANGED); t.after(r.done);
  const res = must(await differentialCheck({ cfg: cfg({ generators: [{ id: 'broken', command: node, args: ['broken.js'] }] }), workKind: 'refactor', source: r.src, base: r.base, head: r.head }));
  if (res.status !== 'ok') return assert.fail(res.note); assert.equal(res.generators[0].state, 'failed'); assert.match(res.generators[0].note, /exited 3/);
  assert.equal((await differentialCheck({ cfg: cfg(), workKind: 'refactor', source: r.src, base: r.base, head: r.head }))!.status, 'unsupported');
});

test('a generator or probe that needs something outside the boundary (a write outside the workspace, a network connection) is denied: the generator is failed and the difference is shown, never a silent pass', async (t) => {
  const r = repo(CHANGED); t.after(r.done);
  const outside = join(mkdtempSync(join(tmpdir(), 'warden-diff-outside-')), 'escaped.txt'); t.after(() => rmSync(join(outside, '..'), { recursive: true, force: true }));
  const hits: string[] = []; const server = createServer((sock) => { hits.push('connected'); sock.destroy(); }); await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok)); t.after(() => server.close());
  const port = (server.address() as { port: number }).port;
  writeFileSync(join(r.src, 'writes.js'), `require('fs').writeFileSync(${JSON.stringify(outside)}, 'x'); console.log('3');\n`);
  writeFileSync(join(r.src, 'dials.js'), `const s = require('net').connect(${port}, '127.0.0.1'); s.on('connect', () => { console.log('3'); s.destroy(); }); s.on('error', () => process.exit(7));\n`);
  // commit them to the base so the generator commands exist in the checkouts
  const id = { GIT_AUTHOR_NAME: 's', GIT_AUTHOR_EMAIL: 's@x.io', GIT_COMMITTER_NAME: 's', GIT_COMMITTER_EMAIL: 's@x.io' };
  git(r.src, ['add', '-A']); git(r.src, ['commit', '-q', '-m', 'more'], { env: id }); const head = git(r.src, ['rev-parse', 'HEAD']).trim();
  const res = must(await differentialCheck({ cfg: cfg({ generators: [{ id: 'writes', command: node, args: ['writes.js'] }, { id: 'dials', command: node, args: ['dials.js'] }] }), workKind: 'refactor', source: r.src, base: r.base, head }));
  if (res.status !== 'ok') return assert.fail(res.note);
  assert.deepEqual(res.generators.map((g) => [g.id, g.state]), [['writes', 'failed'], ['dials', 'failed']]);
  assert.equal(existsSync(outside), false, 'the write outside the boundary did not happen'); assert.deepEqual(hits, [], 'the network connection did not reach the server');
  // a probe whose head revision needs the outside while the base does not shows up as a difference, not as agreement
  const probeHead = RUN.replace("process.stdout.write(", `require('fs').writeFileSync(${JSON.stringify(outside)}, 'x'); process.stdout.write(`);
  const r2 = repo(probeHead); t.after(r2.done);
  const res2 = must(await differentialCheck({ cfg: cfg({ generators: [{ id: 'multiples', command: node, args: ['multiples.js'] }], plant: { command: node, args: ['plant.js'] } }), workKind: 'refactor', source: r2.src, base: r2.base, head: r2.head }));
  if (res2.status !== 'ok') return assert.fail(res2.note); assert.equal(res2.differences.length, 3, 'the head that is denied its outside write exits differently from the base'); assert.equal(existsSync(outside), false);
});
