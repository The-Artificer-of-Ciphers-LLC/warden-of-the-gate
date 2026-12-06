import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** Issue 64 (W-3): the docs must match the owner's rulings and what the runner does. Each check reads the files on disk, so a doc that drifts back fails here. */
const root = join(import.meta.dirname, '..', '..', '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const adrDir = join(root, 'docs', 'adr');
const adrFiles = readdirSync(adrDir).filter((f) => /^\d{4}-.*\.md$/.test(f)).sort();

const statusWord = (s: string) => {
  const w = s.toLowerCase().replace(/[*:]/g, '').trim().split(/[\s,;.(]+/)[0];
  return w === 'partly' ? 'decided' : w;
};

test('the README ADR index lists every ADR file on disk exactly once, with the status word of its own status line', () => {
  const readme = read('README.md');
  const rows = [...readme.matchAll(/^\| \[ADR (\d{4})\]\(docs\/adr\/([^)]+)\) \|[^|]*\| ([^|]+) \|$/gm)];
  assert.deepEqual(rows.map((r) => r[2]), adrFiles, 'README rows must equal the ADR files, in order');
  for (const [, num, file, readmeStatus] of rows) {
    assert.ok(file.startsWith(`${num}-`), `row ${num} links ${file}`);
    const adr = read(`docs/adr/${file}`);
    const line = adr.match(/^(?:- )?\*\*Status:?\*\*:?\s*(.*)$/m)?.[1] ?? '';
    assert.notEqual(line, '', `${file} has a status line`);
    assert.equal(statusWord(readmeStatus), statusWord(line), `${file}: README says "${readmeStatus}", ADR says "${line.slice(0, 60)}"`);
  }
  assert.ok(!adrFiles.some((f) => f.startsWith('0031-')), 'ADR 0031 is stated as unused in the README, so no file may take it silently');
  assert.match(readme, /There is no ADR 0031/);
});

test('the README names every required check of the main ruleset, as written in the ruleset file', () => {
  const ruleset = JSON.parse(read('.github/rulesets/main-protection.json'));
  const rule = ruleset.rules.find((r: { type: string }) => r.type === 'required_status_checks');
  const contexts: string[] = rule.parameters.required_status_checks.map((c: { context: string }) => c.context);
  assert.ok(contexts.length > 0);
  const readme = read('README.md');
  assert.match(readme, /Branch protection on `main` requires these checks/);
  for (const c of contexts) assert.ok(readme.includes(`\`${c}\``), `README must name required check: ${c}`);
});

test('no front-door doc calls Warden local-only or names LM Studio as the runtime', () => {
  for (const p of ['README.md', 'GLOSSARY.md', 'docs/prd/0001-warden-of-the-gate.md', 'docs/quickstart.md']) {
    const text = read(p);
    assert.doesNotMatch(text, /LM Studio|lmstudio/i, `${p} names LM Studio`);
    assert.doesNotMatch(text, /(?<!never )local[- ]only/i, `${p} says local-only (only "never local-only" is allowed)`);
  }
  assert.doesNotMatch(read('README.md'), /Local-only MVP/);
});

test('ADRs 0004, 0006 and 0007 mention LM Studio or `lms` only as history, and never call inference local-only', () => {
  const history = /historical|no longer|dropped|drop |denied|denies|not `lmstudio`|never performed|old id|proof environment|Proof environment|moved off|catalogue/i;
  for (const f of ['0004-local-first-open-harness-runtime.md', '0006-agentrunner-adapter-seam.md', '0007-local-first-model-pool.md']) {
    const text = read(`docs/adr/${f}`);
    assert.doesNotMatch(text, /(?<!never )local[- ]only/i, `${f} says local-only`);
    const recordStart = text.indexOf('## P0 proof record');
    const outside = recordStart === -1 ? text : text.slice(0, recordStart);
    const banner = recordStart === -1 ? '' : text.slice(recordStart, recordStart + 700);
    for (const line of outside.split('\n').filter((l) => /LM Studio|lmstudio|\blms\b/i.test(l))) assert.match(line, history, `${f}: unqualified runtime mention: ${line.slice(0, 120)}`);
    if (recordStart !== -1 && /LM Studio/.test(text.slice(recordStart))) assert.match(banner, /Historical record/, `${f}: the P0 proof record must be labelled historical`);
  }
});

test('ADR 0006 states the adapter preflight as the runner performs it: no `lms ps` check, and the runner source has none', () => {
  const adr = read('docs/adr/0006-agentrunner-adapter-seam.md');
  const bullet = adr.split('\n').find((l) => l.startsWith('- **Adapter preflight'));
  assert.ok(bullet, 'ADR 0006 has an adapter preflight bullet');
  assert.match(bullet, /the runner never performed that check/);
  assert.ok(!/\bmust show\b[^.]*lms/i.test(bullet));
  const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith('.ts') ? [join(d, e.name)] : []));
  for (const f of walk(join(root, 'packages', 'warden', 'src'))) assert.doesNotMatch(readFileSync(f, 'utf8'), /\blms\s+ps\b/, `${f} runs or checks lms ps`);
});
