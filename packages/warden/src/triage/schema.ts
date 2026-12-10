/** Triage result contract. Ajv checks SHAPE; warden-core validates outcome-specific completeness separately. kind, severity, risk and quickWin are
 *  independent facets: none is derived from another. The model can recommend `not-actionable` but `wontfix` is a maintainer decision and is not
 *  representable here. A bug is only ever `likely-bug` from model output: confirmation needs trusted executor evidence (verification work). */
import { TRIAGE_RULES } from './rules.ts';
import type { TriageCtx } from './rules.ts';
import { environmentProblemSchema } from '../runner/environment-problem.ts';
export const KINDS = ['bug', 'enhancement', 'feature', 'question', 'other'] as const;
export const OUTCOMES = ['likely-bug', 'needs-info', 'feature-proposal', 'escalate', 'not-actionable'] as const;
export type Kind = (typeof KINDS)[number]; export type Outcome = (typeof OUTCOMES)[number];
export interface Proposal { scope: string; acceptance: string[]; approach: string; affectedAreas: string[]; interfaces: string; migration: string; blastRadius: string; alternatives: string[]; unresolved: string[] }
export interface TriageOutput {
  kind: Kind; outcome: Outcome; summary: string; severity?: 'blocker' | 'major' | 'minor' | 'nit' | null; risk?: 'low' | 'medium' | 'high' | 'uncertain' | null; quickWin?: boolean | null;
  evidence?: Array<{ kind: 'reporter-claim' | 'citation' | 'observation' | 'prior-decision'; detail: string }>; questions?: string[]; /** A field the reply does not use may come as null (or, for escalation, an empty string): it counts as absent. This holds for severity, risk and quickWin too: only `likely-bug` requires severity and risk, and null does not satisfy that. Completeness rules still reject it where the outcome needs it. */ proposal?: Proposal | null; escalation?: string | null;
}
// No length or count limits (owner ruling 2026-11-29: no limit that is not measured).
const str = { type: 'string', minLength: 1 } as const;
export const triageResultSchema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema', type: 'object', additionalProperties: false, required: ['kind', 'outcome', 'summary'],
  properties: {
    kind: { enum: [...KINDS] }, outcome: { enum: [...OUTCOMES] }, summary: str,
    severity: { enum: ['blocker', 'major', 'minor', 'nit', null] }, risk: { enum: ['low', 'medium', 'high', 'uncertain', null] }, quickWin: { type: ['boolean', 'null'] },
    evidence: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['kind', 'detail'], properties: { kind: { enum: ['reporter-claim', 'citation', 'observation', 'prior-decision'] }, detail: str } } },
    questions: { type: 'array', items: str },
    proposal: { anyOf: [{ type: 'null' }, { type: 'object', additionalProperties: false, required: ['scope', 'acceptance', 'approach', 'affectedAreas', 'interfaces', 'migration', 'blastRadius', 'alternatives', 'unresolved'],
      properties: { scope: str, acceptance: { type: 'array', items: str }, approach: str, affectedAreas: { type: 'array', items: str }, interfaces: str, migration: str, blastRadius: str, alternatives: { type: 'array', items: str }, unresolved: { type: 'array', items: str } } }] },
    escalation: { type: ['string', 'null'] },
    environmentProblem: environmentProblemSchema,
  },
} as const;
/** The schema a session is given. The `prior-decision` evidence kind is offered only when a prior decision is shown for the case, so the model is never invited to cite one that is absent
 *  (#112: 199 of 275 attempts in one replay were rejected for citing a decision that was never shown). `triageResultSchema` is the full contract. */
export function triageSchemaFor(priorShown: boolean, snapshot: boolean): object {
  if (priorShown && snapshot) return triageResultSchema;
  // #184 part 3(a): `citation` is offered only when the session has a repository snapshot to cite from; without one there is nothing a citation could resolve against (ADR 0028 part 3).
  const kinds = triageResultSchema.properties.evidence.items.properties.kind.enum.filter((k) => (priorShown || k !== 'prior-decision') && (snapshot || k !== 'citation'));
  const evidence = { ...triageResultSchema.properties.evidence, items: { ...triageResultSchema.properties.evidence.items, properties: { ...triageResultSchema.properties.evidence.items.properties, kind: { enum: kinds } } } };
  return { ...triageResultSchema, properties: { ...triageResultSchema.properties, evidence } };
}

/** Outcome-specific completeness. Returns null when complete, else the reason the WHOLE result is rejected. */
export function incomplete(o: TriageOutput, ctx?: TriageCtx): string | null {
  for (const r of TRIAGE_RULES) { if (typeof r.check !== 'function') continue; const why = r.check(o, ctx); if (why) return why; }
  return null;
}
