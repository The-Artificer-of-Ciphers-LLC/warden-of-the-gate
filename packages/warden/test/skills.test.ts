import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BUILTIN_SKILLS_DIR, REPO_SKILLS_DIR, SKILL_TASKS, loadedSkillIds, materializeSkills, parseSkill, resolveAssignments, resolveSkill, skillDigest, skillFile, skillPermissions, skillRecords, skillSetDigest } from '../src/skills/skills.ts';
import type { SkillOffer } from '../src/skills/skills.ts';
import { loadWarden } from '../src/config/load.ts';
import type { ConfigSource } from '../src/config/load.ts';
import { revisionSource } from '../src/config/trusted.ts';
import { HUMAN_GATE_PATHS, evaluate } from '../src/config/policy.ts';
import { DEFAULT_WARDEN } from '../src/config/defaults.ts';
import { configurationKey, configurationKeyText } from '../src/config/profile.ts';
import { cleanProvenance, provenanceOf } from '../src/runner/provenance.ts';
import { sessionPermissions } from '../src/runner/opencode.ts';
import { citationProblem } from '../src/triage/snapshot.ts';
import { runTriage } from '../src/triage/slice.ts';
import type { TriageKV, TriageRecord } from '../src/triage/slice.ts';
import { runReview } from '../src/review/slice.ts';
import type { ReviewKV, ReviewRecord } from '../src/review/slice.ts';
import { loadedOf, skillsOffered } from '../src/replay/replay.ts';
import { FakeWorld } from '../src/github/fake.ts';
import type { AgentRunner, PreflightReport, SessionRequest } from '../src/runner/agent-runner.ts';

/** ADR 0035 (skill loader). Falsification: a skill that is not assigned reaching a session or being allowed, a skill read from anywhere but the trusted base, an id that names nothing accepted, an edited skill that leaves the
 *  configuration key unchanged, or an offered skill that leaves no record. */
const md = (name: string, description = 'Use when testing.', body = '# Body\nDo the thing.\n') => `---\nname: ${name}\ndescription: ${description}\n---\n${body}`;
const mem = (files: Record<string, string>): ConfigSource => ({ describe: (r) => `mem:${r}`, read: (r) => files[r] ?? null });
const BASE = 'schemaVersion: 1\nrepository: o/r\nmaintainers: [boss]\n';
const repoSkill = (id: string, text = md(id)) => ({ [`${REPO_SKILLS_DIR}/${id}/SKILL.md`]: text });
const none = join(tmpdir(), 'no-such-builtin-dir');

test('parseSkill reads the Agent Skills format and holds the name to the directory id', () => {
  const ok = parseSkill('cite-it', md('cite-it', 'How to cite.', '# H\nbody text\n'), 'repository');
  assert.ok(ok.ok); assert.equal(ok.offer.id, 'cite-it'); assert.equal(ok.offer.description, 'How to cite.'); assert.equal(ok.offer.body, '# H\nbody text'); assert.equal(ok.offer.digest, skillDigest(md('cite-it', 'How to cite.', '# H\nbody text\n')));
  assert.match((parseSkill('cite-it', md('other')) as { error: string }).error, /name "other" is not its directory id "cite-it"/);
  assert.match((parseSkill('x', '# no frontmatter') as { error: string }).error, /no frontmatter/);
  assert.match((parseSkill('x', '---\nname: x\n---\nbody') as { error: string }).error, /no description/);
  assert.match((parseSkill('x', '---\ndescription: d\n---\nbody') as { error: string }).error, /no name/);
  assert.match((parseSkill('x', '---\nname: [unclosed\n---\nbody') as { error: string }).error, /not valid YAML/);
  assert.ok(parseSkill('x', '---\nname: x\ndescription: d\n---').ok, 'an empty body is still a skill');
});

