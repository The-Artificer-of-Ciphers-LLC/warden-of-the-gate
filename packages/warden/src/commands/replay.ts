import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { ReplayTraceRecorder, traceSummaryLines } from '../replay/trace.ts';
import type { TraceLink } from '../replay/trace.ts';
import { budgetsFor, loadConfigs, modelLimits, openStorage, profileOptions, promptChars, str } from './common.ts';
import { configurationKey, configurationKeyText } from '../config/profile.ts';
import { skillRecords, skillSetDigest } from '../skills/skills.ts';
import type { Ctx, Result } from './common.ts';
import { readLocalStop } from '../control/stop.ts';
import { classifyBaseURL, OpenCodeRunner } from '../runner/opencode.ts';
import { NotReadyRunner } from '../runner/agent-runner.ts';
import { emitDeprecations, identityOfPrep, modelUrlFlag, noIdentityLine, prepareModel } from './model-endpoint.ts';
import type { ModelPrep } from './model-endpoint.ts';
import { outageOf, withOutageReport } from '../runner/forwarder.ts';
import { countedWithOutage, splitByOutage } from '../runner/environment-problem.ts';
import type { EnvironmentProblemKind } from '../runner/environment-problem.ts';
import type { Forwarder } from '../runner/forwarder.ts';
import type { AgentRunner } from '../runner/agent-runner.ts';
import { runReplay, validateCases, validateSet } from '../replay/replay.ts';
import type { CaseValidation, ReplaySet } from '../replay/replay.ts';
import { SESSION_ATTEMPTS } from '../config/defaults.ts';
import { runBuildReplay, validateBuildSet } from '../replay/build.ts';
import type { BuildReport, BuildSet } from '../replay/build.ts';
import { disputeLine, readDisputeTrial } from '../implement/dispute-trial.ts';

/** `warden replay --set FILE [--runner opencode] [--validate-only] [--split dev|holdout] [--lookup-clone DIR] [--context-pack] [--context-chars N] [--orientation]`: replay a maintainer-curated set against the local model in a SIMULATED repository and print a
 *  measured report plus a qualification verdict. It never touches GitHub and never activates anything. */
