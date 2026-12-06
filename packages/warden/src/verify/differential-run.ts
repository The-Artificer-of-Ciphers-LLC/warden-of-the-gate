import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cloneBase } from '../git/workspace.ts';
import { requireContainment, runContained } from '../runner/seatbelt.ts';
import type { ContainmentSpec } from '../runner/seatbelt.ts';
import { runDifferential } from './differential.ts';
import type { DifferentialResult, Generator } from './differential.ts';

/** ADR 0017 differential checks, the executor side (W-37, #97). `verification.differential` in the DEFAULT-BRANCH warden.yml turns it on (off by default) for work meant to change no behavior (`kinds`).
 *  Everything runs inside the OS boundary on three checkouts of the operator's `--source` repository: the trusted base, the pull request head, and a throwaway copy of the base on which `plant` has planted a defect.
 *  - `command args... INPUT`: how the repository runs ONE input (the input is the last argument). What a revision produced is its exit status and stdout.
 *  - `generators`: each is a command run on the base; every stdout line is one input. `kind: recorded` marks the repository's own fixtures or recorded cases (fixed inputs, no proof needed); the default `generated` must catch the planted defect in this same run or it is reported ineffective and not used.
 *  - `plant`: a command run in the throwaway copy of the base that plants a defect. Without one a generated generator cannot prove it can fail, so it is reported ineffective: never counted as passing. */
export interface DifferentialRunCfg { enabled: boolean; command: string; args: string[]; generators: Array<{ id: string; kind?: 'generated' | 'recorded'; command: string; args?: string[] }>; plant: { command: string; args: string[] }; kinds: string[] }
export const DEFAULT_DIFFERENTIAL_RUN: DifferentialRunCfg = { enabled: false, command: '', args: [], generators: [], plant: { command: '', args: [] }, kinds: ['refactor', 'dependency', 'performance', 'port'] };

/** `null` when the pull request is not behavior-preserving work (nothing to say). Otherwise the judged result; `off` when the repository has not turned it on. */
export async function differentialCheck(o: { cfg: DifferentialRunCfg; workKind: string | undefined; source: string | undefined; base: string; head: string; readonlyPaths?: string[] }): Promise<DifferentialResult | null> {
  if (o.cfg.enabled !== true) return runDifferential({ enabled: false, generators: [], base: async () => '', candidate: async () => '', planted: async () => '' });
  if (!o.workKind || !o.cfg.kinds.includes(o.workKind)) return null;
  if (!o.source) return { status: 'unsupported', note: 'differential: unsupported (no --source repository holding the base and the head was given): unsupported is not a pass' };
  if (!o.cfg.command) return { status: 'unsupported', note: 'differential: unsupported (verification.differential.command is not set, so there is no way to run one input): unsupported is not a pass' };
  await requireContainment();
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'warden-differential-'))); const scratch = join(root, 'scratch'); mkdirSync(scratch);
  try {
    const dirs = { base: join(root, 'base'), head: join(root, 'head'), planted: join(root, 'planted') };
    cloneBase(o.source, dirs.base, o.base); cloneBase(o.source, dirs.head, o.head); cloneBase(o.source, dirs.planted, o.base);
    const spec = (workspace: string): ContainmentSpec => ({ workspace, workspaceWritable: true, scratch, readonlyPaths: o.readonlyPaths ?? [] });
    const exec = async (ws: string, cmd: string, args: string[]) => runContained(spec(ws), cmd, args, { cwd: ws });
    let plantedOk = false;
    if (o.cfg.plant.command) { const r = await exec(dirs.planted, o.cfg.plant.command, o.cfg.plant.args); plantedOk = r.code === 0 && !r.timedOut; }
    const probe = (ws: string) => async (input: string) => { const r = await exec(ws, o.cfg.command, [...o.cfg.args, input]); return `exit ${r.code}${r.timedOut ? ' (timed out)' : ''}\n${r.stdout}`; };
    const generators: Generator[] = o.cfg.generators.map((g) => ({ id: g.id, kind: g.kind, inputs: async () => {
      const r = await exec(dirs.base, g.command, g.args ?? []); if (r.code !== 0 || r.timedOut) throw new Error(`the generator command exited ${r.code}${r.timedOut ? ' (timed out)' : ''}`);
      return r.stdout.split('\n').filter((l) => l.length > 0);
    } }));
    // A plant that did not apply is the same as no plant: the planted copy equals the base, so a generated generator catches nothing and is reported ineffective.
    return await runDifferential({ enabled: true, generators, base: probe(dirs.base), candidate: probe(dirs.head), planted: plantedOk ? probe(dirs.planted) : probe(dirs.base) });
  } finally { rmSync(root, { recursive: true, force: true }); }
}