test('the built-in skill ships with the package, is valid, and states exactly the citation rules Triage enforces', () => {
  const r = resolveSkill('triage-citation-form', mem({}));
  assert.ok(r.ok, r.ok ? '' : r.error); assert.equal(r.offer.source, 'builtin'); assert.match(r.offer.digest, /^[0-9a-f]{64}$/);
  assert.ok(existsSync(join(BUILTIN_SKILLS_DIR, 'triage-citation-form', 'SKILL.md')));
  // Each rule the skill states is checked against citationProblem, the function that enforces it.
  const index = new Map([['src/a.ts', 10], ['docs/b.md', 3]]);
  assert.equal(citationProblem('src/a.ts', index), null); assert.equal(citationProblem('src/a.ts:4', index), null); assert.equal(citationProblem('src/a.ts:4-9', index), null);
  assert.equal(citationProblem('./src/a.ts:4', index), null, 'a leading ./ is tolerated'); assert.equal(citationProblem('repo/src/a.ts:4', index), null, 'a leading repo/ is tolerated');
  assert.match(citationProblem('src/missing.ts', index)!, /not in the repository snapshot/);
  assert.match(citationProblem('src/a.ts:11', index)!, /past the end of the file/);
  assert.match(citationProblem('src/a.ts:0', index)!, /lines start at 1/);
  assert.match(citationProblem('no path here at all', index)!, /names no path/);
  for (const phrase of ['no leading `./` and no leading `repo/`', '`path:line` or `path:from-to`', 'Lines start at 1', 'reporter-claim']) assert.ok(r.offer.body.includes(phrase), phrase);
});

test('a repository skill is read from the source it is given; the same id in the built-ins is refused, and so is one that exists nowhere', () => {
  const r = resolveSkill('local-rule', mem(repoSkill('local-rule')), none);
  assert.ok(r.ok); assert.equal(r.offer.source, 'repository');
  const both = resolveSkill('triage-citation-form', mem(repoSkill('triage-citation-form')));
  assert.ok(!both.ok); assert.match(both.error, /both a built-in skill and/);
  const missing = resolveSkill('ghost', mem({}), none); assert.ok(!missing.ok); assert.match(missing.error, /"ghost" names no skill/);
  for (const bad of ['../x', 'A', 'a b', 'a/b', '-a', 'a--b', '']) { const e = resolveSkill(bad, mem({}), none); assert.ok(!e.ok, bad); assert.match(e.error, /is not a skill id/); }
  const wrongName = resolveSkill('one', mem(repoSkill('one', md('two'))), none); assert.ok(!wrongName.ok); assert.match(wrongName.error, /skill "one": its frontmatter name "two"/);
});

test('skills come from the trusted revision: a working-tree edit or a later commit on another branch is never read', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'skills-trusted-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const g = (...a: string[]) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } }).trim();
  g('init', '-q', '-b', 'main'); mkdirSync(join(dir, REPO_SKILLS_DIR, 'trusted-one'), { recursive: true });
  const f = join(dir, REPO_SKILLS_DIR, 'trusted-one', 'SKILL.md'); writeFileSync(f, md('trusted-one', 'the trusted text')); g('add', '.'); g('commit', '-q', '-m', 'base');
  const base = g('rev-parse', 'HEAD');
  g('checkout', '-q', '-b', 'pr'); writeFileSync(f, md('trusted-one', 'a pull request rewrote this')); g('commit', '-q', '-am', 'pr edit');
  writeFileSync(f, md('trusted-one', 'an uncommitted edit'));
  const got = resolveSkill('trusted-one', revisionSource(dir, base), none);
  assert.ok(got.ok); assert.equal(got.offer.description, 'the trusted text');
  assert.equal(got.offer.digest, skillDigest(md('trusted-one', 'the trusted text')));
});