export async function replay(c: Ctx): Promise<Result> {
  const forwarders: Forwarder[] = [];   // W-67: stopped when the command ends; requests they could not pass on are reported as an endpoint outage
  const flags: string[] = [];   // W-61 (#121): lines for the maintainer that the report text ends with (an endpoint that reports no identity)
  try { const r0 = await replayCommand(c, forwarders, flags); const reports = splitByOutage(((r0.data.results ?? []) as Array<{ environmentProblems?: Array<{ kind: EnvironmentProblemKind; detail: string }> }>).flatMap((x) => x.environmentProblems ?? []), true).withOutage;   // counted with the outage when there is one (ADR 0036 d4)
    const r = withOutageReport(r0, forwarders, reports); return flags.length ? { ...r, text: `${r.text}\n${flags.join('\n')}` } : r; } finally { await Promise.all(forwarders.map((f) => f.stop())); }
}
async function replayCommand(c: Ctx, forwarders: Forwarder[], flags: string[]): Promise<Result> {
  emitDeprecations(c);
  const backend = str(c.flags, 'inference-backend') ?? 'mlx-serve';
  if (backend !== 'mlx-serve' && backend !== 'broker') return { code: 2, data: {}, text: 'replay: --inference-backend must be mlx-serve or broker' };
  const brokerURL = str(c.flags, 'model-url');
  const modelID = str(c.flags, 'model-id');
  let upstream: string | undefined;
  if (backend === 'broker' && !c.flags['validate-only']) {
    if (str(c.flags, 'runner') !== 'opencode' || !brokerURL || !classifyBaseURL(brokerURL).local || !modelID || !c.env.WARDEN_REPLAY_UPSTREAM) {
      return { code: 2, data: {}, text: 'replay: broker requires --runner opencode, a loopback --model-url, --model-id and WARDEN_REPLAY_UPSTREAM' };
    }
    try {
      const u = new URL(c.env.WARDEN_REPLAY_UPSTREAM);
      if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash) throw new Error('invalid');
      upstream = u.origin;
    } catch { return { code: 2, data: {}, text: 'replay: WARDEN_REPLAY_UPSTREAM must be an HTTPS URL without userinfo, query or fragment' }; }
  }
  const file = str(c.flags, 'set'); if (!file || !existsSync(file)) return { code: 2, data: {}, text: 'replay: --set FILE (a replay set JSON) is required' };
  let set: ReplaySet; try { set = JSON.parse(readFileSync(file, 'utf8')) as ReplaySet; } catch (e) { return { code: 2, data: {}, text: `replay: the set is not valid JSON: ${(e as Error).message}` }; }
  // A build set (kind "build"): past issues run through Triage, Implement and Review, judged by the real fix's hidden tests (src/replay/build.ts).
  const build = (set as { kind?: string }).kind === 'build' ? (set as unknown as BuildSet) : null;
  if (build) { const why = validateBuildSet(build); if (why) return { code: 2, data: { problem: why }, text: `replay: invalid build set: ${why}` };
    if (c.flags['validate-only']) return { code: 0, data: { name: build.name, cases: build.cases.length }, text: `replay: build set "${build.name}": ${build.cases.length} case(s); each case's oracle is checked when it runs` };
    if (!str(c.flags, 'lookup-clone')) return { code: 2, data: {}, text: 'replay: a build set needs --lookup-clone DIR (a local clone holding every base and fix commit)' }; }
  const bad = build ? null : validateSet(set); if (bad) return { code: 2, data: { problem: bad }, text: `replay: invalid set: ${bad}` };
  // `--split dev|holdout`: a stable half of the cases (by hash of the case id) for TUNING. A half never reaches the qualification size, so it can never qualify: the
  // honest number comes only from the untouched holdout, run once after tuning.
  const split = str(c.flags, 'split');
  if (split) {
    if (split !== 'dev' && split !== 'holdout') return { code: 2, data: {}, text: 'replay: --split must be dev or holdout' };
    const half = (id: string) => (createHash('sha256').update(id).digest()[0] & 1) === 0 ? 'dev' : 'holdout';
    set = { ...set, name: `${set.name} [${split}]`, cases: set.cases.filter((x) => half(x.id) === split) };
  }
  if (c.flags['validate-only']) {
    const validation = validateCases(set, str(c.flags, 'lookup-clone'));
    const rejected = validation.filter((v) => v.checks.some((check) => check.status === 'fail'));
    const unverified = validation.filter((v) => v.checks.some((check) => check.check === 'episode_determinism' && check.status === 'not-applicable'));
    return { code: rejected.length ? 2 : 0, data: { name: set.name, cases: set.cases.length, synthetic: !!set.synthetic, validation, rejected }, text: `replay: set "${set.name}": ${set.cases.length - rejected.length} counted, ${rejected.length} rejected${unverified.length ? `; ${unverified.length} case(s) have unverified named revisions` : ''}${rejectedLines(rejected)}` };
  }
  const cfgs = loadConfigs(c); if (!('warden' in cfgs)) return { code: 1, data: { errors: cfgs.errors }, text: 'replay: configuration invalid:\n' + cfgs.errors.join('\n') };
  const cfg = cfgs.warden; let st; try { st = openStorage(c, cfg.repository); } catch (e) { return { code: 4, data: { outcome: 'blocked' }, text: `replay blocked: ${(e as Error).message}` }; }
  const local = readLocalStop(st); if (local.stopped) return { code: 4, data: { outcome: 'blocked', reason: 'local stop in force' }, text: 'replay blocked: local stop in force' };
  // `--lookup-clone DIR`: a local clone holding every case's revision; review defaults to whole-file inlining, with the head snapshot available under ./repo.
  // `--context-pack` adds the ADR 0013 context pack as well (off by default since PR 187).
  const lookupClone = str(c.flags, 'lookup-clone'); if (lookupClone && !existsSync(lookupClone)) return { code: 2, data: {}, text: `replay: --lookup-clone ${lookupClone} does not exist` };
  // Tools are on by default, as in live runs: with a lookup clone every case gets its repository checkout and a missing revision fails the case, never degrades it. `--patch-only` is the explicit
  // opt-out for comparison with the old patch-only mode (review `read` on the packet, triage no tools); it contradicts `--require-repo-context`.
  const patchOnly = !!c.flags['patch-only'];
  if (patchOnly && c.flags['require-repo-context']) return { code: 2, data: {}, text: 'replay: --patch-only contradicts --require-repo-context' };
  const requireRepoContext = !patchOnly && !!lookupClone;
  const fileInput = str(c.flags, 'file-input') ?? 'inline';
  if (fileInput !== 'inline' && fileInput !== 'reference') return { code: 2, data: {}, text: 'replay: --file-input must be inline or reference' };
  if (fileInput === 'reference' && (!lookupClone || !requireRepoContext)) return { code: 2, data: {}, text: 'replay: reference input requires --lookup-clone and cannot be combined with --patch-only' };
  const compaction = str(c.flags, 'compaction') ?? 'auto';
  if (compaction !== 'auto' && compaction !== 'off') return { code: 2, data: {}, text: 'replay: --compaction must be auto or off' };
  const contextChars = str(c.flags, 'context-chars') ? Number(str(c.flags, 'context-chars')) : undefined;
  if (contextChars !== undefined && !(Number.isInteger(contextChars) && contextChars >= 0)) return { code: 2, data: {}, text: 'replay: --context-chars must be a non-negative integer' };
  const selectedModel = backend === 'broker' ? modelID! : cfg.runtime.modelPool[0];
  // The endpoint is chosen through the registry and checked once against its API style before any case runs (the broker path is a separate, experimental route and keeps its own checks).
  let baseURL = modelUrlFlag(c.flags); let conf: Record<string, unknown> = {}; let via: Pick<Extract<ModelPrep, { ok: true }>, 'apiStyle' | 'endpoint'> | undefined;
  if (backend === 'mlx-serve' && str(c.flags, 'runner') === 'opencode') { const g = await prepareModel(c, cfg, 'replay'); if (!g.ok) return g.result; if (g.forwarder) forwarders.push(g.forwarder); baseURL = g.baseURL; via = { apiStyle: g.apiStyle, endpoint: g.endpoint };
    // W-67: the report names the endpoint every session of this replay ran on, in the words provenance uses (a `local` tier is recorded `local-unverified`), and whether the forwarder stood in front of it.
    conf = { conformance: g.conformance, endpoint: { endpointId: g.endpoint.id, tier: g.endpoint.tier === 'local' ? 'local-unverified' : g.endpoint.tier, endpoint: g.endpoint.host, apiStyle: g.apiStyle, model: g.model, forwarder: !!g.forwarder, identity: { ...(g.conformance.identity?.version !== undefined ? { version: g.conformance.identity.version } : {}), source: g.conformance.identity?.source ?? 'none' } } }; const nid = noIdentityLine(identityOfPrep(g)); if (nid) flags.push(nid); }
  // #112: every case's prompts, replies and per-attempt rejection reasons go to files beside the report (instance storage, outside the repository); the report links them.
  const stamp = new Date(c.now()).toISOString().replace(/[:.]/g, '-'); const traceName = `trace-${stamp}`; const recorder = new ReplayTraceRecorder(st.path('replay', traceName));
  const runner: AgentRunner = str(c.flags, 'runner') === 'opencode' ? new OpenCodeRunner({ modelId: selectedModel, baseURL, ...(via ?? {}), trace: recorder.sink, ...(backend === 'mlx-serve' ? profileOptions(cfg, selectedModel, c.flags) : { ...modelLimits(c.flags), replayBroker: { endpoint: upstream! } }), maxPromptChars: promptChars(c.flags), ...(str(c.flags, 'compaction') === 'off' ? { autoCompact: false } : {}), ...(str(c.flags, 'window-guard') ? { windowGuard: Number(str(c.flags, 'window-guard')) } : {}), ...(str(c.flags, 'context-limit') ? { contextLimit: Number(str(c.flags, 'context-limit')) } : {}), ...(str(c.flags, 'output-limit') ? { outputLimit: Number(str(c.flags, 'output-limit')) } : {}) }) : new NotReadyRunner();
  // `--context-repo PATH --bases FILE`: a LOCAL git checkout plus {caseId: baseSha}. Each PR case gets a read-only snapshot of that repo at the PR's base (git archive: no network).
  const ctxRepo = str(c.flags, 'context-repo'); const basesFile = str(c.flags, 'bases');
  if (ctxRepo && basesFile) { const bases = JSON.parse(readFileSync(basesFile, 'utf8')) as Record<string, string>; set = { ...set, cases: set.cases.map((x) => (x.kind === 'review' && bases[x.id] ? { ...x, base: bases[x.id] } : x)) }; }
  const contextFor = ctxRepo && basesFile ? (base: string, dest: string) => { if (!/^[0-9a-f]{40}$/.test(base)) throw new Error('bad base'); mkdirSync(dest, { recursive: true }); const tar = execFileSync('git', ['-C', ctxRepo, 'archive', '--format=tar', base], { maxBuffer: Infinity}); execFileSync('tar', ['-x', '-C', dest], { input: tar }); } : undefined;
  // `--max-turns` and `--max-wall-seconds` override every task's budget for this replay only.
  const over = (b: { maxToolCalls: number; maxModelTurns: number; wallTimeMs: number }) => ({ ...b, ...(str(c.flags, 'max-turns') ? { maxModelTurns: Number(str(c.flags, 'max-turns')) } : {}), ...(str(c.flags, 'max-wall-seconds') ? { wallTimeMs: Number(str(c.flags, 'max-wall-seconds')) * 1000 } : {}) });
  const taskBudgets = { review: over(budgetsFor(cfg, 'review')), triage: over(budgetsFor(cfg, 'triage')) };
  if (build) return buildCommand(c, build, { cfg, cfgs, st, runner, stamp, lookupClone: lookupClone!, ...(str(c.flags, 'runner') === 'opencode' ? { record: recorder, traceName } : {}), budgets: { triage: over(budgetsFor(cfg, 'triage')), implement: over(budgetsFor(cfg, 'implement')), review: over(budgetsFor(cfg, 'review')) } });
  const rep = await runReplay(set, { skills: cfgs.skills, record: recorder, uncertain: { option: cfg.review.uncertainFindings, minConfidence: cfg.review.minConfidence }, lookupClone, patchOnly, requireRepoContext, fileInput, contextPack: !!c.flags['context-pack'], orientation: !!c.flags['orientation'], maxContextChars: contextChars, maxPromptChars: promptChars(c.flags), runner, contextFor, localModels: backend === 'broker' ? [selectedModel] : cfg.runtime.modelPool, budgets: taskBudgets.review, taskBudgets, stopped: () => readLocalStop(st).stopped, onCase: (r, done, total) => console.error(`replay ${done}/${total} ${r.id} ${r.outcome}${r.matched !== undefined ? (r.matched ? ' matched' : ' no-match') : r.hits !== undefined ? ` hits ${r.hits}/${r.expected} findings ${r.findings}` : ''}${r.files ? ` files ${r.files.whole} whole ${r.files.patch} patch` : ''}${r.context ? ` context ${r.context.status} ${r.context.items} item(s)` : ''}${r.attempts && r.attempts > 1 ? ` attempts ${r.attempts}` : ''}${r.offDiff ? ` off-diff ${r.offDiff}` : ''}${r.dropped ? ` dropped ${r.dropped}` : ''}`) });
  if (backend === 'broker') { rep.qualification.qualified = false; rep.qualification.reasons.push('broker replay is experimental and cannot qualify an endpoint'); }
  const profile = backend === 'mlx-serve' ? profileOptions(cfg, selectedModel, c.flags).profile ?? null : null;   // the effective profile, window override marked (ADR 0033 d1, d3)
  const key = configurationKey({ model: selectedModel, harnessName: runner.name, harnessVersion: runner.observedVersion, profile, skills: skillSetDigest(Object.entries(cfgs.skills).filter(([task]) => task === 'triage' || task === 'review').flatMap(([task, list]) => skillRecords(list).map((s) => ({ id: `${task}/${s.id}`, digest: s.digest })))) });   // the one function; the skill set is the offered ids and digests of the tasks replay runs (triage, review), so editing a skill or changing an assignment is a different configuration (ADR 0035 d5) (plan section 2 item 3)
  const execution = { setSha256: createHash('sha256').update(JSON.stringify(set)).digest('hex'), fileInput, compaction, patchOnly, requireRepoContext, contextPack: !!c.flags['context-pack'], orientation: !!c.flags['orientation'],
    contextLimit: modelLimits(c.flags).contextLimit ?? null, outputLimit: modelLimits(c.flags).outputLimit ?? null, maxPromptChars: promptChars(c.flags) ?? null, maxContextChars: c.flags['context-pack'] && lookupClone ? contextChars ?? null : null,
    uncertainFindings: cfg.review.uncertainFindings, minConfidence: cfg.review.minConfidence, sampling: backend === 'mlx-serve' ? cfg.runtime.sampling[selectedModel] ?? null : null, profile,
    windowGuard: Number(str(c.flags, 'window-guard') ?? 0), maxAttempts: SESSION_ATTEMPTS, schemaRepairRounds: null, taskBudgets };   // null: no repair-round count (owner ruling 2026-12-07); repair stops when a reply repeats the one before it
  mkdirSync(st.path('replay'), { recursive: true, mode: 0o700 }); const out = st.path('replay', `report-${stamp}.json`); const harness = runner.observedVersion ? { harnessVersion: runner.observedVersion } : {};
  // ADR 0014 trial: how often a frozen test was disputed, as recorded by Implement and Rework up to this replay (counts with denominators; the replay set itself has no Implement cases).
  const traceDir = rep.results.some((r) => r.trace) ? { traceDir: traceName } : {};   // absent when nothing was recorded (a runner that is not OpenCode, or no case ran)
  const implementTrial = readDisputeTrial(st); const outage = outageOf(forwarders);
  // ADR 0036 d4: when the endpoint also failed during this replay, its sessions' `tool-failure` and `environment` reports are counted with the outage, not as a separate problem. The per-case reports stay on the cases.
  const counted = countedWithOutage(rep.results.flatMap((x) => x.environmentProblems ?? []), outage); const outageRecord = counted.outage;
  if (outage) { if (counted.own) rep.metrics.environmentProblems = counted.own; else delete rep.metrics.environmentProblems; }
  st.writeJson(out, { ...rep, ...harness, ...traceDir, implementTrial, ...conf, ...(outageRecord ? { endpointOutage: outageRecord } : {}), execution, configurationKey: key, model: selectedModel, inferenceBackend: backend, ...(upstream ? { upstream } : {}) });   // the OpenCode version this replay actually used (ADR 0004)
  return { code: 0, data: { ...rep, ...harness, ...conf, ...traceDir, implementTrial, reportFile: out } as unknown as Record<string, unknown>, text: `replay "${rep.set}": ${rep.prs} PR / ${rep.issues} issue case(s); ${rep.rejected.length} rejected by validation; qualified: ${rep.qualification.qualified}\nconfiguration: ${configurationKeyText(key)}${rejectedLines(rep.rejected)}${rep.qualification.reasons.map((r) => `\n  - ${r}`).join('')}${perDefect(rep.metrics)}${measuredLine(rep.metrics)}${attemptLines(rep.results)}\n${disputeLine(implementTrial)}\nactivation: ${rep.activation}` };
}

