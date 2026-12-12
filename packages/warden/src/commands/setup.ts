import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DEFAULT_WARDEN } from '../config/defaults.ts';
import { ORDERS_FILE, WARDEN_FILE, loadOrders, loadWarden } from '../config/load.ts';
import { DRY_RUN_LABEL } from '../writer/control.ts';
import { scanWorkflows } from '../control/competing.ts';
import { WARDEN_WORKFLOWS, checkPairing, pairingLine } from '../control/pairing.ts';
import { contactText, isUrl } from '../writer/voice.ts';
import { ceilingPath, homeDir, joinRepo, openBackend, openStorage, str } from './common.ts';
import type { Ctx, Result } from './common.ts';
import { InstanceStorage } from '../storage/instance.ts';

const tpl = (n: string) => readFileSync(new URL(`../../templates/${n}`, import.meta.url), 'utf8');
type Check = { name: string; status: 'ok' | 'missing' | 'warn' | 'created' | 'exists-untouched' | 'skipped'; detail: string };

/** `warden setup`: checks prerequisites and creates ONLY explicitly approved missing starter files/labels. Never overwrites, never adopts backlog,
 *  never activates live AI. Each creation is a separate explicit flag. */
export async function setup(c: Ctx): Promise<Result> {
  const checks: Check[] = []; const add = (name: string, status: Check['status'], detail: string) => checks.push({ name, status, detail });
  const major = Number(process.versions.node.split('.')[0]);
  add('node', major >= 26 ? 'ok' : 'missing', `node ${process.versions.node} (needs >=26)`);
  add('platform', process.platform === 'darwin' ? 'ok' : 'warn', `${process.platform}: the MVP supports a prepared Mac only`);
  add('isolation', existsSync('/usr/bin/sandbox-exec') ? 'ok' : 'warn', existsSync('/usr/bin/sandbox-exec') ? 'Seatbelt (sandbox-exec) available (P0 selected backend; deprecated CLI, no memory cap)' : 'no Seatbelt: tasks that run candidate code are blocked until a real boundary exists');

  // starter files (never overwrite)
  const wf = joinRepo(c, WARDEN_FILE); const of = joinRepo(c, ORDERS_FILE);
  const repo = str(c.flags, 'repo'); const maint = (str(c.flags, 'maintainers') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const create = (file: string, rel: string, want: boolean, body: () => string) => {
    if (existsSync(file)) { add(rel, 'exists-untouched', 'present; never overwritten'); return; }
    if (!want) { add(rel, 'missing', `not present; re-run with ${rel === WARDEN_FILE ? '--create-config --repo <owner/name> --maintainers <a,b>' : '--create-orders'} to create the starter`); return; }
    mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, body(), { flag: 'wx' }); add(rel, 'created', 'starter written (review and commit it yourself)');
  };
  if (c.flags['create-config'] && (!repo || !maint.length)) return { code: 2, data: { checks }, text: 'setup: --create-config needs --repo <owner/name> and --maintainers <login,login>' };
  create(wf, WARDEN_FILE, !!c.flags['create-config'], () => tpl('warden.yml').replace('{{repository}}', repo!).replace('{{maintainers}}', maint.map((m) => `  - ${m}`).join('\n')));
  create(of, ORDERS_FILE, !!c.flags['create-orders'], () => tpl('ORDERS.yaml'));

  const w = loadWarden(joinRepo(c)); const o = loadOrders(joinRepo(c));
  if (existsSync(wf)) add('config', w.ok ? 'ok' : 'warn', w.ok ? 'warden.yml valid' : w.errors.join('; '));
  if (existsSync(of)) add('orders', o.ok ? 'ok' : 'warn', o.ok ? 'ORDERS.yaml valid' : o.errors.join('; '));

  // W-49 (PRD section 10 [R]): other automation in this checkout's workflows that runs its own clocks or reviews with a model, and the Warden workflows' recorded version. Reported only: setup never disables or edits a workflow.
  const wfDir = joinRepo(c, '.github/workflows'); const wfFiles = existsSync(wfDir) ? readdirSync(wfDir).filter((n) => /\.ya?ml$/.test(n)).sort().map((n) => ({ file: n, text: readFileSync(joinRepo(c, `.github/workflows/${n}`), 'utf8') })) : [];
  const rivals = scanWorkflows(wfFiles);
  add('competing-automation', rivals.length ? 'warn' : 'ok', rivals.length ? `${rivals.map((r) => `.github/workflows/${r.file} uses ${r.action} (${r.kind === 'stale-clock' ? 'a stale workflow: it nudges and closes on its own clocks, beside Warden\'s' : 'another AI reviewer: contributors would get two reviews'})`).join('; ')}. Setup changed nothing: a maintainer decides whether to remove it or keep both` : `none found in ${wfFiles.length} workflow file(s) (a reviewer installed as a GitHub App has no workflow file and is not seen here)`);
  const pairing = checkPairing((rel) => { const f = joinRepo(c, rel); return existsSync(f) ? readFileSync(f, 'utf8') : null; }, [...WARDEN_WORKFLOWS, ...(w.ok ? [w.value!.sweep.workflow] : [])]);
  add('workflow-versions', pairing.state === 'mismatch' ? 'missing' : 'ok', pairingLine(pairing));

  // W-17: the explanation every Warden comment links. Its numbers come from the valid config, so it is written only once the config loads.
  if (w.ok) {
    const cfg = w.value!; const ex = cfg.voice.explanation;
    if (isUrl(ex)) add('explanation', 'ok', `comments link ${ex} (setup does not read it)`);
    else {
      const file = joinRepo(c, ex); const cl = cfg.clocks;
      const fill: Record<string, string> = { repository: cfg.repository, contact: contactText(cfg.maintainers, cfg.voice), nudge1: String(cl.responseNudgeHours[0]), nudge2: String(cl.responseNudgeHours[1]), closeDays: String(cl.responseCloseDays), reproductionDays: String(cl.reproductionDays), otherInfoDays: String(cl.otherInfoDays), deliveryHours: String(cl.initialDeliveryHours), fixWindowHours: String(cl.fixWindowHours), keepOpen: cfg.labels.keepOpen, drafts: cfg.drafts.allowed ? 'Draft pull requests are accepted.' : 'Draft pull requests are not accepted: a draft is closed with a note, and can be reopened once it is marked ready for review.' };
      if (existsSync(file)) add(ex, 'exists-untouched', 'present; never overwritten (every Warden comment links it on the default branch)');
      else if (!c.flags['create-explanation']) add(ex, 'missing', 'not present, and every Warden comment links it; re-run with --create-explanation to create the starter');
      else { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, tpl('WARDEN.md').replace(/\{\{(\w+)\}\}/g, (m, k: string) => fill[k] ?? m), { flag: 'wx' }); add(ex, 'created', 'starter written from the configured clocks (review it, commit it to the default branch, and pin an issue that links it if wanted)'); }
    }
  }
  if (w.ok) {
    const cfg = w.value!; let st: InstanceStorage | null = null;
    try { st = openStorage(c, cfg.repository, true); add('local-state', 'ok', `protected instance directory ${st.dir} (0700; files 0600)`); }
    catch (e) { add('local-state', 'missing', String((e as Error).message)); }
    if (st && c.flags['approve-ceiling'] && !existsSync(ceilingPath(st))) {
      st.writeJson(ceilingPath(st), { repositories: [cfg.repository], maxPermissions: { issues: 'write', metadata: 'read' } }); st.securityAudit('ceiling-approved', { repository: cfg.repository });
      add('authority-ceiling', 'created', 'operator-approved ceiling written: issues:write, metadata:read on this repository only');
    } else if (st) add('authority-ceiling', existsSync(ceilingPath(st)) ? 'ok' : 'missing', existsSync(ceilingPath(st)) ? 'present (protected operator store)' : 're-run with --approve-ceiling to approve the narrow default ceiling (issues:write, metadata:read)');
    const be = openBackend(c, cfg); const store = be.open('operator');
    add('credentials', be.name === 'sim' ? 'warn' : store ? 'ok' : 'missing', be.name === 'sim' ? 'simulated backend (no real credentials involved)' : store ? 'explicit credential provider configured (access checked below)' : be.unavailable ?? 'unavailable');
    if (store) {
      for (const [n, label] of [['inbox issue', cfg.inbox.inboxIssue], ['control issue', cfg.inbox.controlIssue]] as const) {
        const ok = await store.getIssue(label).then(() => true, () => false); add(n, ok ? 'ok' : 'missing', ok ? `#${label} exists` : `#${label} not found: create it and set its number in warden.yml (setup does not create issues)`);
      }
      const want = [...Object.values(cfg.labels.states), cfg.inbox.stopLabel, DRY_RUN_LABEL, cfg.labels.keepOpen];
      const have = new Set((await store.listLabels()).map((l) => l.name)); const missing = [...new Set(want)].filter((l) => !have.has(l));
      if (!missing.length) add('labels', 'ok', 'all projection labels exist');
      else if (!c.flags['create-labels']) add('labels', 'missing', `${missing.length} missing (${missing.join(', ')}); re-run with --create-labels to create them`);
      else { for (const l of missing) await store.createLabel(l, 'Warden', '5319e7'); add('labels', 'created', `created ${missing.length} labels`); }
      (store as unknown as { onWrite?: () => void }).onWrite?.();
    } else add('labels', 'skipped', 'no GitHub access: labels not checked');
    void DEFAULT_WARDEN; void homeDir;
  }
  const missingAny = checks.some((x) => x.status === 'missing');
  const text = checks.map((x) => `${{ ok: 'ok     ', missing: 'MISSING', warn: 'warn   ', created: 'CREATED', 'exists-untouched': 'kept   ', skipped: 'skipped' }[x.status]} ${x.name}: ${x.detail}`).join('\n')
    + '\n\nsetup adopted no backlog and activated no live AI. Backlog adoption is a separate explicit step.';
  return { code: missingAny ? 1 : 0, data: { checks, adoptedBacklog: false, liveAiActivated: false }, text };
}
