import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { ORDERS_FILE, WARDEN_FILE, loadOrders, loadWarden, workingTree } from '../config/load.ts';
import { effectiveProfile } from '../config/profile.ts';
import type { EffectiveProfile } from '../config/profile.ts';
import { WARDEN_WORKFLOWS, checkPairing } from '../control/pairing.ts';
import { trustedSource, workingTreeDrift } from '../config/trusted.ts';
import type { Orders, WardenConfig } from '../config/load.ts';
import type { SkillOffers } from '../skills/skills.ts';
import { InstanceStorage, wardenHome } from '../storage/instance.ts';
import { openSim } from '../github/filesim.ts';
import type { Store } from '../github/store.ts';
import { pinLedgerAuthors } from '../github/ledger-trust.ts';
import type { Lookalike } from '../github/ledger-trust.ts';
import type { AuthorityCeiling } from '../credentials/types.ts';
import { CredentialUnavailable } from '../credentials/types.ts';
import type { CredentialProvider, CredentialRequest } from '../credentials/types.ts';
import { CredentialController, credentialDenial } from '../credentials/controller.ts';
import { GitHubAppIssuer, validInstallation } from '../credentials/github-app.ts';
import { HttpStore } from '../github/http.ts';

export type Flags = Record<string, string | boolean>;
export interface Parsed { cmd: string[]; flags: Flags }
const BOOL = new Set(['json', 'dry-run', 'confirm', 'global', 'create-config', 'create-orders', 'create-explanation', 'create-labels', 'approve-ceiling', 'approve-control-read', 'replace', 'show-effective', 'drain', 'post', 'pr', 'draft', 'help', 'version', 'validate-only', 'require-repo-context', 'patch-only', 'orientation']);
export function parseArgs(argv: string[]): Parsed {
  const cmd: string[] = []; const flags: Flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) { const [k, v] = a.slice(2).split(/=(.*)/s, 2); if (v !== undefined) flags[k] = v; else if (BOOL.has(k)) flags[k] = true; else { flags[k] = argv[++i] ?? ''; } }
    else cmd.push(a);
  }
  return { cmd, flags };
}
export interface Ctx { flags: Flags; env: NodeJS.ProcessEnv; cwd: string; now: () => number; /** Notices for the operator (stderr by default). */ err?: (s: string) => void; /** The HTTP client for the endpoint conformance preflight; tests inject one. */ fetch?: typeof fetch }
export interface Result { code: number; data: Record<string, unknown>; text: string }
export const str = (f: Flags, k: string): string | undefined => (typeof f[k] === 'string' ? (f[k] as string) : undefined);
/** `--context-limit` and `--output-limit` for the model runner. A value that is not a number is passed on as NaN so the runner refuses it with a reason. */
export const modelLimits = (f: Flags): { contextLimit?: number; outputLimit?: number } => {
  const n = (k: string) => { const v = str(f, k); return v === undefined ? undefined : Number(v); };
  const c = n('context-limit'); const o = n('output-limit');
  return { ...(c !== undefined ? { contextLimit: c } : {}), ...(o !== undefined ? { outputLimit: o } : {}) };
};
/** What a runner is built from for one pool model: the window flags as typed (a non-number still reaches the runner so it refuses with a reason) plus the model's effective interaction profile (ADR 0033),
 *  which already holds the window with any flag override marked, sampling, effort and structured-output mode. With no profile and no flag the request is exactly what it was before profiles existed. */
export const profileOptions = (cfg: Pick<WardenConfig, 'runtime'>, poolId: string, f: Flags): { contextLimit?: number; outputLimit?: number; profile?: EffectiveProfile } => {
  const lim = modelLimits(f); const profile = effectiveProfile(cfg, poolId, { contextLimit: lim.contextLimit, outputLimit: lim.outputLimit });
  return { ...lim, ...(profile ? { profile } : {}) };
};
/** `--max-prompt-chars N`: an operator's cap on the prompt, in characters. Unset: no cap (owner ruling 2026-11-29, "i want every limit removed that isn't measured").
 *  The earlier cap was the window at an estimated 3 characters a token, which nothing measured; each session now records its prompt length and token counts instead. */
export const promptChars = (f: Flags): number | undefined => { const v = str(f, 'max-prompt-chars'); return v === undefined ? undefined : Number(v); };

/** Session budgets: `runtime.budgets.perTask.<task>` where it is set, then the shared value, and no cap (`Infinity`) where neither is set. PRD budgets [R]: per task, from measured
 *  runs; owner ruling 2026-11-29: no limit that is not measured. */
