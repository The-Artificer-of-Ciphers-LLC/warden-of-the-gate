import { existsSync, readFileSync } from 'node:fs';
import { redact } from '../util.ts';
import type { InstanceStorage } from '../storage/instance.ts';
import type { SessionOutcome, SessionUsage } from './agent-runner.ts';

/** W-68 (issue 313) item 1, restart plan exit criterion 1: every model session a live run starts leaves a recorded diagnostic with its finish reason and token counts, whether its result was accepted or not.
 *  `runValidated` reports each session it ran to the runner's sink; `warden run` stores the record in the instance and names it in the run's result. A record holds numbers, the outcome and the finish reason the
 *  harness reported: never a prompt or reply. What the harness did not report is absent, never zero. */
export interface SessionReport { task: string; item: number; outcome: SessionOutcome; /** Whether `runValidated` accepted the session's result. */ accepted: boolean; /** Why it was not accepted, as `runValidated` says it. */ reason?: string; usage: SessionUsage }
export interface StoredSession { at: string; task: string; item: number; outcome: SessionOutcome; accepted: boolean; reason?: string; /** Set in place of a reason that held a secret or credential-like string (the writer's own test, as for an environmentProblem detail). */ reasonWithheld?: string;
  modelTurns: number; toolCalls: number; wallMs: number; promptChars?: number; maxInputTokens?: number; maxOutputTokens?: number; finishReason?: string; tokens?: { input: number; output: number; reasoning: number } }
export const SESSIONS_FILE = 'sessions.jsonl';
export function storedSession(s: SessionReport, at: string): StoredSession {
  const u = s.usage; const secret = s.reason !== undefined && redact(s.reason) !== s.reason;
  return { at, task: s.task, item: s.item, outcome: s.outcome, accepted: s.accepted, ...(s.reason !== undefined && !secret ? { reason: s.reason } : {}), ...(secret ? { reasonWithheld: 'contains a secret or credential-like string' } : {}),
    modelTurns: u.modelTurns, toolCalls: u.toolCalls, wallMs: u.wallMs, ...(u.promptChars !== undefined ? { promptChars: u.promptChars } : {}), ...(u.maxInputTokens !== undefined ? { maxInputTokens: u.maxInputTokens } : {}), ...(u.maxOutputTokens !== undefined ? { maxOutputTokens: u.maxOutputTokens } : {}),
    ...(u.finishReason !== undefined ? { finishReason: u.finishReason } : {}), ...(u.tokens ? { tokens: { input: u.tokens.input, output: u.tokens.output, reasoning: u.tokens.reasoning } } : {}) };
}
export function recordSession(st: Pick<InstanceStorage, 'path' | 'appendLine'>, s: SessionReport, at: string): StoredSession { const stored = storedSession(s, at); st.appendLine(st.path(SESSIONS_FILE), stored); return stored; }
export function readSessions(st: Pick<InstanceStorage, 'path'>): StoredSession[] {
  const f = st.path(SESSIONS_FILE); return existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as StoredSession) : [];
}
const n = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;
/** One line per session for a run's text. A count the harness did not report is said to be not reported. */
export function sessionLines(list: readonly StoredSession[]): string[] {
  return list.map((s) => { const why = s.reason ?? (s.reasonWithheld ? 'reason withheld: it held a secret or credential-like string' : undefined);
    const largest = s.maxInputTokens !== undefined || s.maxOutputTokens !== undefined ? `largest request ${s.maxInputTokens ?? 'unreported'} input and ${s.maxOutputTokens ?? 'unreported'} output tokens` : undefined;
    const last = s.tokens ? `last turn ${s.tokens.input} input, ${s.tokens.output} output, ${s.tokens.reasoning} reasoning tokens` : undefined;
    return [`session ${s.task} #${s.item}: ${s.outcome}, ${s.accepted ? 'accepted' : 'not accepted'}${!s.accepted && why ? ` (${why})` : ''}`, `finish reason ${s.finishReason ?? 'not reported'}`, `${n(s.modelTurns, 'model turn')}, ${n(s.toolCalls, 'tool call')}, ${(s.wallMs / 1000).toFixed(1)} s`,
      ...(largest || last ? [largest, last].filter(Boolean) as string[] : ['token counts not reported'])].join('; '); });
}
/** A run's result with this run's sessions added to its data and text. Untouched when no session ran; the exit code is never changed. */
export function withSessionReport<R extends { code: number; data: Record<string, unknown>; text: string }>(r: R, seen: readonly StoredSession[]): R {
  if (!seen.length) return r; return { ...r, data: { ...r.data, sessions: [...seen] }, text: [r.text, ...sessionLines(seen)].join('\n') };
}
