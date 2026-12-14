import { footer, voiced } from './voice.ts';
import { authorActivity, type SweepObs } from '../sweep/derive.ts';
import type { Comment, Store } from '../github/store.ts';
import { Anomaly, Crash, Faults, Fenced, NetworkError, Stopped, canonical, iso, sleep } from '../util.ts';
import { Lease } from './lease.ts';
import { RateLimited } from '../github/rate-limit.ts';
import { readControls } from './control.ts';
import type { GlobalControl } from './control.ts';
import { EFFECT_MARK, INTENT_MARK, LEDGER_MARK, RECEIPT_MARK, encodeLedger, encodeReceipt, macValid, parseIntent, parseLedger, parseReceipt } from './protocol.ts';
import type { Intent, Receipt } from './protocol.ts';
import { newLedger } from '../state/model.ts';
import type { Effect, Ledger, OpRec } from '../state/model.ts';
import { reduce } from './reduce.ts';
import type { PauseFile, PauseKV } from '../merge/model-pause.ts';
import { linkedIssueResolution } from '../merge/gates.ts';
import type { PolicySnapshot } from '../config/snapshot.ts';
import { DEFAULT_MAX_OUTGOING_CHARS, OutgoingBlocked, checkOutgoingLabels, checkOutgoingText } from './outgoing.ts';
import { expireApprovals, parseMaintainerCommand } from '../approvals/approvals.ts';
import type { DecisionRecord } from '../approvals/approvals.ts';

export interface WriterConfig {
  repository: string; inboxIssue: number; controlIssue: number; global: GlobalControl | null;
  /** Identity split (ADR 0011/0012 decision): `submitters` may append intents; ONLY `writerIdentities` may author ledgers and receipts. */
  submitters: string[]; writerIdentities: string[];
  policy: PolicySnapshot; env: string; holder: string;
  leaseTtlMs: number; leaseWaitMs: number; fenceMarginMs: number; fenceCacheMs: number;
  maxIntentsPerRun: number; maxPasses: number; causalTimeoutMs: number; maxCreatesPerRun: number;
  /** #100: a reason to refuse every merge while a retired local pause file still holds pauses that were never migrated into the control ledger; null when there is none. The pauses themselves are read from the control issue's ledger by every writer. */ pauseGuard?: () => string | null;
  ledgerKey?: string; assignable: (login: string) => boolean; holdMs?: number;
  /** Outgoing comments longer than this are blocked (PRD section 3 [R]); default is GitHub's own 65,536-character limit. */ maxOutgoingChars?: number;
}
export interface Processed { commentId: number; opid?: string; result: string; reason?: string }
export interface DrainReport {
  env: string; holder: string; epoch: number; halted?: 'stop' | 'dry-run' | 'busy' | 'fenced' | 'anomaly' | 'budget' | 'rate-limited'; haltReason?: string;
  /** W-14: set with `halted: 'rate-limited'`: what GitHub said, and the time before which it asks for no retry. */ rateLimit?: { kind: 'primary' | 'secondary'; from: string; waitMs: number; notBefore: string; request: string };
  processed: Processed[]; pendingAfter: number[]; decisions: DecisionRecord[]; repairs: number; creates: number;
}

export class Writer {
  store: Store; cfg: WriterConfig; faults: Faults; lease: Lease;
  repairs = 0; creates = 0; decisions: DecisionRecord[] = [];
  private receipted = new Set<number>();
  constructor(store: Store, cfg: WriterConfig, faults?: Faults) {
    faults = faults ?? (store as unknown as { faults?: Faults }).faults ?? new Faults();
    this.store = store; this.cfg = cfg; this.faults = faults;
    this.lease = new Lease(store, cfg.holder, cfg.leaseTtlMs, faults);
  }

  // ---------- control: re-read before every task and every effect; unknown => stopped ----------
  async controls() { return readControls(this.store, this.cfg.controlIssue, this.cfg.global, new Set(this.cfg.policy.operators), this.cfg.policy.stopLabel); }
  private async assertRunning() {
    const s = await this.controls();
    if (s.stopped) throw new Stopped(s.reasons.join('; '));
    if (s.dryRun) throw new Stopped('dry-run: ' + s.reasons.join('; '));
  }
  private async ackStop(marker: string, reasons: string[], kind: 'stop' | 'dry-run') {
    const tag = `<!-- warden-${kind === 'stop' ? 'stop' : 'dryrun'}-ack env=${this.cfg.env} ev=${marker} -->`;
    const cs = await this.store.listComments(this.cfg.controlIssue);
    if (!cs.some((c) => c.body.includes(tag))) { await this.create(this.cfg.controlIssue, `${tag}\nWarden writer (${this.cfg.env}) observed ${kind.toUpperCase()} and halted before any effect. ${reasons.join('; ')}`); }
  }
  private async create(issue: number, body: string): Promise<Comment> {
    if (this.creates >= this.cfg.maxCreatesPerRun) throw new BudgetExhausted();
    this.creates++; return this.store.createComment(issue, body);
  }

