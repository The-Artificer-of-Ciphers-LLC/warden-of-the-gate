import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BudgetMonitor, NO_BUDGETS, outputContract, repairPrompt, runValidated, statedLimits } from '../src/runner/agent-runner.ts';
import type { AgentRunner, Budgets, SessionRequest } from '../src/runner/agent-runner.ts';
import { environmentProblemSchema } from '../src/runner/environment-problem.ts';
import type { ProblemReport } from '../src/runner/environment-problem.ts';

const schema = { type: 'object', additionalProperties: false, required: ['a'], properties: { a: { type: 'string', minLength: 1 } } };
const req = (): SessionRequest => ({ task: 't', item: 1, packetDir: '/x', tools: { allow: [] }, resultSchema: schema, budgets: { maxToolCalls: 1, maxModelTurns: 1, wallTimeMs: 1000 }, expectedModel: 'm' });
const runner = (seen: { check?: (v: unknown) => string | null }, out: unknown): AgentRunner => ({
  name: 'fake', pinnedVersion: '0', preflight: async () => ({ ok: true, failures: [] }),
  run: async (r) => { seen.check = r.check; return { outcome: 'completed', structuredOutput: out, usage: { toolCalls: 0, modelTurns: 1, wallMs: 1 } }; },
});

test('the output contract describes granted tools even without a repository snapshot', () => {
  const workspace = outputContract({ tools: { allow: ['read', 'shell', 'edit'] }, resultSchema: schema });
  assert.match(workspace, /read, shell and edit/);
  assert.doesNotMatch(workspace, /No tools|do not call any tool|everything you need is above/);
  assert.match(outputContract({ tools: { allow: [] }, resultSchema: schema }), /No tools are available/);
  const repo = outputContract({ repoContext: true, tools: { allow: ['read', 'glob', 'grep'] }, resultSchema: schema });
  assert.match(repo, /\.\/repo/);
  assert.match(repo, /final answer/);
  assert.match(repo, /read\(\{"path":"\.\/repo"\}\)/, 'directory navigation uses a real tool');
  assert.match(repo, /glob\(\{"path":"\.\/repo","pattern":"tests\/\*\*"\}\)/, 'searches have an explicit repository root');
});

test('the repair prompt names the validator\'s problem for a schema misfit and stays generic for unparseable text', () => {
  assert.match(repairPrompt('/a must be string'), /was rejected: \/a must be string/);
  assert.doesNotMatch(repairPrompt(), /was rejected/); assert.match(repairPrompt(), /did not contain the required JSON/);
  assert.ok(repairPrompt('x'.repeat(5000)).length > 5000, 'the validator message is carried whole');
});

test('runValidated hands the harness a check that reports the schema problem, and still rejects a misfit itself', async () => {
  const seen: { check?: (v: unknown) => string | null } = {};
  const bad = await runValidated(runner(seen, { a: '', extra: 1 }), req(), { stopped: () => false });
  assert.equal(bad.accepted, false); assert.match((bad as { reason: string }).reason, /structured output rejected/);
  assert.ok(seen.check, 'the harness receives the check'); assert.equal(seen.check!({ a: 'ok' }), null); assert.match(seen.check!({ a: '' }) ?? '', /fewer than 1/);
  const good = await runValidated(runner(seen, { a: 'ok' }), req(), { stopped: () => false }); assert.equal(good.accepted, true);
});

// ADR 0036 d1: a session is told every limit in force and no limit that is unset; the stated numbers are the numbers the runner enforces (PRD section 11 evidence item 19).
const bare = (budgets?: Budgets, window?: number) => outputContract({ tools: { allow: [] }, resultSchema: schema, ...(budgets ? { budgets } : {}) }, window);
/** What BudgetMonitor actually enforces, found by driving it: the largest count or elapsed time it lets through, or undefined when it never trips within the probe. */
const enforcedBy = (b: Budgets): { toolCalls?: number; modelTurns?: number; wallTimeMs?: number } => {
  const out: { toolCalls?: number; modelTurns?: number; wallTimeMs?: number } = {};
  for (const k of ['toolCalls', 'modelTurns'] as const) {
    const limit = k === 'toolCalls' ? b.maxToolCalls : b.maxModelTurns; if (!Number.isFinite(limit)) { assert.equal(new BudgetMonitor(b, new AbortController()).observe({ [k]: 1_000_000 }), null, `${k} is unset: it never trips`); continue; }
    const m = new BudgetMonitor(b, new AbortController()); assert.equal(m.observe({ [k]: limit }), null, `${k} ${limit} itself is allowed`); assert.match(m.observe({ [k]: 1 }) ?? '', /exceeded/, `${k} ${limit + 1} trips`); out[k] = limit;
  }
  if (Number.isFinite(b.wallTimeMs)) { let now = 0; const m = new BudgetMonitor(b, new AbortController(), () => now); now = b.wallTimeMs; assert.equal(m.observe({}), null, 'the wall limit itself is allowed'); now = b.wallTimeMs + 1; assert.match(m.observe({}) ?? '', /wall-time budget/); out.wallTimeMs = b.wallTimeMs; }
  else { let now = 0; const m = new BudgetMonitor(b, new AbortController(), () => now); now = 1e12; assert.equal(m.observe({}), null, 'wallTimeMs is unset: it never trips'); }
  return out;
};

