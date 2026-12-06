import { buildPolicy } from '../config/snapshot.ts';
import { fileModelPauseKV, liftPause, pausedModels, readReplayReports } from '../merge/model-pause.ts';
import { loadConfigs, openBackend, openStorage, str } from './common.ts';
import type { Ctx, Result } from './common.ts';

/** W-40 (#100, ADR 0018): `warden model-pause list` shows the models whose auto-merge is paused; `warden model-pause lift --model ID` is the ONLY way a pause ends. The maintainer is the `--as` login (default: the first
 *  configured maintainer) and `liftPause` checks it against `maintainers`; on the GitHub backend that login must also be proven by explicit `--operator-auth gh` (the same proof `resume` uses), so a name typed on the command
 *  line is never the identity. A passing replay of exactly that model, written after the pause, must be on record in this instance's replay directory. */
export async function modelPause(c: Ctx, sub: string): Promise<Result> {
  if (sub !== 'list' && sub !== 'lift') return { code: 2, data: {}, text: 'model-pause: use `list` or `lift --model ID [--as LOGIN --operator-auth gh]`' };
  const cfgs = loadConfigs(c); if (!('warden' in cfgs)) return { code: 1, data: { errors: cfgs.errors }, text: 'model-pause: configuration invalid:\n' + cfgs.errors.join('\n') };
  const cfg = cfgs.warden; const st = openStorage(c, cfg.repository, false); const kv = fileModelPauseKV(st);
  if (sub === 'list') {
    const paused = pausedModels(kv);
    return { code: 0, data: { paused }, text: paused.length ? paused.map((p) => `${p.model}: paused ${p.at} (${p.trigger}) ${p.reason}`).join('\n') : 'no model is paused' };
  }
  const model = str(c.flags, 'model'); if (!model) return { code: 2, data: {}, text: 'model-pause lift: --model <exact model id> is required' };
  const actor = str(c.flags, 'as') ?? cfg.maintainers[0];
  const be = openBackend(c, cfg); const pol = buildPolicy(cfg, cfgs.orders);
  if (be.name === 'github') {
    const s = str(c.flags, 'operator-auth') === 'gh' ? be.open('operator') : null;
    if (!s) return { code: 4, data: {}, text: 'model-pause lift needs explicit --operator-auth gh so the maintainer is proven, not typed (no App or ambient-token fallback)' };
    await s.getIssue(cfg.inbox.controlIssue);   // the first authenticated call is where the gh login is checked against --as and the configured maintainers
  }
  const r = liftPause(kv, { model, actor, maintainers: pol.maintainers, replays: readReplayReports(st.path('replay')), now: c.now(), audit: (event, detail) => st.securityAudit(event, detail) });
  if (!r.ok) { st.securityAudit('model-pause-lift-refused', { model, actor, reason: r.reason }); return { code: 1, data: { ...r }, text: `model-pause: not lifted: ${r.note}` }; }
  return { code: 0, data: { ok: true, model, actor }, text: `model-pause: ${model} is no longer paused (lifted by ${actor}; a passing replay is on record)` };
}
