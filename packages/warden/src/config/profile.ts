import type { EffortWord, ModelProfile, Sampling } from './defaults.ts';
import type { WardenConfig } from './load.ts';
import { digest } from '../util.ts';

/** The profile as it would apply to one model: only the keys that are set (an unset key sends nothing, a null limit is dropped), `sampling` read from `runtime.sampling`,
 *  and the window marked with which limits a per-run flag overrode. `notes` are documentation and are not part of it. ADR 0033 d1. */
export interface EffectiveProfile {
  /** `canTurnOff` is not carried: it is a fact about the model that load checks, not something a request sends. */
  reasoning?: Omit<NonNullable<ModelProfile['reasoning']>, 'canTurnOff'>;
  structuredOutput?: ModelProfile['structuredOutput'];
  window?: { context?: number; output?: number; override?: Array<'context' | 'output'> };
  sampling?: Sampling;
}
export interface WindowFlags { contextLimit?: number; outputLimit?: number }

/** Closed vocabularies (shared with the provenance reader). */
export const EFFORT_WORDS = ['default', 'off', 'xhigh', 'high', 'medium', 'low'] as const;
export const SENT_VIA = ['chat-template-kwarg', 'reasoning_effort', 'enable_thinking', 'none'] as const;

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined);

/** The effective profile for a modelPool id, or null when nothing is set (null means no override: the request is exactly what it was before profiles existed).
 *  `flags` are `--context-limit` / `--output-limit`; a flag that differs from the profile wins and is recorded as an override, a non-number never reaches the record. */
export function effectiveProfile(cfg: Pick<WardenConfig, 'runtime'>, poolId: string, flags: WindowFlags = {}): EffectiveProfile | null {
  const p: ModelProfile = cfg.runtime.profiles?.[poolId] ?? {}; const out: EffectiveProfile = {};
  const per = p.reasoning?.perTask && Object.keys(p.reasoning.perTask).length ? { ...p.reasoning.perTask } : undefined;
  if (p.reasoning && (p.reasoning.effort !== undefined || p.reasoning.sentVia !== undefined || p.reasoning.kwarg !== undefined || per)) out.reasoning = { ...(p.reasoning.effort !== undefined ? { effort: p.reasoning.effort } : {}), ...(p.reasoning.sentVia !== undefined ? { sentVia: p.reasoning.sentVia } : {}), ...(p.reasoning.kwarg !== undefined ? { kwarg: p.reasoning.kwarg } : {}), ...(per ? { perTask: per } : {}) };
  if (p.structuredOutput) out.structuredOutput = { mode: p.structuredOutput.mode, ...(p.structuredOutput.target ? { target: p.structuredOutput.target } : {}), ...(p.structuredOutput.withTools ? { withTools: p.structuredOutput.withTools } : {}), ...(p.structuredOutput.tasks ? { tasks: [...p.structuredOutput.tasks] } : {}) };
  const ctx = num(p.window?.context); const outp = num(p.window?.output); const fctx = num(flags.contextLimit); const foutp = num(flags.outputLimit);
  const context = fctx ?? ctx; const output = foutp ?? outp; const override: Array<'context' | 'output'> = [];
  if (fctx !== undefined && fctx !== ctx) override.push('context'); if (foutp !== undefined && foutp !== outp) override.push('output');
  if (context !== undefined || output !== undefined) out.window = { ...(context !== undefined ? { context } : {}), ...(output !== undefined ? { output } : {}), ...(override.length ? { override } : {}) };
  const s = cfg.runtime.sampling?.[poolId]; if (s && Object.keys(s).length) out.sampling = { ...s };
  return Object.keys(out).length ? out : null;
}

/** ADR 0033 d8: the effort word a task starts with: the task's own entry in `perTask`, else the profile's one value, else nothing (no word is invented). */
export const effortFor = (r: EffectiveProfile['reasoning'], task?: string): EffortWord | undefined => (task !== undefined ? r?.perTask?.[task] : undefined) ?? r?.effort;
/** The profile as one session of `task` ran under it: `reasoning.effort` is the word that task was sent and `perTask` is gone, so the record, its digest and its qualification identity are those of
 *  what was sent (ADR 0033 d3, d5). `override` is a per-session word (the loop monitor's escalation) and wins. With no task and no override the profile is returned as it is. */
export function profileForTask<P extends EffectiveProfile>(p: P, task?: string, override?: string): P {
  if (!p.reasoning || (task === undefined && override === undefined)) return p;
  const { perTask: _per, effort: _effort, ...rest } = p.reasoning; const word = (override as EffortWord | undefined) ?? effortFor(p.reasoning, task);
  return { ...p, reasoning: { ...(word !== undefined ? { effort: word } : {}), ...rest } };
}
/** ADR 0033 d5: the pool models that run without a named effort, so the server's or API's default applies and Warden does not know which. One entry per model with no word (unset, or `default`, which sends nothing),
 *  and one per task whose own word is `default`. A named word that its channel cannot carry is a policy error instead (config/policy.ts), so it is not repeated here. */
