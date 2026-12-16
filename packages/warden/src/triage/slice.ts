import { provenanceOf } from '../runner/provenance.ts';
import type { Provenance } from '../runner/provenance.ts';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Comment, IssueState, Store } from '../github/store.ts';
import { readOnly } from '../github/store.ts';
import { budgetNotice, budgetOutcomeOf, countBudgetHit, runValidated } from '../runner/agent-runner.ts';
import type { AgentRunner, BudgetHits, BudgetOutcome, PreflightReport } from '../runner/agent-runner.ts';
import { classifyPreflight, REVIEW_REPO_TOOLS } from '../review/slice.ts';
import { recordSurface } from '../runner/tool-surface.ts';
import { skillRecords } from '../skills/skills.ts';
import type { ReviewConfig } from '../review/slice.ts';
import { INTENT_MARK, LEDGER_MARK, RECEIPT_MARK } from '../writer/protocol.ts';
import { iso, sha256 } from '../util.ts';
import { incomplete, triageSchemaFor } from './schema.ts';
import { renderRules, stated } from '../rules/table.ts';
import { CITATION_RULE_TEXT, CITE_CLAUSE, CITE_METHOD, TRIAGE_RULES } from './rules.ts';
import { buildOrientation, snapshotIndex } from './snapshot.ts';
import { priorPrompt } from '../retro/prior.ts';
import type { TriageOutput } from './schema.ts';

/** P3 Triage (shadow): one local, read-only triage of ONE issue. Same discipline as the review slice: persisted attempts before the session,
 *  whole-result rejection, bound to the issue revision it saw, unchanged revision reuses the accepted result with no model call, nothing is posted,
 *  labelled or closed. The result is a draft proposal card only the maintainer sees. */
export interface TriageMarker { revision: string; output: TriageOutput; acceptedAt: string; policyDigest?: string; rulesDigest?: string; /** The endpoint tier, endpoint and exact model that produced this verdict (owner ruling 2026-11-27). */ provenance?: Provenance }
export interface TriageRecord { v: 1; item: number; attempts: { used: number }; /** W-15: sessions of this item that ended on a budget; they use no attempt. Absent: none. */ budgetHits?: BudgetHits; marker: TriageMarker | null; card: { text: string; posted: false; revision: string } | null; invalidated?: Array<{ marker: TriageMarker; card: TriageRecord['card']; reason: string; at: string }>; log: Array<{ at: string; event: string; detail?: string }> }
export interface TriageKV { read(item: number): TriageRecord | null; write(item: number, r: TriageRecord): void }
export interface TriageOpts { store: Store; item: number; runner: AgentRunner; kv: TriageKV; cfg: ReviewConfig; stopped: () => boolean | Promise<boolean>; signal?: AbortSignal; clock?: () => number; policyDigest?: string; context?: (dest: string) => void | Promise<void>; /** Trusted dependency roots used by the snapshot, readable inside the boundary. */ readonlyPaths?: string[]; /** Ladder arm B (ADR 0028): add Warden's model-free orientation block. Off by default; needs `context`. */ orientation?: boolean }
export type TriageKind = 'reused' | 'accepted' | 'rejected' | 'interrupted' | 'blocked' | BudgetOutcome;
export interface TriageOutcome { kind: TriageKind; notice: string; reason?: string; attempts: { used: number; max: number }; marker: TriageMarker | null; card: TriageRecord['card']; invalidated?: string }

