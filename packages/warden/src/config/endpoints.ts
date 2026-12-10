import type { WardenConfig } from './load.ts';

/** W-4 (#65) endpoint registry: helpers over `runtime.endpoints`. Rulings: MODEL-CONNECTIONS.md "Owner rulings" 2026-11-24..29. */
export interface Endpoint {
  id: string; apiStyle: 'openai-chat-completions' | 'openai-responses' | 'anthropic-messages'; baseUrl: string; tier: 'local' | 'self-hosted-remote' | 'vendor-remote' | 'frontier';
  /** Name of the environment variable that holds the key. Never the key. */
  keyEnv?: string; models: string[]; classification?: string;
  grant?: { model: string; classification: string; monthlyCap: number; perTaskCap: number };
  /** W-61 (#121, ADR 0022): the key, in this server's model-listing entry for a model, whose value is the version or weights digest. Warden does not guess a field name; the maintainer names it. */
  identityField?: string;
  /** W-61 (#121, ADR 0022): the maintainer's own pin of a model's identity, by exact model id, used only when the endpoint reports nothing. */
  pinnedIdentity?: Record<string, string>;
}

/** The built-in default (the development server, mlx-serve): used when a file writes no endpoints, so the old shape and an empty file both work with no extra config. */
export const DEFAULT_ENDPOINT_ID = 'mlx-serve';
export const DEFAULT_ENDPOINT_URL = 'http://127.0.0.1:11234/v1';

const isLoopbackHost = (h: string) => h === 'localhost' || h === '[::1]' || h === '::1' || /^127(\.\d{1,3}){3}$/.test(h);

/** Load-time problems with one entry's base URL: https unless loopback, and no credentials in it. */
export function baseUrlProblems(id: string, baseUrl: string): string[] {
  let u: URL; try { u = new URL(baseUrl); } catch { return [`endpoint ${id}: baseUrl is not a valid URL`]; }
  const out: string[] = [];
  if (u.username || u.password) out.push(`endpoint ${id}: baseUrl must not carry credentials`);
  const loopback = isLoopbackHost(u.hostname);
  if (u.protocol === 'https:') return out;
  if (u.protocol === 'http:' && loopback) return out;
  out.push(`endpoint ${id}: baseUrl must be https unless it is loopback`);
  return out;
}

/** Whole-registry checks run after schema validation: unique ids, valid URLs, the default endpoint is registered, and every pool model is listed on it. */
export function registryProblems(r: Pick<WardenConfig['runtime'], 'endpoints' | 'defaultEndpoint' | 'modelPool'>): string[] {
  const out: string[] = []; const seen = new Set<string>();
  for (const e of r.endpoints) { if (seen.has(e.id)) out.push(`endpoint ${e.id}: duplicate id`); seen.add(e.id); out.push(...baseUrlProblems(e.id, e.baseUrl)); }
  const d = r.endpoints.find((e) => e.id === r.defaultEndpoint);
  if (!d) out.push(`defaultEndpoint ${r.defaultEndpoint} is not in runtime.endpoints`);
  else { const missing = r.modelPool.filter((m) => !d.models.includes(m)); if (missing.length) out.push(`modelPool names ${missing.join(', ')}, which endpoint ${d.id} does not list in models`); }
  return out;
}

/** The endpoint a run uses. An id that is not registered fails here, before any model call. */
export function resolveEndpoint(cfg: Pick<WardenConfig, 'runtime'>, id?: string): Endpoint {
  const want = id ?? cfg.runtime.defaultEndpoint; const e = cfg.runtime.endpoints.find((x) => x.id === want);
  if (!e) throw new Error(`endpoint ${want} is not in runtime.endpoints (registered: ${cfg.runtime.endpoints.map((x) => x.id).join(', ') || 'none'})`);
  return e;
}

/** The key, read only from the environment variable the entry names. Returns undefined for an entry with no keyEnv. A missing variable names the variable, never a value. */
export function endpointKey(e: Pick<Endpoint, 'id' | 'keyEnv'>, env: Record<string, string | undefined>): string | undefined {
  if (!e.keyEnv) return undefined;
  const v = env[e.keyEnv]; if (!v) throw new Error(`endpoint ${e.id}: environment variable ${e.keyEnv} is not set`);
  return v;
}

/** W-7 (#66) policy at use time: which registered endpoint a run may call, and why a run is refused. "Approved endpoints only" (MODEL-CONNECTIONS, owner 2026-11-24) replaces "local-only":
 *  an unlisted id, an unlisted URL, a model the entry does not list, a remote or frontier entry without a standing grant that names this model and classification, and a missing key all refuse
 *  here, before any model call. What each tier may be used FOR (which gate, which repository classification) is W-10 and is not decided here. */
export type UseRefusal = 'endpoint-unregistered' | 'url-not-registered' | 'model-not-listed' | 'grant-missing' | 'grant-model' | 'grant-classification' | 'key-missing';
export type UseDecision = { ok: true; endpoint: Endpoint; baseUrl: string; /** Set when a loopback `--model-url` re-pointed a local-tier entry (the flag is an override and is recorded as one). */ override?: 'model-url' } | { ok: false; code: UseRefusal; reason: string };

const trimSlash = (u: string) => u.replace(/\/+$/, '');
export function chooseEndpoint(cfg: Pick<WardenConfig, 'runtime'>, o: { endpointId?: string; modelUrl?: string; modelId: string; env: Record<string, string | undefined> }): UseDecision {
  const no = (code: UseRefusal, reason: string): UseDecision => ({ ok: false, code, reason });
  let e: Endpoint;
  try { e = o.endpointId === undefined && o.modelUrl ? (cfg.runtime.endpoints.find((x) => trimSlash(x.baseUrl) === trimSlash(o.modelUrl!)) ?? resolveEndpoint(cfg)) : resolveEndpoint(cfg, o.endpointId); }
  catch (err) { return no('endpoint-unregistered', (err as Error).message); }
  let baseUrl = e.baseUrl; let override: 'model-url' | undefined;
  if (o.modelUrl && trimSlash(o.modelUrl) !== trimSlash(e.baseUrl)) {
    let host: string | undefined; try { host = new URL(o.modelUrl).hostname; } catch { /* not a URL */ }
    if (e.tier === 'local' && host !== undefined && isLoopbackHost(host)) { baseUrl = o.modelUrl; override = 'model-url'; }
    else return no('url-not-registered', `--model-url ${o.modelUrl} is not the base URL of a registered endpoint (only a loopback URL over a local-tier endpoint may re-point one)`);
  }
  if (!e.models.includes(o.modelId)) return no('model-not-listed', `endpoint ${e.id} does not list model ${o.modelId} (lists: ${e.models.join(', ') || 'none'})`);
  if (e.tier !== 'local') {
    if (!e.grant) return no('grant-missing', `endpoint ${e.id} is tier ${e.tier} and has no standing grant (model, classification, monthly cap, per-task cap)`);
    if (e.grant.model !== o.modelId) return no('grant-model', `endpoint ${e.id}: the standing grant names model ${e.grant.model}, not ${o.modelId}`);
    if (e.classification === undefined || e.grant.classification !== e.classification) return no('grant-classification', `endpoint ${e.id}: grant classification ${e.grant.classification} must equal the endpoint classification ${e.classification ?? 'unset'}`);
  }
  try { endpointKey(e, o.env); } catch (err) { return no('key-missing', (err as Error).message); }
  return { ok: true, endpoint: e, baseUrl, ...(override ? { override } : {}) };
}
