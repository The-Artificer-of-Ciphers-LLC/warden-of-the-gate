import type { ValidateFunction } from 'ajv/dist/2020.js';
import { ajv, ajvMessages } from '../config/schemas.ts';
import type { EffectiveProfile } from '../config/profile.ts';
import { recordSurface, surfaceProblems } from './tool-surface.ts';
import type { LiveSurface, McpServerEntry } from './tool-surface.ts';
import type { SkillOffer } from '../skills/skills.ts';
import { problemOf } from './environment-problem.ts';
import type { EnvironmentProblem, ProblemReport } from './environment-problem.ts';
import type { SessionReport } from './session-record.ts';

/** The single thin seam between warden-core and a harness (ADR 0006). No plugin framework, no second adapter in P1. Harness differences
 *  (launching headless sessions, obtaining structured output, pinning tools) live inside an adapter; the core never changes per harness. */
export interface ToolSurface { allow: string[]; /** MCP servers the session is given (ADR 0030 d1); none is adopted today. */ servers?: McpServerEntry[] }                  // named allows over a deny-all start (P0: unlisted names grant nothing; positive-controlled)
/** A budget left unset is `Infinity`: no cap (owner ruling 2026-11-29, "i want every limit removed that isn't measured"). A number here comes from a measured run or an operator's setting. */
export interface Budgets { maxToolCalls: number; maxModelTurns: number; wallTimeMs: number }
export const NO_BUDGETS: Budgets = { maxToolCalls: Infinity, maxModelTurns: Infinity, wallTimeMs: Infinity };
/** `workspace`: a directory the session may work in (writable only when asked). Without it the packet directory is the read-only workspace. */
export interface SessionRequest { task: string; item: number; /** ADR 0035: the skills assigned to this task (exact ids, read from the trusted base). The runner delivers exactly these and allows exactly these; absent or empty: none. */ skills?: SkillOffer[]; packetDir: string; tools: ToolSurface; resultSchema: object; budgets: Budgets; expectedModel: string; workspace?: { dir: string; writable: boolean; /** Workspace-relative paths the OS refuses to let the session change (ADR 0014 frozen tests). */ denyWrite?: string[]; /** Trusted dependency roots linked into this workspace, made available read-only. */ readonlyPaths?: string[] }; /** ADR 0033 d3 / loop monitor: a per-session override of the profile's reasoning effort word (a word of the closed set), applied to this session only. Absent: the profile's own word. A runner that does not set `supportsEffortOverride` never receives it. */ effort?: string; /** The packet holds a read-only snapshot of the repository under ./repo: the session may read and list it, nothing else. */ repoContext?: boolean; /** Set by runValidated: the schema check as a function, so a harness can put the validator's own message back to the model in a repair round instead of failing a reply that parsed but did not fit the schema. Returns the problem, or null when the value fits. */ check?: (value: unknown) => string | null }
export interface PreflightReport { ok: boolean; /** The interaction profile the runner actually applied (ADR 0033 d3), for verdict provenance. Absent: none applied. */ profile?: EffectiveProfile; /** The tools and servers the live session lists, when the runner can observe them (ADR 0030 d1). Absent: not observed; a listed tool or server off the request's recorded surface fails the run closed. */ surface?: LiveSurface; harnessVersion?: string; resolvedModel?: string; isolation?: string; /** Endpoint tier (MODEL-CONNECTIONS vocabulary) and the endpoint's host:port, for verdict provenance. Absent => recorded as `unknown`. */ tier?: string; endpoint?: string; /** W-67: the registry id of the endpoint and its API style, when the run came through the registry. Absent on a runner built from a bare URL. */ endpointId?: string; apiStyle?: string; failures: string[] }
/** The harness as a run records it: its name plus the version the preflight observed (e.g. "opencode 2.4.1"). A configured label that already
 *  carries a version keeps it only when nothing was observed; an observed version always replaces it. */
