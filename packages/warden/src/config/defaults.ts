import { DEFAULT_TEST_PATHS } from '../verify/frozen.ts';
import { DEFAULT_BOUNDARY_CLASSES } from '../verify/boundary.ts';
import { DEFAULT_MUTATION } from '../verify/mutation.ts';
import { DEFAULT_DIFFERENTIAL_RUN } from '../verify/differential-run.ts';
import type { DifferentialRunCfg } from '../verify/differential-run.ts';
import { DEFAULT_HOLDOUTS } from '../verify/holdout.ts';
import { DEFAULT_ENDPOINT_ID } from './endpoints.ts';
import { GITHUB_MUTATION_PAUSE_MS, GITHUB_NO_HEADER_WAIT_MS } from '../github/rate-limit.ts';
import type { Endpoint } from './endpoints.ts';

/** Real default materialization. JSON Schema `default` does NOT populate values (PRD section 10), so defaults live here,
 *  pinned to this package/schema behavior. Changing any value is a reviewed behavior change shown by `upgrade --dry-run`. */
/** Per-model sampling settings, written to the OpenAI request body as temperature, top_p, top_k, min_p, presence_penalty and repetition_penalty. */
export interface Sampling { temperature?: number; topP?: number; topK?: number; minP?: number; presencePenalty?: number; repetitionPenalty?: number }

/** ADR 0033 (Proposed) per-model interaction profile, keyed by a modelPool id. Every key is optional and an unset key sends nothing (a null limit is unbounded, never a default). `sampling` is not repeated here: it stays in `runtime.sampling` and
 *  is read through `effectiveProfile` (config/profile.ts). `effort` is from a closed set ("default" sends nothing, so the model then runs on an effort Warden does not know and `warden status` says so; "off" is rendered per channel); `sentVia` says how the word travels.
 *  ADR 0033 amendment (2026-12-09): `perTask` is a starting word per task (triage, review, implement, rework, retro), a task with no entry keeps `effort`; `canTurnOff: false` says the model cannot turn thinking off, and then "off" is refused at load. */
export type EffortWord = 'default' | 'off' | 'xhigh' | 'high' | 'medium' | 'low';
export interface ModelProfile {
  reasoning?: { effort?: EffortWord; sentVia?: 'chat-template-kwarg' | 'reasoning_effort' | 'enable_thinking' | 'none'; /** The chat-template kwarg that carries the effort word; only for sentVia chat-template-kwarg. A server fact, so a profile field and not a word in code. */ kwarg?: string; /** A starting effort word per task; a task with no entry uses `effort`. */ perTask?: Record<string, EffortWord>; /** False: this model cannot turn thinking off. A fact about the model, not part of the request, so it is in no digest. */ canTurnOff?: boolean };
  /** `mode` is for a request that declares no tools; `withTools` is for one that does (default prompt-only: a server may skip the grammar when tools are declared). */
  structuredOutput?: { mode: 'prompt-only' | 'json-schema'; target?: 'response_format' | 'sdk-format'; withTools?: 'prompt-only' | 'json-schema'; tasks?: string[] };
  window?: { context?: number | null; output?: number | null };
  /** The model family this pool entry belongs to (W-40, ADR 0018). A pause raised by a model with a family pauses the whole family; a model with none is paused by its exact id only. Not part of the request, so not in any digest. */
  family?: string;
  notes?: string;
}

/** Review and triage attempts per item, live and in replay alike: no cap (owner ruling 2026-12-05: no limit unless the model's window defines it). The earlier 3 was a guess; replay records the attempts each case used. */
export const SESSION_ATTEMPTS = Infinity;

/** ADR 0018 (W-41) scorecard settings. Every key is optional and none has a default: absent stays absent, and the scorecard says "not configured" in words. */
export interface ScorecardConfig { weights?: Record<string, number>; minSample?: number; baselineRuns?: number; shortWindowRuns?: number; ewma?: { lambda?: number; L?: number }; limits?: Record<string, number>; pauses?: string[]; /** ADR 0018 model scorecard (W-42): how many consecutive latest trials a capability case must pass to be listed as ready to move to the regression set. No default: unset, no case is listed and the scorecard says so. */ graduateAfterPasses?: number }

