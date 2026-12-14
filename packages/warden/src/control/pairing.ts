import { CLI_VERSION, LEDGER_VERSION } from '../version.ts';

/** W-49 (PRD section 10 [R]): "The CLI and the installed Actions workflows each record their Warden version and ledger schema version. An incompatible pair blocks
 *  effects with an explanation and the upgrade step, rather than writing ledgers either side cannot read."
 *  A workflow records both in one comment line (`pairLine`), which every template carries. The CLI's own record is `CLI_VERSION` and `LEDGER_VERSION`.
 *  There is no migration engine (upgrade/changes.ts), so a pair is compatible only when both values are equal. */
export const WARDEN_WORKFLOWS: readonly string[] = ['warden-events.yml', 'warden-sweep.yml', 'warden-writer.yml'];
export const pairLine = (version: string = CLI_VERSION, ledger: number = LEDGER_VERSION) => `# warden-workflow: version=${version} ledger=${ledger}`;
const LINE = /^# warden-workflow: version=(\S+) ledger=(\d+)[ \t]*$/m;

export interface WorkflowRecord { file: string; version: string | null; ledger: number | null; problem?: string }
export interface Pairing { state: 'paired' | 'mismatch' | 'none'; cli: { version: string; ledger: number }; workflows: WorkflowRecord[]; message?: string }

/** Reads each installed Warden workflow (`.github/workflows/<file>`) through `read` (the trusted base, or the working tree for `setup`) and compares its record with this CLI.
 *  `none`: no Warden workflow is installed, so there is no pair. A workflow with no record line predates pairing and counts as a mismatch. */
export function checkPairing(read: (rel: string) => string | null, files: readonly string[] = WARDEN_WORKFLOWS): Pairing {
  const cli = { version: CLI_VERSION, ledger: LEDGER_VERSION }; const workflows: WorkflowRecord[] = [];
  for (const file of [...new Set(files)]) {
    let text: string | null; try { text = read(`.github/workflows/${file}`); } catch (e) { workflows.push({ file, version: null, ledger: null, problem: `could not be read (${String((e as Error).message)})` }); continue; }
    if (text === null) continue;
    const m = text.match(LINE);
    if (!m) { workflows.push({ file, version: null, ledger: null, problem: 'records no Warden version (it was installed before versions were recorded)' }); continue; }
    const version = m[1]; const ledger = Number(m[2]); const diffs = [version !== cli.version ? `Warden ${version}` : '', ledger !== cli.ledger ? `ledger schema ${ledger}` : ''].filter(Boolean);
    workflows.push({ file, version, ledger, ...(diffs.length ? { problem: `records ${diffs.join(' and ')}` } : {}) });
  }
  if (!workflows.length) return { state: 'none', cli, workflows };
  const bad = workflows.filter((w) => w.problem);
  if (!bad.length) return { state: 'paired', cli, workflows };
  return { state: 'mismatch', cli, workflows, message: `Version mismatch: this Warden is ${cli.version} (ledger schema ${cli.ledger}), but ${bad.map((w) => `.github/workflows/${w.file} ${w.problem}`).join('; ')}. Nothing was done, so neither side writes a ledger the other cannot read. Upgrade step: copy the workflow files that ship with this Warden (templates/workflows/) over .github/workflows/ and merge them to the default branch, or run the Warden version the installed workflows record. \`warden upgrade --dry-run\` lists what changed between versions.` };
}
/** One line for `warden status` and `warden setup`. */
export const pairingLine = (p: Pairing): string => p.state === 'none' ? 'workflow versions: no Warden workflow is installed in the repository, so there is nothing to pair' : p.state === 'paired' ? `workflow versions: ${p.workflows.map((w) => w.file).join(', ')} match this Warden (${p.cli.version}, ledger schema ${p.cli.ledger})` : `VERSION MISMATCH: ${p.message}`;
