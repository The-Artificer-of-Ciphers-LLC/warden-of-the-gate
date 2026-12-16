import { execFileSync, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { containmentSelfTest, developerBin, spawnContained } from './seatbelt.ts';
import type { ContainmentSpec } from './seatbelt.ts';
import { outputContract, repairPrompt } from './agent-runner.ts';
import type { ProblemReport } from './environment-problem.ts';
import type { SessionReport } from './session-record.ts';
import type { AgentRunner, BudgetMonitor, PreflightReport, ReplyFault, SessionRequest, SessionResult } from './agent-runner.ts';
import { OPENCODE_FLOOR, OPENCODE_MAJOR, SUPPORTED_OPENCODE } from '../version.ts';
import type { Sampling } from '../config/defaults.ts';
import { profileForTask } from '../config/profile.ts';
import type { EffectiveProfile } from '../config/profile.ts';
import { loadedSkillIds, materializeSkills, skillPermissions } from '../skills/skills.ts';

/** The OpenCode adapter (ADR 0006), lifted from the P0 runtime proof. One fresh serial session per call: a contained headless server
 *  on a random loopback port, hardened environment and isolated XDG state, a deny-all tool surface, local-only provider. The packet is inlined
 *  into the prompt and the model replies with one JSON object (structured output is prompt-driven, then Ajv-validated by the caller).
 *  The runner, not the harness, enforces tool-call and wall-clock budgets (P0: the harness step cap bounds model steps only). */
export { OPENCODE_FLOOR, OPENCODE_MAJOR, SUPPORTED_OPENCODE };
export const DEFAULT_OPENCODE_BIN = '/opt/homebrew/bin/opencode';
export const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', '[::1]', 'localhost']);
const HARDEN_ENV: Record<string, string> = {
  OPENCODE_DISABLE_MODELS_FETCH: '1', OPENCODE_DISABLE_FREE_MODELS: '1', OPENCODE_DISABLE_AUTOUPDATE: '1', OPENCODE_DISABLE_PROJECT_CONFIG: '1', OPENCODE_FILEWATCHER_DISABLE: '1',
};
const DENY_ALL = { action: '*', resource: '*', effect: 'deny' as const };
/** The permission list of one session: deny everything, then allow the request's named tools, then allow each assigned skill by exact id (`skill@<id>`). A skill that is not assigned is never allowed, so OpenCode advertises none of the others it may find (its own built-ins, or a `.claude/skills` or `.opencode/skills` directory in the workspace). */
export const sessionPermissions = (req: Pick<SessionRequest, 'tools' | 'skills'>) => [DENY_ALL, ...req.tools.allow.map((a) => ({ action: a, resource: '*', effect: 'allow' as const })), ...skillPermissions(req.skills)];
/** The id Warden registers its one configured model server under. It must not be an id OpenCode already knows: OpenCode merges a config provider into a
 *  built-in one of the same id, so Warden's former provider id (the one OpenCode itself ships for a local model server) pulled OpenCode's catalogue models for that server in beside the configured one. mlx-serve is the MVP
 *  server (owner, 2026-11-28: "we are only using mlx-serve"), but the provider is the plain OpenAI-compatible endpoint at `baseURL`, whatever serves it. */
export const LOCAL_PROVIDER_ID = 'mlx-serve';
export const LOCAL_PROVIDER_NAME = 'mlx-serve (local)';
/** OpenCode's built-in local provider that Warden denies by policy. The allowlist is the real containment: `judgeRouting` refuses any enabled provider other than the configured one, so
 *  no further built-in id is named here. Live check (OpenCode 2.4.1, mlx-serve on :11234, a stand-in server on OpenCode's default LM Studio port): with no deny entry for that provider
 *  OpenCode registered only the configured provider, so the entry was dropped. */
export const BUILTIN_LOCAL_PROVIDERS = ['ollama'] as const;

/** `reply-rejected`: a final reply that failed to parse or to fit the schema, kept for diagnosis. Emitted only to an opt-in trace sink (never to reports): `text` is the reply
 *  whole, `error` the parse or schema problem handed to the repair prompt. */
export type OpenCodeTrace = { kind: 'prompt'; text: string } | { kind: 'messages'; messages: unknown[] }
  | { kind: 'reply'; round: number; chars: number; text: string; finishReason?: string; tokens?: { input: number; output: number; reasoning: number } }
  | { kind: 'reply-rejected'; round: number; /** `empty`: no text at all; `unparseable`: text with no parseable JSON object; `schema`: JSON the validator rejected (`error` is the validator's message). */ reason: 'empty' | 'unparseable' | 'schema'; error: string; chars: number; text: string; finishReason?: string; tokens?: { input: number; output: number; reasoning: number } };
/** `prompt-only` (default): the schema is only in the prompt. `json-schema`: tool-less tasks also send `response_format` json_schema (server-side grammar); Ajv stays the gate. */
export type StructuredOutputMode = 'prompt-only' | 'json-schema';
export interface OpenCodeOptions { /** The endpoint's API style (W-67): picks the OpenCode provider package. Default: openai-chat-completions. */ apiStyle?: ApiStyle; /** W-67: the registered endpoint this runner serves, for the record: its id, its registry tier and its real host:port. `baseURL` is then either that endpoint (a loopback server with no key) or the Warden forwarder in front of it. Absent: a runner built from a bare URL, recorded as before. */ endpoint?: { id: string; tier: string; host: string }; bin?: string; /** lowest accepted 2.x version; defaults to OPENCODE_FLOOR. */ minVersion?: string; baseURL?: string; modelId: string; contextLimit?: number; outputLimit?: number; /** false turns OpenCode's automatic compaction off (an experiment switch; default is OpenCode's own). */ autoCompact?: boolean; /** share of the loaded window (0..1) at which a session is told to answer now; 0 disables. */ windowGuard?: number; /** A prompt longer than this is refused before the session starts. Unset: no cap (owner ruling 2026-11-29: no limit that is not measured); the model's own window still applies, and each session records its prompt length and token counts. */ maxPromptChars?: number; startupMs?: number; /** The model's sampling settings from `runtime.sampling` (config/defaults.ts); each set key goes into every request body under its OpenAI name. */ sampling?: Sampling; /** Replay-only compatible broker; the upstream is separately identified by the operator. */ replayBroker?: { endpoint: string }; /** Opt-in: `json-schema` adds `response_format: {type:'json_schema', json_schema:{name, schema}}` to the model entry's request body for a session whose task has no tools. Default `prompt-only`; nothing else changes. */ structuredOutput?: StructuredOutputMode; /** ADR 0033: the effective interaction profile (config/profile.ts). It fills what an explicit option leaves unset: window, sampling, structured-output mode (with its target, task list and withTools rule) and the reasoning effort sent to the server. An explicit option wins (a `--context-limit` flag is recorded as an override in the profile itself). Reported in the preflight for provenance. */ profile?: EffectiveProfile | null; /** Opt-in capture of sensitive harness-visible messages and prompts. */ trace?: (event: OpenCodeTrace) => void; /** Receives each `environmentProblem` found on an accepted result (ADR 0036 d4); the command records it. Absent: reports are not recorded. */ onProblem?: (p: ProblemReport) => void; /** Called by `runValidated` for each session it ran, accepted or not (W-68). */ onSession?: (s: SessionReport) => void }

export function classifyBaseURL(raw: string): { local: boolean; host: string; port?: number; reason?: string } {
  let u: URL; try { u = new URL(raw); } catch { return { local: false, host: raw, reason: 'unparseable URL' }; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { local: false, host: u.hostname, reason: `protocol ${u.protocol}` };
  if (u.username || u.password) return { local: false, host: u.hostname, reason: 'userinfo present (lookalike host trick)' };
  if (!LOOPBACK_HOSTS.has(u.hostname)) return { local: false, host: u.hostname, reason: `host ${u.hostname} is not a loopback literal` };
  return { local: true, host: u.hostname, port: Number(u.port || (u.protocol === 'https:' ? 443 : 80)) };
}

/** `opencode --version` prints e.g. "opencode v2.2.7"; compare only the semantic version. */
export function parseVersion(out: string): string | undefined { return out.match(/(\d+\.\d+\.\d+)/)?.[1]; }

const triple = (v: string) => v.split('.').map(Number);
/** Why an OpenCode version is refused, or undefined when it is accepted: same major as OPENCODE_MAJOR (2) and not below the floor (2.2.7). */
export function openCodeVersionProblem(version: string, floor: string = OPENCODE_FLOOR): string | undefined {
  if (!/^\d+\.\d+\.\d+$/.test(version)) return `opencode version "${version}" is not a version number`;
  const [ma, mi, pa] = triple(version); const [fa, fi, fp] = triple(floor);
  if (ma !== OPENCODE_MAJOR) return `opencode ${version} is outside the supported range ${SUPPORTED_OPENCODE} (major ${ma}, Warden supports ${OPENCODE_MAJOR}.x)`;
  if (ma < fa || (ma === fa && (mi < fi || (mi === fi && pa < fp)))) return `opencode ${version} is older than ${floor}, the lowest supported version (${SUPPORTED_OPENCODE})`;
  return undefined;
}

export type ApiStyle = 'openai-chat-completions' | 'openai-responses' | 'anthropic-messages';
export const PROVIDER_PACKAGES: Record<ApiStyle, string> = { 'openai-chat-completions': '@ai-sdk/openai-compatible', 'openai-responses': '@opencode/ai/providers/openai-compatible/responses', 'anthropic-messages': '@opencode/ai/providers/anthropic-compatible' };
/** W-67: the OpenCode provider package that speaks each API style, and what the session is configured with for it. Checked live on OpenCode 2.4.1 against mlx-serve on 2026-12-09: one session per style completed,
 *  and the requests went to `/chat/completions`, `/responses` and `/messages` under the base URL. The two native packages refuse to start a turn without a credential ("Missing auth credential: apiKey"), so
 *  they get the fixed placeholder below; it is not a secret, and a real key is added outside the sandbox by the forwarder (runner/forwarder.ts), which drops this one. */
export const SESSION_KEY_PLACEHOLDER = 'warden-session';
/** What removes OpenCode's own output cap when no output limit is configured, per style (same live check): Chat Completions takes `max_completion_tokens: null`, Responses takes `max_output_tokens: null`
 *  (without it OpenCode sent 31893 for a 32768 window). Messages has no such field: the spec requires `max_tokens`, and OpenCode sends its own number. */
const NO_OUTPUT_CAP: Record<ApiStyle, Record<string, null>> = { 'openai-chat-completions': { max_completion_tokens: null }, 'openai-responses': { max_output_tokens: null }, 'anthropic-messages': {} };

/** The request-body fields that carry the profile's reasoning effort, by the channel the profile names (ADR 0033 d1): `reasoning_effort` is the OpenAI field, `chat_template_kwargs.<kwarg>` is the template variable
 *  the profile names (Warden does not pick a model's variable), `enable_thinking` can only switch thinking off. "off" is stored as intent and rendered per channel: the OpenAI field takes `none` (verified on the
 *  live server, `off` there becomes `high`), a template kwarg takes the template's own word `off`. "default", sentVia `none`, an unset effort and a kwarg channel with no kwarg name send nothing. */
export function reasoningBody(r: NonNullable<EffectiveProfile['reasoning']> | undefined): Record<string, unknown> | undefined {
  if (!r || r.effort === undefined || r.effort === 'default') return undefined;
  switch (r.sentVia) {
    case 'reasoning_effort': return { reasoning_effort: r.effort === 'off' ? 'none' : r.effort };
    case 'chat-template-kwarg': return r.kwarg ? { chat_template_kwargs: { [r.kwarg]: r.effort } } : undefined;
    case 'enable_thinking': return r.effort === 'off' ? { enable_thinking: false } : undefined;
    default: return undefined;
  }
}

/** OpenCode V2 merges a model entry's `body` into each request it sends for that model (opencode.ai/docs/providers.md, model fields). The keys are the
 *  OpenAI chat-completions names, plus the `top_k`, `min_p` and `repetition_penalty` extensions that local OpenAI-compatible servers read. Unset keys are left
 *  out so the server's own defaults apply; no setting at all gives no `body`. */
export function samplingBody(s: Sampling | undefined): Record<string, number> | undefined {
  if (!s) return undefined;
  const pairs: Array<[string, number | undefined]> = [['temperature', s.temperature], ['top_p', s.topP], ['top_k', s.topK], ['min_p', s.minP], ['presence_penalty', s.presencePenalty], ['repetition_penalty', s.repetitionPenalty]];
  const body = Object.fromEntries(pairs.filter((p): p is [string, number] => typeof p[1] === 'number'));
  return Object.keys(body).length ? body : undefined;
}

/** Walks a JSON candidate (string-aware, so braces inside strings are not counted) and says what is wrong with its nesting: how many openers are still unclosed at
 *  the end (with the closers still owed, innermost first), or the first closer that does not match the innermost opener. Diagnosis only: it never edits the text,
 *  so a mis-nested or truncated object stays invalid and the schema check stays strict. */
export function nestingProblem(s: string): string | undefined {
  const stack: string[] = []; let inStr = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) { if (c === '\\') i++; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') stack.push('}');
    else if (c === '[') stack.push(']');
    else if (c === '}' || c === ']') {
      const want = stack.pop();
      if (want !== c) return `mismatched '${c}' at char ${i}, ${want ? `expected '${want}'` : 'nothing was open'}`;
      if (!stack.length) break;   // the first object is closed; whatever follows is not its nesting
    }
  }
  if (inStr) return `unterminated string at end of ${s.length} chars`;
  return stack.length ? `unclosed ${stack.length}, missing ${stack.toReversed().map((x) => `'${x}'`).join(' ')} at end of ${s.length} chars` : undefined;
}

