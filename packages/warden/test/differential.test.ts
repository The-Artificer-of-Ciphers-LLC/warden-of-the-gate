import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_DIFFERENTIAL, differentialFindings, differentialLines, runDifferential } from '../src/verify/differential.ts';
import type { Generator, Probe } from '../src/verify/differential.ts';
import { isScanFinding } from '../src/review/test-scan.ts';

/** W-37 (#97, ADR 0017 "Differential checks", decided 2026-11-26): off unless a repository turns it on; the trusted base and the candidate run on the same inputs and any difference is a finding;
 *  a generator counts only if, in the same run, it catches a defect planted in a throwaway copy; a generator that misses its planted defect is reported as ineffective and not used. */
const double: Probe = async (i) => String(Number(i) * 2);
const planted: Probe = async (i) => String(Number(i) * 2 + (Number(i) % 2 === 0 ? 1 : 0));   // a planted defect that only shows on even inputs
const evens: Generator = { id: 'evens', inputs: () => ['2', '4', '6'] };
const odds: Generator = { id: 'odds', inputs: () => ['1', '3', '5'] };   // never reaches the planted defect

function spy(p: Probe) { const calls: string[] = []; const f: Probe = async (i) => { calls.push(i); return p(i); }; return { f, calls }; }

test('it is off by default and off unless the repository turns it on: no probe runs and the result says so', async () => {
  assert.equal(DEFAULT_DIFFERENTIAL.enabled, false);
  for (const enabled of [undefined, false, 'true' as unknown as boolean, 1 as unknown as boolean]) {
    const b = spy(double); const c = spy(double); const p = spy(planted);
    const r = await runDifferential({ enabled, generators: [evens], base: b.f, candidate: c.f, planted: p.f });
    assert.equal(r.status, 'off'); assert.deepEqual([b.calls, c.calls, p.calls], [[], [], []]);
  }
});

test('enabled: the base and the candidate run on the same inputs; identical behaviour is a clean result', async () => {
  const b = spy(double); const c = spy(double);
  const r = await runDifferential({ enabled: true, generators: [evens], base: b.f, candidate: c.f, planted });
  assert.equal(r.status, 'ok'); if (r.status !== 'ok') return;
  assert.deepEqual(r.differences, []); assert.deepEqual(b.calls, ['2', '4', '6'], 'each input runs once on the base'); assert.deepEqual(c.calls, ['2', '4', '6']);
  assert.deepEqual(r.generators.map((g) => [g.id, g.state, g.inputs]), [['evens', 'used', 3]]);
});

test('any difference between base and candidate on a used generator is a difference with the input and both outputs', async () => {
  const changed: Probe = async (i) => (i === '4' ? 'oops' : double(i));
  const r = await runDifferential({ enabled: true, generators: [evens], base: double, candidate: changed, planted });
  assert.equal(r.status, 'ok'); if (r.status !== 'ok') return;
  assert.deepEqual(r.differences, [{ generator: 'evens', input: '4', base: '8', candidate: 'oops' }]);
});

test('a generator that misses its planted defect is reported as ineffective and is not used: the candidate is never run on it, and its silence is not a pass', async () => {
  const c = spy(async () => 'DIFFERENT');   // would differ everywhere if it were run
  const r = await runDifferential({ enabled: true, generators: [odds, evens], base: double, candidate: c.f, planted });
  assert.equal(r.status, 'ok'); if (r.status !== 'ok') return;
  const by = Object.fromEntries(r.generators.map((g) => [g.id, g]));
  assert.equal(by.odds.state, 'ineffective'); assert.equal(by.odds.plantedCaught, 0); assert.match(by.odds.note, /planted defect/);
  assert.equal(by.evens.state, 'used'); assert.equal(by.evens.plantedCaught, 3);
  assert.deepEqual(c.calls, ['2', '4', '6'], 'only the used generator reached the candidate');
  assert.ok(r.differences.every((d) => d.generator === 'evens'));
  assert.match(differentialLines(r).join('\n'), /odds.*ineffective.*not used/i);
});

test('recorded cases (the repository\'s own fixtures) need no planted-defect proof; only generated inputs do', async () => {
  const recorded: Generator = { id: 'fixtures', kind: 'recorded', inputs: () => ['1', '3'] };
  const r = await runDifferential({ enabled: true, generators: [recorded], base: double, candidate: async () => 'x', planted });
  assert.equal(r.status, 'ok'); if (r.status !== 'ok') return;
  assert.equal(r.generators[0].state, 'used'); assert.equal(r.differences.length, 2);
});

test('unsupported is never a pass: nothing to compare is reported as unsupported, and a probe that throws marks only its own generator failed', async () => {
  const none = await runDifferential({ enabled: true, generators: [], base: double, candidate: double, planted });
  assert.equal(none.status, 'unsupported'); assert.match(differentialLines(none).join(' '), /unsupported/);
  const boom: Probe = async (i) => { if (i === '6') throw new Error('crash'); return double(i); };
  const r = await runDifferential({ enabled: true, generators: [evens, { id: 'more', kind: 'recorded', inputs: () => ['9'] }], base: double, candidate: boom, planted });
  assert.equal(r.status, 'ok'); if (r.status !== 'ok') return;
  assert.deepEqual(r.generators.map((g) => [g.id, g.state]), [['evens', 'failed'], ['more', 'used']]);
  assert.match(r.generators[0].note, /crash/);
});

test('a difference becomes a major finding Warden computes itself, with the generator and input named and long outputs cut', async () => {
  const r = await runDifferential({ enabled: true, generators: [evens], base: double, candidate: async (i) => `${'z'.repeat(500)}${i}`, planted });
  const f = differentialFindings(r, 'src/math.ts');
  assert.equal(f.length, 3); assert.ok(f.every((x) => isScanFinding(x) && x.severity === 'major' && x.path === 'src/math.ts' && x.line === 1 && x.rationale.length <= 280));
  assert.match(f[0].rationale, /evens/); assert.equal(new Set(f.map((x) => x.id)).size, 3);
  assert.deepEqual(differentialFindings({ status: 'off', note: 'x' }, 'a.ts'), []); assert.deepEqual(differentialFindings({ status: 'unsupported', note: 'x' }, 'a.ts'), []);
});