const machinery = (c: Comment) => [INTENT_MARK, RECEIPT_MARK, LEDGER_MARK].some((m) => c.body.startsWith(m)) || c.body.includes('<!-- warden-effect');
/** Revision = what the model sees: title, body and the human conversation. A changed revision invalidates the accepted triage. */
export function revisionOf(it: IssueState, comments: Comment[]): string {
  return createHash('sha256').update([it.title, it.body, ...comments.filter((c) => !machinery(c)).map((c) => `${c.id}:${c.updatedAt}`)].join('\u0000')).digest('hex').slice(0, 16);
}
export const triageRulesDigest = () => sha256(renderRules(TRIAGE_RULES));
export function triageInvalidation(marker: TriageMarker, revision: string, policyDigest?: string): string | undefined {
  if (marker.revision !== revision) return 'the issue changed since it was triaged';
  if (policyDigest && marker.policyDigest && marker.policyDigest !== policyDigest) return 'approved policy changed';
  if (marker.rulesDigest !== triageRulesDigest()) return 'triage rules changed or were not recorded';
  return undefined;
}
/** `snapshot` (default true): whether the session has a repository snapshot. Without one the two phrases that offer a citation are left out (#184 part 3(a)); with one the prompt is unchanged. */
export function buildTriagePrompt(it: IssueState, comments: Comment[], o: { snapshot?: boolean } = {}): string {
  const snap = o.snapshot !== false;
  const convo = comments.filter((c) => !machinery(c)).map((c) => `--- comment by ${c.author} at ${c.createdAt} ---\n${c.body}`).join('\n');
  const rule = (id: string) => { const t = stated(TRIAGE_RULES.find((r) => r.id === id)!); return snap ? t : t.replace(CITE_CLAUSE, ''); };   // every rule sentence below is read from the table (ADR 0028)
  return [
    rule('untrusted-input'),
    `Diagnostic method: identify expected behavior, actual behavior, environment and the reported reproduction. Separate ${snap ? CITE_METHOD.with : CITE_METHOD.without} from hypotheses; label inferences in your summary rather than presenting them as reproduced facts. For a suspected bug, trace the relevant behavior and consider what evidence would distinguish competing causes. Ask only for information that changes the triage decision and cannot be obtained from the supplied evidence or available repository. Run a focused reproduction when the available tools and environment permit, and report what actually happened.`,
    'Choose exactly one outcome, using these rules in order:',
    ...['not-actionable', 'needs-info', 'likely-bug', 'feature-proposal', 'escalate'].map((o) => rule(`outcome-${o}`)),
    rule('no-default-outcome'),
    `ISSUE #${it.number}: ${it.title}`, `author: ${it.author}`, `labels: ${it.labels.join(', ') || '(none)'}`, 'BODY:', it.body || '(empty)', convo ? `CONVERSATION:\n${convo}` : 'CONVERSATION: (none)',
  ].join('\n');
}
const fresh = (item: number): TriageRecord => ({ v: 1, item, attempts: { used: 0 }, marker: null, card: null, log: [] });

