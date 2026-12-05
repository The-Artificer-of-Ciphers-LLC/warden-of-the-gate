import type { Finding } from '../review/schema.ts';
import { SCAN_PREFIX } from '../review/test-scan.ts';

/** ADR 0017 "Differential checks" (decided 2026-11-26, W-37): for work meant to change no behavior, the trusted base and the candidate run on the SAME inputs and any difference is a finding. Off unless the repository
 *  turns it on (`enabled` must be exactly `true`; the `verification.differential` key itself is not in the config schema yet). Generated inputs count only if, in the same run, they catch a defect planted in a throwaway copy of
 *  the base: a generator that misses its planted defect is reported as ineffective and is NOT used, never reported as passing. Nothing to compare is `unsupported`, which neither passes nor blocks. The executor that runs the
 *  base, the candidate and the planted copy in the isolated workspace supplies the three `Probe`s; this module judges what they return. */
export interface DifferentialCfg { enabled: boolean }
export const DEFAULT_DIFFERENTIAL: DifferentialCfg = { enabled: false };
/** `generated`: needs the planted-defect proof (the default). `recorded`: the repository's own fixtures or recorded cases, which are fixed inputs and need none. */
export interface Generator { id: string; kind?: 'generated' | 'recorded'; inputs: () => readonly string[] | Promise<readonly string[]> }
/** Runs one input on one revision and returns what it produced (output text, including any failure the revision's runner reports). */
export type Probe = (input: string) => Promise<string>;
export interface GeneratorReport { id: string; state: 'used' | 'ineffective' | 'failed'; inputs: number; /** Inputs on which the planted copy differed from the base (generated inputs only). */ plantedCaught: number; note: string }
export interface Difference { generator: string; input: string; base: string; candidate: string }
export type DifferentialResult =
  | { status: 'off'; note: string }
  | { status: 'unsupported'; note: string }
  | { status: 'ok'; generators: GeneratorReport[]; differences: Difference[]; note: string };

const clip = (s: string, n = 120) => (s.length > n ? `${s.slice(0, n)}...` : s);

export async function runDifferential(o: { enabled?: boolean; generators: readonly Generator[]; base: Probe; candidate: Probe; planted: Probe }): Promise<DifferentialResult> {
  if (o.enabled !== true) return { status: 'off', note: 'differential checks are off (verification.differential is not enabled for this repository)' };
  if (!o.generators.length) return { status: 'unsupported', note: 'differential: unsupported (no recorded cases or generators were supplied to compare on): unsupported is not a pass' };
  const generators: GeneratorReport[] = []; const differences: Difference[] = [];
  for (const g of o.generators) {
    const kind = g.kind ?? 'generated';
    try {
      const inputs = [...(await g.inputs())]; const base = new Map<string, string>();
      for (const i of inputs) base.set(i, await o.base(i));
      let plantedCaught = 0;
      if (kind === 'generated') {
        for (const i of inputs) if ((await o.planted(i)) !== base.get(i)) plantedCaught++;
        if (!plantedCaught) { generators.push({ id: g.id, state: 'ineffective', inputs: inputs.length, plantedCaught, note: `generator ${g.id} caught none of the planted defect on ${inputs.length} input(s): ineffective, not used` }); continue; }
      }
      const found: Difference[] = [];
      for (const i of inputs) { const cand = await o.candidate(i); if (cand !== base.get(i)) found.push({ generator: g.id, input: i, base: base.get(i) ?? '', candidate: cand }); }
      differences.push(...found);
      generators.push({ id: g.id, state: 'used', inputs: inputs.length, plantedCaught, note: `${found.length} difference(s) on ${inputs.length} input(s)` });
    } catch (e) { generators.push({ id: g.id, state: 'failed', inputs: 0, plantedCaught: 0, note: `generator ${g.id} failed to run: ${clip(String((e as Error).message ?? e), 160)}` }); }
  }
  const used = generators.filter((g) => g.state === 'used').length;
  return { status: 'ok', generators, differences, note: `${differences.length} difference(s) from ${used} of ${generators.length} generator(s) used` };
}

/** The card lines: one summary, then one per generator that was not used (so an ineffective generator is never silent). */
export function differentialLines(r: DifferentialResult): string[] {
  if (r.status !== 'ok') return [`differential: ${r.status === 'off' ? 'off' : 'unsupported'} (${r.note})`];
  return [`differential: ${r.note}`, ...r.generators.filter((g) => g.state !== 'used').map((g) => `  - ${g.id}: ${g.state === 'ineffective' ? 'ineffective, not used' : 'failed'} (${g.note})`)];
}

/** One major finding per difference ("a finding is a finding", ADR 0017): recomputed by Warden, never asked of the model. `path` is the changed file the comparison was about; a difference has no line of its own. */
export function differentialFindings(r: DifferentialResult, path: string): Finding[] {
  if (r.status !== 'ok') return [];
  return r.differences.map((d, k) => ({ id: `${SCAN_PREFIX}differential-${k + 1}`, severity: 'major' as const, path, line: 1,
    rationale: `Differential check (ADR 0017): generator ${d.generator} gave the base and the candidate different results for the same input ${JSON.stringify(clip(d.input, 40))}: base ${JSON.stringify(clip(d.base, 40))}, candidate ${JSON.stringify(clip(d.candidate, 40))}.`.slice(0, 280),
    correction: 'Restore the base behavior, or have the issue state that this behavior is meant to change.' }));
}
