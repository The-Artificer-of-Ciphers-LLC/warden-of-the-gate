import type { Orders, Program, WardenConfig } from './load.ts';
import type { AuthorityCeiling } from '../credentials/types.ts';

/** Paths whose change always needs a maintainer decision (workflow/access/maintainer/standing-order/self-authority). Mandatory, not configurable. */
export const HUMAN_GATE_PATHS = ['.github/workflows/**', '.github/warden.yml', '.github/ORDERS.yaml', '.github/CODEOWNERS', 'MAINTAINERS', 'MAINTAINERS.md', '.github/MAINTAINERS', 'CODEOWNERS',
  // Agent instruction and harness config files: coding harnesses load these as operator instructions, so a PR that edits them
  // needs the maintainer (owner ruling 2026-11-27; FACTORY-CLAIMS-VS-EVIDENCE.md §3.1, GitInject).
  'AGENTS.md', '**/AGENTS.md', 'CLAUDE.md', '**/CLAUDE.md', 'GEMINI.md', '**/GEMINI.md', '.opencode/**', '.claude/**', '.cursor/**',
  // ADR 0035: the governed repository's own skills are guidance Warden hands to a model, read from the trusted base; a PR that edits one needs the maintainer, like a policy file.
  '.github/warden/skills/**'];

export function globToRe(g: string): RegExp {
  const esc = g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '.*');
  return new RegExp('^' + esc + '$');
}
export const matchesAny = (path: string, globs: string[] = []) => globs.some((g) => globToRe(g).test(path));

export interface ActionQuery { task: string; kind?: string; paths?: string[]; origin?: 'contributor' | 'factory' | 'automation'; risk?: 'low' | 'medium' | 'high' | 'uncertain'; wontfix?: boolean }
export interface PolicyDecision { decision: 'allow' | 'deny' | 'human'; reasons: string[]; matched: string[] }

const covers = (p: Program, q: ActionQuery): boolean => {
  if (!p.tasks.includes(q.task)) return false;
  const s = p.scope;
  if (s?.kinds && (!q.kind || !s.kinds.includes(q.kind))) return false;
  if (s?.origins && (!q.origin || !s.origins.includes(q.origin))) return false;
  if (s?.paths && !(q.paths?.length && q.paths.every((x) => matchesAny(x, s.paths)))) return false;
  if (s?.maxRisk) { const order = ['low', 'medium']; if (!q.risk || !order.includes(q.risk) || order.indexOf(q.risk) > order.indexOf(s.maxRisk)) return false; }
  if (p.exclusions?.kinds && q.kind && p.exclusions.kinds.includes(q.kind)) return false;
  if (p.exclusions?.paths && q.paths?.some((x) => matchesAny(x, p.exclusions!.paths))) return false;
  return true;
};

/** Effective-policy evaluation (ADR 0010). Order: mandatory platform constraints, then the operator ceiling (callers pass only
 *  ceiling-valid tasks), then approved standing orders. Within orders: deny > require-approval > allow. No match => human (narrow by default).
 *  `policySource` must be the DEFAULT BRANCH snapshot: a PR's proposed policy is never evaluated for that PR. */
export function evaluate(orders: Orders, q: ActionQuery): PolicyDecision {
  const reasons: string[] = []; const matched: string[] = [];
  if (q.wontfix) return { decision: 'human', reasons: ['wontfix is a maintainer decision (mandatory)'], matched };
  if (q.risk === 'high' || q.risk === 'uncertain') return { decision: 'human', reasons: [`risk ${q.risk} requires a maintainer (mandatory)`], matched };
  const touched = (q.paths ?? []).filter((p) => matchesAny(p, HUMAN_GATE_PATHS));
  if (touched.length) return { decision: 'human', reasons: [`touches authority/workflow/access paths (${touched.join(', ')}): maintainer required (mandatory; a PR cannot authorize itself)`], matched };
  if (q.kind === 'feature' || q.kind === 'enhancement') { if (q.task === 'implement' || q.task === 'merge') reasons.push('feature/enhancement scope needs approved criteria (checked by approvals)'); }
  const hits = orders.programs.filter((p) => covers(p, q));
  for (const p of hits) matched.push(p.name);
  const deny = hits.find((p) => p.decision === 'deny');
  if (deny) return { decision: 'deny', reasons: [...reasons, `denied by program ${deny.name}`], matched };
  const gate = hits.find((p) => p.decision === 'require-approval' || p.escalate);
  if (gate) return { decision: 'human', reasons: [...reasons, `program ${gate.name} requires maintainer approval`], matched };
  if (hits.some((p) => p.decision === 'allow')) return { decision: 'allow', reasons: [...reasons, 'allowed by standing orders'], matched };
  return { decision: 'human', reasons: [...reasons, 'no standing order covers this action: escalate'], matched };
}

