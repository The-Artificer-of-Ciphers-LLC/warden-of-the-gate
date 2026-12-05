import type { ModelProfile, Sampling } from './defaults.ts';
import type { WardenConfig } from './load.ts';
import { digest } from '../util.ts';

/** The profile as it would apply to one model: only the keys that are set (an unset key sends nothing, a null limit is dropped), `sampling` read from `runtime.sampling`,
 *  and the window marked with which limits a per-run flag overrode. `notes` are documentation and are not part of it. ADR 0033 d1. */
export interface EffectiveProfile {
  reasoning?: ModelProfile['reasoning'];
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
  if (p.reasoning && (p.reasoning.effort !== undefined || p.reasoning.sentVia !== undefined)) out.reasoning = { ...(p.reasoning.effort !== undefined ? { effort: p.reasoning.effort } : {}), ...(p.reasoning.sentVia !== undefined ? { sentVia: p.reasoning.sentVia } : {}) };
  if (p.structuredOutput) out.structuredOutput = { mode: p.structuredOutput.mode, ...(p.structuredOutput.target ? { target: p.structuredOutput.target } : {}), ...(p.structuredOutput.withTools ? { withTools: p.structuredOutput.withTools } : {}), ...(p.structuredOutput.tasks ? { tasks: [...p.structuredOutput.tasks] } : {}) };
  const ctx = num(p.window?.context); const outp = num(p.window?.output); const fctx = num(flags.contextLimit); const foutp = num(flags.outputLimit);
  const context = fctx ?? ctx; const output = foutp ?? outp; const override: Array<'context' | 'output'> = [];
  if (fctx !== undefined && fctx !== ctx) override.push('context'); if (foutp !== undefined && foutp !== outp) override.push('output');
  if (context !== undefined || output !== undefined) out.window = { ...(context !== undefined ? { context } : {}), ...(output !== undefined ? { output } : {}), ...(override.length ? { override } : {}) };
  const s = cfg.runtime.sampling?.[poolId]; if (s && Object.keys(s).length) out.sampling = { ...s };
  return Object.keys(out).length ? out : null;
}

/** Digest of everything that shapes the request: reasoning, structured output, window (with its override marks) and sampling. Canonical JSON (sorted keys), so key order in warden.yml does not matter. */
export const profileDigest = (p: EffectiveProfile): string => digest({ reasoning: p.reasoning, structuredOutput: p.structuredOutput, window: p.window, sampling: p.sampling });
/** Digest of the qualification identity (ADR 0033 d2, ADR 0022): reasoning effort, structured-output method and sampling. The window and notes do not change what the model does. */
export const profileIdentityDigest = (p: EffectiveProfile): string => digest({ reasoning: p.reasoning, structuredOutput: p.structuredOutput, sampling: p.sampling });