test('runtime.skills: valid assignments resolve; an id that names no skill, an unwired task, a bad id or a repeat is a configuration error; a task with no list gets none', () => {
  assert.deepEqual(DEFAULT_WARDEN.runtime.skills, {}, 'no list by default');
  const files = { '.github/warden.yml': `${BASE}runtime:\n  skills:\n    triage: [triage-citation-form, local-rule]\n`, ...repoSkill('local-rule') };
  const ok = loadWarden(mem(files)); assert.ok(ok.ok, ok.errors.join('; '));
  assert.deepEqual(ok.skills!.triage!.map((s) => s.id), ['triage-citation-form', 'local-rule']); assert.equal(ok.skills!.review, undefined, 'review has no list, so it gets none');
  const bare = loadWarden(mem({ '.github/warden.yml': BASE })); assert.ok(bare.ok); assert.deepEqual(bare.skills, {});
  const err = (yaml: string, files2: Record<string, string> = {}) => { const r = loadWarden(mem({ '.github/warden.yml': `${BASE}runtime:\n  skills:\n${yaml}`, ...files2 })); assert.equal(r.ok, false); return r.errors.join('\n'); };
  assert.match(err('    triage: [no-such-skill]\n'), /\/runtime\/skills\/triage: "no-such-skill" names no skill/);
  assert.match(err('    triage: [triage-citation-form, triage-citation-form]\n'), /lists "triage-citation-form" twice/);
  assert.match(err('    retro: [triage-citation-form]\n'), /task "retro", which does not carry skills/);
  const wired = loadWarden(mem({ '.github/warden.yml': `${BASE}runtime:\n  skills:\n    implement: [triage-citation-form]\n    rework: [triage-citation-form]\n` })); assert.ok(wired.ok, wired.errors.join('; ')); assert.deepEqual(Object.keys(wired.skills!).sort(), ['implement', 'rework'], 'Implement and Rework carry skills (ADR 0035 d3)');
  assert.match(err('    triage: [Bad_Id]\n'), /warden\.yml/, 'the schema refuses a malformed id');
  assert.match(err('    triage: [broken]\n', repoSkill('broken', md('different'))), /skill "broken": its frontmatter name "different"/);
  assert.match(err('    triage: not-a-list\n'), /warden\.yml/);
});

test('resolveAssignments reports every problem at once and keeps only what resolved', () => {
  const r = resolveAssignments({ triage: ['a-skill', 'missing-one'], review: ['also-missing'], retro: ['a-skill'] }, mem(repoSkill('a-skill')), none);
  assert.equal(r.errors.length, 3); assert.deepEqual(Object.keys(r.offers), ['triage']); assert.deepEqual(SKILL_TASKS, ['triage', 'review', 'implement', 'rework']);
});

test('the governed repository skills path is a mandatory human-gate path: a pull request that edits a skill needs the maintainer', () => {
  assert.ok(HUMAN_GATE_PATHS.includes('.github/warden/skills/**'));
  const allowAll = { schemaVersion: 1 as const, programs: [{ name: 'all', tasks: ['merge'], decision: 'allow' as const }] };
  for (const p of ['.github/warden/skills/x/SKILL.md', '.github/warden/skills/x/deeper/file.md']) assert.equal(evaluate(allowAll, { task: 'merge', paths: [p] }).decision, 'human', p);
  assert.equal(evaluate(allowAll, { task: 'merge', paths: ['.github/warden/other.md'] }).decision, 'allow', 'the gate is the skills directory, not all of .github/warden');
});

const offer = (id: string, text = md(id)): SkillOffer => { const p = parseSkill(id, text, 'repository'); assert.ok(p.ok); return p.offer; };

test('delivery: only assigned skills are allowed, each by exact id, after the deny-all rule; nothing is allowed when none are assigned', () => {
  const tools = { allow: ['read', 'glob'] };
  const none0 = sessionPermissions({ tools }); assert.deepEqual(none0[0], { action: '*', resource: '*', effect: 'deny' });
  assert.equal(none0.some((p) => p.action === 'skill'), false, 'no assignment: no skill is allowed, so none of OpenCode\'s own or a workspace .claude/skills is advertised');
  assert.deepEqual(sessionPermissions({ tools, skills: [] }), none0);
  const perms = sessionPermissions({ tools, skills: [offer('alpha'), offer('beta')] });
  assert.deepEqual(perms.filter((p) => p.action === 'skill'), [{ action: 'skill', resource: 'alpha', effect: 'allow' }, { action: 'skill', resource: 'beta', effect: 'allow' }]);
  assert.equal(perms.some((p) => p.action === 'skill' && (p.resource === '*' || p.effect !== 'allow')), false, 'never a wildcard skill allow');
  assert.equal(perms.some((p) => p.resource === 'gamma'), false, 'an unassigned skill is never allowed');
  assert.equal(perms.filter((p) => p.effect === 'deny').length, 1); assert.deepEqual(perms.slice(1, 3).map((p) => p.action), ['read', 'glob']);
  assert.deepEqual(skillPermissions(undefined), []);
});