/** Tool-call markup a model writes as text when its tool call is not one the session can run (`<tool_call><function=...>`): its braces are arguments, never the answer. */
const MARKUP_BLOCK = /<tool_call>[\s\S]*?(?:<\/tool_call>|$)|<function=[\s\S]*?(?:<\/function>|$)/g;
export function extractJson(text: string): { value?: unknown; error?: string; fault?: ReplyFault } {
  let t = text.trim();
  const markupAt = t.search(/<tool_call>|<function=/); const firstBrace = t.indexOf('{');
  const stripped = markupAt >= 0 && (firstBrace < 0 || markupAt < firstBrace) ? t.replace(MARKUP_BLOCK, '').trim() : t;   // markup inside a JSON string (after the first brace) is the answer's own text
  if (stripped !== t) {   // an object that follows the markup is still read; braces inside the markup never are
    if (stripped.indexOf('{') < 0) return { error: `the reply is tool-call markup, not a JSON object (${t.length} chars)`, fault: 'markup' };
    t = stripped;
  }
  const fence = t.match(/```(?:json)?[ \t]*\r?\n([\s\S]*?)```/);
  if (!fence && t.indexOf('{') < 0) return { error: `no JSON object in the reply (${t.length} chars)`, fault: 'prose' };
  const candidate = fence ? fence[1] : t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1);
  // Diagnose the whole tail from the first '{', not the slice to the last '}': that slice would hide a missing outer closer behind an inner one.
  try { return { value: JSON.parse(candidate) }; } catch (e) { const nesting = nestingProblem(fence ? candidate : t.slice(t.indexOf('{'))); return { error: `${(e as Error).message}${nesting ? `; ${nesting}` : ''}`, ...(nesting?.startsWith('unclosed') || nesting?.startsWith('unterminated') ? { fault: 'truncated' as const } : {}) }; }
}

