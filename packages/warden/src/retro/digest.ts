import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import type { Store } from '../github/store.ts';
import { readOnly } from '../github/store.ts';
import { isControlLedger } from '../state/model.ts';
import type { Ledger } from '../state/model.ts';
import { LEDGER_MARK, parseLedger } from '../writer/protocol.ts';
import type { InstanceStorage } from '../storage/instance.ts';
import { fence } from '../factory/decision-card.ts';
import { iso } from '../util.ts';

/** ADR 0020 (W-59): the digest of `read-after` changes. It is a REPORT, not a task: built from the ledger records of pull requests Warden merged (`Ledger.merged.attention`), plus each pull request's diff and
 *  linked issues read from GitHub when it is built. It needs no model. Nothing waits on it: no merge decision, gate, hold, clock or task reads it or its mark, so an unread digest never pauses work, and silence is
 *  neither approval nor disapproval. The mark only remembers which merged pull requests an earlier digest already listed, so each appears once. */
export interface DigestEntry {
  item: number; title: string; at: string; head: string; origin: string; linked: Array<{ number: number; title: string }>;
  groups: Array<{ class: string; files: Array<{ path: string; patch?: string }> }>;
}
export const digestMarkPath = (st: InstanceStorage) => st.path('retro', 'digest-mark.json');
export const readDigestMark = (st: InstanceStorage): number[] => { const f = digestMarkPath(st); const m = existsSync(f) ? st.readJson<{ listed?: unknown }>(f) : null; return Array.isArray(m?.listed) ? (m!.listed as unknown[]).filter((n): n is number => Number.isInteger(n)) : []; };

/** The merged pull requests with `read-after` records that no earlier digest listed, oldest first. A failed read throws: it never reads as "nothing merged". */
export async function gatherDigest(store: Store, listed: readonly number[]): Promise<DigestEntry[]> {
  const ro = readOnly(store); const seen = new Set(listed); const out: DigestEntry[] = [];
  for (const it of await ro.listIssues({ state: 'all' })) {
    if (!it.isPr || seen.has(it.number)) continue;
    const l = (await ro.listComments(it.number)).filter((c) => c.body.startsWith(LEDGER_MARK)).map((c) => parseLedger(c.body)).find(Boolean) as Ledger | undefined;
    if (!l || isControlLedger(l) || l.state !== 'merged' || !l.merged?.attention.length) continue;
    const pull = await ro.getPull(it.number);
    const linked: DigestEntry['linked'] = [];
    for (const n of l.linked) { const issue = await ro.getIssue(n); if (!issue.isPr) linked.push({ number: n, title: issue.title }); }
    out.push({ item: it.number, title: it.title, at: l.merged.at, head: l.merged.head, origin: l.merged.origin, linked,
      groups: l.merged.attention.map((g) => ({ class: g.class, files: g.paths.map((path) => ({ path, patch: pull.files.find((f) => f.path === path)?.patch })) })) });
  }
  return out.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.item - b.item);
}

export function renderDigest(entries: readonly DigestEntry[], o: { repo: string; now: number }): string {
  const day = iso(o.now).slice(0, 10);
  const lines = [`# Warden digest of read-after changes ${day}`, '',
    `${entries.length} merged pull request(s) changed paths you named \`read-after\` since the previous digest${entries.length ? `: ${iso(Date.parse(entries[0].at)).slice(0, 10)} to ${iso(Date.parse(entries[entries.length - 1].at)).slice(0, 10)}` : ''}. This is a report. Nothing waits on it, nothing in it is applied, and not reading it changes nothing: silence is neither approval nor disapproval.`, ''];
  for (const e of entries) {
    lines.push(`## PR #${e.item}: ${e.title}`, '', `- Merged ${e.at} at head ${e.head.slice(0, 12)}; source: ${e.origin}. https://github.com/${o.repo}/pull/${e.item}`,
      `- Linked issue(s): ${e.linked.length ? e.linked.map((i) => `#${i.number} ${i.title}`).join('; ') : 'none recorded'}`, '');
    for (const g of e.groups) { lines.push(`### Class ${g.class}`, ''); for (const f of g.files) lines.push(`**${f.path}**`, f.patch ? fence(f.patch) : '(GitHub gave no patch text for this file; read it on the pull request)', ''); }
  }
  return lines.join('\n');
}

export interface DigestRun { entries: number; items: number[]; file?: string; report?: string }
/** Build the digest, write it under the instance's `retro/` directory, and only then remember what it listed. `dryRun` reads and counts and writes nothing. */
export async function runDigest(st: InstanceStorage, store: Store, o: { repo: string; now: number; dryRun?: boolean }): Promise<DigestRun> {
  const entries = await gatherDigest(store, readDigestMark(st)); const items = entries.map((e) => e.item);
  if (!entries.length || o.dryRun) return { entries: entries.length, items };
  const report = renderDigest(entries, o); mkdirSync(st.path('retro'), { recursive: true, mode: 0o700 });
  const file = st.path('retro', `digest-${iso(o.now).replace(/[:.]/g, '-')}.md`); writeFileSync(file, report, { mode: 0o600 });
  st.writeJson(digestMarkPath(st), { listed: [...readDigestMark(st), ...items] });
  return { entries: entries.length, items, file, report };
}