export interface Finding { level: 'error' | 'warning'; code: string; message: string }

/** Combined validation of both files plus the (optional) operator ceiling. Reports conflicting policy and unsafe effective defaults. */
export function validateEffective(w: WardenConfig, o: Orders | null, ceiling?: AuthorityCeiling | null): Finding[] {
  const f: Finding[] = [];
  const err = (code: string, message: string) => f.push({ level: 'error', code, message });
  const warn = (code: string, message: string) => f.push({ level: 'warning', code, message });
  if (w.gates.blocker !== true) err('gate.blocker', 'blocker findings must always block merge (mandatory)');
  if (w.runtime.remoteFallback) err('runtime.remote-fallback', 'remote fallback is not permitted (ADR 0007)');
  if (w.runtime.provider !== undefined) warn('runtime.provider-deprecated', 'runtime.provider is deprecated (W-4) and is read for one release only: register the model server under runtime.endpoints');
  // Tier policy (MODEL-CONNECTIONS ruling 2026-11-28): a remote or frontier endpoint needs a standing grant naming this endpoint's model and classification. A local endpoint (no per-token cost) needs none.
  for (const e of w.runtime.endpoints) {
    if (e.tier === 'local') continue;
    if (!e.grant) { err('endpoint.grant-missing', `endpoint ${e.id} is tier ${e.tier} and has no standing grant (model, classification, monthly cap, per-task cap)`); continue; }
    if (!e.models.includes(e.grant.model)) err('endpoint.grant-model', `endpoint ${e.id}: grant names model ${e.grant.model}, which is not in its models`);
    if (e.classification === undefined || e.grant.classification !== e.classification) err('endpoint.grant-classification', `endpoint ${e.id}: grant classification ${e.grant.classification} must equal the endpoint classification ${e.classification ?? 'unset'}`);
  }
  if (w.runtime.isolation === 'none') err('runtime.isolation', 'isolation "none" is unsafe: candidate-code execution needs a real OS/container boundary; the affected tasks will be blocked');
  // ADR 0033: the effort word is from a closed set (schema), so which words a model accepts is not hard-coded here; a named word that is never sent, or that its channel cannot carry, would be recorded as if it applied.
  for (const [id, p] of Object.entries(w.runtime.profiles)) {
    // The profile's own word and every per-task word (ADR 0033 d8) are held to the same rules: each is sent through the one channel the profile names.
    const r = p.reasoning; const named = [...new Set([r?.effort, ...Object.values(r?.perTask ?? {})].filter((e): e is NonNullable<typeof e> => e !== undefined && e !== 'default'))];
    if (named.length && (r!.sentVia === undefined || r!.sentVia === 'none')) err('profile.effort-unsent', `runtime.profiles.${id}.reasoning names effort ${named.join(', ')} but sentVia is ${r!.sentVia ?? 'unset'}: the word would never be sent`);
    if (r?.sentVia === 'chat-template-kwarg' && named.length && !r.kwarg) err('profile.kwarg-unnamed', `runtime.profiles.${id}.reasoning: sentVia chat-template-kwarg needs kwarg, the name of the template variable that carries effort ${named.join(', ')} (a server fact; Warden does not pick one)`);
    if (r?.kwarg !== undefined && r.sentVia !== 'chat-template-kwarg') err('profile.kwarg-channel', `runtime.profiles.${id}.reasoning: kwarg only applies to sentVia chat-template-kwarg, not ${r.sentVia ?? 'unset'}`);
    const loud = named.filter((e) => e !== 'off'); if (r?.sentVia === 'enable_thinking' && loud.length) err('profile.effort-channel', `runtime.profiles.${id}.reasoning: enable_thinking can only switch thinking off, it cannot carry effort ${loud.join(', ')}`);
    if (p.structuredOutput?.withTools === 'json-schema') warn('profile.schema-with-tools', `runtime.profiles.${id}.structuredOutput.withTools is json-schema: a server may skip the grammar when tools are declared (ADR 0033), so the reply is still checked by Ajv and nothing is guaranteed`);
  }
  if (!w.approvals.requireIndependentApprover) warn('approvals.independent', 'independent approver disabled: the author of a change may approve it');
  if (w.mode === 'live') warn('mode.live', 'mode live is a repository default only; live activation requires the separate protected activation step (P7) and never follows from config');
  if (w.maintainers.length === 0) err('maintainers.empty', 'at least one maintainer identity is required');
  if (!w.drafts.allowed) { /* default */ } else warn('drafts.allowed', 'drafts allowed: drafts still can never merge');
  if (w.inbox.globalControl && w.inbox.globalControl.repository === w.repository && w.inbox.globalControl.issue === w.inbox.controlIssue) err('inbox.control-collision', 'global control issue must differ from the instance control issue');
  if (w.inbox.inboxIssue === w.inbox.controlIssue) err('inbox.control-collision', 'inbox issue and control issue must differ');
  if (w.credentials.automation === 'opt-out') warn('credentials.opt-out', 'credential automation opted out: authenticated operations suspend when credentials lapse');
  if (!w.inbox.globalControl) warn('inbox.global-control', 'no global control location configured: global stop is not available to this instance (instance stop only)');
  if (o) {
    const names = new Set<string>();
    for (const p of o.programs) {
      if (names.has(p.name)) err('orders.duplicate', `duplicate program name ${p.name}`); names.add(p.name);
      const paths = [...(p.scope?.paths ?? [])];
      if (p.decision === 'allow') {
        for (const g of paths) {
          const re = globToRe(g);
          const bad = HUMAN_GATE_PATHS.filter((h) => re.test(h) || globToRe(h).test(g));
          if (bad.length) err('orders.self-authority', `program ${p.name} allows paths overlapping mandatory human-gate paths (${bad.join(', ')}); denial/human gates prevail and policy cannot authorize itself`);
        }
        if (!p.scope || (!p.scope.kinds && !p.scope.paths && !p.scope.origins)) warn('orders.broad-allow', `program ${p.name} allows ${p.tasks.join('/')} with no scope: start narrow`);
        if (p.tasks.includes('merge') && p.scope?.kinds?.some((k) => k === 'feature' || k === 'enhancement')) warn('orders.feature-merge', `program ${p.name} allows merge of features: scope/acceptance approval is still required separately`);
      }
    }
    const classes = new Set<string>();
    for (const a of o.attention ?? []) { if (classes.has(a.name)) err('orders.attention-duplicate', `duplicate attention class name ${a.name}`); classes.add(a.name); }
    // conflicts: an allow and a deny/approval program with identical task+scope kinds
    for (const a of o.programs.filter((x) => x.decision === 'allow'))
      for (const d of o.programs.filter((x) => x.decision !== 'allow'))
        if (a.tasks.some((t) => d.tasks.includes(t)) && JSON.stringify(a.scope ?? {}) === JSON.stringify(d.scope ?? {}))
          warn('orders.conflict', `programs ${a.name} (allow) and ${d.name} (${d.decision}) overlap; ${d.decision === 'deny' ? 'deny' : 'human approval'} prevails`);
  } else warn('orders.missing', 'no ORDERS.yaml: every action escalates to a maintainer (narrow by default)');
  if (ceiling) {
    if (!ceiling.repositories.includes(w.repository)) err('ceiling.repository', `operator ceiling does not include ${w.repository}`);
  }
  return f;
}
