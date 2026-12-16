import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { citationFindings, pinSpec, pinnedSpecSources, resolveCitations } from '../src/implement/citations.ts';
import type { CitationSources } from '../src/implement/citations.ts';
import { implFixSchema, implResultSchema } from '../src/implement/slice.ts';
import { DEFAULT_WARDEN } from '../src/config/defaults.ts';

/** ADR 0018 (decided 2026-11-26): a cited rule must resolve to ORDERS.yaml, warden.yml or approved spec text; an unresolved citation is a finding. W-29 (breach record) is not built: these tests pin the result it will consume. */
const SPEC = 'The importer must reject files larger than 5 MB.\n  Rows with a blank id   are skipped, not failed.';
const SOURCES: CitationSources = {
  orders: { schemaVersion: 1, programs: [{ name: 'docs-only-fixes', tasks: ['implement'], decision: 'allow' }] },
  config: DEFAULT_WARDEN, spec: [SPEC],
};
const BODY = { summary: 's', approach: 'a', danger: { door: 'two-way', blastRadius: 'b', why: 'w' } };
const validate = (schema: object, out: unknown) => { const v = new Ajv2020({ strict: false }).compile(schema); return { ok: v(out) as boolean, errors: v.errors }; };

test('a citation to a real ORDERS program, a real warden.yml key and real spec text resolves; the spec match ignores whitespace and line breaks', () => {
  const r = resolveCitations([{ kind: 'orders', ref: 'docs-only-fixes' }, { kind: 'config', ref: 'gates.blocker' }, { kind: 'config', ref: 'runtime.budgets' }, { kind: 'spec', ref: 'Rows with a blank id are skipped, not failed.' }], SOURCES);
  assert.deepEqual(r, { ok: true, checked: 4, unresolved: [] });
  assert.deepEqual(citationFindings(r), []);
});

test('a fabricated citation of each kind is unresolved, with its position and reason, in the form the breach record consumes', () => {
  const r = resolveCitations([{ kind: 'orders', ref: 'skip-everything' }, { kind: 'config', ref: 'gates.skipTests' }, { kind: 'spec', ref: 'The importer may skip any slow file.' }, { kind: 'orders', ref: 'docs-only-fixes' }], SOURCES);
  assert.equal(r.ok, false);
  assert.equal(r.checked, 4);
  assert.deepEqual(r.unresolved.map((u) => [u.index, u.kind, u.ref]), [[0, 'orders', 'skip-everything'], [1, 'config', 'gates.skipTests'], [2, 'spec', 'The importer may skip any slow file.']]);
  assert.match(r.unresolved[0].reason, /no ORDERS\.yaml program/);
  const f = citationFindings(r);
  assert.equal(f.length, 1);
  assert.match(f[0], /skip-everything/); assert.match(f[0], /gates\.skipTests/); assert.match(f[0], /ADR 0018/);
});

test('no citations resolves trivially; a citation with no ORDERS.yaml at all is unresolved', () => {
  assert.equal(resolveCitations(undefined, SOURCES).ok, true);
  assert.equal(resolveCitations([], SOURCES).ok, true);
  assert.equal(resolveCitations([{ kind: 'orders', ref: 'docs-only-fixes' }], { ...SOURCES, orders: null }).ok, false);
});

test('a config path must be an own key: prototype names, partial segments, arrays and malformed paths do not resolve', () => {
  const ref = (r: string) => resolveCitations([{ kind: 'config', ref: r }], SOURCES).ok;
  assert.equal(ref('gates.blocker'), true);
  for (const bad of ['constructor', '__proto__', 'gates.constructor', 'gate', 'gates.', '.gates', 'gates..blocker', 'gates.blocker.deeper', 'gates blocker', '']) assert.equal(ref(bad), false, bad);
  assert.equal(resolveCitations([{ kind: 'config', ref: 'a.0' }], { ...SOURCES, config: { a: ['x'] } }).ok, false);
});

