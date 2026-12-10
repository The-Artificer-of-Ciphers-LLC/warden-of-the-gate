import { harnessLabel } from './agent-runner.ts';
import type { PreflightReport } from './agent-runner.ts';
import { EFFORT_WORDS, SENT_VIA, configurationKey, profileDigest, profileIdentityDigest, profileForTask } from '../config/profile.ts';
import type { EffectiveProfile } from '../config/profile.ts';
import { cleanSurface } from './tool-surface.ts';
import type { SurfaceRecord } from './tool-surface.ts';
import { skillRecords, skillSetDigest } from '../skills/skills.ts';
import type { SkillRecord } from '../skills/skills.ts';

/** Owner ruling 2026-11-27 (PRD §9, §12): every review and auto-merge verdict records the endpoint tier, the endpoint and the exact model id that produced it, so per-model and per-tier
 *  statistics are possible and a verdict can never be passed off as coming from somewhere it did not. The tier vocabulary is MODEL-CONNECTIONS': only `local-enforced` may say
 *  "stayed on this Mac". Today's OpenCode runner reaches a loopback server whose own egress Warden does not enforce, so it reports `local-unverified`. Anything the preflight did not
 *  report is recorded as `unknown`, never guessed. The endpoint is host and port only: no scheme path, no userinfo, no query, so nothing secret can ride along. */
export const TIERS = ['local-enforced', 'local-unverified', 'self-hosted-remote', 'vendor-remote', 'frontier', 'attested-remote', 'unknown'] as const;
export type Tier = (typeof TIERS)[number];
export const API_STYLES = ['openai-chat-completions', 'openai-responses', 'anthropic-messages'] as const;
export type ApiStyle = (typeof API_STYLES)[number];
const isStyle = (v: unknown): v is ApiStyle => (API_STYLES as readonly unknown[]).includes(v);
/** ADR 0033 d3 (Proposed): the effective interaction profile, with its digest and the digest of its qualification identity (ADR 0022: effort, structured-output method, sampling). Absent when the model has no profile
 *  and on every record written before profiles existed; a reader treats absent as "no override", never as a guess. */
/** `key` is the digest of the configuration key (`configurationKey` in config/profile.ts): model, harness major, effort, sampling and structured-output method. */
export type ProvenanceProfile = EffectiveProfile & { digest: string; identity: string; key: string };
export interface Provenance { tier: Tier; endpoint: string; /** W-67: the registry id of the endpoint and its API style. Absent when the run did not come through the registry, and on every record written before they existed. */ endpointId?: string; apiStyle?: ApiStyle; model: string; /** W-29: the model's family, the one `runtime.profiles.<model>.family` names in the trusted warden.yml. Absent when no profile names one: never inferred from the model id. */ family?: string; harness: string; profile?: ProvenanceProfile; /** ADR 0030 d1: the tool surface the session had (names, servers, digest). Absent on records written before it existed. */ surface?: SurfaceRecord; /** ADR 0035 d5: the id and sha256 digest of every skill the session was offered, sorted by id. Absent: none was offered, and on every record written before skills existed. */ skills?: SkillRecord[]; /** ADR 0035 d5: the ids, among `skills`, that the session loaded (a completed `skill` tool call in OpenCode's own record). Present only when skills were offered and the runner observed loads; `[]` means it observed none. Not part of the configuration key: loading is behaviour, not configuration. */ skillsLoaded?: string[] }

/** The profile is the one passed in or, when none is, the one the runner reported in its preflight (the profile it actually applied). `task` is the session's task: the record then shows the effort word that
 *  task was sent (its per-task starting word, ADR 0033 d5 and d8), and no `perTask` map. A profile passed in is recorded as given: the caller has already resolved it. */
