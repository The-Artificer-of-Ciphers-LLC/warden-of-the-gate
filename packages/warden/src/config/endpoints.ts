import type { WardenConfig } from './load.ts';

/** W-4 (#65) endpoint registry: helpers over `runtime.endpoints`. Rulings: MODEL-CONNECTIONS.md "Owner rulings" 2026-11-24..29. */
export interface Endpoint {
  id: string; apiStyle: 'openai-chat-completions' | 'openai-responses' | 'anthropic-messages'; baseUrl: string; tier: 'local' | 'self-hosted-remote' | 'vendor-remote' | 'frontier';
  /** Name of the environment variable that holds the key. Never the key. */
  keyEnv?: string; models: string[]; classification?: string;
  grant?: { model: string; classification: string; monthlyCap: number; perTaskCap: number };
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
