import type { Endpoint } from '../config/endpoints.ts';
import { contextWindowProblem } from './opencode.ts';

/** W-6 (#68) conformance preflight. Before a scan uses a registered endpoint it is checked against the published API style its entry names (MODEL-CONNECTIONS rulings MC-4, MC-5, MC-6, 2026-11-29):
 *  OpenAI Chat Completions, Open Responses, or Anthropic Messages. One pass per scan; the report goes in the run record. Each style has its own request shapes below and is judged only by them,
 *  so an endpoint is usable only for the style it passed. An endpoint that is down or has not loaded the model is an OUTAGE (PRD §9 [R]), not an item failure and not a conformance failure.
 *  The report never carries a key or a reply body: only structural findings and status codes. */
export const ANTHROPIC_VERSION = '2026-10-21';
export type ApiStyle = Endpoint['apiStyle'];
export type CheckName = 'context-window' | 'models' | 'minimal-request' | 'tool-call' | 'structured-output';
export interface ConformanceCheck { name: CheckName; status: 'pass' | 'fail' | 'outage' | 'skipped'; detail?: string }
export interface ConformanceReport { endpoint: string; apiStyle: ApiStyle; model: string; ok: boolean; kind: 'conforming' | 'non-conforming' | 'outage'; reason?: string; checks: ConformanceCheck[]; usableFor: ApiStyle[]; at: string; anthropicVersion?: string;
  /** W-61 (#121, ADR 0022): the identity of the model on this endpoint, read in the `models` check (`reported` by the endpoint under the entry's `identityField`, `pinned` by the maintainer, or `none`). Absent when the models check itself failed. */
  identity?: ModelIdentityReading }
export interface ModelIdentityReading { version?: string; source: 'reported' | 'pinned' | 'none' }
export interface ConformanceInput {
  endpoint: Endpoint; model: string; fetch: typeof fetch; key?: string;
  /** The confirmed window (flag or profile): required; the same rules as the runner's own check. `outputLimit` is the profile's output limit: sent as the output cap when set, never invented. */
  contextLimit?: number; outputLimit?: number;
  /** True when the profile asks for server-side structured output (`structuredOutput.mode: json-schema`): then it is probed and must work. Otherwise it is recorded as not required. */
  structured?: boolean; now?: () => number; /** No timeout unless the caller supplies one: no limit exists unless the model in use defines it. */ timeoutMs?: number;
}

type Http = { status: number; json: any } | { down: string };
const PROBE = 'warden_probe';
const probeSchema = { type: 'object', properties: { value: { type: 'string' } }, required: ['value'], additionalProperties: false };
const answerSchema = { type: 'object', properties: { answer: { type: 'string' } }, required: ['answer'], additionalProperties: false };
const ASK = 'Reply with the single word ok.';
const isObj = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);
const parseObj = (s: unknown): Record<string, any> | undefined => { if (typeof s !== 'string') return undefined; try { const v = JSON.parse(s); return isObj(v) ? v : undefined; } catch { return undefined; } };

/** W-61 (#121, ADR 0022): the identity of `model` from its listing entry. Reported when the endpoint names a field (`identityField`) and the entry holds a non-empty string or a number under it (kept as a string); otherwise the maintainer's pin (`pinnedIdentity[model]`) when it is a non-empty string; otherwise none. Warden never guesses which field holds a version. */
export function modelIdentityOf(entry: unknown, endpoint: Pick<Endpoint, 'identityField' | 'pinnedIdentity'>, model: string): ModelIdentityReading {
  const f = endpoint.identityField; const v = f && isObj(entry) ? entry[f] : undefined;
  if (typeof v === 'string' && v !== '') return { version: v, source: 'reported' }; if (typeof v === 'number' && Number.isFinite(v)) return { version: String(v), source: 'reported' };
  const pin = endpoint.pinnedIdentity?.[model]; if (typeof pin === 'string' && pin !== '') return { version: pin, source: 'pinned' };
  return { source: 'none' };
}