export const harnessLabel = (harness: string, observed?: string) => observed ? `${harness.split(' ')[0]} ${observed}` : harness;
/** W-15 (PRD section 9 [R]): a session that hits a budget ends as `timed-out` (the wall-time budget) or `budget-exhausted` (the model-turn or tool-call budget), apart from `failed`. Neither is an item failure. */
export type BudgetOutcome = 'timed-out' | 'budget-exhausted';
export type SessionOutcome = 'completed' | 'interrupted' | BudgetOutcome | 'failed';
/** `usage`: what the session used. A harness that can see them adds the prompt's length in characters and the largest input and output token counts of any one turn, so the window and the output limit can be set from measured runs. */
export interface SessionUsage { toolCalls: number; modelTurns: number; wallMs: number; promptChars?: number; maxInputTokens?: number; maxOutputTokens?: number; /** The last assistant turn's finish reason as the harness reported it (e.g. `stop`, `length`), so an output-cap cut is distinguishable from a malformed reply. Never carries reply text. */ finishReason?: string; /** The last assistant turn's token counts, as reported. */ tokens?: { input: number; output: number; reasoning: number } }
export interface SessionResult { outcome: SessionOutcome; structuredOutput?: unknown; transcriptPath?: string; usage: SessionUsage; reason?: string; /** ADR 0035 d5: the ids of the offered skills the session loaded (a completed `skill` tool call in the harness's own record), sorted. Present only when skills were offered; an empty list means none was loaded. A runner that cannot observe a load leaves it out. */ skillsLoaded?: string[] }
export interface AgentRunner {
  /** `pinnedVersion`: the harness version, or range of versions, the adapter accepts (OpenCode: `>=2.2.7 <3.0.0`, ADR 0004). */
  readonly name: string; readonly pinnedVersion: string;
  /** The harness version the last preflight observed, i.e. what this run actually used; recorded with the run's result. */
  readonly observedVersion?: string;
  /** True only when `run` applies `SessionRequest.effort` to the session it starts. The loop monitor raises effort only through a runner that says so, so an override is never recorded that was not sent. */
  readonly supportsEffortOverride?: boolean;
  /** The context window the runner loaded the model with, in tokens, when it is confirmed; stated to each session (ADR 0036 d1). Absent: unknown, so not stated. */
  readonly contextWindow?: number;
  /** Where `runValidated` sends an `environmentProblem` found on an accepted result (ADR 0036 d4). Absent: reports are not recorded; the result is judged the same either way. */
  reportProblem?: (p: ProblemReport) => void;
  /** Where `runValidated` sends each session it ran, accepted or not, with its usage (W-68: finish reason and token counts are recorded for a live run). Absent: sessions are not recorded; the result is judged the same either way. */
  reportSession?: (s: SessionReport) => void;
  /** Resolved model + all enabled providers must be local, isolation present, endpoint answering. Any unknown => ok:false (blocks execution). */
  /** `signal` is the run's own: a check that waits on the endpoint ends when it aborts (an interrupt, or the session's configured wall time). Preflight sets no deadline of its own. */
  preflight(signal?: AbortSignal): Promise<PreflightReport>;
  /** Fresh serial session. MUST honor `signal` (interrupt) and call `monitor.observe` as tool calls/turns happen. */
  run(req: SessionRequest, signal: AbortSignal, monitor: BudgetMonitor): Promise<SessionResult>;
}

/** Runner-enforced budget. P0 finding: the harness step cap bounds model steps only, not tool calls (one step can batch many), so the
 *  runner owns tool-call and wall-clock budgets and aborts the session when exceeded. */