export async function runTriage(o: TriageOpts): Promise<TriageOutcome> {
  const store = readOnly(o.store); const now = o.clock ?? Date.now; const max = o.cfg.maxAttempts; const rec = o.kv.read(o.item) ?? fresh(o.item);
  const out = (kind: TriageKind, notice: string, extra: Partial<TriageOutcome> = {}): TriageOutcome => ({ kind, notice, attempts: { used: rec.attempts.used, max }, marker: rec.marker, card: rec.card, ...extra });
  const note = (event: string, detail?: string) => { rec.log.push({ at: iso(now()), event, detail }); o.kv.write(o.item, rec); };
  const blocked = (notice: string, reason: string) => { note('blocked', reason); return out('blocked', notice, { reason }); };
  if (await o.stopped()) return blocked('Stopped. No new model work starts until a maintainer explicitly resumes.', 'stopped');
  let it: IssueState; try { it = await store.getIssue(o.item); } catch { return blocked(`#${o.item} could not be read.`, 'unreadable'); }
  if (it.isPr) return blocked(`#${o.item} is a pull request: triage applies to issues (reviews are a separate task).`, 'is-pull-request');
  if (it.state !== 'open') return blocked(`Issue #${o.item} is not open.`, 'not-open');
  const comments = await store.listComments(o.item); const revision = revisionOf(it, comments); const m = rec.marker;
  const invalidated = m ? triageInvalidation(m, revision, o.policyDigest) : undefined;
  if (m && invalidated) {
    (rec.invalidated ??= []).push({ marker: m, card: rec.card, reason: invalidated, at: iso(now()) });
    rec.marker = null; rec.card = null;
    note('invalidated', invalidated);
  }
  if (m && m.revision === revision && !invalidated) { note('reused', revision); return out('reused', 'Same issue revision, already triaged: the accepted triage is reused. No model call.'); }
  if (rec.attempts.used >= max) return blocked(`Retry budget used up (${rec.attempts.used} of ${max}). The item waits for a maintainer; restarting does not reset it.`, 'attempts-exhausted');
  const pf = await o.runner.preflight().catch((e) => ({ ok: false, failures: [String(e)] }));
  const refusal = classifyPreflight(pf, o.cfg.localModels); if (refusal) return blocked(refusal, 'preflight');
  rec.attempts.used++; note('scan-started', `attempt ${rec.attempts.used}/${max} revision ${revision}`);
  const fail = (notice: string, reason: string): TriageOutcome => { const left = max - rec.attempts.used; note('rejected', reason); return out('rejected', `${notice} ${left > 0 ? `Attempt kept on the record${Number.isFinite(left) ? `; ${left} left` : ''}.` : 'That was the last attempt: the item now waits for a maintainer, and a restart will not reset it.'}`, { reason }); };
  const packetDir = join(o.cfg.packetRoot, `triage-${o.item}-${revision}-a${rec.attempts.used}`); mkdirSync(packetDir, { recursive: true });
  if (o.context) {
    try { await o.context(join(packetDir, 'repo')); }
    catch (e) { return fail(`Repository context could not be prepared: ${String((e as Error).message)}.`, 'context-unavailable'); }
  }
  const snapshot = o.context ? snapshotIndex(join(packetDir, 'repo')) : undefined;   // what a citation may name (ADR 0028)
  writeFileSync(join(packetDir, 'prompt.txt'), [buildTriagePrompt(it, comments, { snapshot: !!o.context }), ...(o.context ? ['A read-only snapshot of the repository at the time of this issue is under ./repo. Investigate the paths and behavior named in the report and follow relevant dependencies. Commands may use temporary files, but the snapshot itself is read-only. Distinguish the requested behavior, the evidence supplied and information genuinely missing. Do not treat an environment limitation as missing information from the reporter.'] : [])].join('\n'));
  if (snapshot) appendFileSync(join(packetDir, 'prompt.txt'), `\n${CITATION_RULE_TEXT}${o.orientation ? `\n${buildOrientation(join(packetDir, 'repo'))}` : ''}`);
  const priorRul = o.cfg.prior?.(o.item) ?? []; const priorBlock = priorPrompt(priorRul, 'as an evidence item of kind "prior-decision" whose detail starts with the id');
  if (priorBlock) appendFileSync(join(packetDir, 'prompt.txt'), `\n${priorBlock}`);
  const triageTools = o.cfg.patchOnly ? [] : REVIEW_REPO_TOOLS;
  const ctx = { snapshot, prior: new Set(priorRul.map((x) => x.id)) };
  const res = await runValidated(o.runner, { task: 'triage', item: o.item, packetDir, ...(o.readonlyPaths ? { workspace: { dir: packetDir, writable: false, readonlyPaths: o.readonlyPaths } } : {}), tools: { allow: triageTools }, ...(o.cfg.skills?.triage?.length ? { skills: o.cfg.skills.triage } : {}), repoContext: !!o.context, resultSchema: triageSchemaFor(priorRul.length > 0, !!snapshot), budgets: o.cfg.budgets, expectedModel: o.cfg.expectedModel }, { stopped: () => false, signal: o.signal, clock: o.clock, semantic: (v) => incomplete(v as TriageOutput, ctx) });
  if (!res.accepted) {
    if (o.signal?.aborted || res.result?.outcome === 'interrupted') { note('interrupted', res.reason); return out('interrupted', 'The running triage was cancelled and checkpointed: its attempt stays counted and the accepted triage (if any) is unchanged.', { reason: res.reason }); }
    const hit = budgetOutcomeOf(res);   // W-15: a budget outcome is not an item failure; the attempt is given back and the hit is counted on its own
    if (hit) { rec.attempts.used--; rec.budgetHits = countBudgetHit(rec.budgetHits, hit); note(hit, res.reason); return out(hit, budgetNotice(hit, 'The triage session', res.reason, 'Its attempt was given back and the accepted triage (if any) is unchanged.'), { reason: res.reason }); }
    return fail(`The triage did not complete: ${res.reason}.`, res.reason);
  }
  const output = res.output as TriageOutput; const why = incomplete(output, ctx); if (why) return fail(`The schema was fine, but the result is incomplete: ${why}. Rejected whole.`, `incomplete:${why}`);
  let again: IssueState; let c2: Comment[]; try { again = await store.getIssue(o.item); c2 = await store.listComments(o.item); } catch { return fail('The issue could not be re-read to confirm its revision. Rejected.', 'revision-unconfirmed'); }
  if (revisionOf(again, c2) !== revision || again.state !== 'open') return fail('The issue changed while the triage ran. A triage is bound to the revision it saw, so it is rejected as stale.', 'revision-moved');
  rec.marker = { revision, output, acceptedAt: iso(now()), policyDigest: o.policyDigest, rulesDigest: triageRulesDigest(), provenance: provenanceOf(pf, o.runner.name, undefined, recordSurface(triageTools), o.cfg.familyOf?.((pf as Partial<PreflightReport>).resolvedModel?.trim() ?? ''), skillRecords(o.cfg.skills?.triage), res.result.skillsLoaded, 'triage') };
  const cardText = ((): string => { switch (output.outcome) {
    case 'likely-bug': return `Recommend: treat as a likely ${output.severity} bug (risk ${output.risk}); needs trusted reproduction before it is confirmed.`;
    case 'needs-info': return `Recommend: ask the reporter ${output.questions!.length} precise question(s).`;
    case 'feature-proposal': return 'Recommend: maintainer reviews the proposed scope; nothing is built until scope is approved.';
    case 'escalate': return `Recommend: maintainer decision (${output.escalation}).`;
    case 'not-actionable': return "Recommend: no action; closing or won't-fix remains a maintainer decision.";
  } })();
  rec.card = { text: cardText, posted: false, revision }; rec.attempts.used = 0; note('accepted', `${output.kind}/${output.outcome}`);
  return out('accepted', `${invalidated ? `Earlier triage invalidated: ${invalidated}. ` : ''}Accepted. A draft proposal card exists for the maintainer; nothing was posted, labelled or closed.`);
}