/** What a session's assistant turns held, in one short line, for a rejection reason: a model-turn budget hit in a session with no tools says nothing by itself,
 *  so the report carries how many turns there were, how many ended in text, and which non-text parts (tool calls by name and status) filled the rest. */
export function turnShape(asst: any[]): string {
  const parts = new Map<string, number>(); let withText = 0; let empty = 0;
  for (const m of asst) {
    const cs = (m.content ?? []) as any[];
    if (cs.some((c) => c.type === 'text' && String(c.text ?? '').trim())) withText++;
    if (!cs.some((c) => c.type !== 'reasoning')) empty++;
    for (const c of cs) {
      if (c.type === 'text' || c.type === 'reasoning') continue;
      const name = c.type === 'tool' ? String(c.name ?? c.tool ?? '?') : '';
      const status = c.type === 'tool' ? String(c.state?.status ?? c.status ?? '?') : '';
      const k = [c.type, name, status].filter(Boolean).join(' '); parts.set(k, (parts.get(k) ?? 0) + 1);
    }
  }
  const top = [...parts].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} x${n}`).join(', ');
  return `${asst.length} assistant turn(s): ${withText} with text, ${empty} with only reasoning or nothing${top ? `; other parts: ${top}` : '; no other parts'}`;
}

const freePort = () => new Promise<number>((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => resolve(p)); }); });

interface Server { base: string; child: ChildProcess; stateDir: string; pid: number; logs: () => string; api: (method: string, p: string, body?: unknown, signal?: AbortSignal) => Promise<{ status: number; body: any }>; stop: () => Promise<void> }

type ApiReply = { status: number; body: any };
/** Judges one reading of GET /api/provider and GET /api/model/default (same shape in OpenCode 2.2.7 and 2.4.x: `{ data }`). `loading` is true only while
 *  OpenCode answers 200 with no default model yet and no non-local provider; nothing is wrong yet and the caller asks again. */
export function judgeRouting(prov: ApiReply, def: ApiReply, expectedModel: string, expectedProvider = LOCAL_PROVIDER_ID, expectedBaseURL?: string): { loading: boolean; resolvedModel?: string; reasons: string[] } {
  const reasons: string[] = []; const providers = (Array.isArray(prov.body?.data) ? prov.body.data : []) as any[];
  for (const p of providers.filter((x) => x.activation === 'enabled')) {
    const c = classifyBaseURL(String(p.settings?.baseURL ?? '')); if (!c.local) reasons.push(`enabled provider "${p.id}" is non-local (${c.reason})`);
    if (p.id !== expectedProvider) reasons.push(`enabled provider "${p.id}" is not Warden's "${expectedProvider}" (only the configured provider may be enabled)`);
  }
  if (def.status !== 200 || !def.body?.data) {
    const loading = prov.status === 200 && def.status === 200 && reasons.length === 0;   // providers or models may still be loading
    return { loading, reasons: [...reasons, `no resolved default model (status ${def.status})`] };
  }
  const d = def.body.data; const resolvedModel = String(d.modelID ?? d.id); const c = classifyBaseURL(String(d.settings?.baseURL ?? ''));
  if (!c.local) reasons.push(`resolved model ${d.providerID}/${resolvedModel} routes to a non-local endpoint: ${c.reason}`);
  if (expectedBaseURL && String(d.settings?.baseURL ?? '').replace(/\/$/, '') !== expectedBaseURL.replace(/\/$/, '')) reasons.push('resolved model endpoint does not match the selected endpoint');
  if (resolvedModel !== expectedModel) reasons.push(`resolved model ${resolvedModel} != expected ${expectedModel} (silent substitution)`);
  if (d.providerID !== expectedProvider) reasons.push(`resolved model comes from provider "${d.providerID}", not Warden's "${expectedProvider}" (silent substitution)`);
  return { loading: false, resolvedModel, reasons };
}