export class BudgetMonitor {
  toolCalls = 0; modelTurns = 0; exceeded: string | null = null; /** Which outcome the budget hit names; null until a budget is hit. */ kind: BudgetOutcome | null = null; private started: number; private budgets: Budgets; private abort: AbortController; private clock: () => number;
  constructor(budgets: Budgets, abort: AbortController, clock: () => number = Date.now) { this.budgets = budgets; this.abort = abort; this.clock = clock; this.started = clock(); }
  observe(d: { toolCalls?: number; modelTurns?: number }): string | null {
    this.toolCalls += d.toolCalls ?? 0; this.modelTurns += d.modelTurns ?? 0;
    const why = this.toolCalls > this.budgets.maxToolCalls ? `tool-call budget ${this.budgets.maxToolCalls} exceeded`
      : this.modelTurns > this.budgets.maxModelTurns ? `model-turn budget ${this.budgets.maxModelTurns} exceeded`
      : this.clock() - this.started > this.budgets.wallTimeMs ? `wall-time budget ${this.budgets.wallTimeMs}ms exceeded` : null;
    if (why && !this.exceeded) { this.exceeded = why; this.kind = why.startsWith('wall-time') ? 'timed-out' : 'budget-exhausted'; this.abort.abort(new Error(why)); }
    return this.exceeded;
  }
  usage(): SessionUsage { return { toolCalls: this.toolCalls, modelTurns: this.modelTurns, wallMs: this.clock() - this.started }; }
}

/** Every limit in force for a session, as `BudgetMonitor` enforces it (a budget is in force when finite) plus the loaded context window when one is confirmed (ADR 0036 d1). An unset limit is absent, so it is never stated. */
export function statedLimits(b?: Budgets, contextWindow?: number): { modelTurns?: number; toolCalls?: number; wallTimeMs?: number; contextWindow?: number } {
  return { ...(b && Number.isFinite(b.maxModelTurns) ? { modelTurns: b.maxModelTurns } : {}), ...(b && Number.isFinite(b.maxToolCalls) ? { toolCalls: b.maxToolCalls } : {}), ...(b && Number.isFinite(b.wallTimeMs) ? { wallTimeMs: b.wallTimeMs } : {}), ...(contextWindow !== undefined ? { contextWindow } : {}) };
}
const limitsText = (b?: Budgets, contextWindow?: number): string => {
  const l = statedLimits(b, contextWindow); const budgets = [l.modelTurns !== undefined ? `at most ${l.modelTurns} model turns` : '', l.toolCalls !== undefined ? `at most ${l.toolCalls} tool calls` : '', l.wallTimeMs !== undefined ? `at most ${l.wallTimeMs} ms of wall time` : ''].filter(Boolean);
  return [budgets.length ? `Limits for this session: ${budgets.join(', ')}. Warden ends the session when one of them is passed.` : '', l.contextWindow !== undefined ? `The loaded context window is ${l.contextWindow} tokens.` : ''].filter(Boolean).join(' ');
};

/** What every harness appends to a task's prompt: which tools the session has, the limits in force (only those that are set, ADR 0036 d1), then the output contract and the JSON Schema. Exported so a task can measure its prompt
 *  exactly (audit 2026-11-29 item 9: the review's prompt overhead is measured, not estimated). `budgets` and `contextWindow` are what the runner enforces and holds; pass them to measure the prompt the session is really sent. */
export function outputContract(req: Pick<SessionRequest, 'repoContext' | 'tools' | 'resultSchema'> & { budgets?: Budgets }, contextWindow?: number): string {
  const names = req.tools.allow; const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
  const tools = names.length ? `Use the ${list} tools as needed${req.repoContext ? ' on the read-only repository under ./repo' : ' within the granted workspace permissions'} to investigate the task. Tool calls and intermediate progress are not your final answer.`
    : 'No tools are available in this session; base your answer on the supplied packet.';
  const navigation = req.repoContext && ['read', 'glob', 'grep'].every((name) => names.includes(name))
    ? 'Tool paths are relative to the packet workspace. Use read({"path":"./repo"}) to list the repository directory. For glob and grep set "path":"./repo"; glob patterns are relative to that search root, e.g. glob({"path":"./repo","pattern":"tests/**"}), without a leading "./". Tool results may be paginated or truncated: follow read offsets and narrow searches to obtain missing relevant evidence. An incomplete result is not proof of absence.'
    : '';
  return [tools, navigation, limitsText(req.budgets, contextWindow), 'Your final answer must be a single JSON object and nothing else (no prose, no code fences). It must conform to this JSON Schema:', JSON.stringify(req.resultSchema)].filter(Boolean).join('\n');
}

