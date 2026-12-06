import type { IssueState, PullInfo } from '../github/store.ts';
import type { Ledger } from '../state/model.ts';
import type { Finding } from '../review/schema.ts';
import { boundaryClassesOf, boundaryHits, DEFAULT_BOUNDARY_CLASSES } from '../verify/boundary.ts';
import { attentionFor } from '../verify/attention.ts';
import type { Source } from '../verify/attention.ts';
import type { AttentionClassCfg } from '../config/load.ts';
import { renderScanChecklist, scanReport } from '../review/test-scan.ts';
import { DEFAULT_TEST_PATHS } from '../verify/frozen.ts';
import { codeAts } from './post-card.ts';
import { provenanceText } from '../runner/provenance.ts';
import type { Provenance } from '../runner/provenance.ts';

/** ADR 0015: what the maintainer reads to decide on implementation work. The contract comes first (the spec, the acceptance criteria, the frozen test diff, the executor's fail-on-base result), then the
 *  scan of the test diff for the known cheats, then risk, findings and evidence. The implementation diff is LINKED, and shown inline only for the files that make it a boundary change. Pure rendering from
 *  facts the caller read; the card is local output and posts nothing. Issue text and patches are untrusted data and are shown fenced, whole. */
export interface CardInput {
  repo: string; pr: PullInfo; ledger: Ledger; issue?: IssueState; findings?: Finding[]; boundaries?: Record<string, readonly string[]>; testGlobs?: readonly string[];
  /** The form Warden posts to the maintainer on GitHub. Patch text and the issue body are linked, not repeated: they are untrusted text, and an outgoing comment is rejected whole (never rewritten) when it holds an @mention, a team ping or a secret-like string, which diffs and issue text often do (`@types/node`). The local `warden decision-card` keeps them inline. */
  posted?: boolean;
  /** ADR 0020: the approved attention classes and the verified origin of the pull request. Without them the card shows no attention section, and says so. */
  attention?: readonly AttentionClassCfg[]; source?: Pick<Source, 'origin' | 'maintainers'>;
}
export const fence = (text: string): string => { const body = text; let f = '```'; while (body.includes(f)) f += '`'; return `${f}\n${body}\n${f}`; };

