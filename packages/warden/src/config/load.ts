import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { DEFAULT_WARDEN, deepMerge } from './defaults.ts';
import { ajvMessages, validateOrdersSchema, validateWardenSchema } from './schemas.ts';
import { ORDERS_SCHEMA_VERSION, WARDEN_SCHEMA_VERSION } from '../version.ts';
import { digest } from '../util.ts';
import { DEFAULT_ENDPOINT_ID, DEFAULT_ENDPOINT_URL, registryProblems } from './endpoints.ts';
import { resolveAssignments } from '../skills/skills.ts';
import type { SkillOffers } from '../skills/skills.ts';

export type WardenConfig = typeof DEFAULT_WARDEN & { repository: string; maintainers: string[]; inbox: typeof DEFAULT_WARDEN.inbox & { globalControl?: { repository: string; issue: number } } };
export interface Program {
  name: string; description?: string; tasks: string[]; decision: 'allow' | 'deny' | 'require-approval'; approvalGate?: 'maintainer'; escalate?: boolean;
  scope?: { kinds?: string[]; paths?: string[]; origins?: string[]; maxRisk?: 'low' | 'medium' };
  exclusions?: { paths?: string[]; kinds?: string[] };
}
/** ADR 0020 (W-59): a path set the maintainer chooses to keep reading, with one mode. Absent or empty means none are named, and nothing changes. */
export interface AttentionClassCfg { name: string; description?: string; mode: 'read-before' | 'read-after' | 'evidence-only'; paths: string[] }
export interface Orders { schemaVersion: 1; programs: Program[]; attention?: AttentionClassCfg[] }

export interface Loaded<T> { ok: boolean; value?: T; raw?: unknown; errors: string[]; file: string; present: boolean; /** warden.yml only: the skills each task is assigned, resolved from the same trusted source (ADR 0035). */ skills?: SkillOffers }
export const WARDEN_FILE = '.github/warden.yml';
export const ORDERS_FILE = '.github/ORDERS.yaml';

/** Where configuration text comes from: the working tree of a directory, or one git revision (config/trusted.ts). `read` returns null when the file is absent. */
export interface ConfigSource { describe(rel: string): string; read(rel: string): string | null }
export const workingTree = (root: string): ConfigSource => ({
  describe: (rel) => join(root, rel),
  read: (rel) => { const p = join(root, rel); return existsSync(p) ? readFileSync(p, 'utf8') : null; },
});
const sourceOf = (root: string | ConfigSource): ConfigSource => (typeof root === 'string' ? workingTree(root) : root);

function readYaml(src: ConfigSource, rel: string): { present: boolean; raw?: unknown; error?: string } {
  try { const text = src.read(rel); if (text === null) return { present: false }; return { present: true, raw: parse(text, { uniqueKeys: true, maxAliasCount: -1 }) }; }
  catch (e) { return { present: true, error: `YAML parse error: ${String((e as Error).message).split('\n')[0]}` }; }
}
function versionError(raw: unknown, want: number, file: string): string | null {
  const v = (raw as { schemaVersion?: unknown } | null)?.schemaVersion;
  if (v === undefined) return `${file}: schemaVersion is required (supported: ${want})`;
  if (v !== want) return `${file}: unsupported schemaVersion ${JSON.stringify(v)} (this Warden supports ${want}; no automatic migration, see upgrade notes)`;
  return null;
}

