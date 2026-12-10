import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ajv } from '../config/schemas.ts';
import { outputContract } from '../runner/agent-runner.ts';
import type { AgentRunner, Budgets } from '../runner/agent-runner.ts';
import type { DiagnosticHandoff, ProbeEvidencePacket } from '../review/prompt.ts';
import { runReplay, validateCases, validateSet } from './replay.ts';
import type { ReviewCase } from './replay.ts';
import { investigationSchema } from './investigation.ts';

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const save = (path: string, value: unknown) => writeFileSync(path, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
export type ExperimentArm = 'A' | 'B' | 'C';
const packetSchema = {
  type: 'object', additionalProperties: false, required: ['base', 'head', 'inputSha256', 'investigation', 'probesExecuted'],
  properties: {
    base: { type: 'string' }, head: { type: 'string' }, inputSha256: { type: 'string' }, probesExecuted: { const: false },
    investigation: investigationSchema,
  },
};

export function validatePairInputs(o: { review: ReviewCase; clone: string; investigationFile: string; order: ExperimentArm[] }): DiagnosticHandoff['investigation'] {
  const arms = o.order.includes('A') ? ['A', 'B', 'C'] : ['B', 'C'];
  if (!o.order.length || o.order.length % arms.length || o.order.some((arm) => !arms.includes(arm)) ||
    o.order.some((_, i) => i % arms.length === 0 && new Set(o.order.slice(i, i + arms.length)).size !== arms.length)) {
    throw new Error('schedule must consist of complete B/C pairs or A/B/C blocks in explicitly declared order');
  }
  const set = { name: 'paired development review', curatedBy: '', synthetic: true, cases: [o.review] };
  const invalid = validateSet(set); if (invalid) throw new Error(invalid);
  if (!o.review.base || !o.review.head) throw new Error('paired review requires named base and head revisions');
  const validation = validateCases(set, o.clone)[0];
  const failure = validation.checks.find((c) => c.status === 'fail' || (c.check === 'episode_determinism' && c.status !== 'pass'));
  if (failure) throw new Error(`case ${o.review.id}: ${failure.check}: ${failure.reason}`);
  const raw: unknown = JSON.parse(readFileSync(o.investigationFile, 'utf8'));
  if (!ajv.compile(packetSchema)(raw)) throw new Error('invalid investigation packet');
  const investigation = raw as DiagnosticHandoff['investigation'];
  const { id, title, base, head, files } = o.review;
  if (investigation.base !== base || investigation.head !== head || investigation.inputSha256 !== hash({ id, title, base, head, files })) throw new Error('investigation packet does not match the review input');
  return investigation;
}

/** Repeated B/C pairs or A/B/C blocks with the same investigator packet in B and C. */
export async function runPairedReview(o: {
  review: ReviewCase; clone: string; investigationFile: string; execution: ProbeEvidencePacket;
  output: string; order: ExperimentArm[]; runner: AgentRunner; model: string; budgets: Budgets;
  configuration: Record<string, unknown>; stopped: () => boolean | Promise<boolean>; signal?: AbortSignal;
}): Promise<void> {
  const investigation = validatePairInputs(o);
  const { id, base, head } = o.review;
  const set = { name: 'paired development review', curatedBy: '', synthetic: true, cases: [o.review] };
  if (o.execution.base !== base || o.execution.head !== head || o.execution.observations !== 'executor-owned') throw new Error('executor packet does not match the review revisions');

  mkdirSync(o.output, { mode: 0o700 });
  save(join(o.output, 'schedule.json'), { order: o.order, caseId: id, base, head, caseSha256: hash(o.review), investigationSha256: hash(investigation),
    executionSha256: hash(o.execution), model: o.model, runner: o.runner.name, acceptedRunnerVersions: o.runner.pinnedVersion,
    budgets: o.budgets, configuration: o.configuration, maxAttempts: 'live default', schemaRepairRounds: null });
  save(join(o.output, 'investigation.json'), investigation);
  save(join(o.output, 'execution.json'), o.execution);
  save(join(o.output, 'status.json'), { state: 'running', completed: 0 });
  let completed = 0;
  const failed: Array<{ index: number; arm: ExperimentArm; outcome: string; reason?: string }> = [];
  try {
    for (const [index, arm] of o.order.entries()) {
      if (await o.stopped() || o.signal?.aborted) {
        save(join(o.output, 'status.json'), { state: 'stopped', completed, total: o.order.length, failed });
        return;
      }
      const dir = join(o.output, `${String(index + 1).padStart(3, '0')}-${arm}`);
      mkdirSync(dir, { mode: 0o700 });
      let preflights = 0; let attempts = 0;
      const runner: AgentRunner = {
        name: o.runner.name, pinnedVersion: o.runner.pinnedVersion, get observedVersion() { return o.runner.observedVersion; }, get contextWindow() { return o.runner.contextWindow; }, reportProblem: (p) => o.runner.reportProblem?.(p),
        preflight: async () => {
          const number = ++preflights;
          try { const result = await o.runner.preflight(); save(join(dir, `preflight-${number}.json`), result); return result; }
          catch (error) { save(join(dir, `preflight-${number}.json`), { error: String(error) }); throw error; }
        },
        run: async (req, signal, monitor) => {
          const number = ++attempts;
          const prompt = readFileSync(join(req.packetDir, 'prompt.txt'), 'utf8');
          writeFileSync(join(dir, `attempt-${number}-prompt.txt`), [prompt, outputContract(req, o.runner.contextWindow)].join('\n'), { mode: 0o600 });
          save(join(dir, `attempt-${number}-request.json`), { task: req.task, item: req.item, tools: req.tools, repoContext: req.repoContext,
            resultSchema: req.resultSchema, budgets: req.budgets, expectedModel: req.expectedModel });
          try { const result = await o.runner.run(req, signal, monitor); save(join(dir, `attempt-${number}-result.json`), result); return result; }
          catch (error) { save(join(dir, `attempt-${number}-result.json`), { error: String(error) }); throw error; }
        },
      };
      const handoff: DiagnosticHandoff | undefined = arm === 'A' ? undefined : { investigation, ...(arm === 'C' ? { execution: o.execution } : {}) };
      const report = await runReplay(set, { lookupClone: o.clone, requireRepoContext: true, fileInput: 'reference',
        runner, localModels: [o.model], budgets: o.budgets, stopped: o.stopped, signal: o.signal, diagnosticEvidence: () => handoff });
      report.qualification.qualified = false;
      report.qualification.reasons.push('paired handoff experiment cannot qualify a model');
      save(join(dir, 'report.json'), report);
      completed++;
      const result = report.results[0];
      if (!result || result.outcome !== 'accepted') failed.push({ index: index + 1, arm, outcome: result?.outcome ?? 'not-run', ...(result?.reason ? { reason: result.reason } : {}) });
      if (await o.stopped() || o.signal?.aborted) {
        save(join(o.output, 'status.json'), { state: 'stopped', completed, total: o.order.length, failed });
        return;
      }
      save(join(o.output, 'status.json'), { state: 'running', completed, total: o.order.length, failed });
    }
    save(join(o.output, 'status.json'), { state: failed.length ? 'completed-with-failures' : 'completed', completed, total: o.order.length, failed });
  } catch (error) {
    save(join(o.output, 'status.json'), { state: 'error', completed, total: o.order.length, failed, error: String(error) });
    throw error;
  }
}