  // ---------- fenced ledger commit ----------
  private ledgerCommentId = new Map<number, number>();
  private async loadLedger(item: number): Promise<Ledger | null> {
    const cs = (await this.store.listComments(item)).filter((c) => c.body.startsWith(LEDGER_MARK));
    if (cs.length > 1) throw new Anomaly(`item #${item} has ${cs.length} ledger comments (competing ledger) - failing closed`);
    if (!cs.length) return null;
    if (!this.cfg.writerIdentities.includes(cs[0].author)) throw new Anomaly(`ledger comment authored by non-writer identity ${cs[0].author}`);
    this.ledgerCommentId.set(item, cs[0].id);
    const l = parseLedger(cs[0].body); if (!l) throw new Anomaly('ledger unparseable');
    if (l.repository !== this.cfg.repository) throw new Anomaly(`ledger for ${l.repository} found in instance ${this.cfg.repository}: instances never share mutable state`);
    if (this.cfg.ledgerKey && !macValid(l, this.cfg.ledgerKey)) throw new Anomaly(`ledger #${item} failed integrity check (edited by something other than the writer)`);
    return l;
  }
  /** #100: the per-model pauses as the control issue's ledger records them, read here at decision time so every writer sees the same pauses. Anything that stops them being read (a competing or forged ledger, a failed read, a retired local file with unmigrated pauses) makes the KV throw, which stops the merge: it never reads as "no pause". */
  private async pauseKV(): Promise<PauseKV> {
    let file: PauseFile | null = null; let err: Error | undefined;
    try { const g = this.cfg.pauseGuard?.(); if (g) throw new Error(g); const l = await this.loadLedger(this.cfg.controlIssue); file = l?.modelPauses || l?.familyPauses ? { v: 1, paused: l.modelPauses ?? {}, families: l.familyPauses ?? {} } : null; }
    catch (e) { err = e as Error; }
    return { read: () => { if (err) throw err; return file; }, write: () => { throw new Error('the pause record is changed through writer intents only'); } };
  }
  /** Read another item's ledger WITHOUT touching the per-item comment-id cache (used to carry accounting across replacement PRs). */
  private async loadLedgerReadOnly(item: number): Promise<Ledger | undefined> {
    const c = (await this.store.listComments(item)).find((x) => x.body.startsWith(LEDGER_MARK) && this.cfg.writerIdentities.includes(x.author));
    const l = c ? parseLedger(c.body) : null; return l && l.repository === this.cfg.repository ? l : undefined;
  }
  private async commit(l: Ledger, why: string): Promise<void> {
    await this.lease.assertHeld(this.cfg.fenceMarginMs, this.cfg.fenceCacheMs);
    await this.faults.stall('between-fence-and-write');
    const id = this.ledgerCommentId.get(l.item);
    if (id) {
      const cur = parseLedger((await this.store.getComment(id)).body);
      if (!cur || cur.seq !== l.seq) throw new Fenced(`stale base on #${l.item}: expected seq ${l.seq}, found ${cur?.seq}`);
    }
    await this.faults.stall('between-basecheck-and-write');
    this.faults.hit('before-ledger-write:' + why);
    l.epoch = this.lease.epoch; l.seq += 1;
    const body = encodeLedger(l, this.cfg.ledgerKey);
    let wrote: Comment;
    if (id) wrote = await this.store.updateComment(id, body);
    else { if (this.creates >= this.cfg.maxCreatesPerRun) throw new BudgetExhausted(); this.creates++; wrote = await this.store.createComment(l.item, body); this.ledgerCommentId.set(l.item, wrote.id); }
    try {
      const back = parseLedger((await this.store.getComment(wrote.id)).body);
      if (!back || back.seq !== l.seq || back.epoch !== l.epoch) throw new Fenced(`lost update on #${l.item}: wrote seq ${l.seq}/e${l.epoch}, read back ${back?.seq}/e${back?.epoch}`);
      await this.lease.assertHeld(0, 0);
    } catch (e) {
      if (e instanceof Fenced && !id) await this.store.deleteComment(wrote.id).catch(() => {});
      throw e;
    }
    this.faults.hit('after-ledger-write:' + why);
  }

