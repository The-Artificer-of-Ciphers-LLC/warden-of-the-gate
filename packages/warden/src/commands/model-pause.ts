import { existsSync, renameSync } from 'node:fs';
import { buildPolicy } from '../config/snapshot.ts';
import { familyFromConfig, fileModelPauseKV, liftComment, liftIntent, liftPause, pauseFor, pauseIntent, pausedModels, pausesOf, readReplayReports } from '../merge/model-pause.ts';
import { modelScorecards, processScorecards, regressionBreaches } from '../metrics/model-scorecard.ts';
import type { ModelPause } from '../merge/model-pause.ts';
import { Journal, submit } from '../writer/journal.ts';
import { LEDGER_MARK, makeIntent, parseLedger } from '../writer/protocol.ts';
import type { IntentCore } from '../writer/protocol.ts';
import { loadConfigs, openBackend, openStorage, str } from './common.ts';
import { DEFAULT_MAX_OUTGOING_CHARS, checkOutgoingText } from '../writer/outgoing.ts';
import type { Ctx, Result } from './common.ts';
import { writerDrain } from './writer.ts';

/** #100 (W-40, ADR 0018): the per-model pauses live on the ledger of the instance control issue, the one record every writer reads (the Mac and an Actions runner alike).
 *  `warden model-pause list` reads it; `lift --model ID` is the ONLY way a pause ends: the maintainer is the `--as` login (default: the first configured maintainer), proven on the GitHub backend by explicit `--operator-auth gh`, a passing replay of exactly
 *  that model written after the pause must be on record in this instance's replay directory, and the lift is then submitted as a `model-pause-lift` intent: the pause ends when a writer applies it (`--drain` runs one now), never before.
 *  `migrate` moves the entries of the retired local `model-pauses.json` onto the ledger (keeping their original times) and retires the file. Until then a writer refuses every merge, because it cannot show the file's pauses are not in force. */