export function provenanceOf(pf: Partial<PreflightReport>, harnessName: string, profileIn?: EffectiveProfile | null, surface?: SurfaceRecord, family?: string, skillsIn?: readonly SkillRecord[], skillsLoaded?: readonly string[], task?: string): Provenance {
  const profile = profileIn ?? (pf.profile ? profileForTask(pf.profile, task) : pf.profile); const skills = skillRecords(skillsIn); const loaded = skills.length && skillsLoaded ? [...new Set(skillsLoaded)].filter((id) => skills.some((k) => k.id === id)).sort() : undefined;
  const base = { tier: (TIERS as readonly string[]).includes(pf.tier ?? '') ? (pf.tier as Tier) : 'unknown', endpoint: hostPort(pf.endpoint) ?? 'unknown', model: pf.resolvedModel?.trim() || 'unknown', harness: harnessLabel(harnessName, pf.harnessVersion), ...(pf.endpointId && isStyle(pf.apiStyle) ? { endpointId: pf.endpointId, apiStyle: pf.apiStyle } : {}), ...(family?.trim() ? { family: family.trim() } : {}) } as Provenance;
  const withSurface = { ...(surface ? { ...base, surface: structuredClone(surface) } : base), ...(skills.length ? { skills } : {}), ...(loaded ? { skillsLoaded: loaded } : {}) } as Provenance;
  return profile ? { ...withSurface, profile: { ...structuredClone(profile), digest: profileDigest(profile), identity: profileIdentityDigest(profile), key: configurationKey({ model: base.model, harnessName, harnessVersion: pf.harnessVersion, profile, ...(surface ? { toolSurface: surface.digest } : {}), skills: skillSetDigest(skills) }).digest } } : withSurface;
}
/** `127.0.0.1:11234` from a host:port or a URL; anything with userinfo, a path or a query is reduced to host:port, anything unparsable is null. */
export function hostPort(e?: string): string | null {
  if (!e) return null; try { const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(e) ? e : `http://${e}`); return u.host || null; } catch { return null; }
}
/** Validates a provenance arriving in an intent payload: exact shape, bounded strings, known tier. Returns null for anything else (never partially trusted). */
export function cleanProvenance(x: unknown): Provenance | null {
  if (!x || typeof x !== 'object') return null; const p = x as Record<string, unknown>;
  const ok = (v: unknown, n: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= n && !/[\r\n`<>]/.test(v);
  if (!ok(p.tier, 40) || !(TIERS as readonly string[]).includes(p.tier) || !ok(p.endpoint, 120) || !ok(p.model, 200) || !ok(p.harness, 80)) return null;
  const profile = cleanProfile(p.profile); const surface = cleanSurface(p.surface); const family = ok(p.family, 80) ? p.family : undefined; const skills = cleanSkills(p.skills); const loaded = skills ? cleanLoaded(p.skillsLoaded, skills) : null;
  const via = typeof p.endpointId === 'string' && /^[A-Za-z0-9._-]{1,80}$/.test(p.endpointId) && isStyle(p.apiStyle) ? { endpointId: p.endpointId, apiStyle: p.apiStyle } : {};   // both or neither: an id with no style says nothing
  return { tier: p.tier as Tier, endpoint: p.endpoint, ...via, model: p.model, ...(family ? { family } : {}), harness: p.harness, ...(profile ? { profile } : {}), ...(surface ? { surface } : {}), ...(skills ? { skills } : {}), ...(loaded ? { skillsLoaded: loaded } : {}) };
}
/** A skill list arriving in a payload: skill ids and 64-hex digests only, rebuilt field by field and sorted; anything else is dropped whole (a malformed list never half-survives). */
function cleanSkills(x: unknown): SkillRecord[] | null {
  if (!Array.isArray(x) || !x.length) return null; const out: SkillRecord[] = [];
  for (const e of x) { if (!e || typeof e !== 'object') return null; const r = e as Record<string, unknown>; if (typeof r.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(r.id) || typeof r.digest !== 'string' || !/^[0-9a-f]{64}$/.test(r.digest)) return null; out.push({ id: r.id, digest: r.digest }); }
  return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
/** The loaded ids arriving in a payload: skill ids that are among the offered ones, sorted; anything else is dropped whole. An empty list is kept (it says the runner observed no load). */
function cleanLoaded(x: unknown, offered: readonly SkillRecord[]): string[] | null {
  if (!Array.isArray(x) || !x.every((e) => typeof e === 'string' && offered.some((k) => k.id === e))) return null;
  return [...new Set(x as string[])].sort();
}
const MODES = ['prompt-only', 'json-schema']; const TARGETS = ['response_format', 'sdk-format'];
const SAMPLING_KEYS = ['temperature', 'topP', 'topK', 'minP', 'presencePenalty', 'repetitionPenalty'];
/** A malformed profile is dropped on its own (the verdict keeps its tier, endpoint, model and harness); a profile that parses is rebuilt field by field, so nothing unvalidated is carried. */
function cleanProfile(x: unknown): ProvenanceProfile | null {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null; const p = x as Record<string, unknown>; const out: Record<string, unknown> = {};
  const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  const word = (v: unknown, n: number): v is string => typeof v === 'string' && /^[A-Za-z0-9._-]+$/.test(v) && v.length <= n;
  const pos = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0;
  const hex = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
  if (!hex(p.digest) || !hex(p.identity) || !hex(p.key)) return null;
  if (p.reasoning !== undefined) { const r = p.reasoning; if (!isObj(r)) return null;
    if ((r.effort !== undefined && !(EFFORT_WORDS as readonly string[]).includes(r.effort as string)) || (r.sentVia !== undefined && !(SENT_VIA as readonly string[]).includes(r.sentVia as string)) || (r.kwarg !== undefined && !word(r.kwarg, 80))) return null;
    if (r.perTask !== undefined && (!isObj(r.perTask) || !Object.entries(r.perTask).every(([t, w]) => word(t, 40) && (EFFORT_WORDS as readonly string[]).includes(w as string)))) return null;
    out.reasoning = { ...(r.effort !== undefined ? { effort: r.effort } : {}), ...(r.sentVia !== undefined ? { sentVia: r.sentVia } : {}), ...(r.kwarg !== undefined ? { kwarg: r.kwarg } : {}), ...(r.perTask !== undefined ? { perTask: { ...(r.perTask as Record<string, string>) } } : {}) }; }
  if (p.structuredOutput !== undefined) { const s = p.structuredOutput; if (!isObj(s) || !MODES.includes(s.mode as string) || (s.target !== undefined && !TARGETS.includes(s.target as string)) || (s.withTools !== undefined && !MODES.includes(s.withTools as string))) return null;
    if (s.tasks !== undefined && (!Array.isArray(s.tasks) || s.tasks.length > 20 || !s.tasks.every((t) => word(t, 40)))) return null;
    out.structuredOutput = { mode: s.mode, ...(s.target !== undefined ? { target: s.target } : {}), ...(s.withTools !== undefined ? { withTools: s.withTools } : {}), ...(s.tasks !== undefined ? { tasks: [...(s.tasks as string[])] } : {}) }; }
  if (p.window !== undefined) { const w = p.window; if (!isObj(w) || (w.context !== undefined && !pos(w.context)) || (w.output !== undefined && !pos(w.output))) return null;
    if (w.override !== undefined && (!Array.isArray(w.override) || !w.override.every((o) => o === 'context' || o === 'output'))) return null;
    out.window = { ...(w.context !== undefined ? { context: w.context } : {}), ...(w.output !== undefined ? { output: w.output } : {}), ...(w.override !== undefined ? { override: [...(w.override as string[])] } : {}) }; }
  if (p.sampling !== undefined) { const s = p.sampling; if (!isObj(s)) return null; const o: Record<string, number> = {};
    for (const [k, v] of Object.entries(s)) { if (!SAMPLING_KEYS.includes(k) || typeof v !== 'number' || !Number.isFinite(v)) return null; o[k] = v; }
    out.sampling = o; }
  return { ...(out as EffectiveProfile), digest: p.digest, identity: p.identity, key: p.key };
}
export const provenanceText = (p: Provenance): string => `${p.model} via ${p.harness} on ${p.tier} endpoint ${p.endpoint}`;
