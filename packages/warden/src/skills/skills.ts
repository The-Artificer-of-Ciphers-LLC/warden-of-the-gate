import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import type { ConfigSource } from '../config/load.ts';

/** ADR 0035: a skill is a directory with a `SKILL.md` (Agent Skills format: frontmatter `name` and `description`, then a body of instructions). It adds guidance and never a tool, a server or a permission.
 *  Two sources, both trusted: the skills Warden ships in its own package (`packages/warden/skills/<id>/SKILL.md`) and the governed repository's `.github/warden/skills/<id>/SKILL.md`, read from the trusted base
 *  through the same ConfigSource as `.github/warden.yml` (config/trusted.ts), never from a pull request head or a working tree. Only the SKILL.md file of a skill is read and delivered. */
export const REPO_SKILLS_DIR = '.github/warden/skills';
export const BUILTIN_SKILLS_DIR = fileURLToPath(new URL('../../skills/', import.meta.url));
/** The tasks whose sessions carry skills today: the ones whose slices pass the assignment into the session request AND record the offered skills in a provenance (triage and review on the verdict; implement and rework on the per-session record in their own state file). Retro opens sessions too but is not wired, so naming it is refused rather than silently ignored. */
export const SKILL_TASKS = ['triage', 'review', 'implement', 'rework'] as const;
/** The Agent Skills name form (lowercase letters, digits, single hyphens). It is also what keeps an id from naming a path. */
export const SKILL_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** A skill as offered to one session. `text` is the exact SKILL.md the session is given; `digest` is its sha256. */
export interface SkillOffer { id: string; description: string; body: string; text: string; digest: string; source: 'builtin' | 'repository' }
/** What provenance and the configuration key keep: the id and the digest, never the text. */
export interface SkillRecord { id: string; digest: string }
export type SkillOffers = Partial<Record<string, SkillOffer[]>>;

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
export const skillDigest = (text: string): string => createHash('sha256').update(text).digest('hex');
export const skillRecords = (offers: readonly SkillRecord[] | undefined): SkillRecord[] => (offers ?? []).map((s) => ({ id: s.id, digest: s.digest })).sort(byId);
/** The digest the configuration key carries: ids and digests, sorted, so the order a task lists them in does not matter. Null when none. */
export const skillSetDigest = (skills: readonly SkillRecord[] | undefined): string | null => {
  const recs = (skills ?? []).map((s) => ({ id: s.id, digest: s.digest })).sort(byId);
  return recs.length ? skillDigest(JSON.stringify(recs)) : null;
};

/** Parses one SKILL.md. The name must equal the directory id; the description must be a non-empty string; the body is everything after the frontmatter. */
export function parseSkill(id: string, text: string, source: SkillOffer['source'] = 'repository'): { ok: true; offer: SkillOffer } | { ok: false; error: string } {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n([\s\S]*))?$/);
  if (!m) return { ok: false, error: 'it has no frontmatter (a SKILL.md opens with a "---" block holding name and description)' };
  let fm: unknown; try { fm = parse(m[1], { uniqueKeys: true }); } catch (e) { return { ok: false, error: `its frontmatter is not valid YAML (${String((e as Error).message).split('\n')[0]})` }; }
  if (!fm || typeof fm !== 'object' || Array.isArray(fm)) return { ok: false, error: 'its frontmatter is not a mapping' };
  const f = fm as Record<string, unknown>;
  if (typeof f.name !== 'string' || !f.name) return { ok: false, error: 'its frontmatter has no name' };
  if (f.name !== id) return { ok: false, error: `its frontmatter name "${f.name}" is not its directory id "${id}"` };
  if (typeof f.description !== 'string' || !f.description.trim()) return { ok: false, error: 'its frontmatter has no description' };
  return { ok: true, offer: { id, description: f.description.trim(), body: (m[2] ?? '').trim(), text, digest: skillDigest(text), source } };
}

/** One skill by id: the repository's trusted copy, else Warden's built-in one. An id found in both is refused: a repository file never silently replaces a built-in skill. */
export function resolveSkill(id: string, src: ConfigSource, builtinDir: string = BUILTIN_SKILLS_DIR): { ok: true; offer: SkillOffer } | { ok: false; error: string } {
  if (!SKILL_ID.test(id)) return { ok: false, error: `"${id}" is not a skill id (lowercase letters, digits and single hyphens)` };
  const repoRel = `${REPO_SKILLS_DIR}/${id}/SKILL.md`; const builtinFile = `${builtinDir.replace(/\/$/, '')}/${id}/SKILL.md`;
  const repoText = src.read(repoRel);
  const builtinText = existsSync(builtinFile) ? readFileSync(builtinFile, 'utf8') : null;
  if (repoText !== null && builtinText !== null) return { ok: false, error: `"${id}" is both a built-in skill and ${repoRel}; rename the repository's skill` };
  if (repoText === null && builtinText === null) return { ok: false, error: `"${id}" names no skill (looked for the built-in skill and ${repoRel} on the trusted base)` };
  const p = parseSkill(id, (repoText ?? builtinText)!, repoText !== null ? 'repository' : 'builtin');
  return p.ok ? p : { ok: false, error: `skill "${id}": ${p.error}` };
}