  // ---------- drain ----------
  async drain(): Promise<DrainReport> {
    this.repairs = 0; this.creates = 0; this.decisions = [];
    const rep: DrainReport = { env: this.cfg.env, holder: this.cfg.holder, epoch: 0, processed: [], pendingAfter: [], decisions: [], repairs: 0, creates: 0 };
    const finish = async () => { try { rep.pendingAfter = (await this.scan()).pending.map((c) => c.id); } catch { rep.haltReason = (rep.haltReason ?? '') + ' (inbox unreadable: pending state unknown, nothing was written)'; } rep.decisions = this.decisions; rep.repairs = this.repairs; rep.creates = this.creates; return rep; };
    const st = await this.controls();
    if (st.stopped || st.dryRun) {
      const kind = st.stopped ? 'stop' : 'dry-run';
      await this.ackStop(st.marker, st.reasons, kind).catch(() => {});
      rep.halted = kind; rep.haltReason = st.reasons.join('; '); return finish();
    }
    // W-14 (PRD section 4 [R]; owner decision 2026-12-11): a mutation GitHub refuses with a rate limit halts the drain at once. Nothing is retried in this run and no attempt is counted, so every intent without a receipt stays pending for the next run.
    // The lease is not released (that is one more mutation while limited); it lapses by its expiry.
    const limited = (e: RateLimited) => { rep.halted = 'rate-limited'; rep.rateLimit = { kind: e.info.kind, from: e.info.from, waitMs: e.info.waitMs, notBefore: iso(e.notBefore), request: e.request }; rep.haltReason = `${e.message}; remaining intents stay pending for the next run`; this.lease.epoch = 0; };
    let held: boolean; try { held = await this.lease.acquire(this.cfg.leaseWaitMs); } catch (e) { if (!(e instanceof RateLimited)) throw e; limited(e); return finish(); }
    if (!held) { rep.halted = 'busy'; return finish(); }
    rep.epoch = this.lease.epoch;
    let crashed = false;
    try {
      for (let pass = 0; pass < this.cfg.maxPasses; pass++) {
        const { pending, receipts, all } = await this.scan();
        await this.repairDivergence(receipts, all);
        if (!pending.length) break;
        if (this.cfg.holdMs) await sleep(this.cfg.holdMs);
        let progressed = false;
        for (const c of pending.slice(0, this.cfg.maxIntentsPerRun)) {
          if (this.receipted.has(c.id)) continue;                      // already decided early (a model pause applied ahead of a merge decision)
          const r = await this.processIntent(c);
          if (r) { rep.processed.push(r); if (r.result !== 'deferred' && r.result !== 'retry') progressed = true; }   // a retry is for the next drain: with no pass cap, counting it as progress would loop forever on an effect that always fails
        }
        for (const r of this.early.splice(0)) { rep.processed.push(r); if (r.result !== 'deferred' && r.result !== 'retry') progressed = true; }
        if (!progressed) break;
      }
    } catch (e) {
      if (e instanceof Crash) { crashed = true; throw e; }
      if (e instanceof Fenced) { rep.halted = 'fenced'; rep.haltReason = e.message; this.lease.epoch = 0; }
      else if (e instanceof Stopped) { rep.halted = e.why.startsWith('dry-run') ? 'dry-run' : 'stop'; rep.haltReason = e.why; const s = await this.controls().catch(() => null); if (s) await this.ackStop(s.marker, s.reasons, rep.halted).catch(() => {}); }
      else if (e instanceof Anomaly) { rep.halted = 'anomaly'; rep.haltReason = e.message; }
      else if (e instanceof RateLimited) limited(e);
      else if (e instanceof BudgetExhausted) { rep.halted = 'budget'; rep.haltReason = `content-creation budget (${this.cfg.maxCreatesPerRun}/run) exhausted; remaining intents stay pending for the next run`; }
      else throw e;
    } finally { if (!crashed && rep.halted !== 'rate-limited') await this.lease.release(); }
    return finish();
  }

  /** Pending = intent comment without a receipt from a writer identity. */
  async scan() {
    const all = await this.store.listComments(this.cfg.inboxIssue);
    const receipts = new Map<number, Receipt>();
    for (const c of all) { const r = parseReceipt(c.body); if (r && this.cfg.writerIdentities.includes(c.author)) receipts.set(r.intentCommentId, r); }
    this.receipted = new Set(receipts.keys());
    const pending = all.filter((c) => c.body.startsWith(INTENT_MARK) && !receipts.has(c.id));
    return { all, receipts, pending };
  }

  private async receipt(c: Comment, intent: Intent | undefined, result: Receipt['result'], reason: string | undefined, l: Ledger | null, post?: Receipt['post']) {
    if (this.receipted.has(c.id)) return;
    this.faults.hit('before-receipt');
    try { await this.create(this.cfg.inboxIssue, encodeReceipt({ intentCommentId: c.id, opid: intent?.opid ?? 'none', item: intent?.item ?? 0, post, result, reason, epoch: this.lease.epoch, seq: l?.seq ?? 0, by: this.cfg.holder })); }
    catch (e) {
      if (!(e instanceof NetworkError)) throw e;
      const fresh = await this.store.listComments(this.cfg.inboxIssue);              // reply lost: did it land?
      if (!fresh.some((x) => parseReceipt(x.body)?.intentCommentId === c.id)) throw e;
    }
    this.receipted.add(c.id);
  }

