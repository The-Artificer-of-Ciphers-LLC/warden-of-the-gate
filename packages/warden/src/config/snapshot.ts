import type { Orders, WardenConfig } from './load.ts';
import { policyDigest } from './load.ts';
import type { ClockConfig } from '../sweep/clocks.ts';
import { clockConfigOf } from '../sweep/derive.ts';

/** Immutable snapshot of the APPROVED policy (default-branch config). The writer evaluates only this, never a PR's proposed policy. */
export interface PolicySnapshot {
  repository: string; digest: string; maintainers: string[]; operators: string[]; submitters?: string[];
  requireIndependentApprover: boolean; actionExpiryHours?: number; mode: 'shadow' | 'live';
  orders: Orders; /** ADR 0018: the EFFECTIVE (default-merged) approved warden.yml, so a cited config key resolves against defaults too. */ config: WardenConfig; labelStates: Record<string, string>; projection: boolean; stopLabel: string;
  maxAttempts: number; dedupeHorizon: number; maxIntentAgeMs: number; maxIntentBytes: number;
  draftsAllowed?: boolean;
  /** ADR 0003: how contributor-facing comments are headed and signed. */
  voice?: { style: 'neutral' | 'friendly' | 'terse'; signature: string; contact?: string; explanation?: string };
  /** P4 merge facts from approved config. Absent => merge requests are rejected (fail closed). */
  merge?: { gates: { blocker: true; major: boolean; minor: boolean; nit: boolean }; automationLogins: string[]; factoryLogins: string[]; requiredApprovals: number };
  /** ADR 0015 boundary classes (path globs) from approved config. Absent => the built-in defaults apply (never fewer classes than the defaults for an old snapshot). */
  boundaries?: Record<string, string[]>;
  /** P2 sweep windows from approved config. Absent => sweep actions are rejected (fail closed). */
  sweep?: { clocks: ClockConfig; keepOpenLabel: string; deliveryHours: number; fixWindowHours: number; contributorFixRounds: number; reworkCycles: number };
}
export function buildPolicy(w: WardenConfig, o: Orders | null): PolicySnapshot {
  const orders: Orders = o ?? { schemaVersion: 1, programs: [] };
  return {
    repository: w.repository, digest: policyDigest(w, orders), maintainers: [...w.maintainers], operators: [...new Set([...w.maintainers, ...(w.operators ?? [])])],
    requireIndependentApprover: w.approvals.requireIndependentApprover, actionExpiryHours: w.approvals.actionExpiryHours, mode: w.mode as 'shadow' | 'live', orders, config: w,
    labelStates: w.labels.projection ? w.labels.states : {}, projection: w.labels.projection, stopLabel: w.inbox.stopLabel,
    maxAttempts: w.runtime.budgets.maxOperationRetries ?? Infinity, dedupeHorizon: w.inbox.dedupeHorizon ?? Infinity, maxIntentAgeMs: w.inbox.maxIntentAgeHours === undefined ? Infinity : w.inbox.maxIntentAgeHours * 3600_000, maxIntentBytes: w.inbox.maxIntentBytes,
    draftsAllowed: w.drafts.allowed, voice: { style: w.voice.style as 'neutral' | 'friendly' | 'terse', signature: w.voice.signature, ...(w.voice.contact ? { contact: w.voice.contact } : {}), explanation: w.voice.explanation },
    merge: { gates: { blocker: true, major: w.gates.major, minor: w.gates.minor, nit: w.gates.nit }, automationLogins: [...w.merge.automationLogins], factoryLogins: [...w.merge.factoryLogins], requiredApprovals: w.merge.requiredApprovals },
    boundaries: Object.fromEntries(Object.entries(w.boundaries.classes).map(([k, v]) => [k, [...v]])),
    sweep: { clocks: clockConfigOf(w), keepOpenLabel: w.labels.keepOpen, deliveryHours: w.clocks.initialDeliveryHours, fixWindowHours: w.clocks.fixWindowHours, contributorFixRounds: w.clocks.contributorFixRounds ?? Infinity, reworkCycles: w.clocks.reworkCycles ?? Infinity },
  };
}
