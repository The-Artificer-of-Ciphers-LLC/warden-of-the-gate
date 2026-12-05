import { sha256 } from '../util.ts';

/** Loop monitor for the Implement fix loop (owner requirement, 2026-12-05: "it must know what is going wrong not just seems to be slow or taking too long. If it's not in a loop it's not broken").
 *  Pure: it sees only the evidence one fix turn leaves behind (the candidate tree and the failing checks' output) and keeps no count, clock or token total, so a long fix that keeps changing the code
 *  and the failure is never interrupted. A loop is REPEATED STATE, and each detection carries its signature:
 *   - `no-change`: this turn's candidate tree and failing-check output are identical to the previous turn's (the session changed nothing the executor can see).
 *   - `oscillation`: this turn's tree is one seen on an earlier, non-adjacent turn with the same failing-check output (A -> B -> A).
 *  The same failure on a DIFFERENT tree is not a loop (the model is still trying), and a different failure on any tree is not a loop. */

/** The closed effort set (config/profile.ts EFFORT_WORDS) in ascending order. `default` sends nothing, so the level the server then applies is unknown and it has no rank here. */
export const EFFORT_ORDER = ['off', 'low', 'medium', 'high', 'xhigh'] as const;
/** The next higher word of the closed set, or null at the highest, for `default`, and for any word outside the set. */
export const nextEffort = (word?: string): string | null => { const i = EFFORT_ORDER.indexOf(word as (typeof EFFORT_ORDER)[number]); return i >= 0 && i < EFFORT_ORDER.length - 1 ? EFFORT_ORDER[i + 1] : null; };

export interface FailingCheck { id: string; code: number | null; timedOut: boolean; /** The executor's own captured output for the check (CheckResult.outputTail). */ output: string }
export interface Turn { turn: number; /** `treeHash` of the candidate's changes against the base. */ tree: string; failing: FailingCheck[] }

/** Run-specific noise removed before hashing. Conservative on purpose: a number is masked only in a recognised timing or temp-path context, because masking a real difference would call a changing failure a repeat. */
export function normalizeFailure(text: string, roots: readonly string[] = []): string {
  let s = text.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '');
  for (const r of [...roots].filter((x) => x.length > 1).sort((a, b) => b.length - a.length)) s = s.split(r).join('<ws>');
  return s
    .replace(/\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?/g, '<time>')
    .replace(/(?:\/[\w.@+-]+)*\/warden-(?:verify|impl|oc|work)[\w.-]*/g, '<tmp>')
    .replace(/\(\s*\d+(?:\.\d+)?\s?(?:ms|µs|us|ns|s)\s*\)/g, '(<dur>)')
    .replace(/\b(duration_ms|duration|elapsed|time)(\s*[:=]?\s*)\d+(?:\.\d+)?(?:\s?(?:ms|µs|us|ns|s))?/gi, '$1$2<dur>')
    .replace(/\b(?:ran|run|finished|completed|took|done) in \d+(?:\.\d+)?\s?(?:ms|µs|us|ns|s|sec|seconds)\b/gi, (m) => m.replace(/\d+(?:\.\d+)?\s?(?:ms|µs|us|ns|s|sec|seconds)\b/i, '<dur>'))
    .replace(/[ \t]+$/gm, '');
}

/** One hash for the whole failing set: per check id, exit status, timeout flag and normalized output, in id order. */
export function failureHash(failing: readonly FailingCheck[], roots: readonly string[] = []): string {
  return sha256(JSON.stringify([...failing].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map((f) => [f.id, f.code, f.timedOut, normalizeFailure(f.output, roots)])));
}

/** The candidate tree as the executor will judge it: each changed path with its status and diff against the base, in path order. Same files, same content => same hash. */
export function treeHash(changes: ReadonlyArray<{ path: string; status: string; patch: string }>): string {
  return sha256(JSON.stringify([...changes].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)).map((c) => [c.path, c.status, c.patch])));
}