  /** #100 ordering (W-61: a `model-identity` intent pauses too, so it goes the same way): a model pause already in the inbox when a merge is decided is applied BEFORE that decision, wherever it sits in the inbox, so a pause submitted earlier than a merge decision can never be missed by it. Lifts are not applied early (a lift only loosens, and it waits its turn). */
  private early: Processed[] = [];
  private async applyPendingPauses(self: number): Promise<void> {
    const { pending } = await this.scan();
    for (const pc of pending) {
      if (pc.id === self || this.receipted.has(pc.id)) continue;
      const p = parseIntent(pc, this.cfg.policy.maxIntentBytes);
      if (!p.ok || (p.intent.kind !== 'model-pause' && p.intent.kind !== 'model-identity')) continue;
      const r = await this.processIntent(pc); if (r) this.early.push(r);
    }
  }
  private async processIntent(c: Comment): Promise<Processed | null> {
    const pol = this.cfg.policy;
    const p = parseIntent(c, pol.maxIntentBytes);
    const q = async (reason: string): Promise<Processed> => { await this.receipt(c, undefined, 'quarantined', reason, null); return { commentId: c.id, result: 'quarantined', reason }; };
    if (!this.cfg.submitters.includes(c.author)) return q('unauthorized-author:' + c.author);
    if (c.updatedAt !== c.createdAt) return q('edited-after-admission');
    if (!p.ok) return q(p.reason);
    const intent = p.intent;
    if (intent.repo !== this.cfg.repository) return q(`wrong-instance:${intent.repo}`);
    await this.assertRunning();

    let iss; try { iss = await this.store.getIssue(intent.item); } catch (e) { if ((e as { status?: number }).status === 404) return this.rejectNow(c, intent, 'item-not-found'); throw e; }
    if ((iss.isPr ? 'pr' : 'issue') !== intent.itemKind) return this.rejectNow(c, intent, `item-kind-mismatch:${iss.isPr ? 'pr' : 'issue'}`);

    let l = await this.loadLedger(intent.item);
    if (!l) { l = newLedger(this.cfg.repository, intent.item, intent.itemKind); if (intent.item === this.cfg.controlIssue) l.control = true; await this.commit(l, 'create'); }
    const known = l.ops[intent.opid];

    if (known && (known.status === 'applied' || known.status === 'rejected' || known.status === 'failed')) {
      const res = known.intentCommentId === c.id ? known.status : 'duplicate';
      await this.receipt(c, intent, res as Receipt['result'], res === 'duplicate' ? `already ${known.status} via comment ${known.intentCommentId}` : known.reason, l, { state: l.state, owner: l.owner });
      return { commentId: c.id, opid: intent.opid, result: res, reason: known.reason };
    }
    if (!known) {
      const age = this.store.now() - Date.parse(c.createdAt);
      const observedAge = Number.isFinite(Date.parse(intent.source.observedAt)) ? this.store.now() - Date.parse(intent.source.observedAt) : age;
      if (l.dropped > 0 && Math.max(age, observedAge) > pol.maxIntentAgeMs) {                     // P0 open item: redelivery older than the dedupe horizon cannot be recognized
        return this.finalizeReject(c, intent, l, 'beyond-dedupe-horizon', `Operation rejected: it is older than the replay-protection window (${Math.round(pol.maxIntentAgeMs / 3600_000)}h) and cannot be proven new.`);
      }
      if (intent.causalAfter) {
        const dep = l.ops[intent.causalAfter];
        if (!dep || dep.status === 'applying') {
          if (age > this.cfg.causalTimeoutMs) return this.finalizeReject(c, intent, l, 'causal-timeout', null, 'failed');
          return { commentId: c.id, opid: intent.opid, result: 'deferred', reason: `waiting for ${intent.causalAfter}` };
        }
        if (dep.status !== 'applied') return this.finalizeReject(c, intent, l, 'causal-predecessor-' + dep.status, null);
      }
      if (intent.kind === 'merge-request') await this.applyPendingPauses(c.id);
      expireApprovals(l, this.store.now());
      if (l.paused && !['note', 'resume-scope', 'critical-escape'].includes(intent.kind)) return this.finalizeReject(c, intent, l, 'scope-paused', null);   // a paused scope accepts only notes and an explicit maintainer resume
      if (iss.state === 'closed' && intent.kind !== 'note' && intent.kind !== 'reconcile') return this.finalizeReject(c, intent, l, 'item-closed', null);
      let dec;
      if (intent.origin === 'ai' && pol.mode === 'shadow') dec = { accept: false, reason: 'shadow-mode-ai-effects-disabled', plan: [] as Effect[] };
      else {
        const sourceVerified = await this.verifySource(intent);
        const linkedPr = intent.kind === 'submission' && typeof (intent.payload as { pr?: unknown }).pr === 'number' ? await this.store.getIssue((intent.payload as { pr: number }).pr).catch(() => undefined) : undefined;
        const replaced = intent.kind === 'carry-accounting' && typeof (intent.payload as { replaces?: unknown }).replaces === 'number' ? await this.loadLedgerReadOnly((intent.payload as { replaces: number }).replaces) : undefined;
        const pullObs = intent.kind === 'merge-request' || intent.kind === 'review-post' ? await this.store.getPull(intent.item).catch(() => undefined) : undefined;
        const observed = intent.kind === 'sweep-action' ? await this.observeSweep(intent, iss) : undefined;
        const claimant = intent.kind === 'claim' ? (intent.payload as { claimant?: { kind?: string; id?: string } }).claimant : undefined;
        const claimantOk = claimant?.kind === 'contributor' && claimant.id && this.store.canAssign ? await this.store.canAssign(claimant.id) : undefined;   // GitHub's own answer, read at decision time; a failed lookup retries, it never guesses
        const assignable = (login: string) => (claimantOk !== undefined && login === claimant!.id ? claimantOk : this.cfg.assignable(login));
        dec = reduce(intent, l, { policy: pol, now: this.store.now(), sourceVerified, assignable, observed, item: iss, linkedPr, pull: pullObs, replaced, pause: intent.kind === 'merge-request' ? await this.pauseKV() : undefined, controlIssue: this.cfg.controlIssue });
      }
      const unsafe = this.planProblem(dec.plan);                           // checked BEFORE the plan is recorded: an unsafe text must not be stored in the ledger either
      if (unsafe) dec = { accept: false, reason: 'outgoing-blocked: ' + unsafe, plan: [] as Effect[] };
      const rec: OpRec = { status: 'applying', decision: dec.accept ? 'accept' : 'reject', reason: dec.reason, plan: dec.plan, step: 0, attempts: 0, epoch: this.lease.epoch, intentCommentId: c.id };
      dec.apply?.(l);
      l.ops[intent.opid] = rec; l.order.push(intent.opid);
      while (l.order.length > pol.dedupeHorizon) { const old = l.order.shift()!; delete l.ops[old]; l.dropped++; }
      await this.commit(l, 'decide');                                      // COMMIT POINT: decided by the fenced writer
      if ('corpus' in dec && dec.corpus) this.decisions.push(dec.corpus);
    }
    return this.runPlan(c, intent, l);
  }

