import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { budgetsFor, loadConfigs, openStorage } from '../src/commands/common.ts';
import { readLocalStop } from '../src/control/stop.ts';
import { executeVettedProbes } from '../src/replay/investigation.ts';
import type { VettedProbe } from '../src/replay/investigation.ts';
import { runPairedReview, validatePairInputs } from '../src/replay/paired-review.ts';
import type { ExperimentArm } from '../src/replay/paired-review.ts';
import { validateSet } from '../src/replay/replay.ts';
import type { ReplaySet } from '../src/replay/replay.ts';
import { classifyBaseURL, OpenCodeRunner } from '../src/runner/opencode.ts';

const usage = 'usage: node packages/warden/scripts/paired-review.ts --set FILE --case ID --clone DIR --investigation FILE --probes FILE --out NEW_DIR --context-limit N --order A,B,C[,C,B,A...] [--model-url URL --model-id ID --broker]';
const args = process.argv.slice(2);
const keys = new Set(['--set', '--case', '--clone', '--investigation', '--probes', '--out', '--context-limit', '--order', '--model-url', '--model-id']);
const values = new Map<string, string>(); let broker = false;
for (let i = 0; i < args.length; i++) {
  const key = args[i];
  if (key === '--broker') { if (broker) throw new Error(usage); broker = true; continue; }
  const value = args[++i];
  if (!keys.has(key) || !value || value.startsWith('--') || values.has(key)) throw new Error(usage);
  values.set(key, value);
}
for (const key of ['--set', '--case', '--clone', '--investigation', '--probes', '--out', '--context-limit', '--order']) if (!values.has(key)) throw new Error(usage);
const contextLimit = Number(values.get('--context-limit'));
if (!Number.isInteger(contextLimit) || contextLimit < 4096) throw new Error('context-limit must be the confirmed model window, at least 4096 tokens');
const order = values.get('--order')!.split(',');
if (order.some((x) => x !== 'A' && x !== 'B' && x !== 'C')) throw new Error('order must contain A, B and C only');
const schedule: ExperimentArm[] = order.map((x) => x === 'A' ? 'A' : x === 'B' ? 'B' : 'C');
const set: ReplaySet = JSON.parse(readFileSync(values.get('--set')!, 'utf8'));
const invalid = validateSet(set); if (invalid) throw new Error(invalid);
const review = set.cases.find((c) => c.id === values.get('--case'));
if (!review || review.kind !== 'review') throw new Error('the selected case must be a review case');
const clone = values.get('--clone')!; const investigationFile = values.get('--investigation')!;
const investigation = validatePairInputs({ review, clone, investigationFile, order: schedule });
const probes: VettedProbe[] = JSON.parse(readFileSync(values.get('--probes')!, 'utf8'));
if (!Array.isArray(probes)) throw new Error('probes must be an operator-vetted JSON array');
const ctx = { cwd: process.cwd(), env: process.env, flags: {}, now: Date.now };
const configs = loadConfigs(ctx); if (!('warden' in configs)) throw new Error(`invalid trusted configuration: ${configs.errors.join('; ')}`);
const cfg = configs.warden; const storage = openStorage(ctx, cfg.repository);
const stopped = () => readLocalStop(storage).stopped;
if (stopped()) throw new Error('local stop in force; no probes or review sessions started');
const url = values.get('--model-url');
let upstream: string | undefined;
if (broker) {
  if (!url || !classifyBaseURL(url).local || !values.has('--model-id') || !process.env.WARDEN_REPLAY_UPSTREAM) throw new Error('broker requires a loopback model URL, model ID and WARDEN_REPLAY_UPSTREAM');
  const u = new URL(process.env.WARDEN_REPLAY_UPSTREAM);
  if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash) throw new Error('WARDEN_REPLAY_UPSTREAM must be HTTPS without userinfo, query or fragment');
  upstream = u.origin;
}
const model = values.get('--model-id') ?? cfg.runtime.modelPool[0];
const sampling = broker ? undefined : cfg.runtime.sampling[model];
const budgets = budgetsFor(cfg, 'review');
const out = values.get('--out')!;
mkdirSync(out, { mode: 0o700 });
const digest = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const frozenInvestigation = join(out, 'investigation.json');
writeFileSync(frozenInvestigation, JSON.stringify(investigation, null, 2) + '\n', { mode: 0o600 });
writeFileSync(join(out, 'plan.json'), JSON.stringify({ order: schedule, caseSha256: digest(review), investigationSha256: digest(investigation),
  vettedProbesSha256: digest(probes), model, contextLimit, modelURL: url ?? null, backend: broker ? 'broker' : 'local', upstream: upstream ?? null, compaction: 'off', sampling: sampling ?? null, budgets }, null, 2) + '\n', { mode: 0o600 });
try {
  const execution = await executeVettedProbes({ review, clone, output: join(out, 'probes'), probes, stopped });
  const runner = new OpenCodeRunner({ modelId: model, baseURL: url, contextLimit, autoCompact: false, sampling,
    ...(upstream ? { replayBroker: { endpoint: upstream } } : {}),
    trace: (event) => appendFileSync(join(out, 'review-trace.jsonl'), JSON.stringify(event) + '\n', { mode: 0o600 }) });
  await runPairedReview({ review, clone, investigationFile: frozenInvestigation, execution, output: join(out, 'reviews'), order: schedule, runner, model, budgets, stopped,
    configuration: { contextLimit, compaction: 'off', sampling: sampling ?? null, backend: broker ? 'broker' : 'local', modelURL: url ?? null, upstream: upstream ?? null, outputLimit: null, maxPromptChars: null, windowGuard: 0 } });
  const status = JSON.parse(readFileSync(join(out, 'reviews', 'status.json'), 'utf8')) as { state: string; completed: number };
  writeFileSync(join(out, 'status.json'), JSON.stringify(status, null, 2) + '\n', { mode: 0o600 });
  console.log(`paired review ${status.state}: ${status.completed}/${schedule.length} arms; records in ${out}`);
  if (status.state !== 'completed') process.exitCode = 2;
} catch (error) {
  writeFileSync(join(out, 'status.json'), JSON.stringify({ state: 'error', error: String(error) }, null, 2) + '\n', { mode: 0o600 });
  throw error;
}