/** The window rules, one home (shared with the endpoint conformance preflight, W-6): 0 means "not configured". */
export function contextWindowProblem(c: number, out?: number): string | undefined {
  if (c === 0) return 'context window not confirmed: pass --context-limit with the window the model is loaded with on the server (Warden no longer guesses one)';
  if (!Number.isInteger(c) || c < 1) return `context window ${String(c)} is not a positive whole number`;
  if (out !== undefined && (!Number.isInteger(out) || out < 1)) return `output limit ${String(out)} is not a positive whole number`;
  if (out !== undefined && out >= c) return `output limit ${out} must be smaller than the context window ${c}`;
  return undefined;
}

export class OpenCodeRunner implements AgentRunner {
  readonly name = 'opencode'; readonly pinnedVersion: string;
  /** An effort override reaches the server only through a channel that can carry a word: `reasoning_effort`, or a template kwarg the profile names. `enable_thinking` can only switch thinking off and `none` carries nothing. */
  get supportsEffortOverride(): boolean { const r = this.o.reasoning; return !!r && (r.sentVia === 'reasoning_effort' || (r.sentVia === 'chat-template-kwarg' && !!r.kwarg)); }
  /** The version `opencode --version` reported at the last preflight: what this run actually used. */
  observedVersion?: string;
  private trace?: (event: OpenCodeTrace) => void;
  /** Set from `onProblem`; `runValidated` calls it for each accepted result that carries an `environmentProblem`. */
  reportProblem?: (p: ProblemReport) => void;
  /** Set from `onSession`; `runValidated` calls it for each session it ran. */
  reportSession?: (s: SessionReport) => void;
  /** The window this runner holds the model to, stated to each session (ADR 0036 d1); absent until one is confirmed, since a window is never guessed. */
  get contextWindow(): number | undefined { return this.o.contextLimit > 0 ? this.o.contextLimit : undefined; }
  private o: Required<Omit<OpenCodeOptions, 'minVersion' | 'autoCompact' | 'windowGuard' | 'sampling' | 'maxPromptChars' | 'replayBroker' | 'outputLimit' | 'trace' | 'onProblem' | 'onSession' | 'structuredOutput' | 'profile' | 'endpoint'>> & { minVersion: string; endpoint?: { id: string; tier: string; host: string }; profile?: EffectiveProfile; reasoning?: EffectiveProfile['reasoning']; structuredTasks?: string[]; structuredWithTools?: StructuredOutputMode; outputLimit?: number; autoCompact?: boolean; windowGuard: number; sampling?: Sampling; maxPromptChars?: number; replayBroker?: { endpoint: string }; structuredOutput?: StructuredOutputMode };
  constructor(opts: OpenCodeOptions) {
    this.trace = opts.trace; this.reportProblem = opts.onProblem; this.reportSession = opts.onSession;
    const prof = opts.profile ?? undefined; const so = prof?.structuredOutput;
    // The profile fills only what an explicit option leaves unset (ADR 0033 d1: one home; a flag still overrides).
    const o: OpenCodeOptions = { ...opts, contextLimit: opts.contextLimit ?? prof?.window?.context, outputLimit: opts.outputLimit ?? prof?.window?.output, sampling: opts.sampling ?? prof?.sampling, structuredOutput: opts.structuredOutput ?? so?.mode };
    this.o = { ...(prof ? { profile: structuredClone(prof) } : {}), ...(prof?.reasoning ? { reasoning: { ...prof.reasoning } } : {}), ...(so?.tasks ? { structuredTasks: [...so.tasks] } : {}), ...(so?.withTools === 'json-schema' ? { structuredWithTools: so.withTools } : {}),
      apiStyle: o.apiStyle ?? 'openai-chat-completions', ...(o.endpoint ? { endpoint: { ...o.endpoint } } : {}), bin: o.bin ?? DEFAULT_OPENCODE_BIN, minVersion: o.minVersion ?? OPENCODE_FLOOR, baseURL: o.baseURL ?? 'http://127.0.0.1:11234/v1', modelId: o.modelId, contextLimit: o.contextLimit ?? 0, /* no default: the window must be configured (--context-limit), and the run refuses without it (see windowProblem) */
      ...(o.outputLimit !== undefined ? { outputLimit: o.outputLimit } : {}), windowGuard: o.windowGuard ?? 0, ...(o.maxPromptChars !== undefined ? { maxPromptChars: o.maxPromptChars } : {}), startupMs: o.startupMs ?? Infinity, ...(o.autoCompact === false ? { autoCompact: false } : {}), ...(o.sampling ? { sampling: o.sampling } : {}), ...(o.replayBroker ? { replayBroker: o.replayBroker } : {}), ...(o.structuredOutput === 'json-schema' ? { structuredOutput: o.structuredOutput } : {}) };
    this.pinnedVersion = `>=${this.o.minVersion} <${OPENCODE_MAJOR + 1}.0.0`;   // a range now, not one exact version (ADR 0004)
  }
  /** The context window is never guessed and never read from server-specific fields: the OpenAI spec's `/v1/models` carries no window, so it is a required,
   *  configured value (the owner's "follow the published specs" ruling; see docs/research/MODEL-CONNECTIONS.md). A window that is too large overflows; one that
   *  is too small makes OpenCode compact early and fail. Without a confirmed window the run is refused, rather than handing OpenCode a guess. */
  private windowProblem(): string | undefined { return contextWindowProblem(this.o.contextLimit, this.o.outputLimit); }

