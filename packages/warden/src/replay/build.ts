import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FakeWorld } from '../github/fake.ts';
import { Writer, defaultWriterConfig } from '../writer/writer.ts';
import { makeIntent, encodeLedger, parseLedger, LEDGER_MARK } from '../writer/protocol.ts';
import type { IntentCore } from '../writer/protocol.ts';
import { submit } from '../writer/journal.ts';
import { buildPolicy } from '../config/snapshot.ts';
import type { Orders, WardenConfig } from '../config/load.ts';
import { newLedger } from '../state/model.ts';
import type { Ledger } from '../state/model.ts';
import { runTriage } from '../triage/slice.ts';
import type { TriageRecord } from '../triage/slice.ts';
import type { TriageOutput } from '../triage/schema.ts';
import { runImplement } from '../implement/slice.ts';
import type { ImplConfig, ImplOutcome, ImplRecord, IntentSink, LoopEvent, PrPublisher } from '../implement/slice.ts';
import { runReview } from '../review/slice.ts';
import type { ReviewRecord } from '../review/slice.ts';
import { runChecks, withFiles } from '../verify/executor.ts';
import type { Check, CheckResult } from '../verify/executor.ts';
import type { MutationCfg } from '../verify/mutation.ts';
import { linkDeps, prepareDeps } from '../verify/prepare.ts';
import { cloneBase, copyPaths, git, pushBranch } from '../git/workspace.ts';
import { checkoutInto } from '../lookup/checkout.ts';
import { cloneFileText } from '../lookup/provider.ts';
import { criteriaDigestOf } from '../approvals/criteria.ts';
import { criteriaOf } from '../factory/decision-card.ts';
import { likelyClasses } from '../factory/design-card.ts';
import type { AgentRunner, Budgets } from '../runner/agent-runner.ts';
import { skillRecords } from '../skills/skills.ts';
import type { SkillOffers, SkillRecord } from '../skills/skills.ts';
import type { CaseComment } from './replay.ts';
import type { ReplayRecorder, TraceLink } from './trace.ts';
import { iso } from '../util.ts';

/** Build replay (owner direction 2026-12-14; ADR 0014, 0016, 0005): each case is a PAST ISSUE taken at the commit before its real fix. Warden runs its own pipeline on it,
 *  exactly the live code: Triage reads the issue and the repository at that commit and says what kind of work it is; a bug or a feature goes to Implement (a test session,
 *  frozen tests, a fix session, the executor's verify-and-continue loop); the patch Implement produced is reviewed by the live Review. The case is then judged by the
 *  REAL fix's own tests, held back from every session as hidden checks: copied onto Warden's patch and run by the trusted executor. Nothing is matched by line number.
 *  The hidden tests are first checked to be a real oracle for the case (they fail at the base and pass at the real fix); a case whose tests are not is not counted.
 *  Repository facts (how to install dependencies, how to run some test files) come from the set's `repo` block, never from code here. */
export interface BuildRepo {
  /** Runs the named test files; its arguments carry `{files}` (see `withFiles`). The loop runs it on the frozen tests and the scoring runs it on the hidden ones. */
  testFiles: Check;
  /** Further checks the loop also runs on every turn (lint, a build). */
  checks?: Check[];
  /** Test paths as the repository names them (verification.testPaths); absent: Warden's defaults. */
  testPaths?: string[];
  /** ADR 0016 mutation on the changed lines (`verification.mutation`). Absent: not run. */
  mutation?: MutationCfg;
}
export interface BuildCase { id: string; kind: 'build'; issue: number; title: string; body: string; labels?: string[]; comments?: CaseComment[];
  /** The commit before the real fix (the fix's first parent) and the real fix. */ base: string; fix: string;
  /** Every test file the real fix added or changed (tests and their fixtures): copied onto the candidate as the hidden checks. */ hidden: string[];
  /** The hidden files the test check runs (its `{files}`). Absent: all of `hidden`. */ run?: string[]; /** Why a curated subset was selected. */ runReason?: string }
export interface BuildSet { name: string; curatedBy: string; kind: 'build'; repo: BuildRepo; cases: BuildCase[] }

