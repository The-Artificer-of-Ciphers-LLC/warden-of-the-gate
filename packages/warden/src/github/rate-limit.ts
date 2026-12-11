import { iso, sleep } from '../util.ts';

/** W-14 (issue 75; PRD section 4 [R]: "Pace mutations to respect GitHub's secondary rate limits; honor `retry-after` and back off, leaving the remaining operations visibly pending rather than dropping them").
 *  The two numbers here are GitHub's own, from its REST documentation ("Best practices for using the REST API" and "Rate limits for the REST API", read 2026-12-11), and the owner ruled on 2026-12-11 that they ship as defaults:
 *  - "If you are making a large number of POST, PATCH, PUT, or DELETE requests, wait at least one second between each request."
 *  - On a rate limit response: wait `retry-after` seconds when the header is present; when `x-ratelimit-remaining` is 0, wait until `x-ratelimit-reset` (UTC epoch seconds); "Otherwise, wait for at least one minute before retrying."
 *  Both are `warden.yml` keys (`github.mutationPauseMs`, `github.rateLimitWaitMs`). */
export const GITHUB_MUTATION_PAUSE_MS = 1000;
export const GITHUB_NO_HEADER_WAIT_MS = 60_000;

export interface Pace { /** Wait between two mutating requests. */ mutationPauseMs?: number; /** Wait assumed when a rate limit response carries no wait header. */ noHeaderWaitMs?: number; /** Test seam: how a wait is spent. */ sleep?: (ms: number) => Promise<void> }

export interface LimitInfo {
  /** `primary`: the request allowance is used up (`x-ratelimit-remaining: 0`). `secondary`: GitHub's abuse limits (the response says so, or it carries `retry-after`). */
  kind: 'primary' | 'secondary';
  waitMs: number;
  /** Where the wait came from: a header GitHub sent, or the documented minimum when it sent none. */
  from: 'retry-after' | 'x-ratelimit-reset' | 'documented-minimum';
}

/** Reads a response as GitHub documents a rate limit: status 403 or 429 with `retry-after`, with `x-ratelimit-remaining: 0`, or with a body that names a secondary rate limit. Anything else is not a rate limit (null). */
export function rateLimitOf(status: number, header: (name: string) => string | null, body: string, nowMs: number, noHeaderWaitMs = GITHUB_NO_HEADER_WAIT_MS): LimitInfo | null {
  if (status !== 403 && status !== 429) return null;
  const retryAfter = header('retry-after'); const spent = header('x-ratelimit-remaining') === '0'; const secondary = /secondary rate/i.test(body);
  if (!retryAfter && !spent && !secondary) return null;
  const kind: LimitInfo['kind'] = secondary || !spent ? 'secondary' : 'primary';
  const after = retryAfter === null || retryAfter.trim() === '' ? NaN : Number(retryAfter);
  if (Number.isFinite(after) && after >= 0) return { kind, waitMs: after * 1000, from: 'retry-after' };
  const reset = Number(header('x-ratelimit-reset') ?? NaN);
  if (spent && Number.isFinite(reset)) return { kind, waitMs: Math.max(0, reset * 1000 - nowMs), from: 'x-ratelimit-reset' };
  return { kind, waitMs: noHeaderWaitMs, from: 'documented-minimum' };
}

/** GitHub refused a mutating request with a rate limit. The request was not retried: the caller stops, and what it had left to do stays pending. */
export class RateLimited extends Error {
  readonly info: LimitInfo; /** Epoch ms before which GitHub asks for no retry. */ readonly notBefore: number; readonly request: string;
  constructor(info: LimitInfo, nowMs: number, request: string) {
    super(`GitHub ${info.kind} rate limit on ${request}: no retry before ${iso(nowMs + info.waitMs)} (${Math.ceil(info.waitMs / 1000)} s, from ${info.from === 'documented-minimum' ? 'the documented minimum, GitHub sent no wait header' : info.from})`);
    this.name = 'RateLimited'; this.info = info; this.notBefore = nowMs + info.waitMs; this.request = request;
  }
}

/** One pacer per process: every mutating request of every store waits until `mutationPauseMs` has passed since the one before it. */
let lastMutationAt = 0;
export async function pauseBeforeMutation(pace: Pace = {}): Promise<void> {
  const pause = pace.mutationPauseMs ?? GITHUB_MUTATION_PAUSE_MS;
  const wait = lastMutationAt + pause - Date.now();
  if (wait > 0) await (pace.sleep ?? sleep)(wait);
  lastMutationAt = Date.now();
}
/** Test seam: forget the last mutation, so a test starts unpaced. */
export const resetPacer = () => { lastMutationAt = 0; };
