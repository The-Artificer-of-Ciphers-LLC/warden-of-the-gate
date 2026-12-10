/** Structured result the review session must return. Ajv checks SHAPE only; scope, head binding and verdict consistency are validated
 *  separately by warden-core (validity is necessary, never sufficient). */
import { environmentProblemSchema } from '../runner/environment-problem.ts';
export const SEVERITIES =['blocker', 'major', 'minor', 'nit'] as const;
export type Severity = (typeof SEVERITIES)[number];
export interface Finding { id: string; severity: Severity; path: string; line: number; rationale: string; correction: string; /** Set by warden-core after validation, never by the model (the result schema forbids extra fields). */ fingerprint?: string; inline?: boolean; /** Optional, model-supplied, 0..1: used only by `review.uncertainFindings: drop-below-confidence`. */ confidence?: number }
export interface ReviewOutput { verdict: 'no findings' | 'changes needed'; findings: Finding[]; revalidated?: Array<{ id: string; status: 'open' | 'resolved' }>;
  /** W-48: the prior maintainer decisions on this pull request that bear on the review, by the id they were shown with. Only ids the session was shown are accepted. */ priorDecisions?: Array<{ id: string; bearing: string }> }

export const reviewResultSchema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object', additionalProperties: false, required: ['verdict', 'findings'],
  properties: {
    verdict: { enum: ['no findings', 'changes needed'] },
    findings: { type: 'array', items: {
      type: 'object', additionalProperties: false, required: ['id', 'severity', 'path', 'line', 'rationale', 'correction'],
      properties: {
        id: { type: 'string', pattern: '^[A-Za-z0-9_-]+$' }, severity: { enum: [...SEVERITIES] }, path: { type: 'string', minLength: 1 },
        line: { type: 'integer', minimum: 1 }, confidence: { type: 'number', minimum: 0, maximum: 1 }, rationale: { type: 'string', minLength: 1 }, correction: { type: 'string', minLength: 1 },
      } } },
    priorDecisions: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'bearing'], properties: { id: { type: 'string', minLength: 1 }, bearing: { type: 'string', minLength: 1 } } } },
    revalidated: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'status'],
      properties: { id: { type: 'string' }, status: { enum: ['open', 'resolved'] } } } },
    environmentProblem: environmentProblemSchema,
  },
} as const;