export interface LoopSignature {
  kind: 'no-change' | 'oscillation';
  /** The failing checks that repeated. */ checkIds: string[];
  /** Hash of those checks' normalized failure output (`failureHash`). */ failureHash: string;
  /** The fix turns the repeated state was seen on: the two consecutive turns, or the earlier turn and this one. */ turns: number[];
  /** Candidate tree hash of every turn from the first repeated turn to this one. */ treeHashes: string[];
  /** Identity for "the same loop recurs": kind and failure hash (a tree can differ after an escalation and the loop is still the same loop). */ key: string;
}
export const describeSignature = (s: LoopSignature): string =>
  `${s.kind === 'no-change' ? 'no change' : 'oscillation'}: check${s.checkIds.length > 1 ? 's' : ''} ${s.checkIds.join(', ')} failed with the same output (sha256 ${s.failureHash.slice(0, 12)}) on fix turns ${s.turns.join(' and ')}; candidate tree ${s.treeHashes.map((h) => h.slice(0, 12)).join(' -> ')}`;

export interface ModelOffer { configured: string[]; text: string }
/** What may be offered to the owner when the loop will not break by itself. Only models the configured pool lists, other than the one in use. The pool carries no ranking (config/defaults.ts `modelPool` is a list of ids),
 *  so the offer never claims one is higher: the owner decides. Nothing here switches a model. */
export function modelOffer(pool: readonly string[], current: string): ModelOffer {
  const configured = [...new Set(pool.filter((m) => m !== current))];
  return { configured, text: configured.length
    ? `The configured pool also lists: ${configured.join(', ')}. The pool is not ranked, so Warden does not know whether any of them is higher; only the owner changes the model.`
    : 'No other model is configured, so there is no higher model to offer; only the owner changes the model.' };
}

export type Decision =
  | { action: 'continue' }
  | { action: 'escalate'; signature: LoopSignature; from: string; to: string }
  | { action: 'stop'; signature: LoopSignature; why: 'recurred-after-escalation' | 'effort-at-highest' | 'no-effort-control'; offer: ModelOffer };
export interface EffortState { /** The profile's effort word. */ word?: string; /** The effort word can really be sent with a fix session: the channel carries it and the runner applies a per-session override. */ controllable: boolean }

export class LoopMonitor {
  readonly signatures: LoopSignature[] = [];
  /** The effort word the next fix session runs with (the profile's, until an escalation raises it). */ effort: string | undefined;
  readonly model: string;
  private history: Array<{ turn: number; tree: string; hash: string }> = []; private escalated = new Set<string>();
  private o: { effort?: EffortState; pool: readonly string[]; model: string; roots?: readonly string[] };
  constructor(o: { effort?: EffortState; pool: readonly string[]; model: string; roots?: readonly string[] }) { this.o = o; this.effort = o.effort?.word; this.model = o.model; }

  private detect(t: Turn, hash: string): LoopSignature | null {
    const ids = t.failing.map((f) => f.id).sort(); const prev = this.history.at(-1);
    if (prev && prev.tree === t.tree && prev.hash === hash) return { kind: 'no-change', checkIds: ids, failureHash: hash, turns: [prev.turn, t.turn], treeHashes: [prev.tree, t.tree], key: `no-change:${hash}` };
    const k = this.history.findIndex((h) => h.tree === t.tree && h.hash === hash);
    if (k >= 0) return { kind: 'oscillation', checkIds: ids, failureHash: hash, turns: [this.history[k].turn, t.turn], treeHashes: [...this.history.slice(k).map((h) => h.tree), t.tree], key: `oscillation:${hash}` };
    return null;
  }

  /** Called once per fix turn, after the executor ran the checks on that turn's candidate, with the failing checks. A turn with no failing check never reaches here (the loop is over). */
  observe(t: Turn): Decision {
    const hash = failureHash(t.failing, this.o.roots); const sig = this.detect(t, hash);
    this.history.push({ turn: t.turn, tree: t.tree, hash });
    if (!sig) return { action: 'continue' };
    this.signatures.push(sig);
    const stop = (why: Extract<Decision, { action: 'stop' }>['why']): Decision => ({ action: 'stop', signature: sig, why, offer: modelOffer(this.o.pool, this.model) });
    if (this.escalated.has(sig.key)) return stop('recurred-after-escalation');
    const e = this.o.effort; if (!e || !e.controllable) return stop('no-effort-control');
    const to = nextEffort(this.effort); if (!to) return this.effort && (EFFORT_ORDER as readonly string[]).includes(this.effort) ? stop('effort-at-highest') : stop('no-effort-control');
    const from = this.effort!; this.effort = to; this.escalated.add(sig.key);
    return { action: 'escalate', signature: sig, from, to };
  }
}
