import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { InstanceStorage } from '../storage/instance.ts';
import type { Ledger, ModelPause } from '../state/model.ts';
import type { IntentCore } from '../writer/protocol.ts';
import { iso } from '../util.ts';
import { pilotGateOf } from '../metrics/pilot.ts';
import type { StoredReport } from '../metrics/pilot.ts';
import type { CitationCheck } from '../implement/citations.ts';
import { citationFindings } from '../implement/citations.ts';

/** ADR 0018 (decided 2026-11-26, W-40): a breach pauses auto-merge for THAT model. Its other work continues, but its verdicts cannot make a pull request eligible for auto-merge until the pause is lifted. Only a maintainer lifts it,
 *  and only after the model passes its replay tests again; the live rate drifting back never lifts it. A model is identified by the exact model id that verdict provenance (`Provenance.model`) and the replay report (`model`) record.
 *  Wired (W-40, #100): the citation trigger in `implement/slice.ts` (a `model-pause` intent), the pauses on the control issue's ledger read by every writer, the writer's model on the pull request ledger (`writerModel`, recorded at `link-pr`), `pauseBlocks` in `evaluateMerge`, and `warden model-pause list|lift|migrate` (`commands/model-pause.ts`). The Retro flag reads the pauses from the control ledger (`retro/gather.ts`). A pause is keyed by the exact model id, as ADR 0018 words it ("for that model"); the scorecard triggers (W-41, W-42) submit a `model-pause` intent with their own `trigger` through `PauseRequest`. */
export type { ModelPause };
export interface PauseFile { v: 1; paused: Record<string, ModelPause> }
export interface PauseKV { read(): PauseFile | null; write(f: PauseFile): void }
/** #100: the ONE source of truth is the ledger of the instance control issue (`Ledger.modelPauses`), read by every writer. `pauseModel` and `liftPause` work on any `PauseKV`; inside the reducer the KV is this view of the ledger. */
export const ledgerPauseKV = (l: Ledger): PauseKV => ({
  read: () => ({ v: 1, paused: l.modelPauses ?? {} }),
  write: (f) => { if (Object.keys(f.paused).length) l.modelPauses = f.paused; else delete l.modelPauses; },
});
/** The pauses a ledger carries (none when the ledger is absent), as a detached copy: a command can run `liftPause` against it to check a lift without changing anything. Real changes go through writer intents. */
export const pausesOf = (l: Ledger | null | undefined): PauseKV => { let f: PauseFile = { v: 1, paused: structuredClone(l?.modelPauses ?? {}) }; return { read: () => f, write: (x) => { f = x; } }; };
/** RETIRED as a source of truth (#100): the per-instance `model-pauses.json` only exists on a machine with instance storage, so a writer on an Actions runner never saw it. It is read now only to migrate its entries into the ledger (`warden model-pause migrate`) and to refuse merges while it still holds unmigrated pauses. */
export const fileModelPauseKV = (st: InstanceStorage): PauseKV => ({ read: () => st.readJson<PauseFile>(st.path('model-pauses.json')), write: (f) => st.writeJson(st.path('model-pauses.json'), f) });

export const named = (m: string): boolean => !!m.trim() && m.trim().toLowerCase() !== 'unknown';
const load = (kv: PauseKV): PauseFile => { const f = kv.read(); return f && f.v === 1 && f.paused && typeof f.paused === 'object' ? f : { v: 1, paused: {} }; };

/** Pause a model. Idempotent: a model already paused keeps its first record. A breach by a model that cannot be named pauses nothing (`unattributed`): the caller reports it. */
export function pauseModel(kv: PauseKV, o: { model: string; trigger: string; reason: string; evidence?: string[]; now: number }): { kind: 'paused' | 'already-paused' | 'unattributed' } {
  if (!named(o.model)) return { kind: 'unattributed' };
  const f = load(kv); if (f.paused[o.model]) return { kind: 'already-paused' };
  f.paused[o.model] = { model: o.model, trigger: o.trigger, reason: o.reason, at: iso(o.now), evidence: [...(o.evidence ?? [])] };
  kv.write(f); return { kind: 'paused' };
}
export const pausedModels = (kv: PauseKV): ModelPause[] => Object.values(load(kv).paused);

/** The merge-gate reasons, or []: a paused model wrote or reviewed this pull request, or a verdict's model is unknown while any pause is in force (it cannot be shown not to be the paused one). `writer` null or absent means no Warden session wrote the pull request (a contributor's), which is not checked; a Warden-written pull request whose model was not named is `unknown`, which blocks like an unnamed verdict. */
export function pauseBlocks(kv: PauseKV, involved: { writer?: string | null; reviewers: readonly string[] }): string[] {
  const paused = load(kv).paused; if (!Object.keys(paused).length) return [];
  const out: string[] = [];
  if (involved.writer && !named(involved.writer)) out.push('the model that wrote this pull request cannot be named (unknown) while a model pause is in force');
  else if (involved.writer && paused[involved.writer]) out.push(`auto-merge is paused for ${involved.writer}, which wrote this pull request (${paused[involved.writer].reason})`);
  for (const m of new Set(involved.reviewers)) {
    if (!named(m)) out.push('a verdict on this pull request cannot be attributed to a model (unknown) while a model pause is in force');
    else if (paused[m]) out.push(`auto-merge is paused for ${m}, which reviewed this pull request (${paused[m].reason})`);
  }
  return out;
}