export async function modelPause(c: Ctx, sub: string): Promise<Result> {
  if (sub !== 'list' && sub !== 'lift' && sub !== 'migrate' && sub !== 'raise') return { code: 2, data: {}, text: 'model-pause: use `list`, `raise [--drain]`, `lift --model ID | --family NAME [--as LOGIN --operator-auth gh] [--drain]` or `migrate [--drain]`' };
  const cfgs = loadConfigs(c); if (!('warden' in cfgs)) return { code: 1, data: { errors: cfgs.errors }, text: 'model-pause: configuration invalid:\n' + cfgs.errors.join('\n') };
  const cfg = cfgs.warden; const st = openStorage(c, cfg.repository, false); const be = openBackend(c, cfg); const pol = buildPolicy(cfg, cfgs.orders);
  const legacyPath = st.path('model-pauses.json'); const legacy = existsSync(legacyPath) ? Object.values(fileModelPauseKV(st).read()?.paused ?? {}) : [];
  const reader = be.open('operator');
  if (!reader) return { code: 4, data: {}, text: `model-pause: the pauses are kept on the control issue's ledger and cannot be read: ${be.unavailable}` };
  const lc = (await reader.listComments(cfg.inbox.controlIssue)).find((x) => x.body.startsWith(LEDGER_MARK)); const ledger = lc ? parseLedger(lc.body) : null;
  const kv = pausesOf(ledger);
  const submitOne = async (core: IntentCore) => {
    const sub2 = be.open('submit'); if (!sub2) throw new Error(`no submit identity: ${be.unavailable}`);
    let journal: Journal | null = null; try { journal = new Journal(st.journalPath); } catch { /* none */ }
    await submit(sub2, cfg.inbox.inboxIssue, makeIntent(core), journal, undefined, pol.maxIntentBytes);
  };
  if (sub === 'list') {
    const paused = pausedModels(kv);
    const note = legacy.length ? `\n${legacy.length} pause(s) in the retired local model-pauses.json are NOT in force and block every merge until \`warden model-pause migrate\`: ${legacy.map((p) => p.model).join(', ')}` : '';
    return { code: 0, data: { paused, legacy }, text: (paused.length ? paused.map((p) => `${p.family ? `family ${p.family} (raised by ${p.model})` : p.model}: paused ${p.at} (${p.trigger}) ${p.reason}`).join('\n') : 'no model is paused') + note };
  }
  // W-41 and W-42 (issues 101, 102; "A limit breach feeds W-40"): `raise` submits a `model-pause` intent for every scorecard breach the replay reports on record show, for the metrics `scorecard.pauses` lists. A model already paused is skipped.
  // It is run by hand: nothing calls it after a replay. A synthetic set never pauses, and with no `scorecard.pauses` nothing can.
  if (sub === 'raise') {
    const reports = readReplayReports(st.path('replay')); const found = [...processScorecards(reports, cfg.scorecard).flatMap((s) => s.breaches), ...regressionBreaches(modelScorecards(reports, { minSample: cfg.scorecard.minSample, graduateAfterPasses: cfg.scorecard.graduateAfterPasses }), cfg.scorecard.pauses)];
    const fam = familyFromConfig(cfg); const seen = new Set<string>(); const raised: typeof found = []; const skipped: string[] = [];
    try { for (const b of found) { if (pauseFor(kv, b.model, fam)) { skipped.push(`${b.model} (${b.trigger}): already paused`); continue; } if (seen.has(b.model)) { skipped.push(`${b.model} (${b.trigger}): a pause of this model was requested by this command for another breach`); continue; } seen.add(b.model); await submitOne(pauseIntent({ repo: cfg.repository, controlIssue: cfg.inbox.controlIssue, model: b.model, trigger: b.trigger, reason: b.reason, evidence: b.evidence, now: c.now(), actor: 'warden-scorecard' })); raised.push(b); } }
    catch (e) { return { code: 4, data: { raised, skipped }, text: `model-pause raise: ${(e as Error).message}` }; }
    if (raised.length) st.securityAudit('model-pause-raised', { models: raised.map((b) => b.model), triggers: raised.map((b) => b.trigger) });
    if (c.flags.drain && raised.length) await writerDrain(c);
    return { code: 0, data: { raised, skipped }, text: [raised.length ? raised.map((b) => `model-pause: pause of ${b.model} requested (${b.trigger}): ${b.reason}`).join('\n') + '\nA pause is in force when a writer applies it (`warden writer drain`).' : `model-pause raise: no scorecard breach to raise${cfg.scorecard.pauses?.length ? '' : ' (no metric is listed in scorecard.pauses, so nothing can pause)'}`, ...skipped.map((x) => `skipped ${x}`)].join('\n') };
  }
  if (sub === 'migrate') {
    if (!legacy.length) return { code: 0, data: { migrated: 0 }, text: 'model-pause: no local model-pauses.json entries to migrate' };
    try { for (const p of legacy as ModelPause[]) await submitOne(pauseIntent({ repo: cfg.repository, controlIssue: cfg.inbox.controlIssue, model: p.model, trigger: p.trigger, reason: p.reason, evidence: p.evidence, now: c.now(), at: p.at, actor: 'warden-migrate', source: `migrate:${p.model}:${p.at}` })); }
    catch (e) { return { code: 4, data: {}, text: `model-pause migrate: ${(e as Error).message}; the local file is kept` }; }
    renameSync(legacyPath, legacyPath + '.migrated'); st.securityAudit('model-pause-migrated', { models: legacy.map((p) => p.model) });
    if (c.flags.drain) await writerDrain(c);
    return { code: 0, data: { migrated: legacy.length }, text: `model-pause: ${legacy.length} pause(s) submitted to the control ledger (in force once a writer applies them; \`warden writer drain\`); the local file is retired as model-pauses.json.migrated` };
  }
  const model = str(c.flags, 'model'); const family = str(c.flags, 'family'); if (!model === !family) return { code: 2, data: {}, text: 'model-pause lift: give exactly one of --model <exact model id> (or a model paused through its family) and --family <name>' };
  const actor = str(c.flags, 'as') ?? cfg.maintainers[0];
  if (be.name === 'github') {
    const s = str(c.flags, 'operator-auth') === 'gh' ? be.open('operator') : null;
    if (!s) return { code: 4, data: {}, text: 'model-pause lift needs explicit --operator-auth gh so the maintainer is proven, not typed (no App or ambient-token fallback)' };
    await s.getIssue(cfg.inbox.controlIssue);   // the first authenticated call is where the gh login is checked against --as and the configured maintainers
  }
  const r = liftPause(kv, { model, family, familyOf: familyFromConfig(cfg), actor, maintainers: pol.maintainers, replays: readReplayReports(st.path('replay')), now: c.now(), audit: () => {} });
  if (!r.ok) { st.securityAudit('model-pause-lift-refused', { model, family, actor, reason: r.reason }); return { code: 1, data: { ...r }, text: `model-pause: not lifted: ${r.note}` }; }
  const target = r.lifted.family ? { family: r.lifted.family } : { model: r.lifted.model }; const label = r.lifted.family ? `family ${r.lifted.family}` : r.lifted.model;
  const replay = readReplayReports(st.path('replay')).filter((x) => x.report.model === r.lifted.model && !x.report.synthetic).map((x) => x.file).at(-1) ?? 'unknown';
  try {
    // The maintainer's own comment is the proof: it is posted with the maintainer's session (on GitHub, the one `--operator-auth gh` proved), and the writer accepts the lift only if GitHub names that actor as its author.
    // W-12 (issue 73): this comment is posted outside the writer, so it is checked here by the writer's own text rules; a failing one is not posted and the pause stays in force.
    const text = liftComment(target, replay); const unsafe = checkOutgoingText(text, { maxChars: DEFAULT_MAX_OUTGOING_CHARS, mentionable: new Set(cfg.maintainers.map((m) => m.toLowerCase())), labels: new Set() });
    if (unsafe) { st.securityAudit('outgoing-blocked', { where: 'model-pause lift comment', reason: unsafe }); return { code: 1, data: { blocked: unsafe }, text: `model-pause lift: the lift comment was not posted (outgoing check: ${unsafe}); the pause stays in force` }; }
    const posted = await reader.createComment(cfg.inbox.controlIssue, text);
    if (posted.author.toLowerCase() !== actor.toLowerCase()) return { code: 4, data: {}, text: `model-pause lift: the session that posted the lift is ${posted.author}, not the selected maintainer ${actor}; the pause stays in force` };
    await submitOne(liftIntent({ repo: cfg.repository, controlIssue: cfg.inbox.controlIssue, ...target, actor: posted.author, replay, comment: { id: posted.id, createdAt: posted.createdAt } }));
  }
  catch (e) { return { code: 4, data: {}, text: `model-pause lift: ${(e as Error).message}; the pause stays in force` }; }
  st.securityAudit('model-pause-lift-requested', { ...target, actor, replay });
  if (c.flags.drain) await writerDrain(c);
  return { code: 0, data: { ok: true, ...target, actor, requested: true }, text: `model-pause: lift of ${label} requested by ${actor} (a passing replay is on record); the pause ends when a writer applies it (\`warden writer drain\`), not before` };
}