  /** Sweep facts are re-read here, at decision time, so a reply or label added after planning defeats a stale closure. */
  private async observeSweep(i: Intent, iss: { labels: string[]; draft?: boolean; author: string }): Promise<SweepObs | undefined> {
    const keep = this.cfg.policy.sweep?.keepOpenLabel; if (!keep) return undefined;
    return { keepOpen: iss.labels.includes(keep), draft: !!iss.draft, authorLastActivityAt: authorActivity(await this.store.listComments(i.item), iss.author) };
  }
  /** Reconstruct maintainer authority from the target item's source comment, not the submitter's interpretation. */
  private async verifySource(i: Intent): Promise<boolean> {
    const claimish = i.kind === 'claim' || i.kind === 'release';
    if (claimish) {
      const claimant = (i.payload as { claimant?: { kind?: string; id?: string } }).claimant;
      if (i.kind === 'claim' && claimant?.kind === 'factory') return true;                    // the factory identity is deterministic infrastructure, not a commenter
      if (i.kind === 'release' && i.source.kind !== 'gh-comment') return true;               // internal releases (implement/sweep) carry their own non-comment source
      if (i.source.kind !== 'gh-comment') return false;                                        // a contributor claim must be a real comment
      const sc0 = (await this.store.listComments(i.item)).find((c) => c.id === Number(i.source.id));
      const cmd = sc0 ? parseMaintainerCommand(sc0.body) : null;
      return !!sc0 && sc0.author === i.actor && sc0.updatedAt === sc0.createdAt && cmd?.kind === i.kind && (i.kind === 'release' || claimant?.id === i.actor);
    }
    if (i.kind !== 'approval-decision' && i.kind !== 'override' && i.kind !== 'hold' && i.kind !== 'hold-release' && i.kind !== 'resume-scope' && i.kind !== 'force-review' && i.kind !== 'dismiss-finding' && i.kind !== 'clear-mutant' && i.kind !== 'holdout-verdict' && i.kind !== 'design-decision' && i.kind !== 'model-pause-lift') return true;
    if (i.source.kind !== 'gh-comment') return false;
    const sc = (await this.store.listComments(i.item)).find((c) => c.id === Number(i.source.id));
    if (!sc || sc.author !== i.actor || sc.updatedAt !== sc.createdAt) return false;
    const command = parseMaintainerCommand(sc.body);
    return command !== null && command.kind === i.kind && canonical(command.payload) === canonical(i.payload);
  }
  private async rejectNow(c: Comment, intent: Intent, reason: string): Promise<Processed> {
    await this.receipt(c, intent, 'rejected', reason, null); return { commentId: c.id, opid: intent.opid, result: 'rejected', reason };
  }
  private async finalizeReject(c: Comment, intent: Intent, l: Ledger, reason: string, text: string | null, as: 'rejected' | 'failed' = 'rejected'): Promise<Processed> {
    l.ops[intent.opid] = { status: as === 'failed' ? 'failed' : 'rejected', decision: 'reject', reason, plan: [], step: 0, attempts: 0, epoch: this.lease.epoch, intentCommentId: c.id };
    l.order.push(intent.opid); await this.commit(l, 'reject');
    void text; await this.receipt(c, intent, as, reason, l, { state: l.state, owner: l.owner });
    return { commentId: c.id, opid: intent.opid, result: as, reason };
  }

