import { mkdtempSync as mkd, rmSync as rmd } from 'node:fs';
import { join } from 'node:path';
import { cloneBase } from '../git/workspace.ts';
import { differentialCheck } from '../verify/differential-run.ts';
import { runMutation } from '../verify/mutation.ts';
import type { PullInfo } from '../github/store.ts';
import { acquireScanLock, ScanLocked } from '../storage/scan-lock.ts';
import { keepAwake } from '../storage/keep-awake.ts';
import type { KeepAwake } from '../storage/keep-awake.ts';
import { lastSweepRecord } from '../sweep/last.ts';
import { mustReviewAgain } from '../review/force.ts';
import { reviewPostIntent, reviewRecordIntent } from '../review/record.ts';
import { GitHubPublisher, HttpsGitRemote, PathRemote } from '../implement/github-publisher.ts';
import type { PullWriter } from '../implement/github-publisher.ts';
import type { PrPublisher } from '../implement/slice.ts';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { readControls } from '../writer/control.ts';
import { readLocalStop } from '../control/stop.ts';
import { runTask, TASK_NAMES } from '../tasks/registry.ts';
import { budgetsFor, loadConfigs, openBackend, openStorage, profileOptions, promptChars, str, pairingRefusal } from './common.ts';
import { SESSION_ATTEMPTS } from '../config/defaults.ts';
import type { Ctx, Result } from './common.ts';
import { buildPolicy } from '../config/snapshot.ts';
import { competingText } from '../control/competing.ts';
import { planReconcile, planSweep, submitIntake, submitReconcile, submitSweep } from '../tasks/registry.ts';
import { Journal } from '../writer/journal.ts';
import { NotReadyRunner } from '../runner/agent-runner.ts';
import { emitDeprecations, identityOfPrep, prepareModel, withIdentityReport } from './model-endpoint.ts';
import type { ModelIdentityData } from './model-endpoint.ts';
import type { AgentRunner } from '../runner/agent-runner.ts';
import { problemConfiguration, problemId, recordMark, recordProblem, splitByOutage, storedProblem, withProblemReport } from '../runner/environment-problem.ts';
import type { StoredProblem } from '../runner/environment-problem.ts';
import { recordSession, storedSession, withSessionReport } from '../runner/session-record.ts';
import type { StoredSession } from '../runner/session-record.ts';
import { outageOf, withOutageReport } from '../runner/forwarder.ts';
import type { Forwarder } from '../runner/forwarder.ts';

/** What a run records about its harness: the version the preflight actually observed (ADR 0004: OpenCode is a 2.x range, not one pinned build). */
const harnessOf = (r: AgentRunner) => (r.observedVersion ? { harnessVersion: r.observedVersion } : {});
import { OpenCodeRunner } from '../runner/opencode.ts';
import { fileKV, planReview, runReview } from '../review/slice.ts';
import { cloneFileText, lookupProvider } from '../lookup/provider.ts';
import { checkoutInto } from '../lookup/checkout.ts';
import { eligible, scanReviews } from '../scan/review-scan.ts';
import { planTriage, runTriage } from '../triage/slice.ts';
import { priorFrom } from '../retro/prior.ts';
import { planImplement, runImplement } from '../implement/slice.ts';
import { familyFromConfig, identityIntent, named, pauseIntent } from '../merge/model-pause.ts';
import { runRework } from '../implement/rework.ts';
import type { ReworkKV } from '../implement/rework.ts';
import type { ImplKV, IntentSink } from '../implement/slice.ts';
import { LocalOutboxPublisher } from '../implement/publishers.ts';
import { makeIntent, parseLedger as parseLed2 } from '../writer/protocol.ts';
import { submit as submitIntent } from '../writer/journal.ts';
import { writerDrain } from './writer.ts';
import type { TriageKV } from '../triage/slice.ts';
import { select } from '../scan/select.ts';
import { mkdirSync } from 'node:fs';
import { LEDGER_MARK, parseLedger } from '../writer/protocol.ts';

/** `warden run --task <name> [--dry-run]`. Preflight refuses when stopped (local or shared) or when control state is unknown (fail closed).
 *  Dry-run reads through a read-only store, so no repository mutation can occur; unimplemented tasks return `unsupported`, never success. */
/** `warden run`. W-15 (PRD section 9 [R]): a model task holds the scan lock and keeps the host awake while it runs, where the OS allows it; the result says how (`keepAwake`). `WARDEN_KEEP_AWAKE=off` turns it off. */
export async function run(c: Ctx): Promise<Result> {
  const host: { awake?: KeepAwake } = {};
  try { const r = await runTask0(c, host); const a = host.awake; return a ? { ...r, data: { ...(r.data as object), keepAwake: { state: a.state, ...(a.via ? { via: a.via } : {}), ...(a.reason ? { reason: a.reason } : {}) } } } : r; }
  finally { host.awake?.release(); }
}
async function runTask0(c: Ctx, host: { awake?: KeepAwake }): Promise<Result> {
  const seen: StoredProblem[] = [];   // ADR 0036 d4: the environmentProblem reports this run's sessions made; the run report names them and the exit code is never changed by them
  const sessions: StoredSession[] = [];   // W-68: every model session this run started, with its finish reason and token counts; stored in the instance and named in the result
  const forwarders: Forwarder[] = [];   // W-67: the loopback forwarders this run started; stopped when the command ends, and their failed requests are reported as an endpoint outage
  const identities: ModelIdentityData[] = [];   // W-61: the identity of the model this run prepared; named in the result, and flagged when the endpoint reports none
  const late: { mark?: (p: StoredProblem, reason: string) => void; host?: { awake?: KeepAwake } } = { host };   // set once the instance storage is open: how a stored report is marked as counted with this run's endpoint outage
  try {
    return reportRun(await runCommand(c, seen, forwarders, identities, sessions, late), seen, sessions, forwarders, identities, late.mark);
  } finally { await Promise.all(forwarders.map((f) => f.stop())); }
}
/** A run's result with what its sessions, its endpoint and its model identity left behind. ADR 0036 d4: on a run where the endpoint also failed, the `tool-failure` and `environment` reports are counted with the
 *  outage, in this result and, through `mark`, in the stored record `warden status` and `warden metrics` read. A mark that cannot be written never fails the run. The exit code is never changed here. */
