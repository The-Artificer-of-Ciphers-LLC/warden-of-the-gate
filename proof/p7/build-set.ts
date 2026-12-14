// Builds the LOCAL replay set from the maintainer-approved candidate references. The set contains third-party issue and patch text (the source repository has no
// license), so it is written OUTSIDE this repository and never committed; only the references and the curator's decisions live here.
// Usage: node --experimental-strip-types proof/p7/build-set.ts --out /abs/path/set.json [--curated-by NAME] [--decisions decisions.json] [--context-summary /abs/path/summary.json]
// With a decisions file that carries provenance (decisions.proposed.json), each triage case also gets the labels and human comments as they stood when its expected outcome was
// decided (context.ts holds the rule); a case whose decision cannot be established gets none and is listed. The summary holds ids and counts only.
// W-53 (issue 113): with no --curated-by the set takes the decisions file's own `curatedBy` ("agent-decided", owner ruling 2026-12-09), and each case takes its `tier` from the decisions file (ADR 0018 model scorecard); a case with no tier there gets none.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve, relative } from 'node:path';
import { issueTimeContext } from './context.ts';
const arg = (k: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : undefined; };
const out = arg('out'); if (!out) throw new Error('--out is required');
const repoRoot = resolve(new URL('../..', import.meta.url).pathname);
if (!relative(repoRoot, resolve(out)).startsWith('..')) throw new Error('refusing to write the set inside the repository: it contains third-party text');
const here = (f: string) => new URL(f, import.meta.url);
const dec: { curatedBy?: string; setName?: string; sourceCandidates?: string[]; withoutCommentsBy?: string[]; drop?: Array<number | string>; override?: Record<string, unknown>; cases?: Array<{ id: string; tier?: string; provenance?: { expectationLabelledBy?: { label: string; by: string; on: string } } }> } = arg('decisions') ? JSON.parse(readFileSync(resolve(arg('decisions')!), 'utf8')) : {};
const drop = new Set((dec.drop ?? []).map(String));
// The candidate lists are the ones the decisions file names (`sourceCandidates`, paths from the repository root); with none named, the main set's. A decisions file that names no PR list builds a set with no review case (the holdout, proof/p7/holdout/decisions.json).
const source = (name: string) => { const named = dec.sourceCandidates; if (!named) return here(`./candidates/${name}`); const p = named.find((x) => x.endsWith(`/${name}`)); return p ? resolve(repoRoot, p) : undefined; };
const load = (name: string) => { const p = source(name); return p ? JSON.parse(readFileSync(p, 'utf8')) : { cases: [] }; };
const issues = load('issues.json'); const prs = load('prs.json');
// `withoutCommentsBy`: accounts whose comments are left out of a case's context (the holdout leaves out the labelling account's, which state the outcome).
const mute = new Set(dec.withoutCommentsBy ?? []);
const curatedBy = arg('curated-by') ?? dec.curatedBy; if (!curatedBy) throw new Error('--curated-by is required when the decisions file names no curatedBy');
const tiers = new Map((dec.cases ?? []).flatMap((c) => (c.tier ? [[c.id, c.tier] as const] : []))); const tier = (id: string) => (tiers.has(id) ? { tier: tiers.get(id) } : {});
const gh = (a: string[]) => JSON.parse(execFileSync('gh', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
const ghPages = (a: string[]): unknown[] => (gh([...a, '--paginate', '--slurp']) as unknown[][]).flat();
const decided = new Map((dec.cases ?? []).map((c) => [c.id, c.provenance?.expectationLabelledBy]));
const contextSummary: Array<{ id: string; context: boolean; reason?: string; decidedAt?: string; labels?: number; comments?: number }> = [];
const cases: unknown[] = [];
for (const c of issues.cases as Array<{ number: number; expect: unknown }>) {
  if (drop.has(`issue-${c.number}`)) continue; const i = gh(['api', `repos/${issues.repo}/issues/${c.number}`]);
  const id = `issue-${c.number}`; const d = decided.get(id); let ctx: { labels: string[]; comments: unknown[] } | undefined;
  if (!d) contextSummary.push({ id, context: false, reason: 'no expectation provenance in the decisions file' });
  else {
    const r = issueTimeContext(ghPages(['api', `repos/${issues.repo}/issues/${c.number}/events?per_page=100`]) as never, ghPages(['api', `repos/${issues.repo}/issues/${c.number}/comments?per_page=100`]) as never, d);
    if (r.ok) { const kept = r.comments.filter((m) => !mute.has(m.author)); r.comments.length = 0; r.comments.push(...kept); ctx = { labels: r.labels, comments: r.comments }; contextSummary.push({ id, context: true, decidedAt: r.at, labels: r.labels.length, comments: r.comments.length }); } else contextSummary.push({ id, context: false, reason: r.reason });
  }
  cases.push({ id, kind: 'triage', ...tier(id), title: i.title, body: String(i.body ?? ''), ...(ctx ?? {}), expect: c.expect });
}
// `verifiedReal` on a clean case (owner ruling 2026-12-14): code locations where a replay finding was checked and shown real; the scorer counts a finding there as a real extra, not a false positive or a clean-case nit. Only the location goes into the set; the evidence note stays in the candidate list.
for (const c of prs.cases as Array<{ number: number; kind: string; title: string; path?: string; lineMin?: number; lineMax?: number; verifiedReal?: Array<{ path: string; lineMin: number; lineMax: number }> }>) {
  if (drop.has(`pr-${c.number}`)) continue; const files = gh(['api', `repos/${prs.repo}/pulls/${c.number}/files?per_page=100`]) as Array<{ filename: string; status: string; patch?: string }>;
  // Head and base commits let `warden replay --lookup-clone DIR` build repository context; fetch the heads into that clone with
  // `git fetch origin '+refs/pull/*/head:refs/remotes/origin/pr/*'` (references only; nothing from the clone is committed here).
  const pr = gh(['api', `repos/${prs.repo}/pulls/${c.number}`]) as { head: { sha: string }; base: { sha: string } };
  cases.push({ id: `pr-${c.number}`, kind: 'review', ...tier(`pr-${c.number}`), title: c.title, head: pr.head.sha, base: pr.base.sha, files: files.filter((f) => f.patch).map((f) => ({ path: f.filename, status: f.status, patch: f.patch! })),
    expect: { ...(c.kind === 'clean' ? { clean: true } : { mustFind: [{ path: c.path!, lineMin: c.lineMin!, lineMax: c.lineMax! }] }), ...(c.verifiedReal?.length ? { verifiedReal: c.verifiedReal.map(({ path, lineMin, lineMax }) => ({ path, lineMin, lineMax })) } : {}) } });
}
mkdirSync(dirname(resolve(out)), { recursive: true, mode: 0o700 });
writeFileSync(resolve(out), JSON.stringify({ name: dec.setName ?? 'gsd-core-maintainer-set', curatedBy, synthetic: false, cases }, null, 1), { mode: 0o600 });
if (arg('context-summary')) writeFileSync(resolve(arg('context-summary')!), JSON.stringify({ rule: 'proof/p7/context.ts', cases: contextSummary }, null, 1));
console.log(JSON.stringify({ out: resolve(out), prs: cases.filter((c: any) => c.kind === 'review').length, issues: cases.filter((c: any) => c.kind === 'triage').length, withContext: contextSummary.filter((c) => c.context).length, withoutContext: contextSummary.filter((c) => !c.context).map((c) => c.id) }));