type BudgetKeys = { maxModelTurns?: number; maxToolCalls?: number; wallTimeSeconds?: number };
export const budgetsFor = (cfg: WardenConfig, task?: 'review' | 'triage' | 'implement' | 'rework' | 'retro'): { maxToolCalls: number; maxModelTurns: number; wallTimeMs: number } => {
  const b = cfg.runtime.budgets as BudgetKeys & { perTask?: Partial<Record<string, BudgetKeys>> }; const t = (task && b.perTask?.[task]) || {};
  return { maxToolCalls: t.maxToolCalls ?? b.maxToolCalls ?? Infinity, maxModelTurns: t.maxModelTurns ?? b.maxModelTurns ?? Infinity, wallTimeMs: (t.wallTimeSeconds ?? b.wallTimeSeconds ?? Infinity) * 1000 };
};

export const SUBMIT_LOGIN = 'warden-submit'; export const WRITER_LOGIN = 'warden-writer';
export const repoDir = (c: Ctx) => resolve(c.cwd, str(c.flags, 'repo-dir') ?? '.');
export const homeDir = (c: Ctx) => resolve(c.cwd, str(c.flags, 'home') ?? wardenHome(c.env));

export interface Loaded { warden: WardenConfig; orders: Orders | null; errors: string[]; /** ADR 0035: the skills each task is assigned, read from the same trusted base as the config. */ skills: SkillOffers;
  /** Where the policy in force was read from (PRD §3 trusted base), and which policy files in the working tree differ from it (not in force). */
  trusted: { kind: 'revision' | 'directory'; ref?: string; revision?: string; note: string; drift: string[]; /** Reads one repository file from the same trusted base (null when it is not there). */ read: (rel: string) => string | null } }
/** The policy that acts: read from the trusted base revision when `--repo-dir` is a git checkout (`--trusted-ref` / WARDEN_TRUSTED_REF, else
 *  origin's default branch), never from the working tree, so a checked-out pull request cannot change the rules that judge it. Authoring commands
 *  (`setup`, `config validate`, `upgrade`) read the working tree on purpose, to check an edit before it is committed. */
/** `stopping`: only `warden stop` passes it. A stop can never widen authority, so when no trusted base resolves it still reads the working tree to find
 *  the control issue, rather than leave the operator unable to stop. Everything else, `resume` included, fails closed. */
export function loadConfigs(c: Ctx, opts: { stopping?: boolean } = {}): Loaded | { errors: string[] } {
  let t = trustedSource(repoDir(c), str(c.flags, 'trusted-ref') ?? (c.env.WARDEN_TRUSTED_REF || undefined));
  if (!t.ok && opts.stopping) t = { ok: true, value: { source: workingTree(repoDir(c)), kind: 'directory', note: `stop only: ${t.error}; the working tree was read to find the control issue` } };
  if (!t.ok) return { errors: [t.error] };
  const w = loadWarden(t.value.source); const o = loadOrders(t.value.source);
  const errors = [...w.errors, ...(o.present ? o.errors : [])];
  if (!w.ok || (o.present && !o.ok)) return { errors };
  const v = t.value;
  return { warden: w.value!, orders: o.present ? o.value! : null, errors: [], skills: w.skills ?? {}, trusted: { kind: v.kind, ref: v.ref, revision: v.revision, note: v.note, drift: workingTreeDrift(repoDir(c), v, [WARDEN_FILE, ORDERS_FILE]), read: (rel) => v.source.read(rel) } };
}

export type Role = 'operator' | 'submit' | 'writer';
export interface Backend { name: string; open(role: Role, repository?: string): Store | null; unavailable?: string; submitLogin?: string;
  /** W-13: ledger and receipt comments this process left out because their author is not a configured ledger author (`inbox.ledgerAuthorIds`). Absent when the key is not set. */
  lookalikes?: Lookalike[];
  /** Factory publishing access (contents + pull-request write on THIS repository only), issued by the App through the controller and bounded by the protected ceiling; never a PAT or the operator token. */
  publish?(): { store: Store; token: () => Promise<string> } | null }