/** `problem`: the `environmentProblem` on an accepted result, if it carried one (ADR 0036 d4); acceptance does not depend on it. */
export type ValidatedResult = { accepted: true; output: unknown; result: SessionResult; problem?: EnvironmentProblem } | { accepted: false; reason: string; result?: SessionResult };
/** Runner-side orchestration: preflight (refuses when stopped / unverified), fresh session, budget enforcement, then Ajv re-validation of
 *  the structured output regardless of harness. Validity is necessary, not sufficient: the core still validates scope/identity/effects. */
export async function runValidated(runner: AgentRunner, req: SessionRequest, o: { stopped: () => boolean; signal?: AbortSignal; clock?: () => number; /** The caller's own check of a reply that fits the schema: the problem, or null. Its exact text goes back to the model on the repair turn through `req.check`; the final rejection stays the caller's. */ semantic?: (output: unknown) => string | null }): Promise<ValidatedResult> {
  if (o.stopped()) return { accepted: false, reason: 'stopped: no new local model work' };
  // Preflight has no deadline of its own (2026-11-29 limits ruling). It ends through the run's limits: the caller's signal, and the session's wall time when one is configured.
  const ac = new AbortController(); const onStop = () => ac.abort(o.signal!.reason); if (o.signal?.aborted) onStop(); else o.signal?.addEventListener('abort', onStop);
  const wall = req.budgets.wallTimeMs; let preflightTimedOut = false; const timer = Number.isFinite(wall) ? setTimeout(() => { preflightTimedOut = true; ac.abort(new Error(`wall-time budget ${wall}ms exceeded`)); }, wall) : undefined;
  const pf = await runner.preflight(ac.signal).catch((e) => ({ ok: false, failures: [e instanceof Error ? e.message : String(e)] } as PreflightReport)).finally(() => clearTimeout(timer));
  if (!pf.ok && preflightTimedOut) return { accepted: false, reason: `wall-time budget ${wall}ms exceeded during preflight`, result: { outcome: 'timed-out', usage: { toolCalls: 0, modelTurns: 0, wallMs: wall } } };
  if (!pf.ok) return { accepted: false, reason: 'preflight failed: ' + pf.failures.join('; ') };
  const off = surfaceProblems(recordSurface(req.tools.allow, req.tools.servers), pf.surface); if (off.length) return { accepted: false, reason: 'preflight failed: ' + off.join('; ') };   // ADR 0030 d1: fail closed
  let validate: ValidateFunction; try { validate = ajv.compile(req.resultSchema); } catch (e) { return { accepted: false, reason: 'result schema invalid: ' + String(e) }; }
  const mon = new BudgetMonitor(req.budgets, ac, o.clock);
  const res = await runner.run({ ...req, check: (v) => (validate(v) ? (o.semantic?.(v) ?? null) : ajvMessages(validate).join('; ')) }, ac.signal, mon);
  const told = (v: ValidatedResult): ValidatedResult => { const r = v.result ?? res; try { runner.reportSession?.({ task: req.task, item: req.item, outcome: r.outcome, accepted: v.accepted, ...(v.accepted ? {} : { reason: v.reason }), usage: r.usage }); } catch { /* a sink that fails never fails the item */ } return v; };
  // A runner may add what filled the turns to the budget reason (OpenCode: turnShape); it is kept when it names the same budget the monitor recorded.
  if (mon.exceeded) return told({ accepted: false, reason: res.reason?.startsWith(mon.exceeded) ? res.reason : mon.exceeded, result: { ...res, outcome: mon.kind ?? 'budget-exhausted', usage: { ...res.usage, ...mon.usage() } } });
  if (res.outcome !== 'completed') return told({ accepted: false, reason: `session ${res.outcome}${res.reason ? ': ' + res.reason : ''}`, result: res });
  if (!validate(res.structuredOutput)) return told({ accepted: false, reason: 'structured output rejected: ' + ajvMessages(validate).join('; '), result: res });
  const problem = problemOf(res.structuredOutput); if (problem) { try { runner.reportProblem?.({ task: req.task, item: req.item, ...problem }); } catch { /* a sink that fails never fails the item: a report is not a verdict */ } }
  return told({ accepted: true, output: res.structuredOutput, result: res, ...(problem ? { problem } : {}) });
}