test('delivery: the assigned skills are written into the session config directory, byte for byte what the digest covers, and nothing else is', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'skills-home-')); t.after(() => rmSync(home, { recursive: true, force: true }));
  const a = offer('alpha', md('alpha', 'A.', 'alpha body\n')); const b = offer('beta');
  const written = materializeSkills(join(home, 'config'), [a, b]);
  assert.deepEqual(written, [skillFile(join(home, 'config'), 'alpha'), skillFile(join(home, 'config'), 'beta')]);
  assert.equal(skillFile('/c', 'x'), '/c/opencode/skills/x/SKILL.md');
  assert.deepEqual(readdirSync(join(home, 'config', 'opencode', 'skills')).sort(), ['alpha', 'beta']);
  assert.equal(skillDigest(readFileSync(join(home, 'config', 'opencode', 'skills', 'alpha', 'SKILL.md'), 'utf8')), a.digest);
  const empty = mkdtempSync(join(tmpdir(), 'skills-empty-')); t.after(() => rmSync(empty, { recursive: true, force: true }));
  assert.deepEqual(materializeSkills(join(empty, 'config'), undefined), []); assert.equal(existsSync(join(empty, 'config')), false, 'no assignment: no skills directory at all');
});

test('the skill set is part of the configuration key: an edit, an addition or a removal is a different configuration; none keeps every existing key', () => {
  const a = offer('alpha'); const a2 = offer('alpha', md('alpha', 'Use when testing.', 'changed body\n')); const b = offer('beta');
  const k = (skills?: string | null) => configurationKey({ model: 'q', harnessName: 'opencode', harnessVersion: '2.4.1', skills });
  const base = k();
  assert.equal(base.digest, configurationKey({ model: 'q', harnessName: 'opencode', harnessVersion: '2.4.1' }).digest); assert.equal(base.skills, undefined);
  assert.equal(k(skillSetDigest([])).digest, base.digest, 'an empty set is the same as none: keys written before skills existed keep their digest');
  const d = (xs: SkillOffer[]) => k(skillSetDigest(skillRecords(xs))).digest;
  assert.notEqual(d([a]), base.digest); assert.notEqual(d([a]), d([a2]), 'editing a skill changes the key'); assert.notEqual(d([a]), d([a, b]));
  assert.equal(d([a, b]), d([b, a]), 'the order a task lists them in does not matter');
  assert.match(configurationKeyText(k(skillSetDigest(skillRecords([a])))), / \| skills [0-9a-f]{12}$/); assert.equal(configurationKeyText(base), 'q | opencode 2.x | effort unset | sampling unset | structured-output prompt-only');
});

const P: PreflightReport = { ok: true, resolvedModel: 'm', isolation: 'seatbelt', failures: [], tier: 'local-unverified', endpoint: '127.0.0.1:11234', harnessVersion: '2.4.1' };

