import { KINDS } from './schema.ts';
import type { Kind } from './schema.ts';

const str = { type: 'string', minLength: 1 } as const;
const strings = { type: 'array', items: str } as const;
const evidence = {
  type: 'object', additionalProperties: false, required: ['status', 'detail', 'citations'],
  properties: { status: { enum: ['found', 'unknown'] }, detail: str, citations: strings },
} as const;

export interface StageEvidence { status: 'found' | 'unknown'; detail: string; citations: string[] }
export interface Classification { kind: Kind; rationale: string }
export const classificationSchema = {
  type: 'object', additionalProperties: false, required: ['kind', 'rationale'],
  properties: { kind: { enum: [...KINDS] }, rationale: str },
} as const;

export interface DefectInvestigation {
  diagnosis: { currentBehavior: string; expectedBehavior: string; cause: StageEvidence; blastRadius: StageEvidence; limitations: string[] };
  agentBrief: { summary: string; currentBehavior: string; desiredBehavior: string; interfaces: string[]; acceptance: string[]; outOfScope: string[] };
  reclassification?: Classification;
}
export const defectInvestigationSchema = {
  type: 'object', additionalProperties: false, required: ['diagnosis', 'agentBrief'],
  properties: {
    diagnosis: { type: 'object', additionalProperties: false, required: ['currentBehavior', 'expectedBehavior', 'cause', 'blastRadius', 'limitations'],
      properties: { currentBehavior: str, expectedBehavior: str, cause: evidence, blastRadius: evidence, limitations: strings } },
    agentBrief: { type: 'object', additionalProperties: false, required: ['summary', 'currentBehavior', 'desiredBehavior', 'interfaces', 'acceptance', 'outOfScope'],
      properties: { summary: str, currentBehavior: str, desiredBehavior: str, interfaces: strings, acceptance: strings, outOfScope: strings } },
    reclassification: classificationSchema,
  },
} as const;

export interface RequestInvestigation { priorDenial: StageEvidence; shippedBehavior: StageEvidence; integration: StageEvidence; blastRadius: StageEvidence; limitations: string[] }
export const requestInvestigationSchema = {
  type: 'object', additionalProperties: false, required: ['priorDenial', 'shippedBehavior', 'integration', 'blastRadius', 'limitations'],
  properties: { priorDenial: evidence, shippedBehavior: evidence, integration: evidence, blastRadius: evidence, limitations: strings },
} as const;

/** Source assertions require citations; absence of a repository cannot establish any. */
export function evidenceProblem(values: StageEvidence[], repo?: string): string | null {
  for (const e of values) {
    if (e.status === 'found') {
      if (!repo || !e.citations.length) return 'source finding requires available repository context and a citation';
      for (const citation of e.citations) {
        const match = /^(?:\.\/)?(?:repo\/)?(.+):([1-9]\d*)$/.exec(citation);
        if (!match || isAbsolute(match[1])) return 'source citation must be a repository-relative path:line';
        try {
          const root = realpathSync(repo); const file = realpathSync(resolve(root, match[1])); const rel = relative(root, file);
          if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel) || Number(match[2]) > readFileSync(file, 'utf8').split('\n').length) return 'source citation is outside the snapshot or line range';
        } catch { return 'source citation is not a readable file in the snapshot'; }
      }
    }
    if (e.status === 'unknown' && e.citations.length) return 'unknown evidence must not carry citations';
  }
  return null;
}
import { readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