/** The budget outcome of a result that was not accepted, or undefined when it ended another way. */
export const budgetOutcomeOf = (res: ValidatedResult): BudgetOutcome | undefined => (!res.accepted && (res.result?.outcome === 'timed-out' || res.result?.outcome === 'budget-exhausted') ? res.result.outcome : undefined);
/** How many sessions of one item ended on a budget, kept on the item's record apart from its attempts (owner decision 2026-12-11: the attempt is given back). */
export interface BudgetHits { timedOut: number; budgetExhausted: number }
export const countBudgetHit = (h: BudgetHits | undefined, k: BudgetOutcome): BudgetHits => ({ timedOut: (h?.timedOut ?? 0) + (k === 'timed-out' ? 1 : 0), budgetExhausted: (h?.budgetExhausted ?? 0) + (k === 'budget-exhausted' ? 1 : 0) });
/** What a task says when its session ended on a budget. `what` names the task; `kept` says what happened to its attempt. */
export const budgetNotice = (k: BudgetOutcome, what: string, reason: string, kept: string): string => `${what} ended as ${k}: ${reason}. This is a budget outcome, not an item failure: no partial result was used. ${kept}`;

/** The one repair prompt, shared by every harness: says what was wrong, never what the answer should be. A parse problem and a schema problem read differently so the model fixes the right thing. */
export type ReplyFault = 'markup' | 'truncated' | 'prose';
export const repairPrompt = (schemaProblem?: string, parseProblem?: string, fault?: ReplyFault): string => {
  if (schemaProblem) return `Your last reply was JSON but was rejected: ${schemaProblem}. Do not call any tool now. Reply now with only the corrected single JSON object that conforms to the schema (no extra properties, every required field present), changing only what the problem names.`;
  if (fault === 'markup') return 'Your last reply was tool-call markup (<tool_call> or <function=...> tags), not the JSON object. Nothing in that markup was run or taken as the answer, and no tool can be called now. Reply now with only the JSON object itself as plain text: one object that starts with { and ends with }, whose properties are the schema\'s fields written as JSON (not as tags), and that conforms to the schema.';
  if (fault === 'truncated') return `Your last reply stopped before the JSON object was complete (the parser said: ${parseProblem}). Do not call any tool now. Reply now with only the complete single JSON object that conforms to the schema: every string, brace and bracket closed, ending with the closing brace of the outer object.`;
  if (fault === 'prose') return `Your last reply was text with no JSON object in it (${parseProblem}). Do not call any tool now. Reply now with only the single JSON object that conforms to the schema, as plain text, without any prose before or after it.`;
  return `Your last reply did not contain the required JSON object${parseProblem ? ` (the parser said: ${parseProblem})` : ''}. Do not call any tool now. Reply now with only the single JSON object that conforms to the schema${parseProblem ? ', with every brace and bracket closed in the right order' : ''}.`;
};

/** P1 has no model-backed task: this adapter is the honest "not ready" implementation. It never fabricates a result. */
export class NotReadyRunner implements AgentRunner {
  readonly name = 'not-ready'; readonly pinnedVersion = 'none';
  async preflight(): Promise<PreflightReport> { return { ok: false, failures: ['no harness adapter installed in P1 (OpenCode adapter lands in P3)'] }; }
  async run(): Promise<SessionResult> { return { outcome: 'failed', reason: 'not-ready', usage: { toolCalls: 0, modelTurns: 0, wallMs: 0 } }; }
}
