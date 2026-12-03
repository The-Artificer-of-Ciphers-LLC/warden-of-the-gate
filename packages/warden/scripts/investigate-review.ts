import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { budgetsFor, loadConfigs, openStorage } from '../src/commands/common.ts';
import { readLocalStop } from '../src/control/stop.ts';
import { investigateReview } from '../src/replay/investigation.ts';
import { validateSet } from '../src/replay/replay.ts';
import type { ReplaySet } from '../src/replay/replay.ts';
import { classifyBaseURL, OpenCodeRunner } from '../src/runner/opencode.ts';
import type { AgentRunner } from '../src/runner/agent-runner.ts';

const usage = 'usage: node packages/warden/scripts/investigate-review.ts --set FILE --case ID --clone DIR --out NEW_DIR --context-limit N [--model-url URL --model-id ID --broker]';
const args = process.argv.slice(2);
const keys = new Set(['--set', '--case', '--clone', '--out', '--context-limit', '--model-url', '--model-id']);
const values = new Map<string, string>();
let broker = false;
for (let i = 0; i < args.length; i++) {
  const key = args[i];
  if (key === '--broker') { if (broker) throw new Error(usage); broker = true; continue; }
  const value = args[++i];
  if (!keys.has(key) || !value || value.startsWith('--') || values.has(key)) throw new Error(usage);
  values.set(key, value);
}
if (['--set', '--case', '--clone', '--out', '--context-limit'].some((key) => !values.has(key))) throw new Error(usage);
const contextLimit = Number(values.get('--context-limit'));
if (!Number.isInteger(contextLimit) || contextLimit < 4096) throw new Error('context-limit must be the confirmed model window, at least 4096 tokens');
const set: ReplaySet = JSON.parse(readFileSync(values.get('--set')!, 'utf8'));
const invalid = validateSet(set); if (invalid) throw new Error(invalid);
const review = set.cases.find((c) => c.id === values.get('--case'));
if (!review || review.kind !== 'review') throw new Error('the selected case must be a review case');
const ctx = { cwd: process.cwd(), env: process.env, flags: {}, now: Date.now };
const configs = loadConfigs(ctx); if (!('warden' in configs)) throw new Error(`invalid trusted configuration: ${configs.errors.join('; ')}`);
const cfg = configs.warden; const storage = openStorage(ctx, cfg.repository);
const url = values.get('--model-url'); let upstream: string | undefined;
if (broker) {
  if (!url || !classifyBaseURL(url).local || !values.has('--model-id') || !process.env.WARDEN_REPLAY_UPSTREAM) throw new Error('broker requires a loopback model URL, model ID and WARDEN_REPLAY_UPSTREAM');
  const u = new URL(process.env.WARDEN_REPLAY_UPSTREAM);
  if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash) throw new Error('WARDEN_REPLAY_UPSTREAM must be HTTPS without userinfo, query or fragment');
  upstream = u.origin;
}
const model = values.get('--model-id') ?? cfg.runtime.modelPool[0]; const sampling = broker ? undefined : cfg.runtime.sampling[model];
const budgets = budgetsFor(cfg, 'review');
let attempt = 0; let preflight = 0;
const adapter = new OpenCodeRunner({ modelId: model, baseURL: url, contextLimit, autoCompact: false, sampling, ...(upstream ? { replayBroker: { endpoint: upstream } } : {}),
  trace: (event) => appendFileSync(join(values.get('--out')!, `attempt-${attempt}-trace.jsonl`), JSON.stringify(event) + '\n', { mode: 0o600 }) });
const runner: AgentRunner = {
  name: adapter.name, pinnedVersion: adapter.pinnedVersion, get observedVersion() { return adapter.observedVersion; },
  preflight: async () => {
    const report = await adapter.preflight();
    writeFileSync(join(values.get('--out')!, `preflight-${++preflight}.json`), JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
    return report;
  },
  run: (request, signal, monitor) => { attempt++; return adapter.run(request, signal, monitor); },
};
const result = await investigateReview({
  review, clone: values.get('--clone')!, output: values.get('--out')!, runner, model, budgets,
  configuration: { contextLimit, compaction: 'off', sampling: sampling ?? null, outputLimit: null, maxPromptChars: null, windowGuard: 0, backend: broker ? 'broker' : 'mlx-serve', upstream: upstream ?? null, trace: 'harness-visible messages' },
  stopped: () => readLocalStop(storage).stopped,
});
console.log(`investigation ${result.accepted ? 'accepted' : 'not accepted'} after ${result.attempts} attempt(s); records in ${values.get('--out')}`);
if (!result.accepted) process.exitCode = 2;