test('provenance records the id and digest of each offered skill, sorted; the profile key covers them; a payload list is validated whole', () => {
  const a = offer('alpha'); const b = offer('beta'); const prof = { reasoning: { effort: 'high' as const, sentVia: 'reasoning_effort' as const } };
  const p = provenanceOf(P, 'opencode', prof, undefined, undefined, skillRecords([b, a]));
  assert.deepEqual(p.skills, [{ id: 'alpha', digest: a.digest }, { id: 'beta', digest: b.digest }]); assert.equal(JSON.stringify(p).includes('Do the thing'), false, 'no skill text in the record');
  assert.equal(p.profile!.key, configurationKey({ model: 'm', harnessName: 'opencode', harnessVersion: '2.4.1', profile: prof, skills: skillSetDigest(p.skills) }).digest);
  assert.notEqual(p.profile!.key, provenanceOf(P, 'opencode', prof).profile!.key);
  assert.equal(provenanceOf(P, 'opencode').skills, undefined, 'none offered: nothing invented'); assert.equal(provenanceOf(P, 'opencode', undefined, undefined, undefined, []).skills, undefined);
  assert.deepEqual(cleanProvenance(p)?.skills, p.skills);
  for (const bad of [[{ id: 'Bad', digest: a.digest }], [{ id: 'alpha', digest: 'short' }], 'alpha', [null], []]) assert.equal(cleanProvenance({ ...p, skills: bad })?.skills, undefined);
  assert.ok(cleanProvenance({ ...p, skills: [{ id: 'Bad', digest: a.digest }] }), 'a malformed list is dropped on its own; the verdict keeps its model and tier');
});

test('a triage and a review give the session exactly the assigned skills, record them on the verdict, and a task with no list offers none', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'skills-slices-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cite = offer('cite-it'); const revOnly = offer('review-only'); const skills = { triage: [cite], review: [revOnly] };
  const seen: Array<{ task: string; skills: string[] | undefined }> = [];
  const mk = (out: unknown): AgentRunner => ({ name: 'opencode', pinnedVersion: '0', preflight: async () => P, run: async (req: SessionRequest) => { seen.push({ task: req.task, skills: req.skills?.map((s) => s.id) }); return { outcome: 'completed', structuredOutput: out, usage: { toolCalls: 0, modelTurns: 1, wallMs: 1 } }; } });
  const cfg = { maxAttempts: 3, budgets: { maxToolCalls: 20, maxModelTurns: 10, wallTimeMs: 60_000 }, localModels: ['m'], expectedModel: 'm', packetRoot: dir };
  const BUG = { kind: 'bug', outcome: 'likely-bug', summary: 'Crash on save', severity: 'major', risk: 'low', quickWin: true, evidence: [{ kind: 'reporter-claim', detail: 'App exits with code 1 when saving an empty document.' }] };
  const run = async (c: object) => { const w = new FakeWorld(); const m = w.addIssue({ title: 'Saving crashes', body: 'Steps: open, save, crash.', author: 'reporter' }); let rec: TriageRecord | null = null; const kv: TriageKV = { read: () => (rec ? JSON.parse(JSON.stringify(rec)) : null), write: (_i, r) => { rec = JSON.parse(JSON.stringify(r)); } };
    const o = await runTriage({ store: w.view('operator'), item: m, runner: mk(BUG), kv, cfg: { ...cfg, ...c }, stopped: () => false }); assert.equal(o.kind, 'accepted'); return (rec as TriageRecord | null)!.marker!.provenance!; };
  const withSkills = await run({ skills }); assert.deepEqual(seen.at(-1), { task: 'triage', skills: ['cite-it'] }, 'triage gets its own list, not the review list'); assert.deepEqual(withSkills.skills, [{ id: 'cite-it', digest: cite.digest }]);
  const without = await run({}); assert.deepEqual(seen.at(-1), { task: 'triage', skills: undefined }); assert.equal(without.skills, undefined);
  const onlyReview = await run({ skills: { review: [revOnly] } }); assert.equal(seen.at(-1)!.skills, undefined, 'a task with no list gets none, whatever other tasks hold'); assert.equal(onlyReview.skills, undefined);
  const world = new FakeWorld(); world.clock = Date.parse('2026-11-18T12:00:00Z'); const n = world.addIssue({ isPr: true, title: 'p', author: 'outside' });
  world.issues.get(n)!.pull = { head: 'a1b2c3d4e5f6', base: 'base000000aa', ci: 'passing', files: [{ path: 'src/a.ts', status: 'modified', patch: '@@ -1 +1 @@\n-a\n+b' }] };
  let s: string | null = null; const rkv: ReviewKV = { read: () => (s ? (JSON.parse(s) as ReviewRecord) : null), write: (_i, r) => { s = JSON.stringify(r); } };
  const r = await runReview({ store: world.view('operator'), item: n, runner: mk({ verdict: 'no findings', findings: [] }), kv: rkv, cfg: { ...cfg, skills }, stopped: () => false });
  assert.equal(r.kind, 'accepted'); assert.deepEqual(seen.at(-1), { task: 'review', skills: ['review-only'] }); assert.deepEqual(r.marker?.provenance?.skills, [{ id: 'review-only', digest: revOnly.digest }]);
});

