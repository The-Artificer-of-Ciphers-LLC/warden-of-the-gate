// Issue-time context for a triage case: the labels and human comments as they stood when the maintainer's expected outcome was decided.
// Pure (no network): build-set.ts fetches the issue events and comments and passes them here. The rule is stated in
// docs/research/QWEN4-TRIAGE-CONTEXT-112-2026-12-07.md section 1; test/p7-issue-context.test.ts pins it.
import { INTENT_MARK, LEDGER_MARK, RECEIPT_MARK } from '../../packages/warden/src/writer/protocol.ts';

export interface IssueEvent { created_at: string; event: string; actor?: { login: string } | null; label?: { name: string } | null }
export interface IssueComment { created_at: string; body?: string | null; user?: { login: string; type?: string } | null }
export interface Decision { label: string; by: string; on: string }
export interface CaseComment { author: string; body: string; createdAt: string }
export type IssueContext = { ok: true; at: string; labels: string[]; comments: CaseComment[] } | { ok: false; reason: string };

// The live triage builder (triage/slice.ts) leaves out comments that start with the Warden marks or contain an effect mark; a GitHub app or bot account is machinery too.
const machinery = (body: string) => [INTENT_MARK, RECEIPT_MARK, LEDGER_MARK].some((m) => body.startsWith(m)) || body.includes('<!-- warden-effect');
const isBot = (u: NonNullable<IssueComment['user']> | null | undefined) => !u || u.type === 'Bot' || u.login.endsWith('[bot]');
const isLabelChange = (e: IssueEvent) => e.event === 'labeled' || e.event === 'unlabeled';

/** The decision is the earliest `labeled` event for the predicted label by the labeller on the named UTC day (the provenance date). Its instant T bounds everything:
 *  comments are those created strictly before T by humans (no bot account, no Warden machinery); labels are those standing strictly before T, less the predicted label and
 *  less every label added by the decision run, the uninterrupted run of the labeller's own label changes that contains the decision event (it ends at any other actor's event). */
export function issueTimeContext(events: IssueEvent[], comments: IssueComment[], d: Decision): IssueContext {
  const none = { ok: false as const, reason: `no labeled event for ${d.label} by ${d.by} on ${d.on}` };
  if (!Array.isArray(events) || !Array.isArray(comments)) return { ok: false, reason: 'events or comments were not a list' };
  const hits = events.map((e, i) => ({ e, i })).filter(({ e }) => e.event === 'labeled' && e.label?.name === d.label && e.actor?.login === d.by && e.created_at.slice(0, 10) === d.on)
    .sort((a, b) => Date.parse(a.e.created_at) - Date.parse(b.e.created_at) || a.i - b.i);
  if (hits.length === 0) return none;
  const { e: decision, i: at } = hits[0]; const t = Date.parse(decision.created_at);
  const ownRun = (e: IssueEvent) => isLabelChange(e) && e.actor?.login === d.by;
  let from = at; while (from > 0 && ownRun(events[from - 1])) from--;
  let to = at; while (to < events.length - 1 && ownRun(events[to + 1])) to++;
  const setByDecision = new Set(events.slice(from, to + 1).filter((e) => e.event === 'labeled' && Date.parse(e.created_at) <= t).map((e) => e.label!.name));
  const standing = new Set<string>();
  for (const e of [...events].filter((x) => isLabelChange(x) && Date.parse(x.created_at) < t).sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))) { if (e.event === 'labeled') standing.add(e.label!.name); else standing.delete(e.label!.name); }
  const labels = [...standing].filter((l) => l !== d.label && !setByDecision.has(l)).sort();
  const human = comments.filter((c) => Date.parse(c.created_at) < t && !isBot(c.user) && !machinery(String(c.body ?? ''))).sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
    .map((c) => ({ author: c.user!.login, body: String(c.body ?? ''), createdAt: c.created_at }));
  return { ok: true, at: decision.created_at, labels, comments: human };
}