export interface UnknownEffort { model: string; task?: string; reason: string }
export function unknownEfforts(cfg: Pick<WardenConfig, 'runtime'>): UnknownEffort[] {
  const out: UnknownEffort[] = []; const UNSET = 'no effort is named in runtime.profiles'; const DEFAULT = 'runtime.profiles names effort default, which sends nothing';
  for (const model of cfg.runtime.modelPool) {
    const r = cfg.runtime.profiles?.[model]?.reasoning;
    if (r?.effort === undefined) out.push({ model, reason: UNSET }); else if (r.effort === 'default') out.push({ model, reason: DEFAULT });
    for (const [task, word] of Object.entries(r?.perTask ?? {})) if (word === 'default') out.push({ model, task, reason: DEFAULT });
  }
  return out;
}
export const unknownEffortLines = (u: readonly UnknownEffort[]): string[] => u.map((x) => `effort: ${x.model} runs${x.task ? ` ${x.task}` : ''} on an unknown effort (${x.reason}); the server's default applies`);

/** Digest of everything that shapes the request: reasoning, structured output, window (with its override marks) and sampling. Canonical JSON (sorted keys), so key order in warden.yml does not matter. */
export const profileDigest = (p: EffectiveProfile): string => digest({ reasoning: p.reasoning, structuredOutput: p.structuredOutput, window: p.window, sampling: p.sampling });
/** Digest of the qualification identity (ADR 0033 d2, ADR 0022): reasoning effort, structured-output method and sampling. The window and notes do not change what the model does. */
export const profileIdentityDigest = (p: EffectiveProfile): string => digest({ reasoning: p.reasoning, structuredOutput: p.structuredOutput, sampling: p.sampling });

/** The configuration key (MVP restart plan section 2 item 3; ADR 0022 amendment): what a qualification is for. ONE function builds it, and provenance, the replay manifest and `metrics/pilot.ts` all use it,
 *  so ADR 0022 and ADR 0033 never invent a second key. It holds the model, the harness name and MAJOR version (a minor or patch keeps the qualification), the reasoning effort with the channel it travels by,
 *  the sampling and the structured-output method. The window and notes are not in it (they do not change what the model does). The tool-surface digest (WP-10, ADR 0030 d1) is in it: a different tool or server set is a different configuration.
 *  Anything unset is `null` or "unset": nothing is filled in with a guess. */
export interface ConfigurationKey {
  model: string; harness: { name: string | null; major: number | null };
  /** `perTask` (ADR 0033 d8) is left out when the profile names no per-task word, so every key written before it existed keeps its digest. */
  effort: { word: string | null; sentVia: string | null; kwarg: string | null; perTask?: Record<string, string> }; sampling: Sampling | null;
  structuredOutput: { mode: string; target: string | null; withTools: string | null; tasks: string[] | null };
  /** Digest of the tool-surface descriptor (`recordSurface`), or null when no surface was recorded. */ toolSurface: string | null;
  /** ADR 0035 d5: digest of the skill set offered (ids and sha256 digests, `skillSetDigest`). Left out of the key when no skill was offered, so every key written before skills existed keeps its digest. */ skills?: string;
  digest: string;
}
export function configurationKey(i: { model: string; harnessName?: string; harnessVersion?: string; profile?: EffectiveProfile | null; toolSurface?: string; skills?: string | null }): ConfigurationKey {
  const p = i.profile ?? {}; const r = p.reasoning; const s = p.structuredOutput; const m = i.harnessVersion?.match(/^(\d+)\./);
  const fields = {
    model: i.model, harness: { name: i.harnessName?.split(' ')[0] || null, major: m ? Number(m[1]) : null },
    effort: { word: r?.effort ?? null, sentVia: r?.sentVia ?? null, kwarg: r?.kwarg ?? null, ...(r?.perTask && Object.keys(r.perTask).length ? { perTask: { ...r.perTask } } : {}) }, sampling: p.sampling && Object.keys(p.sampling).length ? { ...p.sampling } : null,
    structuredOutput: { mode: s?.mode ?? 'prompt-only', target: s?.target ?? null, withTools: s?.withTools ?? null, tasks: s?.tasks ? [...s.tasks] : null },
    toolSurface: i.toolSurface ?? null,
    ...(i.skills ? { skills: i.skills } : {}),
  };
  return { ...fields, digest: digest(fields) };
}
/** One line, the same wherever a key is shown. */
export function configurationKeyText(k: Pick<ConfigurationKey, 'model' | 'harness' | 'effort' | 'sampling' | 'structuredOutput'> & { toolSurface?: string | null; skills?: string | null }): string {
  const h = k.harness.name === null ? 'harness unknown' : k.harness.major === null ? `${k.harness.name} (version not observed)` : `${k.harness.name} ${k.harness.major}.x`;
  const per = k.effort.perTask ? ` (${Object.entries(k.effort.perTask).sort(([a], [b]) => (a < b ? -1 : 1)).map(([t, w]) => `${t} ${w}`).join(', ')})` : '';
  const e = `${k.effort.word === null ? 'unset' : `${k.effort.word}${k.effort.sentVia && k.effort.sentVia !== 'none' ? ` via ${k.effort.sentVia}` : ''}`}${per}`;
  const sm = k.sampling ? Object.entries(k.sampling).sort(([a], [b]) => (a < b ? -1 : 1)).map(([n, v]) => `${n}=${v}`).join(' ') : 'unset';
  const so = k.structuredOutput; const sx = `${so.mode}${so.target ? ` (${so.target})` : ''}${so.withTools ? `, with tools ${so.withTools}` : ''}${so.tasks ? `, tasks ${so.tasks.join('/')}` : ''}`;
  return `${k.model} | ${h} | effort ${e} | sampling ${sm} | structured-output ${sx}${k.toolSurface ? ` | tools ${k.toolSurface.slice(0, 12)}` : ''}${k.skills ? ` | skills ${k.skills.slice(0, 12)}` : ''}`;
}