test('the replay record of a case lists the skills offered, never skill text, and the ids loaded only when the session observed loads', () => {
  const a = offer('alpha'); const rec = skillsOffered({ triage: [a], review: [] }, 'triage');
  assert.deepEqual(rec, { skillsOffered: [{ id: 'alpha', digest: a.digest }] }); assert.deepEqual(skillsOffered({ triage: [a] }, 'review'), {}); assert.deepEqual(skillsOffered(undefined, 'triage'), {});
  assert.equal('skillsLoaded' in rec, false);
  assert.deepEqual(loadedOf({ skillsLoaded: ['alpha'] }), { skillsLoaded: ['alpha'] }); assert.deepEqual(loadedOf({ skillsLoaded: [] }), { skillsLoaded: [] }); assert.deepEqual(loadedOf({}), {}); assert.deepEqual(loadedOf(undefined), {});
});

/** The `skill` tool part as recorded by OpenCode 2.4.1 in a live Qwen4 session through Warden's own runner (ids and statuses are the measured ones; the text is placeholder). */
const skillPart = (id: string, status: 'completed' | 'error', error?: { type: string; message: string }) => status === 'completed'
  ? { type: 'tool', id: 'call_x', name: 'skill', executed: false, state: { status, input: { id }, content: [{ type: 'text', text: `<skill_content name="${id}">…</skill_content>` }], metadata: { name: id, directory: '/scratch', truncated: false } } }
  : { type: 'tool', id: 'call_y', name: 'skill', executed: false, state: { status, input: { id }, error } };

test('loaded-skill detection reads the completed skill tool part: a refusal, a missing id, another tool, an unoffered skill and a user or idle message are not loads', () => {
  const msgs = [
    { type: 'user', content: [{ type: 'text', text: 'x' }] },
    { type: 'assistant', content: [{ type: 'reasoning', text: 'r' }, skillPart('beta', 'completed'), skillPart('alpha', 'completed'), skillPart('alpha', 'completed')] },
    { type: 'assistant', content: [skillPart('gamma', 'error', { type: 'permission.rejected', message: 'Permission denied: skill' }), skillPart('ghost', 'error', { type: 'tool.execution', message: 'Unable to load skill ghost' }), skillPart('browser', 'completed'), { type: 'tool', name: 'read', state: { status: 'completed', input: { id: 'delta' } } }, { type: 'text', text: 'done' }] },
    { type: 'idle', outcome: 'succeeded' },
  ];
  assert.deepEqual(loadedSkillIds(msgs, ['alpha', 'beta', 'gamma', 'delta']), ['alpha', 'beta'], 'sorted, once each; denied, missing, non-skill and unoffered (OpenCode\'s own "browser") never appear');
  assert.deepEqual(loadedSkillIds(msgs, ['gamma']), [], 'an offered skill whose call was refused is not loaded');
  assert.deepEqual(loadedSkillIds([], ['alpha']), []); assert.deepEqual(loadedSkillIds([{ type: 'assistant' }, null, { type: 'assistant', content: [null, {}, { type: 'tool', name: 'skill' }] }] as unknown[], ['alpha']), [], 'a malformed message never throws or counts');
});

