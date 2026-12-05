import type { Orders } from '../config/load.ts';
import { sha256 } from '../util.ts';

/** ADR 0018 (decided 2026-11-26): a rule a session cites to skip, narrow or abstain from work must resolve to an `.github/ORDERS.yaml` program, a `.github/warden.yml` key or approved spec text on the trusted base. The session
 *  lists its citations in a structured field of the Implement result (never in prose); this resolver checks each one deterministically and the model never grades its own citation.
 *  `ref` is: a program `name` (orders), a dotted key path such as `verify.mutation.enabled` (config; defaults count, as they are part of the effective config), or a verbatim quotation (spec). */
export const CITATION_KINDS = ['orders', 'config', 'spec'] as const;
export type CitationKind = (typeof CITATION_KINDS)[number];
export interface Citation { kind: CitationKind; ref: string }
/** Spec quotations shorter than this (after whitespace is collapsed) prove nothing: a single common word "resolves" anywhere. */
export const MIN_SPEC_QUOTE = 12;

/** The `citations` property of the Implement result schema (ADR 0018). Ajv checks SHAPE only; whether a citation resolves is `resolveCitations`. */
export const citationsSchema = { type: 'array', maxItems: 20, items: { type: 'object', additionalProperties: false, required: ['kind', 'ref'],
  properties: { kind: { enum: [...CITATION_KINDS] }, ref: { type: 'string', minLength: 1, maxLength: 600 } } } } as const;

/** What Warden resolves against. All of it comes from the trusted base, never from the change under test. `config`: the effective (default-merged) `warden.yml`. `spec`: approved spec texts (for example the approved criteria). */
export interface CitationSources { orders: Orders | null; config: unknown; spec: readonly string[]; /** Set when there is no pinned spec text to resolve against: every spec citation is then unresolved with this reason (never a fallback to live issue text). */ specUnavailable?: string }

/** The spec text as pinned in the ledger-side record (ImplRecord): the issue title and body at the earliest trusted point, with the sha256 of exactly what is stored. Bounded; text beyond the bound is cut before hashing, so a quotation from the cut part cannot resolve. */
export const MAX_PINNED_SPEC_CHARS = 20_000;
export interface PinnedSpec { title: string; body: string; sha256: string; truncated?: true }
const specDigest = (title: string, body: string) => sha256(JSON.stringify([title, body]));
export function pinSpec(title: string, body: string): PinnedSpec {
  const t = title.slice(0, 500); const b = body.slice(0, MAX_PINNED_SPEC_CHARS); const cut = t.length < title.length || b.length < body.length;
  return { title: t, body: b, sha256: specDigest(t, b), ...(cut ? { truncated: true as const } : {}) };
}
/** The sources a pinned spec yields: its texts when it is well-formed and hashes to its recorded digest, else an `unavailable` reason (a missing, malformed or altered pin never resolves anything). */
export function pinnedSpecSources(p: unknown): { spec: string[] } | { unavailable: string } {
  const x = p as Partial<PinnedSpec> | null | undefined;
  if (!x || typeof x !== 'object') return { unavailable: 'no spec text is pinned for this item, so a spec quotation cannot be checked' };
  if (typeof x.title !== 'string' || typeof x.body !== 'string' || typeof x.sha256 !== 'string' || x.title.length > 500 || x.body.length > MAX_PINNED_SPEC_CHARS) return { unavailable: 'the pinned spec text is malformed, so a spec quotation cannot be checked' };
  if (specDigest(x.title, x.body) !== x.sha256) return { unavailable: 'the pinned spec text does not match its recorded digest, so a spec quotation cannot be checked' };
  return { spec: [x.title, x.body] };
}
/** One citation that did not resolve. `index` is its position in the model's `citations` array. */
export interface UnresolvedCitation { index: number; kind: CitationKind; ref: string; reason: string }
/** The machine-readable result: `ok` is true only when every citation resolved. An unresolved citation is a finding on the session output (the item returns to its previous state, the citations shown), and, once W-29 exists, a breach recorded against the model;
 *  W-29 consumes `unresolved` (model, task and item come from the caller's context). */
export interface CitationCheck { ok: boolean; checked: number; unresolved: UnresolvedCitation[] }

const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
const KEY_PATH = /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/;

function configHas(config: unknown, ref: string): boolean {
  if (!KEY_PATH.test(ref)) return false;
  let at: unknown = config;
  for (const k of ref.split('.')) { if (at === null || typeof at !== 'object' || Array.isArray(at) || !Object.hasOwn(at, k)) return false; at = (at as Record<string, unknown>)[k]; }
  return true;
}

function whyUnresolved(c: Citation, s: CitationSources): string | null {
  if (c.kind === 'orders') return s.orders?.programs.some((p) => p.name === c.ref) ? null : `no ORDERS.yaml program is named "${c.ref}"`;
  if (c.kind === 'config') return configHas(s.config, c.ref) ? null : `warden.yml has no key "${c.ref}"`;
  if (s.specUnavailable) return s.specUnavailable;
  const q = squash(c.ref);
  if (q.length < MIN_SPEC_QUOTE) return `a spec quotation must be at least ${MIN_SPEC_QUOTE} characters`;
  return s.spec.some((t) => squash(t).includes(q)) ? null : 'the quotation is not in the approved spec text';
}

/** Check every citation the session made. An unknown kind or a non-string ref (a model can pass the shape check only if it is valid, but the resolver never trusts that) is unresolved, never thrown. No citations resolves trivially. */
export function resolveCitations(citations: readonly Citation[] | undefined, sources: CitationSources): CitationCheck {
  const unresolved: UnresolvedCitation[] = [];
  (citations ?? []).forEach((c, index) => {
    const ok = c && CITATION_KINDS.includes(c.kind) && typeof c.ref === 'string';
    const reason = ok ? whyUnresolved(c, sources) : 'not a recognised citation';
    if (reason) unresolved.push({ index, kind: c?.kind, ref: String(c?.ref), reason });
  });
  return { ok: !unresolved.length, checked: (citations ?? []).length, unresolved };
}

/** The finding text for the PR card or ledger notice: one line, every unresolved citation named, or [] when all resolved. */
export function citationFindings(check: CitationCheck): string[] {
  if (check.ok) return [];
  const rows = check.unresolved.slice(0, 8).map((u) => `${u.kind} "${u.ref.length > 80 ? `${u.ref.slice(0, 80)}...` : u.ref}": ${u.reason}`);
  return [`the session cited a rule that does not resolve to ORDERS.yaml, warden.yml or approved spec text (${rows.join('; ')}${check.unresolved.length > 8 ? `; and ${check.unresolved.length - 8} more` : ''}): a cited rule must be real (ADR 0018)`];
}
