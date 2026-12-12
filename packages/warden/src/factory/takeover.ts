/** P4 takeover rules as code: the factory starts from the trusted base, reads abandoned work as DATA (never executing its hooks or scripts), credits the
 *  contributors whose work it ports, and only ever writes to a factory branch, never to the contributor's. */
export interface AbandonedCommit { sha: string; authorLogin: string; authorId?: number; authorName: string; authorEmail: string; subject: string; ported: boolean }
export const FACTORY_BRANCH_PREFIX = 'warden/';
export function assertFactoryBranch(target: string, contributorBranch: string, prefix = FACTORY_BRANCH_PREFIX): void {
  if (!target.startsWith(prefix)) throw new Error(`takeover must write to a ${prefix}* branch, not "${target}"`);
  if (target === contributorBranch) throw new Error('takeover never writes to the contributor branch');
}
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/;
/** The address GitHub provides for an account (`ID+USERNAME@users.noreply.github.com`), built only from the account id and login GitHub returned. */
export const noreplyAddress = (id: number, login: string) => `${id}+${login}@users.noreply.github.com`;
/** A commit can be credited only when GitHub linked it to an account: the id and login then come from GitHub, not from text the commit's author wrote. */
export const creditable = (c: { authorLogin: string; authorId?: number }) => Number.isSafeInteger(c.authorId) && (c.authorId as number) > 0 && LOGIN.test(c.authorLogin);
const skipped = (c: AbandonedCommit, excludeLogins: string[]) => excludeLogins.includes(c.authorLogin) || /\[bot\]$/.test(c.authorLogin);
/** One `Co-authored-by` trailer per distinct contributor whose commits were actually ported; bots and the factory itself are not credited. The trailer holds the
 *  account's login and its GitHub noreply address; the name and email written in the commit are never used (PRD section 5 Implement). */
export function creditTrailers(commits: AbandonedCommit[], excludeLogins: string[] = []): string[] {
  const seen = new Set<number>(); const out: string[] = [];
  for (const c of commits.filter((x) => x.ported)) {
    if (skipped(c, excludeLogins) || !creditable(c) || seen.has(c.authorId as number)) continue;
    seen.add(c.authorId as number); out.push(`Co-authored-by: ${c.authorLogin} <${noreplyAddress(c.authorId as number, c.authorLogin)}>`);
  }
  return out;
}
/** Ported commits that get no trailer because GitHub linked them to no account: named in the PR evidence so the missing credit is visible. */
export const uncredited = (commits: AbandonedCommit[], excludeLogins: string[] = []): string[] => commits.filter((c) => c.ported && !skipped(c, excludeLogins) && !creditable(c)).map((c) => c.sha);
/** Whether a full commit message carries a `Signed-off-by: Name <email>` line (the Developer Certificate of Origin sign-off). */
export const hasSignOff = (message: string) => /^Signed-off-by: .+ <.+>\s*$/im.test(message);
/** Paths whose execution would run contributor-controlled code (hooks, scripts, CI definitions): read as text only, never run. */
export const NEVER_EXECUTE = ['.git/hooks/**', '.husky/**', '.github/workflows/**', 'package.json#scripts', 'Makefile', '**/*.sh'];
export const isExecutionSurface = (path: string) => /^(\.husky\/|\.git\/hooks\/|\.github\/workflows\/)/.test(path) || /(^|\/)Makefile$/.test(path) || /\.sh$/.test(path) || path === 'package.json';