test('provenance records which offered skills the session loaded, only among the offered ones; the key does not change with loading; a payload list is validated', () => {
  const a = offer('alpha'); const b = offer('beta'); const prof = { reasoning: { effort: 'high' as const, sentVia: 'reasoning_effort' as const } };
  const none = provenanceOf(P, 'opencode', prof, undefined, undefined, skillRecords([a, b])); const p = provenanceOf(P, 'opencode', prof, undefined, undefined, skillRecords([a, b]), ['beta', 'beta', 'stranger']);
  assert.deepEqual(p.skillsLoaded, ['beta'], 'a loaded id that was not offered is dropped'); assert.equal('skillsLoaded' in none, false, 'not observed: no field'); assert.equal(p.profile!.key, none.profile!.key, 'loading is behaviour, not configuration');
  assert.deepEqual(provenanceOf(P, 'opencode', undefined, undefined, undefined, skillRecords([a]), []).skillsLoaded, [], 'observed and none loaded is kept');
  assert.equal('skillsLoaded' in provenanceOf(P, 'opencode', undefined, undefined, undefined, [], ['alpha']), false, 'nothing offered: nothing loaded');
  assert.deepEqual(cleanProvenance(p)?.skillsLoaded, ['beta']); assert.deepEqual(cleanProvenance({ ...p, skillsLoaded: [] })?.skillsLoaded, []);
  for (const bad of [['stranger'], 'beta', [1], null]) assert.equal(cleanProvenance({ ...p, skillsLoaded: bad })?.skillsLoaded, undefined);
  assert.equal(cleanProvenance({ ...p, skills: undefined })?.skillsLoaded, undefined, 'no offered list: no loaded list');
});

test('a triage and a review record skillsLoaded on the verdict when the runner reports loads', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'skills-loaded-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cite = offer('cite-it'); const revOnly = offer('review-only');
  const mk = (out: unknown, loaded: string[]): AgentRunner => ({ name: 'opencode', pinnedVersion: '0', preflight: async () => P, run: async () => ({ outcome: 'completed', structuredOutput: out, skillsLoaded: loaded, usage: { toolCalls: 0, modelTurns: 1, wallMs: 1 } }) });
  const cfg = { maxAttempts: 3, budgets: { maxToolCalls: 20, maxModelTurns: 10, wallTimeMs: 60_000 }, localModels: ['m'], expectedModel: 'm', packetRoot: dir };
  const BUG = { kind: 'bug', outcome: 'likely-bug', summary: 'Crash on save', severity: 'major', risk: 'low', quickWin: true, evidence: [{ kind: 'reporter-claim', detail: 'App exits with code 1 when saving an empty document.' }] };
  const w = new FakeWorld(); const m = w.addIssue({ title: 'Saving crashes', body: 'Steps: open, save, crash.', author: 'reporter' }); let trec: TriageRecord | null = null; const tkv: TriageKV = { read: () => (trec ? JSON.parse(JSON.stringify(trec)) : null), write: (_i, r) => { trec = JSON.parse(JSON.stringify(r)); } };
  assert.equal((await runTriage({ store: w.view('operator'), item: m, runner: mk(BUG, ['cite-it']), kv: tkv, cfg: { ...cfg, skills: { triage: [cite] } }, stopped: () => false })).kind, 'accepted'); assert.deepEqual((trec as TriageRecord | null)!.marker!.provenance!.skillsLoaded, ['cite-it']);
  const world = new FakeWorld(); world.clock = Date.parse('2026-11-18T12:00:00Z'); const n = world.addIssue({ isPr: true, title: 'p', author: 'outside' });
  world.issues.get(n)!.pull = { head: 'a1b2c3d4e5f6', base: 'base000000aa', ci: 'passing', files: [{ path: 'src/a.ts', status: 'modified', patch: '@@ -1 +1 @@\n-a\n+b' }] };
  let s: string | null = null; const rkv: ReviewKV = { read: () => (s ? (JSON.parse(s) as ReviewRecord) : null), write: (_i, r) => { s = JSON.stringify(r); } };
  const r = await runReview({ store: world.view('operator'), item: n, runner: mk({ verdict: 'no findings', findings: [] }, []), kv: rkv, cfg: { ...cfg, skills: { review: [revOnly] } }, stopped: () => false });
  assert.equal(r.kind, 'accepted'); assert.deepEqual(r.marker?.provenance?.skillsLoaded, [], 'offered, observed, none loaded');
});