export interface OracleCheck { id: string; exit: number | null; timedOut: boolean; outputTail: string }
export interface BuildSession { task: string; phase?: string; modelTurns: number; toolCalls: number; wallMs: number; outcome: string; budgetHit?: string; skillsOffered?: SkillRecord[]; skillsLoaded?: string[] }
export interface BuildResult { id: string; issue: number;
  oracle: { base: 'fail' | 'pass' | 'error'; fix: 'pass' | 'fail' | 'error'; valid: boolean; why?: string; run?: string[]; runReason?: string;
    /** What each side's test check printed, so an oracle that does not hold says why (the environment, not the case, is often the cause). */
    checks?: { base: OracleCheck[]; fix: OracleCheck[] } };
  triage?: { outcome: string; kind?: string; result?: string; workKind?: string; reason?: string };
  implement?: { outcome: string; reason?: string; notice: string; attempts: number; candidate?: string; changed?: string[]; loops?: LoopEvent[] };
  hidden?: { pass: boolean; checks: Array<{ id: string; exit: number | null; timedOut: boolean; outputTail: string }> };
  review?: { outcome: string; verdict?: string; findings: number; bySeverity: Record<string, number>; reason?: string };
  /** passed: the hidden tests pass on Warden's patch. not-built: the pipeline stopped before a patch (see triage/implement). not-counted: the oracle did not hold. */
  verdict: 'passed' | 'failed' | 'not-built' | 'not-counted';
  sessions: BuildSession[]; trace?: TraceLink; wallMs: number }
export interface BuildReport { set: string; curatedBy: string; cases: number; counted: number; built: number; passed: number; results: BuildResult[]; notes: string[] }

export interface BuildOpts {
  runner: AgentRunner; lookupClone: string; cfg: WardenConfig; skills?: SkillOffers; localModels: string[];
  budgets: { triage: Budgets; implement: Budgets; review: Budgets };
  /** Where dependency installs are cached; readable inside the boundary. */ depsCache: string;
  workRoot?: string; stopped?: () => boolean | Promise<boolean>; signal?: AbortSignal; clock?: () => number;
  onCase?: (r: BuildResult, i: number, n: number) => void; onStage?: (id: string, stage: string) => void;
  record?: ReplayRecorder;
  /** Implement attempts per case. Unset means no cap; the number made is recorded per case. */
  implementAttempts?: number;
  /** Test seams. */ install?: (dir: string) => void; harness?: string
}

const FACTORY = 'warden-factory'; const WRITER_ID = 'warden-writer'; const SUBMITTER = 'warden-submit';
const tail = (r: CheckResult) => r.outputTail.slice(-4000);

/** The work kind Implement builds from an accepted triage (Tom 2026-12-14: read the issue, diagnose fix or feature, branch). A bug Triage calls likely is a fix; a feature
 *  or enhancement is a build; anything else (a question, needs-info, not-actionable, an escalation) stops at Triage, as it would live. */
export function workKindFromTriage(t: Pick<TriageOutput, 'kind' | 'outcome'>): 'bug' | 'feature' | 'enhancement' | null {
  if (t.outcome === 'likely-bug') return 'bug';
  if (t.outcome === 'feature-proposal' || t.kind === 'feature' || t.kind === 'enhancement') return t.kind === 'enhancement' ? 'enhancement' : 'feature';
  return null;
}

export function validateBuildSet(s: unknown): string | null {
  const x = s as Partial<BuildSet>; if (!x || x.kind !== 'build' || !Array.isArray(x.cases)) return 'a build set has kind "build" and a cases array';
  if (!x.repo?.testFiles?.command || !Array.isArray(x.repo.testFiles.args)) return 'repo.testFiles (a check whose arguments carry {files}) is required';
  if (!x.repo.testFiles.args.some((a) => a.includes('{files}'))) return 'repo.testFiles must name the test files it runs with {files}';
  for (const c of x.cases) {
    if (!c.id || c.kind !== 'build' || !/^[0-9a-f]{40}$/.test(c.base ?? '') || !/^[0-9a-f]{40}$/.test(c.fix ?? '')) return `case ${c?.id ?? '?'}: id, kind "build", and full base and fix commits are required`;
    if (!Array.isArray(c.hidden) || !c.hidden.length) return `case ${c.id}: the real fix changed no test file, so there is nothing to judge it by`;
    if ([...c.hidden, ...(c.run ?? [])].some((p) => p.startsWith('/') || p.split('/').includes('..'))) return `case ${c.id}: hidden test paths must be relative to the repository`;
    if (c.run && (!c.run.length || c.run.some((p) => !c.hidden.includes(p)))) return `case ${c.id}: the files it runs must be hidden files of the case`;
    if (c.runReason !== undefined && (!c.run || typeof c.runReason !== 'string' || !c.runReason.trim())) return `case ${c.id}: runReason requires a run selection and a non-empty reason`;
  }
  return null;
}

