import { chooseEndpoint, endpointKey } from '../config/endpoints.ts';
import type { WardenConfig } from '../config/load.ts';
import { checkConformance } from '../runner/conformance.ts';
import type { ConformanceReport } from '../runner/conformance.ts';
import { classifyBaseURL } from '../runner/opencode.ts';
import { profileOptions, str } from './common.ts';
import type { Ctx, Flags, Result } from './common.ts';

/** The one place the retired LM Studio flag name is spelled (W-5, #67): `--lmstudio-url` is a deprecated alias of `--model-url` for one release. It still works and draws one notice. */
const OLD_URL_FLAG = 'lmstudio-url';
export const modelUrlFlag = (f: Flags): string | undefined => str(f, 'model-url') ?? str(f, OLD_URL_FLAG);
export const deprecationNotices = (f: Flags): string[] => (str(f, OLD_URL_FLAG) !== undefined
  ? ['warning: --lmstudio-url is deprecated and will be removed in the next release; use --model-url (or register the server under runtime.endpoints and select it with --endpoint ID)'] : []);
export function emitDeprecations(c: Ctx): void { const say = c.err ?? ((s: string) => { process.stderr.write(s + '\n'); }); for (const n of deprecationNotices(c.flags)) say(n); }

export type ModelPrep = { ok: true; model: string; baseURL: string; conformance: ConformanceReport } | { ok: false; result: Result };

/** Everything that must hold before a scan (or a single item) touches a model, done ONCE per command: the endpoint is chosen through the registry (W-5 `resolveEndpoint`, W-7 policy), checked
 *  against the published spec of its own API style (W-6), and confirmed drivable by the OpenCode adapter. Any refusal names its reason and returns before a runner exists. A down or unloaded
 *  endpoint is reported as an outage, never as an item failure (PRD §9 [R]). The conformance report goes back to the caller for the run record. */
export async function prepareModel(c: Ctx, cfg: WardenConfig, task: string): Promise<ModelPrep> {
  const model = cfg.runtime.modelPool[0];
  const blocked = (reason: string, detail: string, conformance?: ConformanceReport): ModelPrep => ({ ok: false, result: { code: 4, data: { task, outcome: 'blocked', reason, detail, ...(conformance ? { conformance } : {}) }, text: `${task} blocked: ${reason}: ${detail}` } });
  const d = chooseEndpoint(cfg, { endpointId: str(c.flags, 'endpoint'), modelUrl: modelUrlFlag(c.flags), modelId: model, env: c.env });
  if (!d.ok) return blocked(d.code, d.reason);
  const opts = profileOptions(cfg, model, c.flags);
  const key = endpointKey(d.endpoint, c.env);
  const conformance = await checkConformance({ endpoint: { ...d.endpoint, baseUrl: d.baseUrl }, model, fetch: c.fetch ?? globalThis.fetch, key,
    contextLimit: opts.profile?.window?.context ?? opts.contextLimit, outputLimit: opts.profile?.window?.output ?? opts.outputLimit, structured: opts.profile?.structuredOutput?.mode === 'json-schema' });
  if (!conformance.ok) return blocked(conformance.kind === 'outage' ? 'endpoint-outage' : 'endpoint-nonconforming', conformance.reason ?? '', conformance);
  // Usable only for the style it passed, and only as far as the adapter can drive it: OpenCode is configured as an OpenAI-compatible provider on a loopback port inside the containment.
  if (d.endpoint.apiStyle !== 'openai-chat-completions') return blocked('endpoint-style-unsupported', `endpoint ${d.endpoint.id} conforms to ${d.endpoint.apiStyle}, but the OpenCode adapter only drives openai-chat-completions`, conformance);
  const lo = classifyBaseURL(d.baseUrl); if (!lo.local) return blocked('endpoint-not-loopback', `endpoint ${d.endpoint.id} (${d.endpoint.tier}) passed its checks, but the OpenCode adapter only reaches a loopback server: ${lo.reason}`, conformance);
  return { ok: true, model, baseURL: d.baseUrl, conformance };
}