/** Per case, the attempts and the reason of each (labels only; the raw replies stay in the trace files). */
function attemptLines(results: Array<{ id: string; trace?: TraceLink }>): string {
  const l = traceSummaryLines(results); return l.length ? `\nattempts per case (reply text in the trace files, not here):${l.map((x) => `\n  ${x}`).join('')}` : '';
}

function rejectedLines(rejected: CaseValidation[]): string {
  return rejected.flatMap((v) => v.checks.filter((c) => c.status === 'fail').map((c) => `\n  - rejected ${v.id}: ${c.check}: ${c.reason}`)).join('');
}

/** The per-defect numbers in words, beside the gate (they do not change whether the set qualifies). */
/** What per-task limits are set from (PRD budgets [R]; owner ruling 2026-11-29: no limit that is not measured): each task's measured turns, tool calls, wall time,
 *  prompt size and largest input and output per turn, per session; for review, findings per accepted review and the longest finding text. */
type Sp = { median: number; p95: number; max: number };
const sp = (s: Sp, f: (n: number) => number = (n) => n) => `median ${f(s.median)} p95 ${f(s.p95)} max ${f(s.max)}`;
function measuredLine(m: { offDiff?: number; dropped?: number; measured?: Partial<Record<string, { sessions: number; budgetHit: number; modelTurns: Sp; toolCalls: Sp; wallMs: Sp; promptChars?: Sp; inputTokens?: Sp; outputTokens?: Sp; findings?: Sp; longestText?: Sp }>> }): string {
  const t = Object.entries(m.measured ?? {}).map(([k, v]) => v ? `\nmeasured ${k}: ${v.sessions} session(s), ${v.budgetHit} hit a budget; turns ${sp(v.modelTurns)}; tool calls ${sp(v.toolCalls)}; wall s ${sp(v.wallMs, (n) => Math.round(n / 1000))}`
    + [v.promptChars && `prompt chars ${sp(v.promptChars)}`, v.inputTokens && `input tokens per turn ${sp(v.inputTokens)}`, v.outputTokens && `output tokens per turn ${sp(v.outputTokens)}`,
      v.findings && `findings per accepted review ${sp(v.findings)}`, v.longestText && `longest finding text chars ${sp(v.longestText)}`].filter(Boolean).map((x) => `; ${x}`).join('') : '').join('');
  const f = [m.offDiff ? `${m.offDiff} off-diff finding(s)` : null, m.dropped ? `${m.dropped} finding(s) dropped for citing a file the reviewer was not shown` : null].filter(Boolean);
  return t + (f.length ? `\nbeside the gate: ${f.join('; ')}` : '');
}
function perDefect(m: { defectRecall?: { num: number; den: number } | null; findingPrecision?: { num: number; den: number } | null; nearMisses?: number; cleanCaseNits?: { cleanCases: number; findings: number; nitOnlyCases: number; blockingAgreementWithout: { num: number; den: number } | null } }): string {
  const parts = [m.defectRecall ? `found ${m.defectRecall.num} of ${m.defectRecall.den} known defects` : null, m.findingPrecision ? `${m.findingPrecision.num} of ${m.findingPrecision.den} findings agreed` : null,
    m.nearMisses ? `${m.nearMisses} false positive(s) on a known defect's file but outside its hunk` : null].filter(Boolean);
  const n = m.cleanCaseNits; const w = n?.blockingAgreementWithout;
  const nits = n?.findings ? `\nnits on clean cases, reported apart (the gate figure counts them): ${n.findings} nit finding(s) on ${n.cleanCases} clean case(s), ${n.nitOnlyCases} of which had nits only${w ? `; blocking agreement without them ${w.num} of ${w.den}` : ''}` : '';
  return (parts.length ? `\nper defect: ${parts.join('; ')}` : '') + nits;
}