  private async runPlan(c: Comment, intent: Intent, l: Ledger): Promise<Processed> {
    const rec = l.ops[intent.opid];
    try {
      for (let i = rec.step; i < rec.plan.length; i++) {
        await this.assertRunning();                                          // control re-read before EVERY effect
        await this.lease.assertHeld(this.cfg.fenceMarginMs, this.cfg.fenceCacheMs);
        const iss = await this.store.getIssue(intent.item);                  // current item re-read before effect
        if (iss.state === 'closed' && rec.plan[i].t !== 'comment' && !rec.plan.some((x) => x.t === 'merge')) { rec.reason = (rec.reason ?? '') + ' item-closed-before-effect'; break; }   // a merge plan is exempt: it expects the PR to be closed by its own merge
        await this.faults.stall(`before-effect:${i}`);
        this.faults.hit(`before-effect:${i}`);
        await this.effect(intent, rec.plan[i], i, iss, l);
        this.faults.hit(`after-effect:${i}`);
        rec.step = i + 1; await this.commit(l, `step${i}`);
      }
      rec.status = rec.decision === 'accept' ? 'applied' : 'rejected';
      await this.commit(l, 'final');
      await this.receipt(c, intent, rec.status, rec.reason, l, { state: l.state, owner: l.owner });
      return { commentId: c.id, opid: intent.opid, result: rec.status, reason: rec.reason };
    } catch (e) {
      if (e instanceof OutgoingBlocked) { rec.status = 'rejected'; rec.reason = 'outgoing-blocked: ' + e.message; await this.commit(l, 'outgoing-blocked'); await this.receipt(c, intent, 'rejected', rec.reason, l, { state: l.state, owner: l.owner }); return { commentId: c.id, opid: intent.opid, result: 'rejected', reason: rec.reason }; }
      if (e instanceof StaleMerge) { rec.status = 'rejected'; rec.reason = 'stale-merge:' + e.message; await this.commit(l, 'stale-merge'); await this.receipt(c, intent, 'rejected', rec.reason, l, { state: l.state, owner: l.owner }); return { commentId: c.id, opid: intent.opid, result: 'rejected', reason: rec.reason }; }
      if (e instanceof Crash || e instanceof Fenced || e instanceof Stopped || e instanceof Anomaly || e instanceof BudgetExhausted || e instanceof RateLimited) throw e;   // W-14: a rate limit is not a failed attempt; the operation stays `applying` at its recorded step
      rec.attempts += 1;                                                     // persisted retry bound: a cold start cannot reset it
      if (rec.attempts >= this.cfg.policy.maxAttempts) { rec.status = 'failed'; rec.reason = 'retries-exhausted:' + String(e); await this.commit(l, 'failed'); await this.receipt(c, intent, 'failed', rec.reason, l); return { commentId: c.id, opid: intent.opid, result: 'failed', reason: rec.reason }; }
      await this.commit(l, 'attempt');
      return { commentId: c.id, opid: intent.opid, result: 'retry', reason: String(e) };
    }
  }

  /** The first outgoing-message problem in a plan (comment text or label change), or null. */
  private planProblem(plan: readonly Effect[]): string | null {
    const r = this.outgoingRules();
    for (const e of plan) {
      const texts = e.t === 'comment' ? [e.text] : e.t === 'review' ? [e.body, ...e.comments.map((x) => x.body)] : e.t === 'check-run' ? [e.title, e.summary] : [];
      const why = texts.map((t) => checkOutgoingText(t, r)).find(Boolean) ?? (e.t === 'label' ? checkOutgoingLabels([...(e.add ?? []), ...(e.remove ?? [])], r) : null);
      if (why) return why;
    }
    return null;
  }
  /** The outgoing-message rules in force: mentions only of configured maintainers, labels only from the projection and control labels. */
  private outgoingRules() {
    const p = this.cfg.policy;
    return { maxChars: this.cfg.maxOutgoingChars ?? DEFAULT_MAX_OUTGOING_CHARS, mentionable: new Set(p.maintainers.map((m) => m.toLowerCase())),
      labels: new Set([...Object.values(p.labelStates), p.stopLabel, ...(p.sweep ? [p.sweep.keepOpenLabel] : [])]) };
  }

