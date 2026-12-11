import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWardenSchema } from '../src/config/schemas.ts';
import { DEFAULT_WARDEN } from '../src/config/defaults.ts';
import { budgetsFor } from '../src/commands/common.ts';
import { reviewPostIntent } from '../src/review/record.ts';
import { reviewResultSchema } from '../src/review/schema.ts';
import { ajv } from '../src/config/schemas.ts';
import type { Marker } from '../src/review/slice.ts';

const base = { schemaVersion: 1, repository: 'acme/widgets', maintainers: ['maint1'] };
const ok = (o: unknown) => validateWardenSchema({ ...base, ...(o as object) }) === true;

test('config: the review keys validate; unknown or out-of-range values are refused; the defaults are the documented ones', () => {
  assert.equal(ok({ review: { maxPostedFindings: 3, uncertainFindings: 'drop-below-confidence', minConfidence: 0.7 } }), true);
  assert.equal(ok({ review: { maxPostedFindings: 0 } }), false); assert.equal(ok({ review: { maxPostedFindings: 51 } }), true, 'a set value is honored; the schema has no ceiling');
  assert.equal(ok({ review: { uncertainFindings: 'guess' } }), false); assert.equal(ok({ review: { minConfidence: 1.5 } }), false); assert.equal(ok({ review: { surprise: true } }), false);
  assert.deepEqual(DEFAULT_WARDEN.review, { maxPostedFindings: undefined, uncertainFindings: 'maintainer-decides', minConfidence: 0.5 });
});

test('config: per-task session budgets validate and override the shared ones for that task only (PRD budgets [R])', () => {
  assert.equal(ok({ runtime: { budgets: { perTask: { review: { maxModelTurns: 60, maxToolCalls: 400, wallTimeSeconds: 2400 }, triage: { maxModelTurns: 8 } } } } }), true);
  assert.equal(ok({ runtime: { budgets: { perTask: { implement: { maxModelTurns: 8 }, rework: { wallTimeSeconds: 900 }, retro: { maxToolCalls: 1 } } } } }), true, 'W-15: every model task has its own budget keys'); assert.equal(ok({ runtime: { budgets: { perTask: { deploy: { maxModelTurns: 8 } } } } }), false); assert.equal(ok({ runtime: { budgets: { perTask: { review: { maxModelTurns: 0 } } } } }), false);
  const cfg = structuredClone(DEFAULT_WARDEN) as never as Parameters<typeof budgetsFor>[0]; (cfg.runtime.budgets as { perTask: object }).perTask = { review: { maxModelTurns: 60 } };
  assert.deepEqual(budgetsFor(cfg, 'review'), { maxToolCalls: Infinity, maxModelTurns: 60, wallTimeMs: Infinity }); assert.deepEqual(budgetsFor(cfg, 'triage'), { maxToolCalls: Infinity, maxModelTurns: Infinity, wallTimeMs: Infinity });
  // Owner ruling 2026-11-29: no session budget is set until a run measures it, so an unset budget is no cap; no schema maximum caps one either.
  assert.deepEqual(budgetsFor(structuredClone(DEFAULT_WARDEN) as never), { maxToolCalls: Infinity, maxModelTurns: Infinity, wallTimeMs: Infinity });
  assert.equal(ok({ runtime: { budgets: { maxModelTurns: 5000, maxToolCalls: 100_000, wallTimeSeconds: 86_400 } } }), true);
  assert.deepEqual(DEFAULT_WARDEN.runtime.budgets.perTask, {}, 'no per-task number is set until a replay measures it');
});

test('a finding may report a confidence between 0 and 1; anything else is refused by the result schema', () => {
  const v = ajv.compile(reviewResultSchema); const f = (c: unknown) => ({ verdict: 'changes needed', findings: [{ id: 'a', severity: 'minor', path: 'x', line: 1, rationale: 'r', correction: 'c', ...(c === undefined ? {} : { confidence: c }) }] });
  assert.equal(v(f(undefined)), true); assert.equal(v(f(0.4)), true); assert.equal(v(f(1.2)), false); assert.equal(v(f('high')), false);
});

const M = (cs: Array<number | undefined>): Marker => ({ head: 'h1', base: 'b1', verdict: 'changes needed', ci: 'passing', acceptedAt: '2026-11-27T10:00:00.000Z',
  findings: cs.map((c, i) => ({ id: 'f' + i, severity: 'minor' as const, path: 'src/a.ts', line: i + 1, rationale: 'r', correction: 'c', fingerprint: String(i).padStart(16, '0'), inline: true, ...(c === undefined ? {} : { confidence: c }) })) });

test('posting: the cap and drop-below-confidence decide what is posted; the recorded review (ledger) keeps every finding', () => {
  const m = M([0.9, 0.2, undefined, 0.6]);
  const all = reviewPostIntent({ repo: 'a/b', item: 1, marker: m }); assert.equal((all.payload.findings as unknown[]).length, 4);
  const capped = reviewPostIntent({ repo: 'a/b', item: 1, marker: m, cap: 2 }); assert.equal((capped.payload.findings as unknown[]).length, 2); assert.equal(capped.payload.omitted, 2);
  const dropped = reviewPostIntent({ repo: 'a/b', item: 1, marker: m, uncertain: { option: 'drop-below-confidence', minConfidence: 0.5 } }); assert.deepEqual((dropped.payload.findings as Array<{ line: number }>).map((x) => x.line), [1, 3, 4], 'the 0.2 finding is not posted; the one with no reported confidence is kept');
  assert.equal(m.findings.length, 4, 'the marker the ledger is recorded from is untouched');
});

type PostedFinding = { line: number; uncertain?: { option: string; confidence: number; minConfidence: number } };
test('W-23: each option records itself with every finding it affected; a finding that reports no confidence, or enough of it, is untouched', () => {
  const m = M([0.9, 0.2, undefined, 0.6]);
  const decide = reviewPostIntent({ repo: 'a/b', item: 1, marker: m, uncertain: { option: 'maintainer-decides', minConfidence: 0.5 } });
  const posted = decide.payload.findings as PostedFinding[];
  assert.deepEqual(posted.map((x) => x.line), [1, 2, 3, 4], 'maintainer-decides posts every finding');
  assert.deepEqual(posted.find((x) => x.line === 2)!.uncertain, { option: 'maintainer-decides', confidence: 0.2, minConfidence: 0.5 });
  assert.deepEqual(posted.filter((x) => x.uncertain).map((x) => x.line), [2], 'only the below-minimum finding is marked');
  assert.equal(decide.payload.dropped, undefined);

  const drop = reviewPostIntent({ repo: 'a/b', item: 1, marker: m, uncertain: { option: 'drop-below-confidence', minConfidence: 0.5 } });
  assert.deepEqual((drop.payload.findings as PostedFinding[]).map((x) => x.line), [1, 3, 4]);
  assert.deepEqual(drop.payload.dropped, [{ fingerprint: '0000000000000001', confidence: 0.2, option: 'drop-below-confidence', minConfidence: 0.5 }], 'the dropped finding is named in the record with the option that dropped it');
  assert.equal(m.findings.length, 4, 'the ledger record keeps every finding');
});