export function reportRun(r: Result, seen: readonly StoredProblem[], sessions: readonly StoredSession[], forwarders: readonly Forwarder[], identities: readonly ModelIdentityData[], mark?: (p: StoredProblem, reason: string) => void): Result {
  const outage = outageOf(forwarders); const { own, withOutage } = splitByOutage(seen, !!outage);
  if (outage) for (const p of withOutage) { try { mark?.(p, outage.reason); } catch { /* this run's own report still counts it with the outage */ } }
  return withIdentityReport(withOutageReport(withProblemReport(withSessionReport(r, sessions), own), forwarders, withOutage), identities);
}
async function runCommand(c: Ctx, seen: StoredProblem[], forwarders: Forwarder[], identities: ModelIdentityData[], sessions: StoredSession[], late: { mark?: (p: StoredProblem, reason: string) => void; host?: { awake?: KeepAwake } }): Promise<Result> {
  emitDeprecations(c);
  const task = str(c.flags, 'task');
  if (!task) return { code: 2, data: {}, text: `run: --task <${TASK_NAMES.join('|')}> is required (a bounded all-task scan arrives with P3)` };
  const cfgs = loadConfigs(c); if (!('warden' in cfgs)) return { code: 1, data: { errors: cfgs.errors }, text: 'run: configuration invalid:\n' + cfgs.errors.join('\n') };
  const { warden: cfg } = cfgs;
  if (!c.flags['dry-run']) { const mism = pairingRefusal(cfgs, `run --task ${task}`); if (mism) return { ...mism, data: { task, ...mism.data } }; }   // W-49: an incompatible CLI and workflow pair makes no effect
  if (!(TASK_NAMES as readonly string[]).includes(task)) return { code: 2, data: { task, outcome: 'unknown-task' }, text: `run: unknown task "${task}"; tasks: ${TASK_NAMES.join(', ')}` };
  let st; try { st = openStorage(c, cfg.repository); } catch (e) { return { code: 4, data: { outcome: 'blocked' }, text: `run blocked: ${(e as Error).message}` }; }
  const local = readLocalStop(st);
  if (local.stopped) return { code: 4, data: { task, outcome: 'blocked', reason: 'local stop in force' }, text: `run blocked: local stop in force (since ${local.at}, by ${local.by}). No model or verification work starts. Use \`warden resume --confirm\`.` };
  const be = openBackend(c, cfg); const store = be.open('operator') ?? (str(c.flags, 'submit-auth') ? be.open('submit') : null);   // in Actions the read-only reads use the submit identity
  if (!store) return { code: 4, data: { task, outcome: 'blocked', reason: be.unavailable }, text: `run blocked: ${be.unavailable}` };
  const pol = buildPolicy(cfg, cfgs.orders);
  /** The runner for this command, built only after the endpoint passed policy and its style's conformance check, once per command (W-5, W-6, W-7). Without `--runner opencode` the honest not-ready runner. */
  const modelRun = async (): Promise<{ runner: AgentRunner; conf: Record<string, unknown> } | { refusal: Result }> => {
    if (str(c.flags, 'runner') !== 'opencode') return { runner: new NotReadyRunner(), conf: {} };
    const g = await prepareModel(c, cfg, task); if (!g.ok) return { refusal: g.result }; if (g.forwarder) forwarders.push(g.forwarder);
    // W-61 (#121, ADR 0022): the identity preflight saw goes to the writer once per command, as the model-pause intent does (never on a dry run); a new or changed identity pauses the model there. A submission that cannot be made is said in the result, not hidden.
    const idn = identityOfPrep(g); identities.push(idn);
    if (!c.flags['dry-run']) { try { const sub = be.open('submit'); if (!sub) throw new Error(`no submit identity: ${be.unavailable}`); let journal: Journal | null = null; try { journal = st.journal(); } catch { /* none */ }
      const { notRecorded: _n, ...rec } = idn; await submitIntent(sub, cfg.inbox.inboxIssue, makeIntent(identityIntent({ repo: cfg.repository, controlIssue: cfg.inbox.controlIssue, ...rec, now: c.now() })), journal, undefined, pol.maxIntentBytes); if (c.flags.drain) await writerDrain(c); } catch (e) { idn.notRecorded = (e as Error).message; } }
    const po = profileOptions(cfg, g.model, c.flags); late.mark = (p, reason) => recordMark(st, { at: new Date(c.now()).toISOString(), id: problemId(p), outage: reason });
    const runner: OpenCodeRunner = new OpenCodeRunner({ modelId: g.model, baseURL: g.baseURL, apiStyle: g.apiStyle, endpoint: g.endpoint, ...po, maxPromptChars: promptChars(c.flags), onProblem: (p) => { const at = new Date(c.now()).toISOString(); const conf = problemConfiguration({ model: g.model, harnessName: runner.name, harnessVersion: runner.observedVersion, profile: po.profile, task: p.task });   // PRD section 11 [U]: reports are counted per configuration
        try { seen.push(recordProblem(st, p, at, conf)); } catch { seen.push(storedProblem(p, at, conf)); /* a report that cannot be written still shows in this run's report, and never fails the item */ } },
      onSession: (s) => { const at = new Date(c.now()).toISOString(); try { sessions.push(recordSession(st, s, at)); } catch { sessions.push(storedSession(s, at)); } } });
    return { runner, conf: { conformance: g.conformance } };
  };
  const global = cfg.inbox.globalControl ? { store: be.open('operator', cfg.inbox.globalControl.repository) ?? store, issue: cfg.inbox.globalControl.issue } : null;
  const ctl = await readControls(store, cfg.inbox.controlIssue, global, new Set(pol.operators), cfg.inbox.stopLabel);
  if (ctl.stopped) return { code: 4, data: { task, outcome: 'blocked', reason: ctl.unknown ? 'control state unknown (fail closed)' : 'shared stop in force', reasons: ctl.reasons }, text: `run blocked: ${ctl.unknown ? 'control state unknown => treated as stopped' : 'shared stop in force'}\n${ctl.reasons.join('\n')}` };
  // register active run so `warden stop` can request cancellation
  const marker = st.path('active-run.json'); st.writeJson(marker, { pid: process.pid, task, startedAt: new Date(c.now()).toISOString() });
  const modelTask = ['triage', 'review', 'implement', 'rework', 'retro'].includes(task) && !c.flags['dry-run'];
  let releaseLock: (() => void) | undefined;
  if (modelTask) { try { releaseLock = acquireScanLock(st.path('scan.lock'), { pid: process.pid, task, now: new Date(c.now()).toISOString() }); } catch (e) { if (e instanceof ScanLocked) return { code: 4, data: { task, outcome: 'blocked', reason: 'scan-already-running', holder: e.holder }, text: `run --task ${task} blocked: ${e.message}. One scan at a time per instance; wait for it to finish or stop it with \`warden stop\`.` }; throw e; } }
  if (modelTask && late.host) late.host.awake = c.env.WARDEN_KEEP_AWAKE === 'off' ? { state: 'unsupported', reason: 'turned off by WARDEN_KEEP_AWAKE=off', release: () => {} } : keepAwake();
  const abort = new AbortController(); const onTerm = () => abort.abort(); process.once('SIGTERM', onTerm);
  try {
    const skip = new Set<number>([cfg.inbox.inboxIssue, cfg.inbox.controlIssue, ...(cfg.inbox.globalControl?.repository === cfg.repository ? [cfg.inbox.globalControl.issue] : [])]);
    if (!c.flags['dry-run'] && (task === 'intake' || task === 'sweep' || task === 'claim')) {
      // Live deterministic housekeeping: SUBMITS intents only. The one serialized writer (`warden writer drain`) decides and applies; nothing is
      // scheduled by this command, and no model or inference is used.
      const sub = be.open('submit'); if (!sub) return { code: 4, data: { task, outcome: 'blocked', reason: be.unavailable }, text: `run blocked: ${be.unavailable}` };
      let journal: Journal | null = null; try { journal = st.journal(); } catch { /* none */ }
      const now = c.now(); const base = { submitStore: sub, inboxIssue: cfg.inbox.inboxIssue, now, journal };
      if (task === 'claim') {
        const { planClaims: plan, } = await import('../tasks/claims.ts'); const { submitClaims } = await import('../tasks/claims.ts');
        const { found, skipped } = await plan(store, cfg, { skip }); const done = await submitClaims(found, { submitStore: sub, repo: cfg.repository, inboxIssue: cfg.inbox.inboxIssue, now, journal });
        return { code: 0, data: { task, outcome: 'submitted', submitted: done, skipped, aborted: abort.signal.aborted }, text: `task claim: ${done.length} volunteer claim(s) submitted, ${skipped.length} skipped; run \`warden writer drain\` to apply (the writer re-verifies each comment and ownership)` };
      }
      if (task === 'intake') {
        const items = str(c.flags, 'item') ? String(str(c.flags, 'item')).split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
        if (!items.length) return { code: 2, data: { task, outcome: 'refused' }, text: 'run --task intake (live) requires --item N[,N]: intake never scans the backlog; use `warden adopt` for existing items' };
        const r = await submitIntake(store, cfg, { ...base, items });
        return { code: 0, data: { task, outcome: 'submitted', ...r, aborted: abort.signal.aborted }, text: `task intake: ${r.submitted.length} submitted, ${r.skipped.length} skipped${r.skipped.map((x) => ` (#${x.item}: ${x.why})`).join('')}; run \`warden writer drain\` to apply` };
      }
      const findings = await planSweep(store, cfg, { now, skip });
      const today = new Date(now).toISOString().slice(0, 10); const cl = st.readJson<{ day: string; count: number }>(st.path('closures.json')); const usedToday = cl?.day === today ? cl.count : 0;   // per-day allowance, kept on this host
      const sw = await submitSweep(findings, { ...base, repo: cfg.repository, caps: { perRun: cfg.sweep.maxClosuresPerRun ?? Infinity, remainingToday: Math.max(0, (cfg.sweep.maxClosuresPerDay ?? Infinity) - usedToday) } });
      if (sw.closures) { mkdirSync(st.path('.'), { recursive: true, mode: 0o700 }); st.writeJson(st.path('closures.json'), { day: today, count: usedToday + sw.closures }); }
      const recPlan = await planReconcile(store, cfg, { skip }); const rec = await submitReconcile(recPlan, { ...base, repo: cfg.repository });
      // W-49: a bot changed a state label Warden projects. Warden does not put it back; it reports, records it for `warden status`, and writes each new change to the security audit once.
      const competing = recPlan.flatMap((f) => f.competing ? [{ item: f.item, ...f.competing }] : []); const seenPath = st.path('competing-automation.json'); const before = st.readJson<{ at: string; items: typeof competing }>(seenPath)?.items ?? [];
      if (competing.length || before.length) { mkdirSync(st.path('.'), { recursive: true, mode: 0o700 }); st.writeJson(seenPath, { at: new Date(now).toISOString(), items: competing }); }
      for (const x of competing.filter((x) => !before.some((b) => b.eventId === x.eventId))) st.securityAudit('competing-automation', { item: x.item, actor: x.actor, change: x.event, label: x.label, changedAt: x.at, eventId: x.eventId });
      const last = lastSweepRecord({ now, clockActions: sw.submitted.length, deferred: sw.skipped.length, reconciles: rec.length, aborted: abort.signal.aborted }); if (last) { mkdirSync(st.path('.'), { recursive: true, mode: 0o700 }); st.writeJson(st.path('last-sweep.json'), last); }   // status reports it
      return { code: 0, data: { task, outcome: 'submitted', sweep: sw, reconcile: rec, competing, aborted: abort.signal.aborted }, text: `task sweep: ${sw.submitted.length} clock action(s) and ${rec.length} reconcile(s) submitted, ${sw.skipped.length} deferred${competing.length ? `; COMPETING AUTOMATION on ${competing.length} item(s) (${competing.map((x) => competingText(x.item, x)).join('; ')}): Warden did not put the label back and stands down on the label there until a maintainer sets it or stops the other automation` : ''}${sw.deferredClosures.length ? `, ${sw.deferredClosures.length} closure(s) deferred by the closure cap (${sw.deferredClosures.map((n) => '#' + n).join(', ')}; they are still due and are picked up by a later sweep)` : ''}; run \`warden writer drain\` to apply` };
    }
    const makeSink = (): IntentSink => {
      const sub = be.open('submit'); let journal: Journal | null = null; try { journal = st.journal(); } catch { /* none */ }
      return { async submit(i) { if (!sub) throw new Error('submit identity unavailable'); const it = makeIntent(i); await submitIntent(sub, cfg.inbox.inboxIssue, it, journal, undefined, pol.maxIntentBytes); if (c.flags.drain) await writerDrain(c); return { opid: it.opid }; },
        async confirmClaim(n) { const cw = str(c.flags, 'claim-wait-seconds'); const deadline = cw === undefined ? Infinity : c.now() + Number(cw) * 1000; do { const cm = (await store.listComments(n)).find((x) => x.body.startsWith(LEDGER_MARK)); const led = cm ? parseLed2(cm.body) : null; if (led?.owner) return led.owner.kind === 'factory'; await new Promise((r) => setTimeout(r, 1500)); } while (c.now() < deadline); return false; } };
    };
    // Publisher selection: the LOCAL outbox is the default. `--publisher github` needs pull-request write permission the issues-only App ceiling does not grant,
    // a store that can create pull requests, and an explicit push remote; there is no publish credential in this release, so a real https push stays blocked.
    const pubr = ((): { publisher?: PrPublisher; refusal?: Result } => {
      if (str(c.flags, 'publisher') !== 'github') return { publisher: new LocalOutboxPublisher(st.path('outbox.git')) };
      const remote = str(c.flags, 'push-remote');
      if (remote === 'github') {
        // Real publish to THIS instance's repository: App-issued contents + pull-request write, only inside the protected ceiling, never the operator token.
        try {
          const pb = be.publish?.();
          if (!pb) return { refusal: { code: 4, data: { task, outcome: 'blocked', reason: 'publisher-unavailable' }, text: 'run --publisher github --push-remote github is blocked: no App installation or protected ceiling is configured for publishing (the owner must grant contents and pull-request write and approve the ceiling)' } };
          return { publisher: new GitHubPublisher(pb.store as unknown as PullWriter, new HttpsGitRemote(cfg.repository, pb.token), cfg.defaultBranch) };
        } catch (e) { return { refusal: { code: 4, data: { task, outcome: 'blocked', reason: 'publisher-unavailable' }, text: `run --publisher github is blocked: ${(e as Error).message}` } }; }
      }
      const pw = store as unknown as Partial<PullWriter>;
      const why = typeof pw.createPull !== 'function' ? 'this backend cannot create pull requests' : !remote ? 'no --push-remote was given and this release has no publish credential for https pushes (the App ceiling grants no contents or pull-request write)' : null;
      if (why) return { refusal: { code: 4, data: { task, outcome: 'blocked', reason: 'publisher-unavailable' }, text: `run --publisher github is blocked: ${why}. Omit --publisher to use the local outbox.` } };
      return { publisher: new GitHubPublisher(pw as PullWriter, new PathRemote(String(remote)), cfg.defaultBranch) };
    })();
    if ((task === 'implement' || task === 'rework') && pubr.refusal) return pubr.refusal;
    if (task === 'retro') {
      // P5 Retro (manual, local): narrow PROPOSALS from this instance's own evidence. Nothing is applied, merged, posted or trained on.
      const { gatherRetro } = await import('../retro/gather.ts'); const rs = await import('../retro/slice.ts');
      const wd = str(c.flags, 'window-days'); const days = wd === undefined ? undefined : Number(wd); if (days !== undefined && (!Number.isInteger(days) || days < 1)) return { code: 2, data: { task, outcome: 'refused' }, text: 'run --task retro: --window-days must be a positive integer (omit it to read the whole history)' };
      const packet = await gatherRetro(st, store, { now: c.now(), controlIssue: cfg.inbox.controlIssue, ...(days !== undefined ? { windowDays: days } : {}) });
      // W-59 (ADR 0020): the weekly digest of `read-after` changes goes out with Retro. It is built from ledger records, needs no model, and does not depend on the model run below: a refused or blocked Retro still sends it. Nothing waits on it.
      const dg = await (await import('../retro/digest.ts')).runDigest(st, store, { repo: cfg.repository, now: c.now(), dryRun: Boolean(c.flags['dry-run']) });
      let digestBranch: unknown = null;
      if (dg.report && str(c.flags, 'source')) { const baseSha = str(c.flags, 'base-sha') ?? await store.getBranchHead(cfg.defaultBranch).catch(() => ''); if (baseSha) digestBranch = await rs.prepareRetroBranch({ source: String(str(c.flags, 'source')), baseSha, report: dg.report, now: c.now(), author: { name: cfg.merge.factoryLogins[0] ?? 'warden', email: cfg.merge.factoryEmail ?? `${cfg.merge.factoryLogins[0] ?? 'warden'}@users.noreply.invalid` }, signOff: cfg.merge.signOff, publisher: new LocalOutboxPublisher(st.path('outbox.git')), workRoot: st.path('retro', 'work'), kind: 'digest' }); }
      const digest = { entries: dg.entries, items: dg.items, file: dg.file ?? null, branch: digestBranch };
      if (c.flags['dry-run']) return { code: 0, data: { task, outcome: 'proposed', mode: 'dry-run', packet: { decisions: packet.decisions.length, denials: packet.denials.length, escapes: packet.escapes.length, outcomes: packet.outcomes }, digest, mutations: 0 }, text: `task retro (dry-run): ${packet.decisions.length} decision(s), ${packet.denials.length} denial(s), ${packet.escapes.length} escape(s) in the last ${days} day(s); ${dg.entries} read-after change(s) would go in the digest; no model call, nothing written` };
      const mr = await modelRun(); if ('refusal' in mr) return mr.refusal; const runner: AgentRunner = mr.runner; const conf = mr.conf;
      const r = await rs.runRetro({ packet, runner, budgets: budgetsFor(cfg, 'retro'), localModels: cfg.runtime.modelPool, packetRoot: st.path('retro', 'packets'), stopped: () => ctl.stopped || local.stopped, signal: abort.signal, clock: c.now });
      let branch: unknown = null;
      if ((r.kind === 'proposed' || r.kind === 'no-change') && str(c.flags, 'source')) {
        const baseSha = str(c.flags, 'base-sha') ?? await store.getBranchHead(cfg.defaultBranch).catch(() => ''); if (baseSha) branch = await rs.prepareRetroBranch({ source: String(str(c.flags, 'source')), baseSha, report: rs.renderRetroReport(packet, r, c.now()), now: c.now(), author: { name: cfg.merge.factoryLogins[0] ?? 'warden', email: cfg.merge.factoryEmail ?? `${cfg.merge.factoryLogins[0] ?? 'warden'}@users.noreply.invalid` }, signOff: cfg.merge.signOff, publisher: new LocalOutboxPublisher(st.path('outbox.git')), workRoot: st.path('retro', 'work') });
      }
      if (r.kind === 'proposed' || r.kind === 'no-change') { mkdirSync(st.path('retro'), { recursive: true, mode: 0o700 }); st.writeJson(st.path('retro', `report-${new Date(c.now()).toISOString().slice(0, 10)}.json`), { packet, result: r }); }
      return { code: r.kind === 'proposed' || r.kind === 'no-change' || r.kind === 'no-data' ? 0 : r.kind === 'rejected' ? 1 : 4, data: { task, outcome: r.kind, ...r, branch, digest, runner: runner.name, ...harnessOf(runner), ...conf }, text: `task retro: ${r.kind.toUpperCase()}: ${r.notice}${dg.entries ? ` Digest: ${dg.entries} read-after change(s) listed${dg.file ? ` in ${dg.file}` : ''}.` : ''}` };
    }
    if (task === 'implement') {
      // P4 Implement (factory): ONE issue, a trusted checkout of the default-branch tip, a writable-only-there session with no shell, trusted-executor evidence.
      // The result is published to a LOCAL outbox unless a GitHub publisher is explicitly configured; this release never pushes or opens a PR by itself.
      const item = Number(str(c.flags, 'item')); if (!Number.isInteger(item) || item < 1) return { code: 2, data: { task, outcome: 'refused' }, text: 'run --task implement requires --item N (one issue per invocation)' };
      if (!cfg.merge.factoryLogins.length) return { code: 4, data: { task, outcome: 'blocked', reason: 'no-factory-identity' }, text: 'run --task implement is blocked: set merge.factoryLogins in warden.yml (the identity that owns factory work)' };
      mkdirSync(st.path('implement'), { recursive: true, mode: 0o700 });
      const ikv: ImplKV = { read: (n) => st.readJson(st.path('implement', `${n}.json`)), write: (n, rec) => st.writeJson(st.path('implement', `${n}.json`), rec) };
      const intents = makeSink();
      const baseSha = str(c.flags, 'base-sha') ?? (c.flags['dry-run'] ? 'dry-run' : await store.getBranchHead(cfg.defaultBranch).catch(() => ''));
      if (!baseSha) return { code: 2, data: { task, outcome: 'refused' }, text: `run --task implement could not resolve the ${cfg.defaultBranch} tip; pass --base-sha SHA` };
      const implCfg = { repository: cfg.repository, source: str(c.flags, 'source') ?? `https://github.com/${cfg.repository}.git`, baseSha, factoryLogins: cfg.merge.factoryLogins, factoryAuthor: { name: cfg.merge.factoryLogins[0], email: cfg.merge.factoryEmail ?? `${cfg.merge.factoryLogins[0]}@users.noreply.invalid` }, signOff: cfg.merge.signOff,
        model: cfg.runtime.modelPool[0], harness: 'opencode', maxFactoryPrs: cfg.runtime.budgets.maxFactoryImplementationPrs ?? Infinity, maxAttempts: SESSION_ATTEMPTS, maxLaunchRetries: cfg.runtime.budgets.maxOperationRetries ?? Infinity,
        budgets: budgetsFor(cfg, 'implement'), localModels: cfg.runtime.modelPool, skills: cfgs.skills, workRoot: st.path('implement', 'work'), checks: cfg.verify.checks, testPaths: cfg.verification.testPaths, loopTurns: cfg.verification.loopTurns ?? Infinity, mutation: cfg.verification.mutation, holdouts: cfg.verification.holdouts, holdoutDir: st.path('holdouts'), boundaries: cfg.boundaries.classes };
      if (c.flags['dry-run']) { const p = await planImplement({ store, item, policy: pol, cfg: implCfg, kv: ikv, stopped: () => ctl.stopped || local.stopped, intents }); return { code: p.eligible ? 0 : 4, data: { task, outcome: 'proposed', mode: 'dry-run', plan: p, mutations: 0 }, text: `task implement (dry-run) #${item}: ${p.eligible ? `eligible (${p.kind}${p.resume ? ', resuming own claim' : ''})` : `blocked: ${p.notice}`}; no claim, no session, no repository mutation` }; }
      const mr = await modelRun(); if ('refusal' in mr) return mr.refusal; const runner: AgentRunner = mr.runner; const conf = mr.conf;
      const o = await runImplement({ store, item, policy: pol, cfg: implCfg, runner, kv: ikv, publisher: pubr.publisher!, intents, stopped: () => ctl.stopped || local.stopped, signal: abort.signal, pause: async (b) => {
        if (!named(b.model)) return { kind: 'unattributed' };
        const lc = (await store.listComments(cfg.inbox.controlIssue)).find((x) => x.body.startsWith(LEDGER_MARK)); const cur = lc ? parseLedger(lc.body) : null;
        const fam = familyFromConfig(cfg)(b.model); if (cur?.modelPauses?.[b.model] || (fam && cur?.familyPauses?.[fam])) return { kind: 'already-paused' };
        await intents.submit(pauseIntent({ repo: cfg.repository, controlIssue: cfg.inbox.controlIssue, ...b })); return { kind: 'requested' };
      } });
      return { code: o.kind === 'opened' || o.kind === 'prepared' ? 0 : o.kind === 'blocked' || o.kind === 'interrupted' || o.kind === 'owner-decision' || o.kind === 'timed-out' || o.kind === 'budget-exhausted' ? 4 : 1, data: { task, outcome: o.kind, ...o, runner: runner.name, ...harnessOf(runner), ...conf }, text: `task implement #${item}: ${o.kind.toUpperCase()}: ${o.notice}` };
    }
    if (task === 'rework') {
      // P4 Rework: FACTORY branches only, against the named findings of the accepted review of the current head; cycle accounting is writer-owned.
      const item = Number(str(c.flags, 'item')); if (!Number.isInteger(item) || item < 1) return { code: 2, data: { task, outcome: 'refused' }, text: 'run --task rework requires --item N (one pull request per invocation)' };
      if (!cfg.merge.factoryLogins.length) return { code: 4, data: { task, outcome: 'blocked', reason: 'no-factory-identity' }, text: 'run --task rework is blocked: set merge.factoryLogins in warden.yml' };
      if (c.flags['dry-run']) return { code: 0, data: { task, outcome: 'proposed', mode: 'dry-run', mutations: 0 }, text: `task rework (dry-run) #${item}: would rework only if the ledger is needs-rework, factory-owned, on a factory branch, with an accepted review of the current head; no session, no repository mutation` };
      mkdirSync(st.path('rework'), { recursive: true, mode: 0o700 });
      const wkv: ReworkKV = { read: (n) => st.readJson(st.path('rework', `${n}.json`)), write: (n, rec) => st.writeJson(st.path('rework', `${n}.json`), rec) };
      const rk = fileKV(st); const reviews = { read: () => rk.read(item), write: (_i: number, rec: Parameters<typeof rk.write>[1]) => rk.write(item, rec) };
      const implCfg = { repository: cfg.repository, source: str(c.flags, 'source') ?? `https://github.com/${cfg.repository}.git`, baseSha: '', factoryLogins: cfg.merge.factoryLogins, factoryAuthor: { name: cfg.merge.factoryLogins[0], email: cfg.merge.factoryEmail ?? `${cfg.merge.factoryLogins[0]}@users.noreply.invalid` }, signOff: cfg.merge.signOff,
        model: cfg.runtime.modelPool[0], harness: 'opencode', maxFactoryPrs: cfg.runtime.budgets.maxFactoryImplementationPrs ?? Infinity, maxAttempts: SESSION_ATTEMPTS, maxLaunchRetries: cfg.runtime.budgets.maxOperationRetries ?? Infinity, reworkCycles: cfg.clocks.reworkCycles ?? Infinity,
        budgets: budgetsFor(cfg, 'rework'), localModels: cfg.runtime.modelPool, skills: cfgs.skills, workRoot: st.path('rework', 'work'), checks: cfg.verify.checks };
      const mr = await modelRun(); if ('refusal' in mr) return mr.refusal; const runner: AgentRunner = mr.runner; const conf = mr.conf;
      const o = await runRework({ store, item, policy: pol, cfg: implCfg, runner, kv: wkv, reviews, publisher: pubr.publisher!, intents: makeSink(), stopped: () => ctl.stopped || local.stopped, signal: abort.signal });
      return { code: o.kind === 'reworked' ? 0 : o.kind === 'blocked' || o.kind === 'interrupted' || o.kind === 'timed-out' || o.kind === 'budget-exhausted' ? 4 : 1, data: { task, outcome: o.kind, ...o, runner: runner.name, ...harnessOf(runner), ...conf }, text: `task rework #${item}: ${o.kind.toUpperCase()}: ${o.notice}` };
    }
    if (task === 'triage') {
      // P3 Triage (shadow): ONE issue per invocation, local only. Nothing is posted, labelled or closed; the result is a draft proposal card.
      mkdirSync(st.path('triage'), { recursive: true, mode: 0o700 });
      const tkv: TriageKV = { read: (n) => st.readJson(st.path('triage', `${n}.json`)), write: (n, rec) => st.writeJson(st.path('triage', `${n}.json`), rec) };
      const maxAttempts = SESSION_ATTEMPTS;
      // `--lookup-clone DIR`: the operator's local clone (Warden fetches nothing). The session then has the repository at the clone's HEAD under ./repo; the tools (read, glob, grep) are on either way.
      const triageClone = str(c.flags, 'lookup-clone'); if (triageClone && !existsSync(triageClone)) return { code: 2, data: { task, outcome: 'refused' }, text: `run --task triage: --lookup-clone ${triageClone} does not exist` };
      const triageContext = triageClone ? (dest: string) => { checkoutInto(triageClone, 'HEAD', dest); } : undefined;
      if (!str(c.flags, 'item')) {
        // Bounded scan over tracked issues awaiting triage: finite items and wall time, serial, then exit. Shadow only; nothing is scheduled.
        const ts = await import('../scan/triage-scan.ts'); const tcfg = { skills: cfgs.skills, maxAttempts, budgets: budgetsFor(cfg, 'triage'), localModels: cfg.runtime.modelPool, expectedModel: cfg.runtime.modelPool[0], familyOf: familyFromConfig(cfg), packetRoot: st.path('triage', 'packets'), prior: priorFrom(st) };
        const tcaps = { maxItems: cfg.runtime.budgets.maxItems ?? Infinity, starveAfterHours: Infinity, maxFactoryImplementationPrs: cfg.runtime.budgets.maxFactoryImplementationPrs ?? Infinity, openFactoryImplementationPrs: 0 };
        if (c.flags['dry-run']) { const pick = await ts.eligibleIssues(store, { kvFor: () => tkv, cfg: tcfg, skip, maintainers: cfg.maintainers, urgentLabel: cfg.labels.urgent }); const sel = select(pick.cands, tcaps); return { code: 0, data: { task, outcome: 'proposed', mode: 'dry-run', run: sel.run.map((x) => x.item), pending: sel.deferred, blocked: sel.blocked, skipped: pick.skipped, mutations: 0 }, text: `task triage (dry-run): would triage ${sel.run.length} issue(s) (${sel.deferred.length} deferred, ${sel.blocked.length} blocked, ${pick.skipped.length} skipped); no model call, no writes` }; }
        const mr = await modelRun(); if ('refusal' in mr) return mr.refusal; const sRunner: AgentRunner = mr.runner; const conf = mr.conf;
        const rep = await ts.scanTriage({ maintainers: cfg.maintainers, urgentLabel: cfg.labels.urgent, store, runner: sRunner, kvFor: () => tkv, cfg: tcfg, caps: tcaps, wallTimeMs: budgetsFor(cfg).wallTimeMs, stopped: () => ctl.stopped || local.stopped, signal: abort.signal, policyDigest: pol.digest, skip, context: triageContext });
        mkdirSync(st.path('runs'), { recursive: true, mode: 0o700 }); const file = st.path('runs', `triage-scan-${rep.startedAt.replace(/[:.]/g, '-')}.json`); st.writeJson(file, { ...rep, ...harnessOf(sRunner), ...conf });
        return { code: rep.completed.some((x) => x.outcome === 'rejected') ? 1 : rep.completed.length || !rep.pending.length ? 0 : 4, data: { task, outcome: 'scanned', ...rep, runner: sRunner.name, ...harnessOf(sRunner), ...conf, reportFile: file }, text: `task triage (scan, shadow): ${rep.completed.length} completed (${rep.completed.map((x) => `#${x.item} ${x.outcome}`).join(', ') || 'none'}), ${rep.pending.length} pending, ${rep.blocked.length} blocked, ${rep.skipped.length} skipped${rep.stoppedEarly ? `; stopped early: ${rep.stoppedEarly}` : ''}` };
      }
      const item = Number(str(c.flags, 'item')); if (!Number.isInteger(item) || item < 1) return { code: 2, data: { task, outcome: 'refused' }, text: 'run --task triage: --item must be an issue number' };
      if (c.flags['dry-run']) { const p = await planTriage(store, item, tkv, maxAttempts, pol.digest); return { code: p.action === 'blocked' ? 4 : 0, data: { task, outcome: 'proposed', mode: 'dry-run', plan: p, mutations: 0 }, text: `task triage (dry-run) #${item}: ${p.action}: ${p.why}; no model call, no repository mutation` }; }
      const mr = await modelRun(); if ('refusal' in mr) return mr.refusal; const runner: AgentRunner = mr.runner; const conf = mr.conf;
      const o = await runTriage({ store, item, runner, kv: tkv, stopped: () => ctl.stopped || local.stopped, signal: abort.signal, policyDigest: pol.digest, context: triageContext,
        cfg: { skills: cfgs.skills, maxAttempts, budgets: budgetsFor(cfg, 'triage'), localModels: cfg.runtime.modelPool, expectedModel: cfg.runtime.modelPool[0], familyOf: familyFromConfig(cfg), packetRoot: st.path('triage', 'packets'), prior: priorFrom(st) } });
      return { code: o.kind === 'accepted' || o.kind === 'reused' ? 0 : o.kind === 'rejected' ? 1 : 4, data: { task, outcome: o.kind, ...o, runner: runner.name, ...harnessOf(runner), ...conf }, text: `task triage #${item}: ${o.kind.toUpperCase()}: ${o.notice}` };
    }
    /** Live mode only: an accepted review is handed to the writer as a `review-record` intent. Shadow mode submits nothing (and the writer would refuse an AI-origin intent anyway). */
    const recordAccepted = async (item: number, marker: Parameters<typeof reviewRecordIntent>[0]['marker']): Promise<{ opid: string; postOpid: string } | { error: string } | undefined> => {
      if (pol.mode !== 'live') return undefined;
      try { const sink = makeSink(); const first = await sink.submit(reviewRecordIntent({ repo: cfg.repository, item, marker })); const post = await sink.submit(reviewPostIntent({ repo: cfg.repository, item, marker, causalAfter: first.opid, cap: cfg.review.maxPostedFindings, uncertain: { option: cfg.review.uncertainFindings, minConfidence: cfg.review.minConfidence } })); return { opid: first.opid, postOpid: post.opid }; } catch (e) { return { error: String((e as Error).message) }; }
    };
    if (task === 'review') {
      // P3 first checkpoint: ONE read-only shadow review of ONE pull request. Local only: nothing is posted, merged or written to the contributor's branch.
      const maxAttempts = SESSION_ATTEMPTS;
      const kvFor = (n: number) => { const k = fileKV(st); return { read: () => k.read(n), write: (_i: number, rec: Parameters<typeof k.write>[1]) => k.write(n, rec) }; };
      // `--lookup-clone DIR`: a local clone the operator keeps fetched (Warden fetches nothing). Reviews then read every changed file whole from it and get the whole repository at the
      // pull request head under ./repo; `--context-pack` also adds the ADR 0013 pack. Without a clone the changed files come from GitHub's contents API and there is no checkout.
      const lookupClone = str(c.flags, 'lookup-clone'); if (lookupClone && !existsSync(lookupClone)) return { code: 2, data: { task, outcome: 'refused' }, text: `run --task review: --lookup-clone ${lookupClone} does not exist` };
      const lookupCfg = { maxPromptChars: promptChars(c.flags), ...(lookupClone ? { fileText: cloneFileText(lookupClone), ...(c.flags['context-pack'] ? { context: lookupProvider(lookupClone, { root: st.path('review', 'packets') }) } : {}) } : {}) };
      const headRepo = lookupClone ? { context: (d: string, pull: PullInfo) => { checkoutInto(lookupClone, pull.head, d); }, contextAt: 'head' as const } : {};
      // ADR 0016 on contributor PRs: opt-in (a configured mutation tool AND a --source repository holding the PR head). The tool runs on the head inside the execution boundary, never outside it.
      const mutationCheck = cfg.verification.mutation.command && str(c.flags, 'source') ? async (pull: PullInfo) => {
        const cm = (await store.listComments(pull.number)).find((x) => x.body.startsWith(LEDGER_MARK)); const led = cm ? parseLed2(cm.body) : null;
        mkdirSync(st.path('review', 'mutation'), { recursive: true, mode: 0o700 }); const dir = mkd(join(st.path('review', 'mutation'), `pr${pull.number}-`)); const ws = join(dir, 'head');
        try { cloneBase(str(c.flags, 'source')!, ws, pull.head); return await runMutation({ workspace: ws, changes: pull.files.map((f) => ({ path: f.path, status: f.status === 'removed' ? 'D' as const : f.status === 'added' ? 'A' as const : 'M' as const, patch: f.patch ?? '' })), cfg: cfg.verification.mutation, cleared: led?.mutantClearances, testGlobs: cfg.verification.testPaths }); }
        catch (e) { return { status: 'failed-to-run' as const, note: `the pull request head could not be checked out or run: ${String((e as Error).message)}` }; }
        finally { rmd(dir, { recursive: true, force: true }); }
      } : undefined;
      // ADR 0017 differential checks (W-37): off unless `verification.differential.enabled` is true in the default-branch config; then only for work whose triage kind is behavior-preserving. Never a silent skip: a missing source or command is said on the card.
      const dcfg = cfg.verification.differential;
      const differentialCheckFn = dcfg.enabled === true ? async (pull: PullInfo) => {
        const cm = (await store.listComments(pull.number)).find((x) => x.body.startsWith(LEDGER_MARK)); const led = cm ? parseLed2(cm.body) : null;
        try { return await differentialCheck({ cfg: dcfg, workKind: led?.facets.workKind as string | undefined, source: str(c.flags, 'source'), base: pull.base, head: pull.head }); }
        catch (e) { return { status: 'unsupported' as const, note: `differential: the check could not run (${String((e as Error).message)}): unsupported is not a pass` }; }
      } : undefined;
      const rcfg = { skills: cfgs.skills, ...lookupCfg, ...(mutationCheck ? { mutationCheck } : {}), ...(differentialCheckFn ? { differentialCheck: differentialCheckFn } : {}), maxAttempts, budgets: budgetsFor(cfg, 'review'), localModels: cfg.runtime.modelPool, expectedModel: cfg.runtime.modelPool[0], familyOf: familyFromConfig(cfg), packetRoot: st.path('review', 'packets'), prior: priorFrom(st), testPaths: cfg.verification.testPaths };
      const caps = { maxItems: cfg.runtime.budgets.maxItems ?? Infinity, starveAfterHours: Infinity, maxFactoryImplementationPrs: cfg.runtime.budgets.maxFactoryImplementationPrs ?? Infinity, openFactoryImplementationPrs: 0 };
      if (!str(c.flags, 'item')) {
        // Bounded scan: finite items and wall time, serial, then exit. Nothing is scheduled, polled or waited on.
        const pick = await eligible(store, { kvFor, cfg: rcfg, only: undefined, maintainers: cfg.maintainers, urgentLabel: cfg.labels.urgent });
        if (c.flags['dry-run']) { const sel = select(pick.cands, caps); return { code: 0, data: { task, outcome: 'proposed', mode: 'dry-run', run: sel.run.map((x) => x.item), pending: sel.deferred, blocked: sel.blocked, skipped: pick.skipped, mutations: 0 }, text: `task review (dry-run): would run ${sel.run.map((x) => '#' + x.item).join(', ') || 'nothing'}; pending ${sel.deferred.length}, blocked ${sel.blocked.length}, skipped ${pick.skipped.length}; no model call, no repository mutation` }; }
        const mr = await modelRun(); if ('refusal' in mr) return mr.refusal; const scanRunner: AgentRunner = mr.runner; const conf = mr.conf;
        const rep = await scanReviews({ maintainers: cfg.maintainers, urgentLabel: cfg.labels.urgent, store, runner: scanRunner, kvFor, cfg: rcfg, caps, wallTimeMs: budgetsFor(cfg).wallTimeMs, stopped: () => ctl.stopped || local.stopped, signal: abort.signal, policyDigest: pol.digest, ...headRepo });
        const recordedItems: Record<number, unknown> = {}; for (const x of rep.completed) if (x.outcome === 'accepted') { const mk = kvFor(x.item).read()?.marker; if (mk) recordedItems[x.item] = await recordAccepted(x.item, mk); }
        mkdirSync(st.path('runs'), { recursive: true, mode: 0o700 }); const file = st.path('runs', `review-scan-${rep.startedAt.replace(/[:.]/g, '-')}.json`); st.writeJson(file, { ...rep, ...harnessOf(scanRunner), ...conf });
        return { code: rep.completed.some((x) => x.outcome === 'rejected') ? 1 : 0, data: { task, outcome: 'scanned', ...rep, ...(Object.keys(recordedItems).length ? { recorded: recordedItems } : {}), runner: scanRunner.name, ...harnessOf(scanRunner), ...conf, reportFile: file }, text: `task review (scan, shadow): ${rep.completed.length} completed (${rep.completed.map((x) => `#${x.item} ${x.outcome}`).join(', ') || 'none'}), ${rep.pending.length} pending, ${rep.blocked.length} blocked, ${rep.skipped.length} skipped${rep.stoppedEarly ? `; ended early: ${rep.stoppedEarly}` : ''}; report ${file}` };
      }
      const item = Number(str(c.flags, 'item')); if (!Number.isInteger(item) || item < 1) return { code: 2, data: { task, outcome: 'refused' }, text: 'run --task review: --item must be a pull request number' };
      const kv = fileKV(st);
      if (c.flags['dry-run']) { const p = await planReview(store, item, kv, maxAttempts); return { code: p.action === 'blocked' ? 4 : 0, data: { task, outcome: 'proposed', mode: 'dry-run', plan: p, mutations: 0 }, text: `task review (dry-run) #${item}: ${p.action}: ${p.why} (attempts ${p.attempts.used} of ${p.attempts.max}); no model call, no repository mutation` }; }
      {   // `/warden review` (a maintainer asked for a full review): drop the local accepted review that predates the request so this head is reviewed again
        const cm = (await store.listComments(item).catch(() => [])).find((x) => x.body.startsWith(LEDGER_MARK)); const led = cm ? parseLed2(cm.body) : null; const rec0 = kv.read(item);
        if (rec0 && mustReviewAgain(led, rec0.marker)) kv.write(item, { ...rec0, marker: null });
      }
      // Live local AI is explicit opt-in (`--runner opencode`): the OpenCode 2.x adapter on a loopback-only model server. Default stays the honest not-ready refusal.
      const mr = await modelRun(); if ('refusal' in mr) return mr.refusal; const runner: AgentRunner = mr.runner; const conf = mr.conf;
      const o = await runReview({ store, item, runner, kv, stopped: () => ctl.stopped || local.stopped, signal: abort.signal, policyDigest: pol.digest, ...headRepo,
        cfg: { skills: cfgs.skills, maxAttempts, budgets: budgetsFor(cfg, 'review'), localModels: cfg.runtime.modelPool, expectedModel: cfg.runtime.modelPool[0], familyOf: familyFromConfig(cfg), packetRoot: st.path('review', 'packets'), prior: priorFrom(st), testPaths: cfg.verification.testPaths, ...(mutationCheck ? { mutationCheck } : {}), ...(differentialCheckFn ? { differentialCheck: differentialCheckFn } : {}), ...lookupCfg } });
      const code = o.kind === 'accepted' || o.kind === 'reused' || o.kind === 'checks-only' ? 0 : o.kind === 'rejected' ? 1 : 4;
      const recorded = o.kind === 'accepted' && o.marker ? await recordAccepted(item, o.marker) : undefined;
      return { code, data: { task, outcome: o.kind, ...o, ...(recorded ? { recorded } : {}), runner: runner.name, ...harnessOf(runner), ...conf }, text: `task review #${item}: ${o.kind.toUpperCase()}: ${o.notice}${recorded ? ` Recorded for the writer (${'opid' in recorded ? recorded.opid : 'not submitted: ' + recorded.error}); run \`warden writer drain\` to apply.` : ''}` };
    }
    const out = await runTask(task, { dryRun: !!c.flags['dry-run'], store, cfg, items: str(c.flags, 'item') ? String(str(c.flags, 'item')).split(',').map(Number) : undefined, skip });
    const protection = { readOnlyStoreEnforced: !!c.flags['dry-run'], globalDryRun: ctl.dryRun ? 'present' : ctl.unknown ? 'unknown' : 'absent', backend: be.name };
    const code = out.outcome === 'proposed' ? 0 : out.outcome === 'unsupported' ? 3 : out.outcome === 'blocked' ? 4 : 2;
    const text = out.outcome === 'proposed'
      ? `task ${out.task} (dry-run): ${out.proposals.length} proposed transition(s), repository mutations: 0\n` + out.proposals.map((p) => `  #${p.item} ${p.kind}: ${p.adopted ? `already adopted (${p.from})` : `(new) -> ${p.to}`} - ${p.reasons.join('; ')}${p.effects.length ? ` [${p.effects.join('; ')}]` : ''}`).join('\n')
        + `\nmutation protection: read-only store enforced; global dry-run control: ${protection.globalDryRun}; backend ${be.name}`
      : `task ${out.task}: ${out.outcome.toUpperCase()}: ${'reason' in out ? out.reason : ''}`;
    return { code, data: { ...out, protection, aborted: abort.signal.aborted }, text };
  } finally { releaseLock?.(); process.removeListener('SIGTERM', onTerm); try { if (existsSync(marker) && JSON.parse(readFileSync(marker, 'utf8')).pid === process.pid) unlinkSync(marker); } catch { /* ignore */ } }
}
void writeFileSync; void LEDGER_MARK; void parseLedger;