/** Acceptance criteria as the issue states them: checklist lines, or the lines under an "Acceptance criteria" heading. Nothing is invented when it states none. */
export function criteriaOf(body: string): string[] {
  const lines = body.split('\n'); const out: string[] = []; let under = false;
  for (const raw of lines) { const l = raw.trim();
    if (/^#{1,6}\s*acceptance( criteria)?\s*:?$/i.test(l) || /^acceptance criteria:?$/i.test(l)) { under = true; continue; }
    if (under && /^#{1,6}\s/.test(l)) under = false;
    if (/^[-*]\s*\[[ xX]\]\s+\S/.test(l)) out.push(l.replace(/^[-*]\s*\[[ xX]\]\s+/, ''));
    else if (under && /^[-*]\s+\S/.test(l)) out.push(l.replace(/^[-*]\s+/, '')); }
  return out;
}

export function renderDecisionCard(i: CardInput): string {
  const m = (t: string): string => (i.posted ? codeAts(t) : t);
  const globs = i.testGlobs ?? DEFAULT_TEST_PATHS; const l = i.ledger; const files = i.pr.files;
  const hits = boundaryHits(files, i.boundaries ?? DEFAULT_BOUNDARY_CLASSES); const classes = boundaryClassesOf(hits);
  const url = `https://github.com/${i.repo}/pull/${i.pr.number}`; const out: string[] = [];
  out.push(`# Decision card: PR #${i.pr.number} ${m(i.pr.title)}`, '', classes.length ? `**One-way door.** This change touches a boundary class (${classes.join(', ')}), so it needs your decision whatever else passes.` : '**Two-way door.** It touches no configured boundary class.', '');
  out.push('## 1. The spec');
  if (i.issue) out.push(`Issue #${i.issue.number}: ${m(i.issue.title)}`, '', ...(i.posted ? [`The issue text is not repeated here: read it at https://github.com/${i.repo}/issues/${i.issue.number}`] : [fence(i.issue.body || '(empty)')])); else out.push('No linked issue is recorded for this pull request: there is no spec to read the change against.');
  out.push('', '## 2. Acceptance criteria'); const crit = criteriaOf(i.issue?.body ?? ''); out.push(...(crit.length ? crit.map((c) => `- ${m(c)}`) : ['The issue states none as a checklist or under an "Acceptance criteria" heading, so none are shown. They were not invented.']));
  out.push('', '## 3. The frozen test diff');
  if (l.frozen?.files.length) {
    out.push(`Frozen after the test session at base ${l.frozen.baseCommit.slice(0, 12)}; the fix session could not change these.`);
    for (const f of l.frozen.files) { const p = files.find((x) => x.path === f.path); out.push('', `**${m(f.path)}** (sha256 ${f.sha256.slice(0, 12)})`, !p ? '(not in this pull request\'s diff at its current head)' : i.posted ? `Diff: ${url}/files` : p.patch ? fence(p.patch) : '(not in this pull request\'s diff at its current head)'); }
  } else out.push('No freeze is recorded for this pull request (opened before the freeze existed, or not a factory pull request): the contract cannot be shown here.');
  out.push('', '## 4. Fail-on-base result');
  out.push(...(l.frozenResult?.length ? [`The frozen tests on the unchanged base: ${l.frozenResult.map((r) => `${r.check} exit ${r.exit}`).join('; ')} (a bug's tests must fail there).`] : ['Not recorded for this pull request.']));
  out.push('', '## 5. Test-diff scan', m(renderScanChecklist(scanReport(files, globs).checks)));
  const r = l.review; const fs = (i.findings ?? []);
  out.push('', '## 6. Risk, findings and evidence', `Risk: ${l.facets.risk ?? 'uncertain'}. Work kind: ${String(l.facets.workKind ?? 'unknown')}. Workflow state: ${l.state}.`);
  out.push(r ? `Accepted review of head ${r.head.slice(0, 8)}${r.head === i.pr.head ? '' : ' (OLDER than the current head)'}: ${r.verdict}; open severities: ${r.severities.length ? r.severities.join(', ') : 'none'}.${r.provenance ? ` Reviewer: ${provenanceText(r.provenance as Provenance)}.` : ''}` : 'No accepted review is recorded.');
  if (fs.length) out.push(...fs.map((f) => `- [${f.severity}] ${m(f.path)}:${f.line} ${m(f.rationale)}`));
  out.push(`Required checks: ${i.pr.ci}.`, '', '## 7. The implementation');
  out.push(`Linked, not inlined: ${url}/files`);
  if (classes.length) { out.push('', i.posted ? 'These files make it a boundary change:' : 'Shown here because they make it a boundary change:'); for (const h of hits) { const p = files.find((x) => x.path === h.path); out.push('', `**${m(h.path)}** (${h.class}: ${m(h.why)})`, i.posted ? `Diff: ${url}/files` : p?.patch ? fence(p.patch) : '(no patch text)'); } if (hits.length > 5) out.push('', `... and ${hits.length - 5} more boundary file(s) in the diff.`); }
  if (i.source !== undefined) {
    const at = attentionFor(files, i.attention, i.boundaries ?? DEFAULT_BOUNDARY_CLASSES, { ...i.source, author: i.pr.author });
    const shown = [...at.before.map((h) => ({ h, why: 'read-before: the maintainer reads these before merge' })), ...at.fullReview.map((h) => ({ h, why: 'read-after, but this source is not trusted: full review' }))];
    if (shown.length) { out.push('', i.posted ? 'These files are in the attention classes you named:' : 'Shown here because of the attention classes you named (full diff, never a link):'); for (const { h, why } of shown) { const p = files.find((x) => x.path === h.path); out.push('', `**${m(h.path)}** (${h.class}, ${why})`, i.posted ? `Diff: ${url}/files` : p?.patch ? fence(p.patch) : '(no patch text)'); } }
    if (at.after.length) out.push('', `Read after merge, in the weekly digest (no change to eligibility): ${at.after.map((h) => `${m(h.path)} (${h.class})`).join(', ')}.`);
  }
  out.push('', `Decide on GitHub: \`/warden approve <approval id> bind=<digest>\` or \`/warden deny ...\` on ${url}. ${i.posted ? 'This card is a notification and' : 'This card is a local draft and'} grants nothing.`);
  return out.join('\n');
}
