import type { IssueEvent } from '../github/store.ts';

/** W-49 (PRD section 10 [R]): "Detect competing automation (an existing stale workflow running other clocks, other AI reviewers) and report the conflict; never disable
 *  it without the operator." Two detections, both report only:
 *  - `scanWorkflows`: the repository's workflow files, read by `warden setup`.
 *  - `competingLabelChange`: at sweep time, a bot that changed one of the state labels Warden projects. Warden does not put the label back (it would be changed again); it reports and stands down on that item. */
export interface CompetingWorkflow { file: string; kind: 'stale-clock' | 'ai-reviewer'; action: string }
/** Actions that review pull requests with a model. Each name was checked to exist on github.com on 2026-12-11; the list is not complete, and a reviewer installed as a GitHub App has no workflow file to find. */
export const AI_REVIEWER_ACTIONS: readonly string[] = ['anthropics/claude-code-action', 'the-pr-agent/pr-agent', 'qodo-ai/pr-agent'];
const STALE_ACTION = 'actions/stale';

export function scanWorkflows(files: ReadonlyArray<{ file: string; text: string }>): CompetingWorkflow[] {
  const out: CompetingWorkflow[] = [];
  for (const f of files) {
    const seen = new Set<string>();
    for (const raw of f.text.split('\n')) {
      const m = raw.match(/^\s*(?:-\s*)?uses:\s*['"]?([^@\s'"#]+)/); if (!m) continue;
      const action = m[1].toLowerCase(); const repo = action.split('/').slice(0, 2).join('/');
      const kind = repo === STALE_ACTION ? 'stale-clock' : AI_REVIEWER_ACTIONS.includes(repo) ? 'ai-reviewer' : null;
      if (kind && !seen.has(action)) { seen.add(action); out.push({ file: f.file, kind, action: m[1] }); }
    }
  }
  return out;
}

export interface CompetingLabelChange { actor: string; event: 'labeled' | 'unlabeled'; label: string; at: string; eventId: number }
const isBot = (e: IssueEvent) => e.actorType === 'Bot' || /\[bot\]$/.test(e.actor);
/** The label change that put an item's state label out of step with its ledger, when a bot made it. `want` is the label the ledger's state projects to; `states` are all
 *  state labels. Only the latest change to a state label is looked at, and only when it is later than the ledger comment's last update: Warden writes its own labels together
 *  with a ledger update, so a later change that removes the wanted label or adds another state label is not Warden's. A person's change returns null and is reconciled as before. */
export function competingLabelChange(events: readonly IssueEvent[], o: { want: string | undefined; states: readonly string[]; ledgerUpdatedAt: string }): CompetingLabelChange | null {
  const changes = events.filter((e) => (e.event === 'labeled' || e.event === 'unlabeled') && !!e.label && o.states.includes(e.label));
  const last = [...changes].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id - b.id).pop();
  if (!last || !isBot(last)) return null;
  if (!(Date.parse(last.createdAt) > Date.parse(o.ledgerUpdatedAt))) return null;
  const against = last.event === 'unlabeled' ? last.label === o.want : last.label !== o.want;
  return against ? { actor: last.actor, event: last.event as 'labeled' | 'unlabeled', label: last.label!, at: last.createdAt, eventId: last.id } : null;
}
export const competingText = (item: number, c: CompetingLabelChange) => `#${item}: label \`${c.label}\` ${c.event === 'labeled' ? 'added' : 'removed'} by ${c.actor} at ${c.at}`;
