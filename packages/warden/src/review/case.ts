import type { Store, PullInfo } from '../github/store.ts';

export interface ReviewCaseSource {
  source: 'pull-request-body' | 'pull-request-comment' | 'linked-issue-body' | 'linked-issue-comment';
  reference: string;
  author: string;
  text: string;
}

/** Source-only review input. It deliberately contains no findings, later fixes, or evaluation expectations. */
export interface ReviewCase {
  pullRequest: number;
  sources: ReviewCaseSource[];
  tracks: Array<'bug-fix' | 'feature'>;
}

function linkedIssues(body: string, pullRequest: number): number[] {
  const found = new Set<number>();
  for (const ref of body.matchAll(/(?:#|\/issues\/)(\d+)\b/g)) {
    const number = Number(ref[1]);
    if (Number.isSafeInteger(number) && number > 0 && number !== pullRequest) found.add(number);
  }
  return [...found];
}

/** Load only the original PR description and read-only GitHub issue discussions it links. */
export async function loadReviewCase(store: Store, pull: PullInfo): Promise<ReviewCase> {
  const issue = pull.body === undefined ? await store.getIssue(pull.number).catch(() => undefined) : undefined;
  const body = pull.body ?? issue?.body ?? '';
  const sources: ReviewCaseSource[] = [];
  if (body) sources.push({ source: 'pull-request-body', reference: `pull request #${pull.number}`, author: pull.author, text: body });

  const prComments = await store.listComments(pull.number).catch(() => []);
  for (const comment of prComments) sources.push({
    source: 'pull-request-comment', reference: `pull request #${pull.number}, comment #${comment.id}`,
    author: comment.author, text: comment.body,
  });

  const linked = await Promise.all(linkedIssues(body, pull.number).map(async (number) => {
    const linkedIssue = await store.getIssue(number).catch(() => undefined);
    if (!linkedIssue || linkedIssue.isPr) return undefined;
    const comments = await store.listComments(number).catch(() => []);
    return { number, issue: linkedIssue, comments };
  }));
  for (const item of linked) {
    if (!item) continue;
    sources.push({
      source: 'linked-issue-body', reference: `linked issue #${item.number}: ${item.issue.title}`,
      author: item.issue.author, text: item.issue.body,
    });
    for (const comment of item.comments) sources.push({
      source: 'linked-issue-comment', reference: `linked issue #${item.number}, comment #${comment.id}`,
      author: comment.author, text: comment.body,
    });
  }
  const labels = linked.flatMap((item) => item?.issue.labels ?? []);
  const tracks: ReviewCase['tracks'] = [];
  if (labels.includes('confirmed-bug')) tracks.push('bug-fix');
  if (labels.some((label) => label === 'approved-feature' || label === 'approved-enhancement')) tracks.push('feature');
  return { pullRequest: pull.number, sources, tracks };
}