/** One replay report on record: its file, the time in its name (the time it was written), and its contents. */
export interface ReplayRecord { file: string; at: number; report: StoredReport }
/** The replay reports of an instance's replay directory, oldest first. A file that is not `report-<timestamp>.json` or does not parse is skipped, never trusted. */
export function readReplayReports(dir: string): ReplayRecord[] {
  if (!existsSync(dir)) return [];
  const out: ReplayRecord[] = [];
  for (const file of readdirSync(dir).sort()) {
    const m = /^report-(\d{4}-\d\d-\d\dT\d\d)-(\d\d)-(\d\d)-(\d{3}Z)\.json$/.exec(file); if (!m) continue;
    const at = Date.parse(`${m[1]}:${m[2]}:${m[3]}.${m[4]}`); if (!Number.isFinite(at)) continue;
    try { const report = JSON.parse(readFileSync(join(dir, file), 'utf8')) as StoredReport; if (report && typeof report === 'object') out.push({ file, at, report }); } catch { /* unreadable: not evidence */ }
  }
  return out;
}

export type LiftResult = { ok: true } | { ok: false; reason: 'not-paused' | 'not-maintainer' | 'no-passing-replay'; note: string };
/** Lift one model's pause. `actor` must already be a verified identity: this checks it against the configured maintainers, it does not authenticate it. A qualifying replay is a report for exactly this model, written after the
 *  pause, that the pilot gate calls qualified (never a synthetic set, case-validation present). */
export function liftPause(kv: PauseKV, o: { model: string; actor: string; maintainers: readonly string[]; replays: readonly ReplayRecord[]; now: number; audit?: (event: string, detail: Record<string, unknown>) => void }): LiftResult {
  if (!o.actor.trim() || !o.maintainers.some((m) => m.toLowerCase() === o.actor.toLowerCase())) return { ok: false, reason: 'not-maintainer', note: 'only a maintainer lifts a model pause' };
  const f = load(kv); const p = f.paused[o.model]; if (!p) return { ok: false, reason: 'not-paused', note: `${o.model} is not paused` };
  const since = Date.parse(p.at); const mine = o.replays.filter((r) => r.report.model === o.model && !r.report.synthetic && r.at > since);
  const pass = mine.find((r) => pilotGateOf(r.report, r.file).qualified);
  if (!pass) {
    const last = mine[mine.length - 1];
    return { ok: false, reason: 'no-passing-replay', note: last ? `the newest replay of ${o.model} since the pause (${last.file}) is not qualified: ${pilotGateOf(last.report, last.file).reasons.join('; ') || 'no reason recorded'}` : `no replay of ${o.model} is on record from after the pause (${p.at}); run \`warden replay\` for it first` };
  }
  delete f.paused[o.model]; kv.write(f); o.audit?.('model-pause-lifted', { model: o.model, actor: o.actor, replay: pass.file });
  return { ok: true };
}

/** The first trigger (W-39, ADR 0018 "a cited rule must be real"): an Implement session that cites a rule that does not resolve is a breach by the model that wrote it. Null when every citation resolved. */
export function citationBreach(check: CitationCheck, ctx: { model: string; item: number }): { model: string; trigger: 'unresolved-citation'; reason: string; evidence: string[] } | null {
  if (check.ok) return null;
  return { model: ctx.model, trigger: 'unresolved-citation', reason: citationFindings(check).join(' '), evidence: [`item ${ctx.item}`] };
}

/** The intent that records a pause on the control issue's ledger (`model-pause`). `at` keeps the original time when a legacy file entry is migrated (a lift needs a replay from after it). */
export function pauseIntent(o: { repo: string; controlIssue: number; model: string; trigger: string; reason: string; evidence?: string[]; now: number; at?: string; actor?: string; source?: string }): IntentCore {
  return { v: 1, kind: 'model-pause', repo: o.repo, item: o.controlIssue, itemKind: 'issue', origin: 'deterministic', actor: o.actor ?? 'warden-implement',
    source: { kind: 'model-pause', id: o.source ?? `${o.model}:${o.trigger}:${o.evidence?.join(',') ?? ''}`, observedAt: iso(o.now) },
    payload: { model: o.model, trigger: o.trigger, reason: o.reason, evidence: [...(o.evidence ?? [])], ...(o.at ? { at: o.at } : {}) } };
}
/** The `/warden lift-pause MODEL REPLAY` comment text that carries a lift. The writer reads the comment itself, so the maintainer is whoever GitHub says wrote it. */
export const liftComment = (model: string, replay: string): string => `/warden lift-pause ${model} ${replay}`;
/** The intent that ends a pause (`model-pause-lift`). Its source is the maintainer's own comment on the control issue (`comment`: id and creation time as GitHub reports them); the writer re-reads it and accepts the actor only when the comment's GitHub author is that actor, unedited, and the actor is a configured maintainer. The replay requirement is checked by `liftPause` in the command, which has the replay reports, before the comment is posted. */
export function liftIntent(o: { repo: string; controlIssue: number; model: string; actor: string; replay: string; comment: { id: number; createdAt: string } }): IntentCore {
  return { v: 1, kind: 'model-pause-lift', repo: o.repo, item: o.controlIssue, itemKind: 'issue', origin: 'maintainer', actor: o.actor,
    source: { kind: 'gh-comment', id: String(o.comment.id), observedAt: o.comment.createdAt }, payload: { model: o.model, replay: o.replay } };
}

/** What the Implement slice calls on a breach: record the pause (through the writer, on the control ledger) and say what happened. `requested`: an intent was submitted; the pause is in force once a writer applies it. */
export type PauseRequest = (b: { model: string; trigger: string; reason: string; evidence: string[]; now: number }) => Promise<{ kind: 'requested' | 'already-paused' | 'unattributed' }>;