  /** Idempotent effects: native idempotence (assign/label) or a marker found before posting (comment). */
  private async effect(i: Intent, e: Effect, idx: number, iss: { assignees: string[]; state: string }, l: Ledger) {
    const assignees = iss.assignees;
    if (this.faults.fails('effect:' + e.t)) throw new Error('injected persistent failure at effect:' + e.t);
    if (e.t === 'assign') {
      if (!assignees.includes(e.login)) await this.store.addAssignee(i.item, e.login);
      const after = await this.store.getIssue(i.item);
      if (!after.assignees.includes(e.login)) throw new Error('assignment not confirmed by GitHub');  // never ack before confirmation
    } else if (e.t === 'unassign') {
      if (assignees.includes(e.login)) await this.store.removeAssignee(i.item, e.login);
      if ((await this.store.getIssue(i.item)).assignees.includes(e.login)) throw new Error('unassignment not confirmed by GitHub');
    } else if (e.t === 'merge') {
      const p0 = await this.store.getPull(i.item);
      if (!p0.merged) {
        if (p0.head !== e.expectedHead) throw new StaleMerge(`head moved ${e.expectedHead.slice(0, 8)} -> ${p0.head.slice(0, 8)}`);
        try { await this.store.mergePull(i.item, e.expectedHead); }
        catch (err) { const st = (err as { status?: number }).status; if (st === 409 || st === 405 || st === 422) { if (!(await this.store.getPull(i.item)).merged) throw new StaleMerge(`GitHub refused the bound merge (${st})`); } else throw err; }
      }
      if (!(await this.store.getPull(i.item)).merged) throw new Error('merge not confirmed by GitHub');   // never record merged before GitHub says so
    } else if (e.t === 'mark-merged') {
      const got = await this.store.getPull(i.item);
      if (!got.merged) throw new Error('cannot record merged: GitHub does not show it merged');
      l.state = 'merged';
      if (e.record) l.merged = { at: iso(this.store.now()), head: got.head, origin: e.record.origin, attention: e.record.attention };   // W-59: what the weekly digest is built from; nothing decides anything from it
      // W-47 (PRD section 5 P4): linked issues are resolved only after GitHub confirms what merged, and only if it is the head the merge was bound to. A linked pull request (a replaced one) is not an issue and is left alone.
      // A change split across pull requests is partly merged until its other pull requests are done: the issue's own ledger lists every pull request linked to it, and one still open keeps the issue open (linkedIssueResolution).
      const siblings = new Map<number, number[]>();
      if (e.expectedHead !== undefined && got.merged) for (const n of l.linked) {
        const led = await this.loadLedgerReadOnly(n); const open: number[] = [];
        for (const pr of led?.linked ?? []) if (pr !== i.item) { const other = await this.store.getIssue(pr); if (other.isPr && other.state === 'open') open.push(pr); }   // a failed read throws and the effect retries: it never reads as "no other part"
        if (open.length) siblings.set(n, open);
      }
      if (e.expectedHead !== undefined) for (const n of linkedIssueResolution(l.linked, got, { expectedHead: e.expectedHead }, siblings).resolve) {
        const it = await this.store.getIssue(n); if (it.isPr || it.state === 'closed') continue;
        await this.store.closeIssue(n); if ((await this.store.getIssue(n)).state !== 'closed') throw new Error(`close of linked issue #${n} not confirmed by GitHub`);
      }
    } else if (e.t === 'close') {
      if (iss.state !== 'closed') await this.store.closeIssue(i.item);
      if ((await this.store.getIssue(i.item)).state !== 'closed') throw new Error('close not confirmed by GitHub');
    } else if (e.t === 'label') {
      const lr = checkOutgoingLabels([...(e.add ?? []), ...(e.remove ?? [])], this.outgoingRules()); if (lr) throw new OutgoingBlocked(lr);
      for (const a of e.add ?? []) await this.store.addLabel(i.item, a);
      for (const r of e.remove ?? []) await this.store.removeLabel(i.item, r);
    } else if (e.t === 'review' || e.t === 'check-run') {
      const r = this.outgoingRules(); const reviewBody = e.t === 'review' ? `${e.body}\n\n${footer(this.cfg.policy)}` : '';   // W-17: the review body carries the contact line and the link; inline comments belong to that review and do not repeat them
      const texts = e.t === 'review' ? [reviewBody, ...e.comments.map((x) => x.body)] : [e.title, e.summary];
      for (const t of texts) { const why = checkOutgoingText(t, r); if (why) throw new OutgoingBlocked(why); }
      const sha = e.t === 'review' ? e.commitId : e.headSha;
      if ((await this.store.getPull(i.item)).head !== sha) throw new StaleMerge(`head moved before the ${e.t} was posted (reviewed ${sha.slice(0, 8)})`);   // bound to the reviewed head: never posted against another
      const marker = `${i.opid}:${idx}`;
      if (e.t === 'review') {
        if (!this.store.createReview || !this.store.listReviews) throw new Error('this store cannot post reviews');
        const tag = `<!-- ${EFFECT_MARK}:${marker} -->`;
        if (!(await this.store.listReviews(i.item)).some((x) => x.body.includes(tag))) { await this.store.createReview(i.item, { commitId: e.commitId, body: `${tag}\n${reviewBody}`, comments: e.comments }); if (this.faults.take('effect-reply-lost:review')) throw new NetworkError('reply lost after effect review'); }
      } else {
        if (!this.store.createCheckRun || !this.store.listCheckRuns) throw new Error('this store cannot post check runs');
        if (!(await this.store.listCheckRuns(e.headSha)).some((x) => x.externalId === marker)) { await this.store.createCheckRun({ name: 'Warden review', headSha: e.headSha, conclusion: e.conclusion, title: e.title, summary: e.summary, externalId: marker }); if (this.faults.take('effect-reply-lost:check-run')) throw new NetworkError('reply lost after effect check run'); }
      }
    } else {
      const text = voiced(e.text, i.origin, this.cfg.policy.voice, footer(this.cfg.policy));   // header (deterministic or AI-assisted), contact line and explanation link (W-17), signature; then checked as posted
      const why = checkOutgoingText(text, this.outgoingRules()); if (why) throw new OutgoingBlocked(why);
      const tag = `<!-- ${EFFECT_MARK}:${i.opid}:${idx} -->`;
      const cs = await this.store.listComments(i.item);
      if (!cs.some((x) => x.body.includes(tag))) { await this.create(i.item, `${tag}\n${text}`); if (this.faults.take('effect-reply-lost:comment')) throw new NetworkError('reply lost after effect comment'); }
    }
  }