/** Each live credential source is explicitly selected; App failure never selects a human or runner credential. */
/** W-13 (PRD section 4 [R]): with `inbox.ledgerAuthorIds` set, every store this backend opens leaves out ledger and receipt comments by any other author, and each one is written to the security audit (`ledger-lookalike`) and listed on the backend for `warden status`. Unset, stores are returned as they are (owner decision 2026-12-11: fall back and warn). */
export function openBackend(c: Ctx, cfg: WardenConfig): Backend {
  const be = openBackendUnpinned(c, cfg); const ids = cfg.inbox.ledgerAuthorIds;
  if (!ids?.length) return be;
  const seen = new Set<number>(); const found: Lookalike[] = []; be.lookalikes = found;
  const report = (l: Lookalike) => { if (seen.has(l.commentId)) return; seen.add(l.commentId); found.push(l); try { openStorage(c, cfg.repository).securityAudit('ledger-lookalike', { ...l }); } catch { /* no instance storage yet: the look-alike is still left out and listed */ } };
  const open = be.open.bind(be);
  be.open = (role, repository) => { const s = open(role, repository); return s ? pinLedgerAuthors(s, ids, report) : s; };
  return be;
}
function openBackendUnpinned(c: Ctx, cfg: WardenConfig): Backend {
  const spec = str(c.flags, 'backend') ?? c.env.WARDEN_BACKEND ?? 'github';
  if (spec.startsWith('sim:')) {
    const path = resolve(c.cwd, spec.slice(4));
    const op = str(c.flags, 'as') ?? cfg.operators[0] ?? cfg.maintainers[0];
    // W-14: `WARDEN_SIM_RATE_LIMIT=<allowed mutations>[:<retry-after seconds>]` puts each store this process opens under a simulated secondary rate limit.
    const rl = /^(\d+)(?::(\d+))?$/.exec(c.env.WARDEN_SIM_RATE_LIMIT ?? '');
    return { name: 'sim', open: (role) => openSim(path, role === 'operator' ? op : role === 'submit' ? SUBMIT_LOGIN : WRITER_LOGIN, c.env.WARDEN_SIM_DOWN === '1', rl ? { allow: Number(rl[1]), ...(rl[2] === undefined ? {} : { retryAfterSeconds: Number(rl[2]) }) } : null).store };
  }
  if (spec !== 'github') throw new Error(`unknown backend: ${spec}`);
  for (const [flag, expected] of [['operator-auth', 'gh'], ['writer-auth', 'actions'], ['submit-auth', 'actions-secret'], ['control-auth', 'actions-secret']]) {
    if (str(c.flags, flag) && str(c.flags, flag) !== expected) throw new CredentialUnavailable('denied', `unknown credential source for --${flag}`);
  }
  const be: Backend = { name: 'github', unavailable: 'GitHub backend unavailable: configure an App installation and protected operator ceiling; no ambient/PAT fallback is used', open };
  let controller: CredentialController | undefined;
  let operatorToken: string | undefined;
  const pace = { mutationPauseMs: cfg.github.mutationPauseMs, noHeaderWaitMs: cfg.github.rateLimitWaitMs };   // W-14: GitHub's documented values unless warden.yml sets others
  const source = (get: (r: CredentialRequest) => Promise<string>): CredentialProvider => ({ token: get, status: () => [] });
  function open(role: Role, repository = cfg.repository): Store | null {
    if (repository !== cfg.repository && repository !== cfg.inbox.globalControl?.repository) throw new CredentialUnavailable('denied', 'repository is outside this instance');
    const control = repository !== cfg.repository;
    const req: CredentialRequest = { operation: control ? 'read-control' : role === 'writer' ? 'write' : 'submit', repository,
      permissions: { issues: control ? 'read' : 'write', metadata: 'read' } };
    if (role === 'operator' && str(c.flags, 'operator-auth') === 'gh') {
      const provider = source(async () => {
        if (!operatorToken) {
          const env = { ...process.env, ...c.env, GH_TOKEN: undefined, GITHUB_TOKEN: undefined };
          const gh = (args: string[]) => {
            try { return execFileSync('gh', args, { env, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 30_000 }).trim(); }
            catch { throw new CredentialUnavailable('denied', 'explicit operator gh authentication failed; no alternate credential was tried'); }
          };
          const actor = gh(['api', '--hostname', 'github.com', 'user', '--jq', '.login']);
          if (![...cfg.maintainers, ...cfg.operators].includes(actor) || actor !== (str(c.flags, 'as') ?? cfg.maintainers[0])) throw new CredentialUnavailable('denied', 'authenticated GitHub login is not the selected configured operator; select the actual operator with --as');
          operatorToken = gh(['auth', 'token', '--hostname', 'github.com', '--user', actor]);
        }
        return operatorToken;
      });
      return new HttpStore(repository, provider, req, str(c.flags, 'as') ?? cfg.maintainers[0], undefined, pace);
    }
    if (str(c.flags, 'operator-auth') && str(c.flags, 'operator-auth') !== 'gh') throw new CredentialUnavailable('denied', 'unknown operator authentication source');
    const st = openStorage(c, cfg.repository);
    const installation = st.readJson<unknown>(st.path('github.json'));
    if (!installation) return null;
    if (!validInstallation(installation)) throw new CredentialUnavailable('denied', 'invalid protected App installation configuration');
    be.submitLogin = installation.appLogin;
    const secretName = control ? 'WARDEN_CONTROL_READ_TOKEN' : role === 'writer' ? 'GITHUB_TOKEN' : 'WARDEN_SUBMIT_TOKEN';
    const supplied = control ? str(c.flags, 'control-auth') === 'actions-secret' : role === 'writer'
      ? str(c.flags, 'writer-auth') === 'actions' : str(c.flags, 'submit-auth') === 'actions-secret';
    if (supplied) {
      const provider = source(async () => {
        if (c.env.GITHUB_ACTIONS !== 'true' || c.env.GITHUB_REPOSITORY?.toLowerCase() !== cfg.repository.toLowerCase()) throw new CredentialUnavailable('denied', "explicit runner credentials require this repository's Actions environment");
        const ceiling = ceilingFor(st, cfg);
        if (!ceiling || credentialDenial(ceiling, req) || cfg.credentials.automation === 'opt-out') throw new CredentialUnavailable('denied', 'runner credentials are outside the approved ceiling or automation is opted out');
        if (!c.env[secretName]) throw new CredentialUnavailable('none', `explicit runner credential ${secretName} is missing`);
        return c.env[secretName];
      });
      return new HttpStore(repository, provider, req, !control && role === 'writer' ? 'github-actions[bot]' : installation.appLogin, undefined, pace);
    }
    if (role === 'writer' && !control) { be.unavailable = 'writer requires explicit --writer-auth actions; the App submit identity cannot become the writer'; return null; }
    if (!controller) {
      const ceiling = ceilingFor(st, cfg);
      if (!ceiling) return null;
      controller = new CredentialController({ issuer: new GitHubAppIssuer(installation), ceiling, stateDir: st.credentialsDir, now: c.now });
    }
    return new HttpStore(repository, controller, req, installation.appLogin, undefined, pace);
  }
  be.publish = () => {
    const st = openStorage(c, cfg.repository); const installation = st.readJson<unknown>(st.path('github.json'));
    if (!installation) return null;
    if (!validInstallation(installation)) throw new CredentialUnavailable('denied', 'invalid protected App installation configuration');
    const ceiling = ceilingFor(st, cfg); if (!ceiling) return null;
    const req: CredentialRequest = { operation: 'publish', repository: cfg.repository, permissions: { contents: 'write', pull_requests: 'write', metadata: 'read' } };
    const denied = cfg.credentials.automation === 'opt-out' ? 'credential automation is opted out' : credentialDenial(ceiling, req);
    if (denied) throw new CredentialUnavailable('denied', `publishing is outside the operator ceiling: ${denied}`);
    controller ??= new CredentialController({ issuer: new GitHubAppIssuer(installation), ceiling, stateDir: st.credentialsDir, now: c.now });
    const ctl = controller;
    ctl.preflight(req);   // W-43: a sticky denied/revoked/backing-off publish credential stops the run here, before any model session
    return { store: new HttpStore(cfg.repository, ctl, req, installation.appLogin, undefined, pace), token: () => ctl.token(req) };
  };
  return be;
}