export const DEFAULT_WARDEN = {
  schemaVersion: 1,
  defaultBranch: 'main',
  operators: [] as string[],
  labels: {
    projection: true, prefix: 'warden:',
    states: {
      'needs-triage': 'warden:needs-triage', 'needs-info': 'warden:needs-info', 'needs-decision': 'warden:needs-decision', ready: 'warden:ready',
      claimed: 'warden:claimed', implementing: 'warden:implementing', 'in-review': 'warden:in-review', blocked: 'warden:blocked',
      'needs-review': 'warden:needs-review', 'needs-author': 'warden:needs-author', 'needs-rework': 'warden:needs-rework',
      'waiting-checks': 'warden:waiting-checks', 'merge-ready': 'warden:merge-ready',
    } as Record<string, string>,
    keepOpen: 'keep-open',
    urgent: 'urgent',
  },
  /** W-17 (PRD section 5 [R]): `contact` is how to reach a human maintainer (not set: the comment names the configured maintainers, without `@`). `explanation` is what every comment links: an https URL or a path in the repository, linked on the default branch. */
  voice: { style: 'neutral', signature: '', contact: undefined as string | undefined, explanation: '.github/WARDEN.md' },
  /** Closure caps for one sweep run and per calendar day (UTC): none by default; a configured value still defers the excess and reports it. */
  /** W-16 (PRD section 5 [R]): `missedAfterHours` is the age of the last successful sweep past which `warden status` reports the schedule as missed. No default: no number is set until the owner sets one (2026-11-29 limits ruling). `workflow` is the sweep workflow's file name, whose run history status reads. */
  sweep: { maxClosuresPerRun: undefined as number | undefined, maxClosuresPerDay: undefined as number | undefined, missedAfterHours: undefined as number | undefined, workflow: 'warden-sweep.yml' },
  /** W-14 (PRD section 4 [R]): pacing of GitHub requests. Both numbers are GitHub's own, from its REST documentation, shipped as defaults by owner ruling 2026-12-11 (github/rate-limit.ts quotes the passages):
   *  at least one second between mutating requests, and at least one minute after a rate limit response that carries no wait header. */
  github: { mutationPauseMs: GITHUB_MUTATION_PAUSE_MS as number, rateLimitWaitMs: GITHUB_NO_HEADER_WAIT_MS as number },
  /** What one review shows; the ledger keeps every finding either way. */
  review: { maxPostedFindings: undefined as number | undefined, uncertainFindings: 'maintainer-decides' as 'maintainer-decides' | 'drop-below-confidence', minConfidence: 0.5 },
  runtime: {
    harness: 'opencode', harnessVersion: '2.x', /* the accepted OpenCode range: any 2.x at or above 2.2.7 (ADR 0004); each run records the version it used */ modelPool: ['local-default'], remoteFallback: false,
    /** W-4 endpoint registry (MODEL-CONNECTIONS rulings). Empty here: a file that writes none gets the built-in mlx-serve entry at load (config/load.ts), built from its modelPool. */
    endpoints: [] as Endpoint[], defaultEndpoint: DEFAULT_ENDPOINT_ID as string, provider: undefined as 'local' | undefined, isolation: 'seatbelt',
    /** Items per scan, operation retries and open factory PRs: none by default (owner ruling 2026-12-05); a configured value still applies. */
    budgets: { maxItems: undefined as number | undefined, maxOperationRetries: undefined as number | undefined, maxFactoryImplementationPrs: undefined as number | undefined,
      /** Session budgets (model turns, tool calls, wall time, and the run's wall time): none by default. Owner ruling 2026-11-29: "i want every limit removed that isn't measured
       *  we can't measure if we limit it already". The earlier 40 turns, 200 tool calls and 1,800 s were never measured. Set them, per task where it differs, from a replay's measured numbers. */
      maxModelTurns: undefined as number | undefined, maxToolCalls: undefined as number | undefined, wallTimeSeconds: undefined as number | undefined,
      /** PRD budgets [R]: per task, from measured runs. Empty until a replay on the tested model and hardware measures them. */
      perTask: {} as Partial<Record<'review' | 'triage' | 'implement' | 'rework' | 'retro', { maxModelTurns?: number; maxToolCalls?: number; wallTimeSeconds?: number }>> },
    /** Sampling sent with every request, keyed by a modelPool id (the model card's recommended values). A model with no entry, and any key left out, sends nothing, so the server's defaults apply. */
    sampling: {} as Record<string, Sampling>,
    /** ADR 0033 per-model interaction profile, keyed by a modelPool id. None by default: no profile means no override, and a window limit left unset or null stays unbounded (owner ruling 2026-11-29). */
    profiles: {} as Record<string, ModelProfile>,
    /** ADR 0035: skills assigned per task, by exact id (`{ triage: ['triage-citation-form'] }`). A task with no list gets none; an id that names no skill is a configuration error (config/load.ts). */
    skills: {} as Record<string, string[]>,
  },
  clocks: {
    initialDeliveryHours: 48, fixWindowHours: 48, responseNudgeHours: [48, 72], responseCloseDays: 5, reproductionDays: 14, otherInfoDays: 28,
    /** PRD §5 Claim and Rework: how many timely contributor fix rounds, and how many rework cycles, run before the item goes to the maintainer. Owner ruling 2026-12-09: "Keep them at three". These are limits a rule requires, so the 2026-11-29 limits ruling keeps them; a configured value wins. */
    contributorFixRounds: 3 as number | undefined, reworkCycles: 3 as number | undefined,
  },
  drafts: { allowed: false },
  /** The repository's own checks, run by the trusted executor inside the boundary. Taken from the DEFAULT-BRANCH config only. Empty => Implement refuses (no evidence is possible). */
  verify: { checks: [] as Array<{ id: string; kind: 'lint' | 'typecheck' | 'test' | 'build'; command: string; args: string[]; timeoutMs?: number }> },
  /** ADR 0014: which paths are tests. The test session may change only these; after it they are frozen. Taken from the DEFAULT-BRANCH config only. */
  verification: { testPaths: [...DEFAULT_TEST_PATHS] as string[], loopTurns: undefined as number | undefined, holdouts: { ...DEFAULT_HOLDOUTS, args: [...DEFAULT_HOLDOUTS.args] } as { enabled: boolean; command: string; args: string[]; timeoutMs?: number }, mutation: { ...DEFAULT_MUTATION, args: [...DEFAULT_MUTATION.args] } as { command: string; args: string[]; reportPath: string; timeoutMs?: number },
    /** ADR 0017 differential checks (off by default): see verify/differential-run.ts. */
    differential: { ...DEFAULT_DIFFERENTIAL_RUN, args: [...DEFAULT_DIFFERENTIAL_RUN.args], generators: [] as DifferentialRunCfg['generators'], plant: { ...DEFAULT_DIFFERENTIAL_RUN.plant, args: [] as string[] }, kinds: [...DEFAULT_DIFFERENTIAL_RUN.kinds] } as DifferentialRunCfg },
  /** ADR 0015: boundary classes as path globs (a change touching one is a one-way door and always a maintainer decision). Taken from the DEFAULT-BRANCH config only. */
  boundaries: { classes: Object.fromEntries(Object.entries(DEFAULT_BOUNDARY_CLASSES).map(([k, v]) => [k, [...v]])) as Record<string, string[]> },
  /** Merge facts the writer cannot read from GitHub: identities by LOGIN (never label), and how many independent GitHub approvals the branch rules require. */
  /** `signOff`: the repository requires the DCO, so factory commits carry `Signed-off-by`. `factoryEmail`: the commit email of the factory identity (its GitHub noreply address); unset, an address on the reserved `.invalid` domain is used. */
  merge: { automationLogins: [] as string[], factoryLogins: [] as string[], requiredApprovals: 0, signOff: false, factoryEmail: undefined as string | undefined },
  gates: { blocker: true, major: true, minor: true, nit: true },
  approvals: { actionExpiryHours: undefined as number | undefined, requireIndependentApprover: true },
  notifications: { discord: { enabled: false, userMap: {} as Record<string, string> } },
  retention: { transcriptDays: undefined as number | undefined, securityAuditDays: undefined as number | undefined },
  inbox: { inboxIssue: 1, controlIssue: 2, /** W-13 (PRD section 4 [R]): the numeric GitHub user ids allowed to author ledger and receipt comments (the App's own id, as GitHub's `user.id`). No default: an id belongs to one installation. Unset, the author is not pinned and `warden status` says so. */ ledgerAuthorIds: undefined as number[] | undefined, /** W-13 (PRD section 4 [R]): the numeric GitHub user ids of Warden's own App. An event whose sender is one of them, or a ledger author, never starts Warden work. No default. Unset, the sender is compared by login. */ appUserIds: undefined as number[] | undefined, stopLabel: 'warden:stop', maxIntentBytes: 65536, dedupeHorizon: undefined as number | undefined, maxIntentAgeHours: undefined as number | undefined },
  /** ADR 0018 scorecard: empty, every key absent until the maintainer sets it. */
  scorecard: {} as ScorecardConfig,
  mode: 'shadow',
  credentials: { automation: 'enabled' },
};

/** Fields the schema forces to a fixed value or that setup writes into starter files. Mandatory limits (never weakened):
 *  blocker gate on, no remote fallback, human gate classes in policy.ts. Endpoint tier policy (grants) is in policy.ts. */
export const MANDATORY = ['gates.blocker=true', 'runtime.remoteFallback=false'] as const;

export function deepMerge<T>(base: T, over: unknown): T {
  if (over === undefined) return structuredClone(base);
  if (Array.isArray(over) || over === null || typeof over !== 'object' || typeof base !== 'object' || base === null || Array.isArray(base)) return structuredClone(over) as T;
  const out: Record<string, unknown> = { ...(structuredClone(base) as Record<string, unknown>) };
  for (const [k, v] of Object.entries(over as Record<string, unknown>)) out[k] = k in out ? deepMerge(out[k], v) : structuredClone(v);
  return out as T;
}