export async function runBuildReplay(set: BuildSet, o: BuildOpts): Promise<BuildReport> {
  const bad = validateBuildSet(set); if (bad) throw new Error(bad);
  const base = o.workRoot ?? tmpdir(); mkdirSync(base, { recursive: true, mode: 0o700 }); const root = mkdtempSync(join(base, 'warden-build-')); mkdirSync(o.depsCache, { recursive: true, mode: 0o700 });
  const results: BuildResult[] = []; const notes: string[] = []; const now = o.clock ?? Date.now;
  // Candidates are kept in a scratch repository that borrows the lookup clone's objects, so the lookup clone itself is never written.
  const scratch = join(root, 'candidates.git'); git(null, ['init', '-q', '--bare', scratch]); writeFileSync(join(scratch, 'objects', 'info', 'alternates'), `${join(gitDir(o.lookupClone), 'objects')}\n`);
  const deps = new Map<string, ReturnType<typeof prepareDeps>>();
  const prepFor = (base: string) => { if (!deps.has(base)) { const d = prepareDeps(o.lookupClone, base, { root: o.depsCache, install: o.install }); deps.set(base, d); if (!notes.includes(d.note)) notes.push(d.note); } const d = deps.get(base)!; return (dir: string) => { if (d.prep) linkDeps(dir, d.prep); }; };
  const readonlyPaths = [o.depsCache];
  const checksOf = (files: string[]) => withFiles([set.repo.testFiles], files);
  const run = (ws: string, rev: string, files: string[]) => runChecks({ workspace: ws, revision: rev, checks: checksOf(files), readonlyPaths });
  const failed = (r: CheckResult[]) => r.some((x) => x.code !== 0 || x.timedOut);
  try {
    for (const [i, c] of set.cases.entries()) {
      const t0 = now(); const sessions: BuildSession[] = []; const dir = join(root, c.id); mkdirSync(dir, { recursive: true });
      const res: BuildResult = { id: c.id, issue: c.issue, oracle: { base: 'error', fix: 'error', valid: false, run: [...(c.run ?? c.hidden)], ...(c.runReason ? { runReason: c.runReason } : {}) }, verdict: 'not-counted', sessions, wallMs: 0 };
      const done = () => { if (sessions.length) res.trace = o.record?.endCase(); res.wallMs = now() - t0; results.push(res); o.onCase?.(res, i + 1, set.cases.length); rmSync(dir, { recursive: true, force: true }); };
      if (await o.stopped?.() || o.signal?.aborted) { res.oracle.why = 'not run: stopped'; done(); continue; }
      if (!deps.has(c.base)) o.onStage?.(c.id, 'dependencies'); const prepare = prepFor(c.base); const runs = c.run ?? c.hidden;
      // 1. The oracle. Base with ONLY the real fix's tests: they must fail. The real fix: they must pass.
      o.onStage?.(c.id, 'oracle');
      try {
        const fixWs = join(dir, 'fix'); cloneBase(o.lookupClone, fixWs, c.fix); prepare(fixWs);
        const baseWs = join(dir, 'oracle-base'); cloneBase(o.lookupClone, baseWs, c.base); prepare(baseWs); copyPaths(fixWs, baseWs, c.hidden);
        const atBase = await run(baseWs, 'base+hidden-tests', runs); const atFix = await run(fixWs, 'fix', runs);
        const keep = (rs: CheckResult[]): OracleCheck[] => rs.map((x) => ({ id: x.id, exit: x.code, timedOut: x.timedOut, outputTail: tail(x) }));
        res.oracle.base = failed(atBase) ? 'fail' : 'pass'; res.oracle.fix = failed(atFix) ? 'fail' : 'pass'; res.oracle.checks = { base: keep(atBase), fix: keep(atFix) };
      } catch (e) { res.oracle.why = `the oracle could not run: ${(e as Error).message}`; done(); continue; }
      res.oracle.valid = res.oracle.base === 'fail' && res.oracle.fix === 'pass';
      if (!res.oracle.valid) { res.oracle.why = res.oracle.base === 'pass' ? 'the real fix\'s tests already pass at the base' : 'the real fix\'s tests do not pass at the real fix'; done(); continue; }
      res.verdict = 'not-built';
      // Fetch only the base and its ancestors: the lookup clone also contains the future fix and must never be the model's Git object store.
      const baseRepo = join(dir, 'base.git'); git(null, ['init', '-q', '--bare', baseRepo]);
      git(baseRepo, ['fetch', '-q', '--no-tags', '--no-recurse-submodules', o.lookupClone, c.base]);
      git(baseRepo, ['update-ref', 'refs/heads/replay-base', c.base]);
      if (git(baseRepo, ['cat-file', '-t', c.fix], { allowFail: true }).trim()) throw new Error(`issue #${c.issue}: historical fix is reachable in the base-only repository`);
      o.record?.beginCase(c.id, c.kind);
      // 2. A simulated repository holding only this issue, with the live writer applying every state change.
      const world = new FakeWorld(); world.clock = Date.parse('2026-01-01T00:00:00Z');
      const inbox = world.addIssue({ title: 'warden-inbox' }); const control = world.addIssue({ title: 'warden-control' });
      const orders: Orders = { schemaVersion: 1, programs: [{ name: 'replay-build', tasks: ['implement'], decision: 'allow', scope: { kinds: ['bug', 'feature', 'enhancement'], origins: ['factory'] } }] };
      const policy = buildPolicy(o.cfg, orders);
      const writer = () => new Writer(world.view(WRITER_ID), defaultWriterConfig({ repository: o.cfg.repository, inboxIssue: inbox, controlIssue: control, policy, submitters: [SUBMITTER], writerIdentities: [WRITER_ID], leaseTtlMs: 5000, leaseWaitMs: 2000, fenceMarginMs: 500, assignable: (login) => login === FACTORY }));
      const n = world.addIssue({ title: c.title, body: c.body, author: 'reporter', labels: [...(c.labels ?? [])] });
      for (const m of c.comments ?? []) { world.clock = Date.parse(m.createdAt); await world.view(m.author).createComment(n, m.body); } world.clock = Date.parse('2026-01-01T00:00:00Z');
      const runner = recording(o.runner, sessions, (x) => o.onStage?.(c.id, `session ${sessions.length} ${x.task} ${x.outcome} ${Math.round(x.wallMs / 1000)}s`), o.record);
      const reviewish = { patchOnly: false, maxAttempts: Infinity, localModels: o.localModels, expectedModel: o.localModels[0], ...(o.skills ? { skills: o.skills } : {}) };
      // 3. Triage at the base, with the repository at that commit.
      o.onStage?.(c.id, 'triage');
      let trec: TriageRecord | null = null;
      const triageOnce = () => runTriage({ store: world.view('operator'), item: n, runner, cfg: { ...reviewish, budgets: o.budgets.triage, packetRoot: join(dir, 'packets') }, kv: { read: () => trec, write: (_i, x) => { trec = JSON.parse(JSON.stringify(x)); } }, stopped: () => o.stopped?.() ?? false, signal: o.signal, clock: Date.now, readonlyPaths, context: (d) => { checkoutInto(o.lookupClone, c.base, d); prepare(d); } });
      let tr = await triageOnce();
      while (tr.kind === 'rejected' && !o.signal?.aborted) tr = await triageOnce();
      const t = tr.marker?.output; const wk = t ? workKindFromTriage(t) : null;
      res.triage = { outcome: tr.kind, ...(t ? { kind: t.kind, result: t.outcome } : {}), ...(wk ? { workKind: wk } : {}), ...(tr.reason ? { reason: tr.reason } : {}) };
      if (!t || !wk) { done(); continue; }
      // 4. The ledger as the live intake and the maintainer's answers would leave it. The historical fix stands in for the maintainer's go-ahead: replay standing order
      //    `replay-build` allows Implement; a feature's approved criteria are the issue's own acceptance section (else Triage's proposed acceptance); a boundary class the
      //    issue text names is answered `proceed`. Every stand-in is marked `replay-historical`.
      const l = newLedger(o.cfg.repository, n, 'issue'); l.state = 'ready'; l.facets = { workKind: wk, risk: t.risk && t.risk !== 'uncertain' ? t.risk : 'uncertain' };
      if (wk !== 'bug') { const crit = criteriaOf(c.body); const text = (crit.length ? crit : t.proposal?.acceptance ?? []).join('\n'); l.evidence = { ...l.evidence, criteriaText: text, criteriaDigest: criteriaDigestOf(text) };
        l.approvals = { 'replay-historical': { id: 'replay-historical', type: 'feature-design', action: 'feature-scope', binding: { revision: criteriaDigestOf(text), policyDigest: '', evidenceDigest: '' }, bindingDigest: 'replay-historical', requestedBy: 'replay', requestedAt: iso(world.now()), expiresAt: null, status: 'approved', decidedBy: 'replay-historical' } as never }; }
      const classes = likelyClasses({ title: c.title, body: c.body }, o.cfg.boundaries.classes); if (classes.length) l.designDecisions = Object.fromEntries(classes.map((x) => [x.class, { pick: 'proceed' as const, by: 'replay-historical', at: iso(world.now()) }]));
      await world.view(WRITER_ID).createComment(n, encodeLedger(l));
      const intents: IntentSink = { async submit(it: IntentCore) { const x = makeIntent(it); await submit(world.view(SUBMITTER), inbox, x, null); await writer().drain(); return { opid: x.opid }; },
        async confirmClaim(item) { const led = await ledgerOf(world, item); return led?.owner?.kind === 'factory'; } };
      // 5. Implement, the live code. The candidate goes to the scratch repository, never anywhere else.
      let candidate: string | undefined; let branch: string | undefined;
      const publisher: PrPublisher = { async open(p) { pushBranch(p.workspace, scratch, p.branch); candidate = p.sha; branch = p.branch; return { number: null, url: `replay://${c.id}/${p.branch}` }; } };
      const icfg: ImplConfig = { repository: o.cfg.repository, source: baseRepo, baseSha: c.base, factoryLogins: [FACTORY], factoryAuthor: { name: FACTORY, email: `${FACTORY}@users.noreply.invalid` },
        model: o.localModels[0], harness: o.harness ?? 'opencode', maxFactoryPrs: Infinity, maxAttempts: Infinity, maxLaunchRetries: Infinity, budgets: o.budgets.implement, localModels: o.localModels,
        ...(o.skills ? { skills: o.skills } : {}), workRoot: join(dir, 'work'), checks: [set.repo.testFiles, ...(set.repo.checks ?? [])], readonlyPaths, ...(set.repo.testPaths ? { testPaths: set.repo.testPaths } : {}),
        loopTurns: o.cfg.verification.loopTurns ?? Infinity, observeLoopsOnly: true, ...(set.repo.mutation ? { mutation: set.repo.mutation } : {}), boundaries: o.cfg.boundaries.classes, prepare };
      let irec: ImplRecord | null = null; let io: ImplOutcome; let attempts = 0;
      o.onStage?.(c.id, 'implement');
      do { attempts++; o.onStage?.(c.id, `implement attempt ${attempts}`); io = await runImplement({ store: world.view('operator'), item: n, policy, cfg: icfg, runner, kv: { read: () => (irec ? JSON.parse(JSON.stringify(irec)) : null), write: (_i, x) => { irec = JSON.parse(JSON.stringify(x)); } }, publisher, intents, stopped: () => o.stopped?.() ?? false, signal: o.signal }); }
      while ((io.kind === 'rejected' || io.kind === 'insufficient-evidence') && !candidate && attempts < (o.implementAttempts ?? Infinity) && !o.signal?.aborted && !(await o.stopped?.()));
      const observedLoops = (irec as ImplRecord | null)?.loops;
      res.implement = { outcome: io.kind, notice: io.notice, attempts, ...(io.reason ? { reason: io.reason } : {}), ...(candidate ? { candidate } : {}), ...(observedLoops?.length ? { loops: observedLoops } : {}) };
      if (!candidate) { done(); continue; }
      res.implement.changed = git(scratch, ['diff', '--name-only', c.base, candidate]).split('\n').filter(Boolean);
      // 6. Score: the real fix's tests, held back from every session, copied onto Warden's patch and run by the executor.
      o.onStage?.(c.id, 'hidden-tests');
      const candWs = join(dir, 'candidate'); cloneBase(scratch, candWs, candidate); prepare(candWs); copyPaths(join(dir, 'fix'), candWs, c.hidden);
      const hidden = await run(candWs, 'candidate+hidden-tests', runs);
      res.hidden = { pass: !failed(hidden), checks: hidden.map((x) => ({ id: x.id, exit: x.code, timedOut: x.timedOut, outputTail: tail(x) })) };
      res.verdict = res.hidden.pass ? 'passed' : 'failed';
      // 7. The live Review on Warden's own patch (reported beside the score: it does not change the verdict).
      o.onStage?.(c.id, 'review');
      try {
        const files = res.implement.changed.map((p) => ({ path: p, status: 'modified', patch: git(scratch, ['diff', c.base, candidate!, '--', p]) }));
        const pr = world.addIssue({ isPr: true, title: `Fix #${n}: ${c.title}`, author: FACTORY }); world.issues.get(pr)!.pull = { head: candidate, headRef: branch!, base: c.base, ci: 'passing', files };
        let rrec: ReviewRecord | null = null; const once = () => runReview({ store: world.view('operator'), item: pr, runner, cfg: { ...reviewish, budgets: o.budgets.review, packetRoot: join(dir, 'review'), fileText: cloneFileText(scratch) }, kv: { read: () => rrec, write: (_i, x) => { rrec = JSON.parse(JSON.stringify(x)); } }, stopped: () => o.stopped?.() ?? false, signal: o.signal, clock: Date.now, readonlyPaths, context: (d: string, pull: { head: string }) => { checkoutInto(scratch, pull.head, d); prepare(d); }, contextAt: 'head', requireContext: true });
        let r = await once(); while (r.kind === 'rejected' && !o.signal?.aborted) r = await once();
        const f = r.marker?.findings ?? []; const bySeverity: Record<string, number> = {}; for (const x of f) bySeverity[x.severity] = (bySeverity[x.severity] ?? 0) + 1;
        res.review = { outcome: r.kind, ...(r.marker ? { verdict: String(r.marker.verdict) } : {}), findings: f.length, bySeverity, ...(r.reason ? { reason: r.reason } : {}) };
      } catch (e) { res.review = { outcome: 'error', findings: 0, bySeverity: {}, reason: (e as Error).message }; }
      done();
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
  const counted = results.filter((r) => r.oracle.valid); const built = counted.filter((r) => r.hidden); const passed = built.filter((r) => r.hidden!.pass);
  return { set: set.name, curatedBy: set.curatedBy, cases: set.cases.length, counted: counted.length, built: built.length, passed: passed.length, results, notes };
}

const gitDir = (clone: string) => { const d = git(clone, ['rev-parse', '--absolute-git-dir']).trim(); return d; };
const ledgerOf = async (w: FakeWorld, n: number): Promise<Ledger | null> => { const c = (await w.view('x').listComments(n)).find((x) => x.body.startsWith(LEDGER_MARK)); return c ? parseLedger(c.body) : null; };

/** The runner every stage uses, recording each session's measured use (no caps: the numbers are what limits would later be set from) and reporting each finished session as progress. */
function recording(r: AgentRunner, out: BuildSession[], done?: (s: BuildSession) => void, record?: ReplayRecorder): AgentRunner {
  return { name: r.name, pinnedVersion: r.pinnedVersion, get observedVersion() { return r.observedVersion; }, get contextWindow() { return r.contextWindow; }, reportProblem: (p) => r.reportProblem?.(p), preflight: () => r.preflight(),
    get supportsEffortOverride() { return (r as { supportsEffortOverride?: boolean }).supportsEffortOverride ?? false; },
    run: async (req, signal, mon) => { const x = await r.run(req, signal, mon); out.push({ task: req.task, modelTurns: mon.modelTurns, toolCalls: mon.toolCalls, wallMs: x.usage.wallMs, outcome: mon.exceeded ? (mon.kind ?? 'budget-exhausted') : x.outcome, ...(mon.exceeded ? { budgetHit: mon.exceeded } : {}), ...(req.skills?.length ? { skillsOffered: skillRecords(req.skills) } : {}), ...(x.skillsLoaded ? { skillsLoaded: x.skillsLoaded } : {}) }); record?.attemptEnd({ kind: out[out.length - 1].outcome, task: req.task, ...(x.reason ? { reason: x.reason } : {}) }); done?.(out[out.length - 1]); return x; } } as AgentRunner;
}