export function ceilingFor(st: InstanceStorage, cfg: WardenConfig): AuthorityCeiling | null {
  const f = st.path('ceiling.json'); if (!existsSync(f)) return null;
  const j = st.readJson<AuthorityCeiling>(f);
  if (!j || !Array.isArray(j.repositories) || !j.repositories.every((r) => typeof r === 'string') || !j.maxPermissions || typeof j.maxPermissions !== 'object'
    || Object.values(j.maxPermissions).some((p) => p !== 'read' && p !== 'write') || (j.controlRepositories !== undefined && (!Array.isArray(j.controlRepositories) || !j.controlRepositories.every((r) => typeof r === 'string')))) throw new CredentialUnavailable('denied', 'invalid protected authority ceiling');
  return { ...j, automation: cfg.credentials.automation as AuthorityCeiling['automation'] };
}
export const ceilingPath = (st: InstanceStorage) => st.path('ceiling.json');
export const openStorage = (c: Ctx, repository: string, create = false) => InstanceStorage.open(homeDir(c), repository, { create });
export const joinRepo = (c: Ctx, ...p: string[]) => join(repoDir(c), ...p);

/** W-49 (PRD section 10 [R]): the Warden workflows installed on the trusted base must record this CLI's version and ledger schema. Returns the refusal for a command that makes effects, or null. */
export function pairingRefusal(cfgs: Loaded, what: string): Result | null {
  const p = checkPairing(cfgs.trusted.read, [...WARDEN_WORKFLOWS, cfgs.warden.sweep.workflow]);
  return p.state === 'mismatch' ? { code: 4, data: { outcome: 'blocked', reason: 'version-mismatch', pairing: p }, text: `${what} blocked: ${p.message}` } : null;
}