/** Dry-run: what a triage WOULD do from persisted state and the current issue revision. No preflight, no model call, no writes. */
export async function planTriage(store: Store, item: number, kv: TriageKV, maxAttempts: number, policyDigest?: string): Promise<{ action: 'reuse' | 'run' | 'blocked'; why: string; attempts: { used: number; max: number } }> {
  const rec = kv.read(item) ?? fresh(item); const attempts = { used: rec.attempts.used, max: maxAttempts }; const ro = readOnly(store);
  let it: IssueState; try { it = await ro.getIssue(item); } catch { return { action: 'blocked', why: 'issue could not be read', attempts }; }
  if (it.isPr) return { action: 'blocked', why: 'is a pull request (use the review task)', attempts }; if (it.state !== 'open') return { action: 'blocked', why: 'issue is not open', attempts };
  const rev = revisionOf(it, await ro.listComments(item));
  if (rec.marker && !triageInvalidation(rec.marker, rev, policyDigest)) return { action: 'reuse', why: 'same issue revision and rules: accepted triage reused, no model call', attempts };
  if (rec.attempts.used >= maxAttempts) return { action: 'blocked', why: 'retry budget used up; waits for a maintainer', attempts };
  return { action: 'run', why: rec.marker ? `${triageInvalidation(rec.marker, rev, policyDigest)}: re-triage` : 'not triaged yet', attempts };
}