test('with nothing set the output contract says nothing about limits (it is byte-identical to the contract with no budgets passed)', () => {
  assert.equal(bare(NO_BUDGETS), bare()); assert.doesNotMatch(bare(NO_BUDGETS), /limit|at most|model turns|tool calls|wall time|context window/i);
});

test('the output contract states each budget that is set and the loaded window, and no budget that is unset; the stated numbers equal what BudgetMonitor enforces', () => {
  const all: Budgets = { maxToolCalls: 7, maxModelTurns: 5, wallTimeMs: 90_000 };
  const text = bare(all, 262_144);
  assert.match(text, /at most 5 model turns/); assert.match(text, /at most 7 tool calls/); assert.match(text, /at most 90000 ms of wall time/); assert.match(text, /context window is 262144 tokens/);
  assert.deepEqual(statedLimits(all, 262_144), { modelTurns: 5, toolCalls: 7, wallTimeMs: 90_000, contextWindow: 262_144 });
  assert.deepEqual({ ...statedLimits(all) }, enforcedBy(all), 'the budgets stated are the budgets the monitor enforces');
  for (const [name, b, gone] of [['model turns only', { ...NO_BUDGETS, maxModelTurns: 5 }, /tool calls|wall time/], ['tool calls only', { ...NO_BUDGETS, maxToolCalls: 7 }, /model turns|wall time/], ['wall time only', { ...NO_BUDGETS, wallTimeMs: 90_000 }, /model turns|tool calls/]] as const) {
    const t = bare(b); assert.doesNotMatch(t, gone, name); assert.doesNotMatch(t, /context window/, name + ': no window was given'); assert.deepEqual(statedLimits(b), enforcedBy(b), name);
  }
  assert.match(bare(NO_BUDGETS, 8192), /context window is 8192 tokens/); assert.doesNotMatch(bare(NO_BUDGETS, 8192), /at most|Warden ends the session/, 'a window alone is not a budget');
  assert.doesNotMatch(bare(all), /context window/, 'no window known: none stated');
});

test('an environmentProblem on an accepted result reaches the runner\'s sink with its task and item, and never changes acceptance; a rejected result reports nothing', async () => {
  const withProblem = { ...schema, properties: { ...schema.properties, environmentProblem: environmentProblemSchema } };
  const sent: ProblemReport[] = []; const sink = (out: unknown): AgentRunner => ({ ...runner({}, out), reportProblem: (p) => { sent.push(p); } });
  const ok = await runValidated(sink({ a: 'ok', environmentProblem: { kind: 'missing-input', detail: 'the packet has no diff' } }), { ...req(), resultSchema: withProblem }, { stopped: () => false });
  assert.equal(ok.accepted, true); assert.deepEqual((ok as { problem?: unknown }).problem, { kind: 'missing-input', detail: 'the packet has no diff' }); assert.deepEqual(sent, [{ task: 't', item: 1, kind: 'missing-input', detail: 'the packet has no diff' }]);
  sent.length = 0; const plain = await runValidated(sink({ a: 'ok' }), { ...req(), resultSchema: withProblem }, { stopped: () => false }); assert.equal(plain.accepted, true); assert.equal((plain as { problem?: unknown }).problem, undefined); assert.deepEqual(sent, []);
  const bad = await runValidated(sink({ a: '', environmentProblem: { kind: 'environment', detail: 'x' } }), { ...req(), resultSchema: withProblem }, { stopped: () => false }); assert.equal(bad.accepted, false); assert.deepEqual(sent, [], 'a result that is not accepted reports nothing');
  const wrongKind = await runValidated(sink({ a: 'ok', environmentProblem: { kind: 'sad', detail: 'x' } }), { ...req(), resultSchema: withProblem }, { stopped: () => false }); assert.equal(wrongKind.accepted, false, 'a kind outside the closed set is a schema misfit');
  assert.equal((await runValidated(runner({}, { a: 'ok', environmentProblem: { kind: 'environment', detail: 'x' } }), { ...req(), resultSchema: withProblem }, { stopped: () => false })).accepted, true, 'a runner with no sink still accepts the result');
});

test('a sink that throws does not fail the item: the result is still accepted with its report', async () => {
  const withProblem = { ...schema, properties: { ...schema.properties, environmentProblem: environmentProblemSchema } };
  const r = { ...runner({}, { a: 'ok', environmentProblem: { kind: 'tool-failure', detail: 'x' } }), reportProblem: () => { throw new Error('disk full'); } } as AgentRunner;
  const out = await runValidated(r, { ...req(), resultSchema: withProblem }, { stopped: () => false }); assert.equal(out.accepted, true); assert.deepEqual((out as { problem?: unknown }).problem, { kind: 'tool-failure', detail: 'x' });
});