/** Resolves a task-to-ids assignment (`runtime.skills`). Every problem is returned, so a bad id is a configuration error and never a silent omission. A task with no list gets none. */
export function resolveAssignments(assign: Record<string, string[]>, src: ConfigSource, builtinDir?: string): { offers: SkillOffers; errors: string[] } {
  const offers: SkillOffers = {}; const errors: string[] = [];
  for (const [task, ids] of Object.entries(assign)) {
    if (!(SKILL_TASKS as readonly string[]).includes(task)) { errors.push(`/runtime/skills names task "${task}", which does not carry skills (tasks: ${SKILL_TASKS.join(', ')})`); continue; }
    const seen = new Set<string>(); const list: SkillOffer[] = [];
    for (const id of ids) {
      if (seen.has(id)) { errors.push(`/runtime/skills/${task} lists "${id}" twice`); continue; } seen.add(id);
      const r = resolveSkill(id, src, builtinDir); if (!r.ok) errors.push(`/runtime/skills/${task}: ${r.error}`); else list.push(r.offer);
    }
    if (list.length) offers[task] = list;
  }
  return { offers, errors };
}

/** Delivery shape: where a session's copy lives under the per-run XDG_CONFIG_HOME, and the permission that allows exactly it (OpenCode 2.4.1 spike: `skill@<id>`, which the session API takes as action `skill`, resource `<id>`). */
export const skillFile = (configHome: string, id: string): string => `${configHome}/opencode/skills/${id}/SKILL.md`;
export const skillPermissions = (skills: readonly Pick<SkillOffer, 'id'>[] | undefined) => (skills ?? []).map((s) => ({ action: 'skill', resource: s.id, effect: 'allow' as const }));
/** Writes the assigned skills and their companion files into the session's own per-run config directory.
 *  The text written is the text the digest covers.
 *  Companion files are referenced by `[[COMPANION:relative/path]]` markers in the skill body,
 *  and are written relative to the same `<id>/` subdirectory as the SKILL.md.
 *  Only markers that reference existing files under the skill's source directory are delivered.
 */
export function materializeSkills(configHome: string, skills: readonly SkillOffer[] | undefined): string[] {
  const written: string[] = [];
  const companionMap: Record<string, string[]> = {}; // id -> list of companion paths
  for (const s of skills ?? []) {
    const f = skillFile(configHome, s.id);
    mkdirSync(path.dirname(f), { recursive: true });
    writeFileSync(f, s.text);
    written.push(f);
    // Scan the skill body for [[COMPANION:relative/path]] markers
    const companionPaths = extractCompanionPaths(s.text, s.id);
    if (companionPaths.length > 0) {
      companionMap[s.id] = companionPaths;
    }
  }
  // Write companion files from the built-in skills source directory
  for (const [id, paths] of Object.entries(companionMap)) {
    const idDir = path.dirname(skillFile(configHome, id));
    for (const relPath of paths) {
      const companionFile = path.join(idDir, relPath);
      mkdirSync(path.dirname(companionFile), { recursive: true });
      // Read the actual content from the skill's source directory
      const srcPath = path.join(BUILTIN_SKILLS_DIR.replace(/\\\/$/, ''), id, relPath);
      if (existsSync(srcPath)) {
        const srcContent = readFileSync(srcPath, 'utf8');
        writeFileSync(companionFile, srcContent);
        written.push(companionFile);
      }
    }
  }
  return written;
}

/** Extract [[COMPANION:relative/path]] markers from skill text. */
function extractCompanionPaths(skillText: string, skillId: string): string[] {
  // Find all [[COMPANION:path]] markers
  const matches = skillText.match(/\[\[COMPANION:([^\]]+)\]\]/g) || [];
  const paths: string[] = [];
  for (const m of matches) {
    const inner = m.slice(2, -2).trim(); // strip [[ and ]]
    paths.push(inner);
  }
  return paths;
}

/** Which offered skills a session actually loaded, read from OpenCode's own recorded messages. Measured shape (OpenCode 2.4.1, live, Qwen4): an assistant message holds a content part
 *  `{ type: 'tool', name: 'skill', state: { status: 'completed' | 'error', input: { id }, ... } }`. `completed` is a load; a refused call (`error`, `permission.rejected`) or an id that names nothing
 *  (`error`, `tool.execution`) is not. Only ids that were offered count, so a built-in OpenCode skill never appears in the record. Sorted, no repeats. */
export function loadedSkillIds(messages: readonly unknown[], offered: readonly string[]): string[] {
  const out = new Set<string>();
  for (const m of messages as Array<{ type?: string; content?: unknown }>) {
    if (m?.type !== 'assistant' || !Array.isArray(m.content)) continue;
    for (const c of m.content as Array<{ type?: string; name?: string; state?: { status?: string; input?: { id?: unknown } } }>) {
      const id = c?.state?.input?.id;
      if (c?.type === 'tool' && c.name === 'skill' && c.state?.status === 'completed' && typeof id === 'string' && offered.includes(id)) out.add(id);
    }
  }
  return [...out].sort();
}