/** Load .github/warden.yml from a directory that holds the DEFAULT-BRANCH checkout (never a PR head: a PR cannot authorize itself). */
export function loadWarden(root: string | ConfigSource): Loaded<WardenConfig> {
  const src = sourceOf(root); const file = src.describe(WARDEN_FILE); const y = readYaml(src, WARDEN_FILE);
  if (!y.present) return { ok: false, errors: [`${WARDEN_FILE} not found`], file, present: false };
  if (y.error) return { ok: false, errors: [y.error], file, present: true };
  const ve = versionError(y.raw, WARDEN_SCHEMA_VERSION, WARDEN_FILE); if (ve) return { ok: false, errors: [ve], file, present: true, raw: y.raw };
  const merged = deepMerge(DEFAULT_WARDEN as unknown, y.raw);
  // Explicit user values for keys that the schema validates must validate as the user wrote them too (a user `blocker: false` is an error, not silently defaulted).
  if (!validateWardenSchema(merged)) return { ok: false, errors: ajvMessages(validateWardenSchema).map((m) => `${WARDEN_FILE}: ${m}`), file, present: true, raw: y.raw };
  // A sampling entry for a model that is not in the pool would be silently unused: refuse it, so a typo in a model id is seen.
  const w = merged as WardenConfig; const stray = Object.keys(w.runtime.sampling).filter((m) => !w.runtime.modelPool.includes(m));
  if (stray.length) return { ok: false, errors: stray.map((m) => `${WARDEN_FILE}: /runtime/sampling has an entry for ${m}, which is not in runtime.modelPool`), file, present: true, raw: y.raw };
  // The same for a profile (ADR 0033 d1).
  const strayProfiles = Object.keys(w.runtime.profiles).filter((m) => !w.runtime.modelPool.includes(m));
  if (strayProfiles.length) return { ok: false, errors: strayProfiles.map((m) => `${WARDEN_FILE}: /runtime/profiles has an entry for ${m}, which is not in runtime.modelPool`), file, present: true, raw: y.raw };
  // ADR 0033 d7: a model that cannot turn thinking off refuses a request that disables it, so a profile that says both is refused here, not at the first session.
  const offs = Object.entries(w.runtime.profiles).flatMap(([m, p]) => (p.reasoning?.canTurnOff === false ? [...(p.reasoning.effort === 'off' ? ['effort'] : []), ...Object.entries(p.reasoning.perTask ?? {}).filter(([, word]) => word === 'off').map(([t]) => `perTask/${t}`)].map((k) => `${WARDEN_FILE}: /runtime/profiles/${m}/reasoning/${k} is off, but canTurnOff is false: the profile says this model cannot turn thinking off`) : []));
  if (offs.length) return { ok: false, errors: offs, file, present: true, raw: y.raw };
  // Back-compat read of the old shape (one release): a file that registers no endpoint gets the built-in mlx-serve entry, listing its modelPool. `provider: local` is accepted and warned about (config/policy.ts).
  if (w.runtime.endpoints.length === 0) { w.runtime.endpoints = [{ id: DEFAULT_ENDPOINT_ID, apiStyle: 'openai-chat-completions', baseUrl: DEFAULT_ENDPOINT_URL, tier: 'local', models: [...w.runtime.modelPool] }]; w.runtime.defaultEndpoint = DEFAULT_ENDPOINT_ID; }
  const reg = registryProblems(w.runtime);
  if (reg.length) return { ok: false, errors: reg.map((m) => `${WARDEN_FILE}: /runtime/endpoints ${m}`), file, present: true, raw: y.raw };
  // ADR 0035 d3: every assigned skill id must name a skill on the trusted base (the repository's own, or one Warden ships); the offers travel with the load, so the sessions get exactly what was validated.
  const sk = resolveAssignments(w.runtime.skills, src);
  if (sk.errors.length) return { ok: false, errors: sk.errors.map((m) => `${WARDEN_FILE}: ${m}`), file, present: true, raw: y.raw };
  return { ok: true, value: w, raw: y.raw, errors: [], file, present: true, skills: sk.offers };
}
export function loadOrders(root: string | ConfigSource): Loaded<Orders> {
  const src = sourceOf(root); const file = src.describe(ORDERS_FILE); const y = readYaml(src, ORDERS_FILE);
  if (!y.present) return { ok: false, errors: [`${ORDERS_FILE} not found`], file, present: false };
  if (y.error) return { ok: false, errors: [y.error], file, present: true };
  const ve = versionError(y.raw, ORDERS_SCHEMA_VERSION, ORDERS_FILE); if (ve) return { ok: false, errors: [ve], file, present: true, raw: y.raw };
  if (!validateOrdersSchema(y.raw)) return { ok: false, errors: ajvMessages(validateOrdersSchema).map((m) => `${ORDERS_FILE}: ${m}`), file, present: true, raw: y.raw };
  return { ok: true, value: y.raw as Orders, raw: y.raw, errors: [], file, present: true };
}
/** Digest of the effective policy inputs. Approvals bind to it, so a policy change invalidates them. */
export const policyDigest = (w: WardenConfig, o: Orders) => digest({ w: { gates: w.gates, approvals: w.approvals, maintainers: w.maintainers, mode: w.mode, clocks: w.clocks }, o });