  /** The request-body field that asks the server for grammar-constrained JSON, or nothing: only when `structuredOutput` is `json-schema`, a request is known, and its task has no tools
   *  (a tool-calling turn must not be constrained to the final schema; ADR 0033 d4). */
  private responseFormat(req?: Pick<SessionRequest, 'task' | 'tools' | 'resultSchema'>): Record<string, unknown> | undefined {
    if (this.o.structuredOutput !== 'json-schema' || !req) return undefined;
    if (this.o.structuredTasks && !this.o.structuredTasks.includes(req.task)) return undefined;   // a task the profile does not list stays prompt-only
    if (req.tools.allow.length > 0 && this.o.structuredWithTools !== 'json-schema') return undefined;   // only a profile that says withTools: json-schema constrains a request that carries tools
    return { response_format: { type: 'json_schema', json_schema: { name: `warden_${req.task}`.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64), schema: req.resultSchema } } };
  }

  private config(req?: Pick<SessionRequest, 'task' | 'tools' | 'resultSchema' | 'effort'>): Record<string, unknown> {
    const provider = this.o.replayBroker ? 'replay-broker' : LOCAL_PROVIDER_ID;
    // OpenCode supplies its own finite max_completion_tokens even when limit.output is absent.
    const body = { ...(this.o.outputLimit === undefined ? NO_OUTPUT_CAP[this.o.apiStyle] : {}), ...(this.o.apiStyle === 'anthropic-messages' ? {} : samplingBody(this.o.sampling)) /* MC-6: a Messages request carries no sampling parameters (version 2026-10-21 removed them) */, ...reasoningBody(this.o.profile ? profileForTask(this.o.profile, req?.task, req?.effort).reasoning : this.o.reasoning), ...this.responseFormat(req) };
    return { model: `${provider}/${this.o.modelId}`,
      providers: { [provider]: { name: this.o.replayBroker ? 'Replay broker' : LOCAL_PROVIDER_NAME, package: PROVIDER_PACKAGES[this.o.apiStyle], settings: { baseURL: this.o.baseURL, ...(this.o.apiStyle === 'openai-chat-completions' ? {} : { apiKey: SESSION_KEY_PLACEHOLDER }) },
        models: { [this.o.modelId]: { name: this.o.modelId, limit: { context: this.o.contextLimit, ...(this.o.outputLimit !== undefined ? { output: this.o.outputLimit } : {}) }, ...(Object.keys(body).length ? { body } : {}) } } } },
      ...(this.o.autoCompact === false ? { compaction: { auto: false } } : {}),
      update: 'disable', share: 'disabled', policies: ['opencode', ...BUILTIN_LOCAL_PROVIDERS].map((resource) => ({ action: 'provider.use', resource, effect: 'deny' as const })) };
  }

  private async start(workspace: string, signal?: AbortSignal, writable = false, denyWrite: string[] = [], req?: Pick<SessionRequest, 'task' | 'tools' | 'resultSchema' | 'effort' | 'skills'>, readonlyPaths: string[] = []): Promise<Server> {
    const net0 = classifyBaseURL(this.o.baseURL); if (!net0.local || !net0.port) throw new Error(`provider endpoint is not loopback: ${net0.reason}`);
    const stateDir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'warden-oc-')));
    for (const d of ['home', 'config/opencode', 'data', 'state', 'cache', 'tmp']) mkdirSync(path.join(stateDir, d), { recursive: true });
    writeFileSync(path.join(stateDir, 'config/opencode/opencode.json'), JSON.stringify(this.config(req), null, 2));
    materializeSkills(path.join(stateDir, 'config'), req?.skills);   // ADR 0035 d4: this session's own copy of its assigned skills; nothing is read from the workspace
    const port = await freePort();
    const env = { PATH: [path.dirname(realpathSync(process.execPath)), ...(developerBin() ? [developerBin()!] : []), '/usr/bin', '/bin', '/usr/sbin', '/sbin', '/opt/homebrew/bin'].join(':'), HOME: path.join(stateDir, 'home'), XDG_CONFIG_HOME: path.join(stateDir, 'config'), XDG_DATA_HOME: path.join(stateDir, 'data'),
      XDG_STATE_HOME: path.join(stateDir, 'state'), XDG_CACHE_HOME: path.join(stateDir, 'cache'), TMPDIR: path.join(stateDir, 'tmp'), ...HARDEN_ENV };
    const spec: ContainmentSpec = { workspace, workspaceWritable: writable, denyWrite, scratch: stateDir, allowTcp: [{ port: net0.port }], listenPorts: [port], readonlyPaths: ['/opt/homebrew/bin', '/opt/homebrew/Cellar/opencode', ...readonlyPaths], env };
    const child = spawnContained(spec, this.o.bin, ['serve', '--hostname', '127.0.0.1', '--port', String(port)], { cwd: workspace });
    let log = ''; child.stdout!.on('data', (d) => { log += d; }); child.stderr!.on('data', (d) => { log += d; });
    const base = `http://127.0.0.1:${port}`; let password = ''; const t0 = Date.now();
    while (Date.now() - t0 < this.o.startupMs && !signal?.aborted) {
      const m = log.match(/server password (\S+)/); if (m && log.includes('listening')) { password = m[1]; break; }
      if (child.exitCode !== null) break; await new Promise((r) => setTimeout(r, 100));
    }
    const stop = async () => { try { process.kill(-child.pid!, 'SIGTERM'); } catch { /* gone */ } await new Promise((r) => setTimeout(r, 300)); try { process.kill(-child.pid!, 'SIGKILL'); } catch { /* gone */ } rmSync(stateDir, { recursive: true, force: true }); };
    if (!password) { await stop(); throw new Error(`opencode did not start inside the boundary: ${log}`); }
    const auth = 'Basic ' + Buffer.from('opencode:' + password).toString('base64');
    const api: Server['api'] = async (method, p, body, sig) => {
      const r = await fetch(base + p, { method, signal: sig, headers: { authorization: auth, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
      const t = await r.text(); let j: any = t; try { j = JSON.parse(t); } catch { /* text */ } return { status: r.status, body: j };
    };
    return { base, child, stateDir, pid: child.pid!, logs: () => log, api, stop };
  }

  /** Resolved (not merely configured) routing, read from the live server: every enabled provider and the default model must be loopback, and the
   *  default must be the configured pool member (OpenCode silently substitutes when its default is unavailable). OpenCode 2.4.x prints "listening"
   *  before its providers have loaded, so a null default with nothing non-local means "not loaded yet" and is asked again, up to startupMs.
   *  Anything else is judged at once: a wrong or non-local answer is never waited out. */
  private async resolve(s: Server, signal?: AbortSignal): Promise<{ ok: boolean; resolvedModel?: string; reasons: string[] }> {
    const t0 = Date.now();
    for (;;) {
      const prov = await s.api('GET', '/api/provider', undefined, signal); const def = await s.api('GET', '/api/model/default', undefined, signal);
      const j = judgeRouting(prov, def, this.o.modelId, this.o.replayBroker ? 'replay-broker' : LOCAL_PROVIDER_ID, this.o.baseURL);
      if (!j.loading) return { ok: j.reasons.length === 0, resolvedModel: j.resolvedModel, reasons: j.reasons };
      if (Date.now() - t0 >= this.o.startupMs || signal?.aborted) return { ok: false, reasons: [...j.reasons, `OpenCode had not loaded its providers after ${Math.round((Date.now() - t0) / 1000)}s`] };
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  async preflight(signal?: AbortSignal): Promise<PreflightReport> {
    const failures: string[] = []; const rep: PreflightReport = { ok: false, failures };
    try { rep.harnessVersion = parseVersion(execFileSync(this.o.bin, ['--version'], { encoding: 'utf8', timeout: 10_000 })); } catch { failures.push(`opencode not runnable at ${this.o.bin}`); }
    this.observedVersion = rep.harnessVersion;
    if (rep.harnessVersion) { const v = openCodeVersionProblem(rep.harnessVersion, this.o.minVersion); if (v) failures.push(v); }
    const st = await containmentSelfTest().catch((e) => ({ ok: false, observed: {}, failures: [String(e)] }));
    if (st.ok) rep.isolation = 'seatbelt'; else failures.push(`containment not verified: ${st.failures.join('; ')}`);
    const w = this.windowProblem(); if (w) failures.push(w);
    if (this.o.profile?.structuredOutput?.target === 'sdk-format') failures.push('structured-output target sdk-format is not implemented by this runner (only response_format is); the profile would be silently ignored');
    if (this.o.profile) rep.profile = structuredClone(this.o.profile);
    const c = classifyBaseURL(this.o.baseURL);
    if (!c.local) failures.push(`provider endpoint is not loopback: ${c.reason}`);
    else {
      rep.tier = this.o.replayBroker ? 'unknown' : 'local-unverified'; try { rep.endpoint = new URL(this.o.replayBroker?.endpoint ?? this.o.baseURL).host; } catch { /* unparsable: recorded as unknown */ }   // loopback, but the server's own egress is not enforced
      // W-67: a registered endpoint is recorded as itself, not as the loopback port the session was given: its id, its style, its real host, and its registry tier (`local` stays `local-unverified`: nothing here enforces the server's egress).
      if (this.o.endpoint && !this.o.replayBroker) { rep.endpointId = this.o.endpoint.id; rep.apiStyle = this.o.apiStyle; rep.endpoint = this.o.endpoint.host; rep.tier = this.o.endpoint.tier === 'local' ? 'local-unverified' : this.o.endpoint.tier; }
      try {
        // No timeout of its own: the 3 seconds this had were never measured (2026-11-29 limits ruling). A server that never answers ends with the caller's signal.
        const r = await fetch(this.o.baseURL.replace(/\/$/, '') + '/models', { signal }); const j: any = await r.json().catch(() => ({}));
        if (r.status !== 200 || !(Array.isArray(j.data) && j.data.some((m: any) => m.id === this.o.modelId))) failures.push(`local endpoint unhealthy or model "${this.o.modelId}" not served (status ${r.status})`);
      } catch (e) { failures.push(signal?.aborted ? `local endpoint health check ended before the endpoint answered: ${signal.reason instanceof Error ? signal.reason.message : String(signal.reason)}` : `local endpoint unreachable: ${(e as Error).name}`); }
    }
    if (failures.length === 0) {
      const ws = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'warden-oc-pf-')));
      try { const s = await this.start(ws); try { const r = await this.resolve(s); rep.resolvedModel = r.resolvedModel; failures.push(...r.reasons); } finally { await s.stop(); } }
      catch (e) { failures.push(String((e as Error).message)); } finally { rmSync(ws, { recursive: true, force: true }); }
    }
    rep.ok = failures.length === 0; return rep;
  }

  /** The task writes `prompt.txt` into the read-only packet (task instructions plus untrusted data); the adapter only appends the output contract and
   *  the JSON Schema and enforces an explicitly configured prompt budget. Contributor content is data, not instructions. */
  private buildPrompt(req: SessionRequest): { text: string } | { error: string } {
    const task = readFileSync(path.join(req.packetDir, 'prompt.txt'), 'utf8');
    const text = [task, outputContract(req, this.contextWindow)].join('\n');
    return this.o.maxPromptChars !== undefined && text.length > this.o.maxPromptChars ? { error: `packet is ${text.length} characters, over the ${this.o.maxPromptChars}-character configured prompt limit` } : { text };
  }

  /** The session, plus which of its offered skills it loaded (ADR 0035 d5), read from the messages OpenCode recorded; the result carries `skillsLoaded` only when skills were offered. */
  async run(req: SessionRequest, signal: AbortSignal, monitor: BudgetMonitor): Promise<SessionResult> {
    const sink = { loaded: [] as string[] }; const r = await this.runSession(req, signal, monitor, sink);
    return req.skills?.length ? { ...r, skillsLoaded: sink.loaded } : r;
  }

  private async runSession(req: SessionRequest, signal: AbortSignal, monitor: BudgetMonitor, sink: { loaded: string[] }): Promise<SessionResult> {
    const t0 = Date.now(); let promptChars: number | undefined; let maxIn = 0; let maxOut = 0; let lastFinish: string | undefined; let lastTokens: { input: number; output: number; reasoning: number } | undefined;
    const usage = () => ({ toolCalls: monitor.toolCalls, modelTurns: monitor.modelTurns, wallMs: Date.now() - t0, ...(promptChars !== undefined ? { promptChars } : {}), ...(maxIn ? { maxInputTokens: maxIn } : {}), ...(maxOut ? { maxOutputTokens: maxOut } : {}), ...(lastFinish ? { finishReason: lastFinish } : {}), ...(lastTokens ? { tokens: lastTokens } : {}) });
    const built = this.buildPrompt(req); if ('error' in built) return { outcome: 'failed', reason: built.error, usage: usage() };
    promptChars = built.text.length;
    let s: Server | undefined;
    try {
      const wsDir = realpathSync(req.workspace?.dir ?? req.packetDir); const writable = !!req.workspace?.writable;
      const w = this.windowProblem(); if (w) return { outcome: 'failed', reason: w, usage: usage() };
      if (process.env.WARDEN_RUNNER_DEBUG) process.stderr.write(`runner-debug-ctx ${JSON.stringify({ contextLimit: this.o.contextLimit, outputLimit: this.o.outputLimit, windowGuard: this.o.windowGuard })}\n`);
      s = await this.start(wsDir, signal, writable, req.workspace?.denyWrite ?? [], this.responseFormat(req) || req.effort !== undefined || this.o.reasoning?.perTask?.[req.task] !== undefined || req.skills?.length ? req : undefined, req.workspace?.readonlyPaths);
      const re = await this.resolve(s, signal); if (!re.ok) return { outcome: 'failed', reason: `routing re-check failed at execution time: ${re.reasons.join('; ')}`, usage: usage() };
      const ses = await s.api('POST', '/api/session', { title: `warden-${req.task}`, model: { id: this.o.modelId, providerID: this.o.replayBroker ? 'replay-broker' : LOCAL_PROVIDER_ID }, location: { directory: wsDir }, permissions: sessionPermissions(req) });
      if (ses.status !== 200) return { outcome: 'failed', reason: `create session ${ses.status}`, usage: usage() };
      const sid = ses.body.data.id as string;
      this.trace?.({ kind: 'prompt', text: built.text });
      const p = await s.api('POST', `/api/session/${sid}/prompt`, { text: built.text }); if (p.status !== 200) return { outcome: 'failed', reason: `prompt ${p.status}`, usage: usage() };
      let created = (p.body.data.time?.created ?? 0) - 1; let interrupted = false;
      const onAbort = () => { interrupted = true; void s!.api('POST', `/api/session/${sid}/interrupt`, {}).catch(() => undefined); };
      if (signal.aborted) onAbort(); else signal.addEventListener('abort', onAbort, { once: true });
      const seen = new Set<string>(); const key = (m: any) => String(m.id ?? JSON.stringify(m));   // messages of earlier rounds, by id (the API's ordering is not relied on)
      // REPAIR rounds: a model may end its turn with prose, tool-call markup or a reply the check rejects instead of a conforming JSON object.
      // Each is told in the same session exactly what was wrong (repairPrompt); every repaired reply is judged like the first. No round count is set (the evidence: 9 of 48 rejected
      // replies were second replies, 8 of them citation or parse faults that a second repair could name): the session ends as its turns do (budgets, abort), or when a reply repeats the previous
      // rejected one word for word, since a further identical prompt would tell the model nothing new.
      const dbg = (round: number, ms: any[]) => { if (process.env.WARDEN_RUNNER_DEBUG) process.stderr.write(`runner-debug ${JSON.stringify({ wallMs: Date.now() - t0, round, messages: ms.map((m) => { const { content, ...rest } = m; return { ...rest, parts: (content ?? []).map((c: any) => ({ type: c.type, chars: JSON.stringify(c).length, ...(c.type === 'tool' ? { head: JSON.stringify(c) } : {}), ...(process.env.WARDEN_RUNNER_DEBUG === 'full' && (c.type === 'reasoning' || c.type === 'text') ? { text: String(c.text ?? '') } : {}) })) }; }) })}\n`); };
      let nudged = false; let selfInterrupt = false; let lastTrace = ''; let lastRejected: string | undefined;
      for (let round = 0; ; round++) {
        let msgs: any[] = []; let idle: any;
        while (!idle) {
          const r = await s.api('GET', `/api/session/${sid}/message`); msgs = (r.body?.data ?? []) as any[];
          if (this.trace) { const current = JSON.stringify(msgs); if (current !== lastTrace) { this.trace({ kind: 'messages', messages: msgs }); lastTrace = current; } }
          if (req.skills?.length) sink.loaded = loadedSkillIds(msgs, req.skills.map((k) => k.id));
          const asst = msgs.filter((m) => m.type === 'assistant'); const tools = asst.flatMap((m) => (m.content ?? []).filter((c: any) => c.type !== 'text' && c.type !== 'reasoning')).length;
          monitor.observe({ toolCalls: Math.max(0, tools - monitor.toolCalls), modelTurns: Math.max(0, asst.length - monitor.modelTurns) });
          // Window guard: with compaction off nothing trims the conversation, so once the last turn's prompt passes a share of the loaded window the session is told, once, to stop reading and answer.
          const lastIn = Math.max(0, ...asst.map((m) => Number(m.tokens?.input ?? 0)));
          maxIn = Math.max(maxIn, lastIn); maxOut = Math.max(maxOut, ...asst.map((m) => Number(m.tokens?.output ?? 0) + Number(m.tokens?.reasoning ?? 0)));
          if (!nudged && this.o.windowGuard > 0 && lastIn > this.o.windowGuard * this.o.contextLimit) { nudged = true; selfInterrupt = true; if (process.env.WARDEN_RUNNER_DEBUG) process.stderr.write(`runner-debug-guard ${JSON.stringify({ lastIn, threshold: this.o.windowGuard * this.o.contextLimit, contextLimit: this.o.contextLimit, wallMs: Date.now() - t0 })}\n`); await s.api('POST', `/api/session/${sid}/interrupt`, {}).catch(() => undefined); }
          if (monitor.exceeded) { dbg(round, msgs); await s.api('POST', `/api/session/${sid}/interrupt`, {}).catch(() => undefined); return { outcome: monitor.kind ?? 'budget-exhausted', reason: `${monitor.exceeded} (${turnShape(asst)})`, usage: usage() }; }
          idle = msgs.find((m) => !seen.has(key(m)) && m.type === 'idle' && (m.time?.created ?? 0) >= created);
          if (!idle) await new Promise((res) => setTimeout(res, 400));
        }
        signal.removeEventListener('abort', onAbort);
        if (selfInterrupt && idle.outcome === 'interrupted' && !interrupted) {   // our own window-guard interrupt: ask for the answer in the same session, judged like any other reply
          selfInterrupt = false; for (const m of msgs) seen.add(key(m));
          const text = 'The context window is nearly full. Do not call any tool now. Reply now with only the single JSON object that conforms to the schema, based on what you have already read.';
          this.trace?.({ kind: 'prompt', text });
          const np = await s.api('POST', `/api/session/${sid}/prompt`, { text });
          if (np.status !== 200) return { outcome: 'failed', reason: `window-guard prompt ${np.status}`, usage: usage() };
          created = (np.body.data.time?.created ?? 0) - 1; round--; continue;
        }
        if (interrupted || idle.outcome === 'interrupted') return { outcome: 'interrupted', reason: 'session interrupted', usage: usage() };
        if (idle.outcome !== 'succeeded') return { outcome: 'failed', reason: `session ended ${String(idle.outcome)}: ${JSON.stringify({ idle, errs: msgs.filter((m) => m.error || m.type === 'error').map((m) => m.error ?? m).slice(-2) })}`, usage: usage() };
        dbg(round, msgs);
        const mine = msgs.filter((m) => !seen.has(key(m)) && m.type === 'assistant');
        const final = mine.toSorted((a, b) => (a.time?.created ?? 0) - (b.time?.created ?? 0) || key(a).localeCompare(key(b))).at(-1);
        const text = (final?.content ?? []).filter((c: { type: string }) => c.type === 'text').map((c: { text?: string }) => c.text ?? '').join('').trim();
        lastFinish = typeof final?.finish === 'string' ? final.finish : undefined;
        lastTokens = final?.tokens && typeof final.tokens === 'object' ? { input: Number(final.tokens.input ?? 0), output: Number(final.tokens.output ?? 0), reasoning: Number(final.tokens.reasoning ?? 0) } : undefined;
        const j = extractJson(text); const misfit = !j.error && req.check ? req.check(j.value) : null;
        this.trace?.({ kind: 'reply', round, chars: text.length, text, ...(lastFinish ? { finishReason: lastFinish } : {}), ...(lastTokens ? { tokens: lastTokens } : {}) });
        if (j.error || misfit) this.trace?.({ kind: 'reply-rejected', round, reason: misfit ? 'schema' : text.length === 0 ? 'empty' : 'unparseable', error: (j.error ?? misfit)!, chars: text.length, text, ...(lastFinish ? { finishReason: lastFinish } : {}), ...(lastTokens ? { tokens: lastTokens } : {}) });
        if (!j.error && !misfit) return { outcome: 'completed', structuredOutput: j.value, usage: usage() };
        const repeated = lastRejected === text;   // the same reply again: another identical prompt would add nothing, so the caller's validator judges it (a misfit) or the attempt fails (unparseable)
        if (!repeated) {
          lastRejected = text;
          for (const m of msgs) seen.add(key(m));
          const ask = repairPrompt(misfit ?? undefined, j.error, j.fault);
          this.trace?.({ kind: 'prompt', text: ask });
          const rp = await s.api('POST', `/api/session/${sid}/prompt`, { text: ask });
          if (rp.status !== 200) return { outcome: 'failed', reason: `repair prompt ${rp.status}`, usage: usage() };
          created = (rp.body.data.time?.created ?? 0) - 1; if (signal.aborted) onAbort(); else signal.addEventListener('abort', onAbort, { once: true });
          continue;
        }
        if (!j.error) return { outcome: 'completed', structuredOutput: j.value, usage: usage() };   // a misfit that repeats goes to the caller's validator, which rejects it with its own message
        // Say what the reply actually contained: an empty final text next to reasoning parts is a different failure from malformed JSON.
        const parts = mine.flatMap((m) => (m.content ?? []) as Array<{ type: string }>); const kinds = new Map<string, number>(); for (const c of parts) kinds.set(c.type, (kinds.get(c.type) ?? 0) + 1);
        const shape = `after ${round} repair round${round === 1 ? '' : 's'}, the last reply identical to the one before it; assistant parts: ${[...kinds].map(([k, n]) => `${k} x${n}`).join(', ') || 'none'}; text chars ${text.length}`;
        return { outcome: 'failed', reason: `reply was not JSON: ${j.error} (${shape})`, usage: usage() };
      }
    } catch (e) { return { outcome: signal.aborted ? 'interrupted' : 'failed', reason: String((e as Error).message), usage: usage() }; }
    finally { await s?.stop(); }
  }
}
void readdirSync;