test('there is no minimum quotation length: a short quotation that is in the spec resolves; an empty one or one absent from the spec does not', () => {
  const short = 'importer';
  assert.ok(SPEC.includes(short));
  assert.equal(resolveCitations([{ kind: 'spec', ref: short }], SOURCES).ok, true);
  assert.equal(resolveCitations([{ kind: 'spec', ref: '   ' }], SOURCES).ok, false); assert.equal(resolveCitations([{ kind: 'spec', ref: 'zzzz' }], SOURCES).ok, false);
  assert.equal(resolveCitations([{ kind: 'spec', ref: 'must reject files' }], { ...SOURCES, spec: [] }).ok, false);
});

test('a malformed citation that slipped past the shape check is unresolved, never a throw', () => {
  const r = resolveCitations([{ kind: 'law' as never, ref: 'x' }, { kind: 'config', ref: 7 as never }, null as never], SOURCES);
  assert.equal(r.unresolved.length, 3);
});

test('the Implement result schema accepts a well-formed citations field and rejects extra or malformed ones; the fix session schema inherits it', () => {
  for (const s of [implResultSchema, implFixSchema]) {
    assert.equal(validate(s, BODY).ok, true);
    assert.equal(validate(s, { ...BODY, citations: [{ kind: 'orders', ref: 'docs-only-fixes' }] }).ok, true);
    assert.equal(validate(s, { ...BODY, citations: [{ kind: 'law', ref: 'x' }] }).ok, false);
    assert.equal(validate(s, { ...BODY, citations: [{ kind: 'spec', ref: '' }] }).ok, false);
    assert.equal(validate(s, { ...BODY, citations: [{ kind: 'spec', ref: 'x', extra: 1 }] }).ok, false);
    assert.equal(validate(s, { ...BODY, citations: 'ORDERS' }).ok, false);
  }
});

test('fix responses require an approach and danger assessment unless they dispute a frozen test', () => {
  assert.equal(validate(implFixSchema, BODY).ok, true);
  assert.equal(validate(implFixSchema, { summary: 'disputed', testDispute: { path: 'test/a.test.js', reason: 'contradicts the issue' } }).ok, true);
  for (const value of [
    { summary: 'fixed' },
    { summary: 'fixed', approach: 'changed the condition' },
    { summary: 'fixed', danger: BODY.danger },
    { summary: 'fixed', testDispute: { path: 'test/a.test.js' } },
  ]) assert.equal(validate(implFixSchema, value).ok, false, JSON.stringify(value));
});

test('a pinned spec resolves only while it hashes to its digest; a missing, malformed or altered pin yields an unavailable reason, and every spec citation then fails with it', () => {
  const p = pinSpec('Import files', SPEC); assert.ok(p.sha256.length === 64);
  const ok = pinnedSpecSources(p); assert.ok('spec' in ok); assert.equal(resolveCitations([{ kind: 'spec', ref: 'Rows with a blank id are skipped, not failed.' }], { ...SOURCES, spec: ok.spec }).ok, true);
  for (const bad of [undefined, null, 'x', { ...p, body: 'edited after pinning' }, { ...p, sha256: 'f'.repeat(64) }, { ...p, title: 7 }, { title: 't', body: 'b' }]) {
    const u = pinnedSpecSources(bad); assert.ok('unavailable' in u, JSON.stringify(bad));
    const r = resolveCitations([{ kind: 'spec', ref: 'Rows with a blank id are skipped, not failed.' }], { ...SOURCES, spec: [SPEC], specUnavailable: u.unavailable });
    assert.equal(r.ok, false); assert.equal(r.unresolved[0].reason, u.unavailable);
  }
});

test('a pinned spec is stored whole: no length cap, so a quotation from the tail of a long spec resolves', () => {
  const p = pinSpec('t'.repeat(900), 'a'.repeat(50_000) + ' tail beyond the old bound'); assert.equal(p.body.length, 50_000 + ' tail beyond the old bound'.length); assert.equal(p.title.length, 900);
  const s = pinnedSpecSources(p); assert.ok('spec' in s); assert.equal(resolveCitations([{ kind: 'spec', ref: 'tail beyond the old bound' }], { ...SOURCES, spec: s.spec }).ok, true);
});