/** `warden replay --set BUILD-SET --lookup-clone DIR --runner opencode`: each case is a past issue at the commit before its real fix. The report (instance storage, never the
 *  repository: it holds third-party text) has, per case, the oracle check, what Triage decided, what Implement did, whether the real fix's hidden tests pass on Warden's
 *  patch, and what Review said about it; the text holds counts and per-case outcomes only. */
async function buildCommand(c: Ctx, set: BuildSet, x: { cfg: Parameters<typeof runBuildReplay>[1]['cfg']; cfgs: { skills?: Parameters<typeof runBuildReplay>[1]['skills'] }; st: ReturnType<typeof openStorage>; runner: AgentRunner; stamp: string; lookupClone: string; record?: ReplayTraceRecorder; traceName?: string; budgets: Parameters<typeof runBuildReplay>[1]['budgets'] }): Promise<Result> {
  const ia = str(c.flags, 'implement-attempts'); if (ia !== undefined && !(Number.isInteger(Number(ia)) && Number(ia) >= 1)) return { code: 2, data: {}, text: 'replay: --implement-attempts must be a whole number of at least 1' };
  // An oracle that does not hold prints what the side that went wrong printed (the real fix failing its own tests, or the base already passing them).
  const oracleOutput = (r: BuildReport['results'][number]) => { if (r.oracle.valid || !r.oracle.checks) return ''; const side = r.oracle.fix !== 'pass' ? 'fix' : 'base';
    return r.oracle.checks[side].map((x) => `  ${side} ${x.id}: exit ${x.exit ?? 'none'}${x.timedOut ? ', timed out' : ''}; output tail:\n${x.outputTail.split('\n').map((l) => `    ${l}`).join('\n')}\n`).join(''); };
  const caseLine = (r: BuildReport['results'][number]) => `${r.id} (#${r.issue}): ${r.verdict}${r.oracle.valid ? '' : ` (${r.oracle.why})`}${r.triage ? `; triage ${r.triage.kind ?? '-'}/${r.triage.result ?? r.triage.outcome}${r.triage.workKind ? ` -> ${r.triage.workKind}` : ''}` : ''}${r.implement ? `; implement ${r.implement.outcome}${r.implement.reason ? ` (${r.implement.reason})` : ''}, ${r.implement.attempts} attempt(s)` : ''}${r.hidden ? `; hidden tests ${r.hidden.pass ? 'pass' : 'FAIL'}` : ''}${r.review ? `; review ${r.review.verdict ?? r.review.outcome}, ${r.review.findings} finding(s)` : ''}; ${r.sessions.length} session(s), ${Math.round(r.wallMs / 1000)} s`;
  const rep = await runBuildReplay(set, { runner: x.runner, lookupClone: x.lookupClone, cfg: x.cfg, skills: x.cfgs.skills, localModels: x.cfg.runtime.modelPool, budgets: x.budgets, depsCache: x.st.path('replay', 'deps'), workRoot: x.st.path('replay', 'work'), record: x.record, ...(str(c.flags, 'implement-attempts') ? { implementAttempts: Number(str(c.flags, 'implement-attempts')) } : {}),
    stopped: () => readLocalStop(x.st).stopped, onStage: (id, stage) => process.stderr.write(`replay ${id}: ${stage}\n`), onCase: (r, i, n) => process.stderr.write(`replay ${i}/${n} ${caseLine(r)}\n${oracleOutput(r)}`) });
  const traceDir = x.traceName && rep.results.some((r) => r.trace) ? { traceDir: x.traceName } : {};
  mkdirSync(x.st.path('replay'), { recursive: true, mode: 0o700 }); const out = x.st.path('replay', `build-report-${x.stamp}.json`); x.st.writeJson(out, { ...rep, ...traceDir, model: x.cfg.runtime.modelPool[0], ...(x.runner.observedVersion ? { harnessVersion: x.runner.observedVersion } : {}) });
  return { code: 0, data: { ...rep, ...traceDir, reportFile: out } as unknown as Record<string, unknown>, text: `replay build "${rep.set}": ${rep.cases} case(s); ${rep.counted} with a valid oracle; ${rep.built} built a patch; ${rep.passed} pass the real fix's hidden tests\n${rep.notes.join('\n')}${rep.results.map((r) => `\n  ${caseLine(r)}`).join('')}\nreport: ${out}` };
}
