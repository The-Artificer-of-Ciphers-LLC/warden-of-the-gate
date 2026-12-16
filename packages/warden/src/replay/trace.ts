import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { OpenCodeTrace } from '../runner/opencode.ts';

/** Replay instrumentation (#112): what each case was asked and what came back, kept so Warden's prompting and harness can be reviewed from evidence.
 *  One JSON file per case holds every attempt's prompts (the first prompt and each repair prompt), the session's whole message list, every final reply
 *  and, for a rejected attempt, the raw reply, finish reason and reason. The files hold prompts built from the replay set (third-party text) and raw model
 *  replies, so they live in the instance's replay directory (outside the repository), never in tracked docs. The report links each file and carries only
 *  the per-attempt outcome and reason. Recording adds no limit: it never changes what is sent, retried or accepted. */
export type RejectionReason = 'unparseable' | 'schema' | 'empty' | 'other';
export interface ReplyTrace { round: number; chars: number; text: string; finishReason?: string; tokens?: { input: number; output: number; reasoning: number }; rejected?: { reason: Exclude<RejectionReason, 'other'>; error: string } }
export interface RejectedReply { round: number; reason: Exclude<RejectionReason, 'other'>; error: string; chars: number; text: string; finishReason?: string; tokens?: { input: number; output: number; reasoning: number } }
/** `reason` and `error` are set for a rejected attempt: `schema` carries the validator's error, `unparseable` the parser's, `other` the pipeline's own reason (session failure, budget, context, a check after the schema). */
export interface AttemptTrace { attempt: number; outcome: string; task?: string; reason?: RejectionReason; error?: string; prompts: string[]; messages?: unknown[]; replies: ReplyTrace[]; rejectedReplies: RejectedReply[]; pipelineReason?: string }
export interface CaseTraceFile { v: 1; caseId: string; kind: string; attempts: AttemptTrace[]; finalReply?: string }
/** What the report keeps per case: where the file is (relative to the trace directory) and a small per-attempt summary. No reply text. */
export interface AttemptSummary { attempt: number; outcome: string; reason?: RejectionReason; error?: string; finishReasons: string[]; rejectedReplies: number }
export interface TraceLink { file: string; attempts: AttemptSummary[]; fileError?: string }
/** What `runReplay` needs from a recorder. */
export interface ReplayRecorder {
  beginCase(id: string, kind: string): void;
  /** Called after each attempt (one pass of the case's review or triage run) with its outcome and the pipeline's reason. */
  attemptEnd(r: { kind: string; reason?: string; task?: string }): void;
  endCase(): TraceLink | undefined;
}

const ERROR_PREFIX = 'structured output rejected: ';
/** Why an attempt was rejected, from the replies it produced and the pipeline's reason. The validator's message is kept whole. */
export function classifyAttempt(replies: ReplyTrace[], pipelineReason?: string): { reason: RejectionReason; error: string } {
  if (pipelineReason?.startsWith(ERROR_PREFIX)) return { reason: 'schema', error: pipelineReason.slice(ERROR_PREFIX.length) };
  const last = replies.at(-1);
  if (last?.rejected) return { reason: last.rejected.reason, error: last.rejected.error };
  if (pipelineReason?.includes('reply was not JSON')) return { reason: 'unparseable', error: pipelineReason };
  return { reason: 'other', error: pipelineReason ?? 'unknown (the pipeline gave no reason)' };
}

const fileName = (id: string) => `${id.replace(/[^A-Za-z0-9._-]/g, '_')}.json`;

export class ReplayTraceRecorder implements ReplayRecorder {
  private caseId: string | null = null; private kind = ''; private attempts: AttemptTrace[] = []; private buf = ReplayTraceRecorder.fresh();
  readonly dir: string;
  constructor(dir: string) { this.dir = dir; }
  private static fresh() { return { prompts: [] as string[], messages: undefined as unknown[] | undefined, replies: [] as ReplyTrace[], rejected: [] as RejectedReply[] }; }
  /** The runner's trace sink. It only keeps events in memory (never throws), so recording cannot fail a session. */
  readonly sink = (e: OpenCodeTrace): void => {
    if (this.caseId === null) return;
    if (e.kind === 'prompt') this.buf.prompts.push(e.text);
    else if (e.kind === 'messages') this.buf.messages = structuredClone(e.messages);
    else if (e.kind === 'reply') this.buf.replies.push({ round: e.round, chars: e.chars, text: e.text, ...(e.finishReason ? { finishReason: e.finishReason } : {}), ...(e.tokens ? { tokens: e.tokens } : {}) });
    else if (e.kind === 'reply-rejected') {
      const { kind: _k, ...rest } = e; this.buf.rejected.push(rest);
      const last = this.buf.replies.at(-1); if (last && last.round === e.round) last.rejected = { reason: e.reason, error: e.error };
    }
  };
  beginCase(id: string, kind: string): void { this.caseId = id; this.kind = kind; this.attempts = []; this.buf = ReplayTraceRecorder.fresh(); }
  attemptEnd(r: { kind: string; reason?: string; task?: string }): void {
    if (this.caseId === null) return;
    const b = this.buf; this.buf = ReplayTraceRecorder.fresh();
    const a: AttemptTrace = { attempt: this.attempts.length + 1, outcome: r.kind, ...(r.task ? { task: r.task } : {}), prompts: b.prompts, ...(b.messages ? { messages: b.messages } : {}), replies: b.replies, rejectedReplies: b.rejected, ...(r.reason ? { pipelineReason: r.reason } : {}) };
    if (r.kind === 'rejected') Object.assign(a, classifyAttempt(b.replies, r.reason));
    this.attempts.push(a);
  }
  endCase(): TraceLink | undefined {
    if (this.caseId === null) return undefined;
    const id = this.caseId; this.caseId = null;
    const finalReply = [...this.attempts].reverse().find((a) => a.replies.length)?.replies.at(-1)?.text;
    const file: CaseTraceFile = { v: 1, caseId: id, kind: this.kind, attempts: this.attempts, ...(finalReply !== undefined ? { finalReply } : {}) };
    const link: TraceLink = { file: fileName(id), attempts: this.attempts.map(summarise) };
    try { mkdirSync(this.dir, { recursive: true, mode: 0o700 }); writeFileSync(join(this.dir, link.file), JSON.stringify(file, null, 2), { mode: 0o600 }); }
    catch (e) { link.fileError = String((e as Error).message); console.error(`replay trace for ${id} could not be written: ${link.fileError}`); }
    return link;
  }
}

function summarise(a: AttemptTrace): AttemptSummary {
  return { attempt: a.attempt, outcome: a.outcome, ...(a.reason ? { reason: a.reason } : {}), ...(a.error !== undefined ? { error: a.error } : {}), finishReasons: a.replies.map((r) => r.finishReason).filter((x): x is string => !!x), rejectedReplies: a.rejectedReplies.length };
}

/** The summary of a report's cases, one line per case that has a trace: attempts and the reason of each (rejected attempts show their last finish reason). Numbers and labels only: no reply or prompt text. A report from before this recording has no traces and gives no lines. */
export function traceSummaryLines(results: Array<{ id: string; trace?: TraceLink }>): string[] {
  return results.filter((r) => r.trace).map((r) => {
    const per = r.trace!.attempts.map((a) => a.outcome === 'rejected' ? `${a.reason ?? 'other'}${a.finishReasons.length ? ` (finish ${a.finishReasons.at(-1)})` : ''}` : a.outcome);
    return `${r.id}: ${per.length} attempt(s): ${per.join(', ')}`;
  });
}
