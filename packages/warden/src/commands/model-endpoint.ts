import { chooseEndpoint, endpointKey } from '../config/endpoints.ts';
import type { Endpoint } from '../config/endpoints.ts';
import { needsForwarder, startForwarder } from '../runner/forwarder.ts';
import type { Forwarder } from '../runner/forwarder.ts';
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

/** `baseURL` is what the session is configured with (always loopback); `endpoint` is the registered endpoint it stands for; `forwarder`, when present, is running and the caller stops it when the command ends. */
export type ModelPrep = { ok: true; model: string; baseURL: string; apiStyle: Endpoint['apiStyle']; endpoint: { id: string; tier: string; host: string }; forwarder?: Forwarder; conformance: ConformanceReport } | { ok: false; result: Result };

/** Everything that must hold before a scan (or a single item) touches a model, done ONCE per command: the endpoint is chosen through the registry (W-5 `resolveEndpoint`, W-7 policy), checked
 *  against the published spec of its own API style (W-6), and given a loopback port the contained session can reach (W-67). Any refusal names its reason and returns before a runner exists. A down or unloaded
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
  // W-67: every style that passed its own check runs. The session is given one loopback port either way: the endpoint itself when it is a loopback server with no key, otherwise the Warden forwarder in
  // front of it, which sends only to this endpoint's host and adds the key outside the sandbox. One endpoint, one model: nothing here falls back to another (MC-8).
  let host: string; try { host = new URL(d.baseUrl).host; } catch { return blocked('endpoint-url-invalid', `endpoint ${d.endpoint.id} has no usable base URL`, conformance); }
  const endpoint = { id: d.endpoint.id, tier: d.endpoint.tier, host }; const apiStyle = d.endpoint.apiStyle;
  if (!needsForwarder(classifyBaseURL(d.baseUrl).local, key, apiStyle)) return { ok: true, model, baseURL: d.baseUrl, apiStyle, endpoint, conformance };
  let forwarder: Forwarder; try { forwarder = await startForwarder({ upstream: d.baseUrl, apiStyle, key }); } catch (e) { return blocked('forwarder-failed', `the loopback forwarder for endpoint ${d.endpoint.id} could not start: ${(e as Error).message}`, conformance); }
  return { ok: true, model, baseURL: forwarder.baseURL, apiStyle, endpoint, forwarder, conformance };
}
