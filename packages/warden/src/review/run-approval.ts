import { HUMAN_GATE_PATHS, matchesAny } from '../config/policy.ts';
import type { PullInfo, Store, WaitingRun } from '../github/store.ts';

/** W-25 (PRD section 5 Review; ADR 0008; owner ruling 2026-11-27). Under the review-only ruling the most Warden may do on a contributor pull request is
 *  approve a workflow run the repository holds for approval. Two rules bind every approval:
 *  1. only a run for the exact head commit Warden reviewed (a run at any other head is left alone and reported);
 *  2. never for a pull request that touches a human-gate path (`HUMAN_GATE_PATHS`: workflows, policy, maintainer files, agent instruction files). Those wait for the maintainer.
 *  Every outcome is recorded with the reviewed head SHA. A failure to read or to approve is reported, never read as approval. */

export type RunOutcome =
  | { kind: 'approved'; runId: number; headSha: string }
  | { kind: 'left-head-differs'; runId: number; runHead: string; reviewedHead: string }
  | { kind: 'left-human-gate'; runId: number; headSha: string; paths: string[] }
  | { kind: 'left-not-waiting'; runId: number; status: string }
  | { kind: 'failed'; runId: number; error: string };

export interface RunApprovalRecord {
  pull: number; reviewedHead: string; currentHead: string;
  /** human-gate paths the pull request touches (a rename counts at both its old and its new path) */
  gatePaths: string[];
  outcomes: RunOutcome[];
  /** set when nothing could be decided (the store cannot list or approve, or a read failed): a reason, never an approval */
  unavailable?: string;
}

/** Paths of the pull request that match a human-gate path, including the path a renamed file came from. */
export function gatePathsTouched(files: PullInfo['files']): string[] {
  const hit = new Set<string>();
  for (const f of files) for (const p of [f.path, f.previousPath]) if (p && matchesAny(p, [...HUMAN_GATE_PATHS])) hit.add(p);
  return [...hit].sort();
}

const msg = (e: unknown) => String((e as Error)?.message ?? e);

/** Approve the waiting runs of pull request `pull` that belong to `reviewedHead`, subject to the two rules above. `store.getPull` is read afresh, and each run is read again just before it is approved. */
export async function approveWaitingRuns(o: { store: Store; pull: number; reviewedHead: string }): Promise<RunApprovalRecord> {
  const { store, pull, reviewedHead } = o;
  const base = { pull, reviewedHead };
  if (!store.listWaitingRuns || !store.getRun || !store.approveRun) return { ...base, currentHead: '', gatePaths: [], outcomes: [], unavailable: 'this store cannot list or approve workflow runs' };
  let pr: PullInfo;
  try { pr = await store.getPull(pull); } catch (e) { return { ...base, currentHead: '', gatePaths: [], outcomes: [], unavailable: `pull request unreadable: ${msg(e)}` }; }
  const gatePaths = gatePathsTouched(pr.files);
  const rec: RunApprovalRecord = { ...base, currentHead: pr.head, gatePaths, outcomes: [] };
  // Runs at the reviewed head, and (when the head moved) at the current head: the latter are never approved, only reported.
  const heads = pr.head === reviewedHead ? [reviewedHead] : [reviewedHead, pr.head];
  const seen = new Set<number>();
  for (const h of heads) {
    let runs: WaitingRun[];
    try { runs = await store.listWaitingRuns(h); } catch (e) { rec.unavailable = `runs unreadable at ${h.slice(0, 12)}: ${msg(e)}`; continue; }
    for (const r of runs) {
      if (seen.has(r.id)) continue; seen.add(r.id);
      if (r.headSha !== reviewedHead || pr.head !== reviewedHead) { rec.outcomes.push({ kind: 'left-head-differs', runId: r.id, runHead: r.headSha, reviewedHead }); continue; }
      if (gatePaths.length) { rec.outcomes.push({ kind: 'left-human-gate', runId: r.id, headSha: r.headSha, paths: gatePaths }); continue; }
      try {
        const fresh = await store.getRun(r.id);   // re-read at the moment of the write: the run may have moved on
        if (!fresh || fresh.status !== 'action_required') { rec.outcomes.push({ kind: 'left-not-waiting', runId: r.id, status: fresh?.status ?? 'gone' }); continue; }
        if (fresh.headSha !== reviewedHead) { rec.outcomes.push({ kind: 'left-head-differs', runId: r.id, runHead: fresh.headSha, reviewedHead }); continue; }
        const again = await store.getPull(pull);   // and the pull request's head and files, once more, so a push between the read and the write is caught
        if (again.head !== reviewedHead) { rec.outcomes.push({ kind: 'left-head-differs', runId: r.id, runHead: again.head, reviewedHead }); continue; }
        const gate = gatePathsTouched(again.files);
        if (gate.length) { rec.outcomes.push({ kind: 'left-human-gate', runId: r.id, headSha: r.headSha, paths: gate }); continue; }
        await store.approveRun(r.id);
        rec.outcomes.push({ kind: 'approved', runId: r.id, headSha: reviewedHead });
      } catch (e) { rec.outcomes.push({ kind: 'failed', runId: r.id, error: msg(e) }); }
    }
  }
  return rec;
}

/** One line per outcome for the operator and for the review record. */
export function describeRunApproval(rec: RunApprovalRecord): string[] {
  const sha = (s: string) => s.slice(0, 12);
  const lines = rec.outcomes.map((x) => x.kind === 'approved' ? `run ${x.runId}: approved for reviewed head ${sha(rec.reviewedHead)}`
    : x.kind === 'left-head-differs' ? `run ${x.runId}: left alone, its head ${sha(x.runHead)} is not the reviewed head ${sha(x.reviewedHead)}`
    : x.kind === 'left-human-gate' ? `run ${x.runId}: left for the maintainer, the pull request touches human-gate paths (${x.paths.join(', ')})`
    : x.kind === 'left-not-waiting' ? `run ${x.runId}: left alone, no longer waiting (${x.status})`
    : `run ${x.runId}: approval failed (${x.error})`);
  if (rec.unavailable) lines.push(`not decided: ${rec.unavailable}`);
  if (!lines.length) lines.push(`no workflow run is waiting for approval at ${sha(rec.reviewedHead)}`);
  return lines;
}