  /** Retention: applied/rejected/duplicate pairs older than retentionMs are deleted; failed/quarantined kept 4x; pending never deleted. */
  async compact(retentionMs: number): Promise<{ deleted: number; kept: number }> {
    if (!(await this.lease.acquire(this.cfg.leaseWaitMs))) return { deleted: 0, kept: -1 };
    try {
      const { all, receipts } = await this.scan(); let deleted = 0, kept = 0; const now = this.store.now();
      const byId = new Map(all.map((c) => [c.id, c]));
      for (const [intentId, r] of receipts) {
        const rc = all.find((c) => parseReceipt(c.body)?.intentCommentId === intentId); if (!rc) continue;
        const keepFor = r.result === 'failed' || r.result === 'quarantined' ? retentionMs * 4 : retentionMs;
        if (now - Date.parse(rc.createdAt) < keepFor) { kept++; continue; }
        await this.lease.assertHeld(this.cfg.fenceMarginMs);
        if (byId.has(intentId)) await this.store.deleteComment(intentId);
        await this.store.deleteComment(rc.id); deleted += 2;
      }
      return { deleted, kept };
    } finally { await this.lease.release(); }
  }

  /** Detect a lost update (zombie write) by comparing ledger with receipts; repair by folding receipts. */
  async repairDivergence(receipts: Map<number, Receipt>, _all: Comment[]) {
    const byItem = new Map<number, Receipt[]>();
    for (const r of receipts.values()) if ((r.result === 'applied' || r.result === 'rejected') && r.item) { (byItem.get(r.item) ?? byItem.set(r.item, []).get(r.item)!).push(r); }
    for (const [item, rs] of byItem) {
      const l = await this.loadLedger(item); if (!l) continue;
      const real = rs.filter((r) => l.ops[r.opid]?.status !== r.result && (l.dropped === 0 || r.seq > l.seq));
      if (!real.length) continue;
      rs.sort((a, b) => a.intentCommentId - b.intentCommentId);
      for (const r of real) l.ops[r.opid] = { status: r.result as 'applied' | 'rejected', decision: r.result === 'applied' ? 'accept' : 'reject', reason: 'repaired-from-receipt', plan: [], step: 0, attempts: 0, epoch: r.epoch, intentCommentId: r.intentCommentId };
      const lastPost = [...rs].reverse().find((r) => r.post)?.post;
      if (lastPost) { l.state = lastPost.state as Ledger['state']; l.owner = lastPost.owner; }
      this.repairs += real.length;
      await this.commit(l, 'repair');
    }
  }
}
class BudgetExhausted extends Error {}
/** A merge bound to a head that is no longer current: a clean rejection, never retried and never redirected to another head. */
class StaleMerge extends Error {}
void RECEIPT_MARK;

export const defaultWriterConfig = (o: Partial<WriterConfig> & Pick<WriterConfig, 'repository' | 'inboxIssue' | 'controlIssue' | 'policy' | 'submitters' | 'writerIdentities'>): WriterConfig => ({
  global: null, env: 'actions', holder: 'writer-' + Math.random().toString(36).slice(2, 8), leaseTtlMs: 20000, leaseWaitMs: 30000, fenceMarginMs: 3000, fenceCacheMs: 0,
  maxIntentsPerRun: Infinity, maxPasses: Infinity, causalTimeoutMs: Infinity, maxCreatesPerRun: Infinity, assignable: () => false, ...o,
});