export async function checkConformance(o: ConformanceInput): Promise<ConformanceReport> {
  const e = o.endpoint; const style = e.apiStyle; const base = e.baseUrl.replace(/\/+$/, ''); const checks: ConformanceCheck[] = []; let identity: ModelIdentityReading | undefined;
  const headers: Record<string, string> = { 'content-type': 'application/json', ...(style === 'anthropic-messages' ? { 'anthropic-version': ANTHROPIC_VERSION, ...(o.key ? { 'x-api-key': o.key } : {}) } : o.key ? { authorization: `Bearer ${o.key}` } : {}) };
  const http = async (method: 'GET' | 'POST', path: string, body?: unknown): Promise<Http> => {
    const t0 = Date.now();
    try {
      const r = await o.fetch(base + path, { method, headers, ...(o.timeoutMs !== undefined ? { signal: AbortSignal.timeout(o.timeoutMs) } : {}), ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
      return { status: r.status, json: await r.json().catch(() => undefined) };
    } catch (err) {
      // fetch reports every transport failure as a bare TypeError ("fetch failed"); the reason (refused, reset, a client-side wait limit) is in `cause`.
      // Both it and how long the request waited go in the outage, so a stop names its cause instead of leaving a guess.
      const x = err as Error & { cause?: { code?: string; name?: string; message?: string } }; const c = x?.cause;
      const why = c ? `${c.code ?? c.name ?? 'cause'}${c.message ? `: ${c.message}` : ''}` : x?.message;
      return { down: `${String(x?.name ?? 'error')}${why ? `, ${why}` : ''}, after ${Math.round((Date.now() - t0) / 1000)} s` };
    }
  };
  const report = (kind: ConformanceReport['kind'], reason?: string): ConformanceReport => ({ endpoint: e.id, apiStyle: style, model: o.model, ok: kind === 'conforming', kind, ...(reason ? { reason } : {}), checks, usableFor: kind === 'conforming' ? [style] : [], at: new Date((o.now ?? Date.now)()).toISOString(), ...(style === 'anthropic-messages' ? { anthropicVersion: ANTHROPIC_VERSION } : {}), ...(identity ? { identity } : {}) });
  const stop = (name: CheckName, status: 'fail' | 'outage', detail: string) => { checks.push({ name, status, detail }); return report(status === 'outage' ? 'outage' : 'non-conforming', `${name}: ${detail}`); };
  /** A transport failure or 5xx is an outage; anything else that is not 200 is the endpoint not behaving to its style. */
  const bad = (name: CheckName, r: Http): ConformanceReport | undefined => {
    if ('down' in r) return stop(name, 'outage', `endpoint unreachable (${r.down})`);
    if (r.status >= 500) return stop(name, 'outage', `status ${r.status}`);
    if (r.status === 401 || r.status === 403) return stop(name, 'fail', `status ${r.status} (the credential was rejected)`);
    if (r.status !== 200) return stop(name, 'fail', `status ${r.status}${style === 'anthropic-messages' ? ` for a request carrying anthropic-version ${ANTHROPIC_VERSION}` : ''}`);
    return undefined;
  };

  const w = contextWindowProblem(o.contextLimit ?? 0, o.outputLimit); if (w) return stop('context-window', 'fail', w);
  checks.push({ name: 'context-window', status: 'pass' });

  const models = await http('GET', '/models'); { const b = bad('models', models); if (b) return b; }
  const listed = (models as { json: any }).json?.data;
  if (!Array.isArray(listed)) return stop('models', 'fail', 'the reply has no data array');
  if (!listed.some((m: any) => m?.id === o.model)) return stop('models', 'outage', `model "${o.model}" is not listed by the endpoint (not loaded or not served)`);
  checks.push({ name: 'models', status: 'pass' }); identity = modelIdentityOf(listed.find((m: any) => m?.id === o.model), e, o.model);

  const p = PATHS[style];
  // The Messages API requires max_tokens and defines no default. Warden does not invent one: the profile's output limit is used, and without it the check refuses by name.
  if (style === 'anthropic-messages' && o.outputLimit === undefined) return stop('minimal-request', 'fail', 'the Messages API requires max_tokens and no output limit is configured (set --output-limit or the profile window.output); Warden does not pick a number');
  const mini = await http('POST', p.path, p.minimal(o.model, o.outputLimit)); { const b = bad('minimal-request', mini); if (b) return b; }
  const miniProblem = p.wellFormed((mini as { json: any }).json); if (miniProblem) return stop('minimal-request', 'fail', miniProblem);
  checks.push({ name: 'minimal-request', status: 'pass' });

  const tool = await http('POST', p.path, p.tool(o.model, o.outputLimit)); { const b = bad('tool-call', tool); if (b) return b; }
  const toolProblem = p.toolCall((tool as { json: any }).json); if (toolProblem) return stop('tool-call', 'fail', toolProblem);
  checks.push({ name: 'tool-call', status: 'pass' });

  if (!o.structured) checks.push({ name: 'structured-output', status: 'skipped', detail: 'not required: the profile does not ask for json-schema' });
  else if (!p.structured) checks.push({ name: 'structured-output', status: 'skipped', detail: 'not probed for this style: tool use is the structured channel checked above' });
  else {
    const so = await http('POST', p.path, p.structured.request(o.model, o.outputLimit)); { const b = bad('structured-output', so); if (b) return b; }
    const problem = p.structured.check((so as { json: any }).json); if (problem) return stop('structured-output', 'fail', problem);
    checks.push({ name: 'structured-output', status: 'pass' });
  }
  return report('conforming');
}

interface StyleProbe {
  path: string; minimal(model: string, cap?: number): unknown; wellFormed(j: any): string | undefined; tool(model: string, cap?: number): unknown; toolCall(j: any): string | undefined;
  structured?: { request(model: string, cap?: number): unknown; check(j: any): string | undefined };
}
const capOf = (field: string, cap?: number): Record<string, number> => (cap === undefined ? {} : { [field]: cap });
const argsOk = (a: unknown) => (isObj(a) ? a : parseObj(a));
const PATHS: Record<ApiStyle, StyleProbe> = {
  'openai-chat-completions': {
    path: '/chat/completions',
    minimal: (model, cap) => ({ model, messages: [{ role: 'user', content: ASK }], ...capOf('max_tokens', cap), stream: false }),
    wellFormed: (j) => (Array.isArray(j?.choices) && j.choices.length > 0 && j.choices[0]?.message?.role === 'assistant' ? undefined : 'the reply has no choices[0].message from the assistant'),
    tool: (model, cap) => ({ model, messages: [{ role: 'user', content: 'Call the tool with value "x".' }], ...capOf('max_tokens', cap), stream: false,
      tools: [{ type: 'function', function: { name: PROBE, description: 'Probe tool.', parameters: probeSchema } }], tool_choice: { type: 'function', function: { name: PROBE } } }),
    toolCall: (j) => { const c = j?.choices?.[0]?.message?.tool_calls?.[0]; return c?.function?.name === PROBE && argsOk(c.function.arguments) ? undefined : `no tool call to ${PROBE} with JSON arguments in the reply`; },
    structured: {
      request: (model, cap) => ({ model, messages: [{ role: 'user', content: 'Answer with {"answer":"ok"}.' }], ...capOf('max_tokens', cap), stream: false, response_format: { type: 'json_schema', json_schema: { name: 'warden_probe_answer', strict: true, schema: answerSchema } } }),
      check: (j) => { const o = parseObj(j?.choices?.[0]?.message?.content); return o && typeof o.answer === 'string' ? undefined : 'the reply content is not a JSON object with a string "answer"'; } },
  },
  'openai-responses': {
    path: '/responses',
    minimal: (model, cap) => ({ model, input: ASK, ...capOf('max_output_tokens', cap), store: false }),
    wellFormed: (j) => (j?.object === 'response' && Array.isArray(j.output) && typeof j.status === 'string' ? undefined : 'the reply is not a response object with a status and an output array'),
    tool: (model, cap) => ({ model, input: 'Call the tool with value "x".', ...capOf('max_output_tokens', cap), store: false,
      tools: [{ type: 'function', name: PROBE, description: 'Probe tool.', parameters: probeSchema }], tool_choice: { type: 'function', name: PROBE } }),
    toolCall: (j) => { const it = (Array.isArray(j?.output) ? j.output : []).find((x: any) => x?.type === 'function_call'); return it?.name === PROBE && argsOk(it.arguments) ? undefined : `no function_call item for ${PROBE} with JSON arguments in the output`; },
    structured: {
      request: (model, cap) => ({ model, input: 'Answer with {"answer":"ok"}.', ...capOf('max_output_tokens', cap), store: false, text: { format: { type: 'json_schema', name: 'warden_probe_answer', strict: true, schema: answerSchema } } }),
      check: (j) => { const m = (Array.isArray(j?.output) ? j.output : []).find((x: any) => x?.type === 'message'); const t = (Array.isArray(m?.content) ? m.content : []).find((x: any) => x?.type === 'output_text'); const o = parseObj(t?.text); return o && typeof o.answer === 'string' ? undefined : 'the output text is not a JSON object with a string "answer"'; } },
  },
  'anthropic-messages': {
    path: '/messages',
    minimal: (model, cap) => ({ model, max_tokens: cap, messages: [{ role: 'user', content: ASK }] }),
    wellFormed: (j) => (j?.type === 'message' && j.role === 'assistant' && Array.isArray(j.content) ? undefined : 'the reply is not a message from the assistant with a content array'),
    tool: (model, cap) => ({ model, max_tokens: cap, messages: [{ role: 'user', content: 'Call the tool with value "x".' }],
      tools: [{ name: PROBE, description: 'Probe tool.', input_schema: probeSchema }], tool_choice: { type: 'tool', name: PROBE } }),
    toolCall: (j) => { const b = (Array.isArray(j?.content) ? j.content : []).find((x: any) => x?.type === 'tool_use'); return b?.name === PROBE && isObj(b.input) ? undefined : `no tool_use block for ${PROBE} with an object input in the content`; },
  },
};
