import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { cliEnv } from './cli-env.ts';
import { checkPairing, pairLine, pairingLine, WARDEN_WORKFLOWS } from '../src/control/pairing.ts';
import { CLI_VERSION, LEDGER_VERSION } from '../src/version.ts';

/** W-49 (issue 109; PRD section 10 [R]): the CLI and the installed workflows each record their Warden version and ledger schema version; an incompatible pair blocks effects with the upgrade step. */
const wf = (line: string) => `# header\n${line}\nname: warden-sweep\non: { workflow_dispatch: {} }\n`;
const reader = (files: Record<string, string>) => (rel: string) => files[rel] ?? null;

test('pairing: none installed, a matching pair, an older Warden, another ledger schema and a workflow with no record', () => {
  assert.equal(pairLine(), `# warden-workflow: version=${CLI_VERSION} ledger=${LEDGER_VERSION}`);
  const none = checkPairing(reader({})); assert.equal(none.state, 'none'); assert.match(pairingLine(none), /no Warden workflow is installed/);
  const ok = checkPairing(reader({ '.github/workflows/warden-sweep.yml': wf(pairLine()), '.github/workflows/warden-writer.yml': wf(pairLine()) }));
  assert.equal(ok.state, 'paired'); assert.deepEqual(ok.workflows.map((w) => w.file), ['warden-sweep.yml', 'warden-writer.yml']); assert.match(pairingLine(ok), /match this Warden/);
  const old = checkPairing(reader({ '.github/workflows/warden-sweep.yml': wf(pairLine('0.1.0-p3')), '.github/workflows/warden-writer.yml': wf(pairLine()) }));
  assert.equal(old.state, 'mismatch'); assert.match(old.message!, /warden-sweep\.yml records Warden 0\.1\.0-p3/); assert.doesNotMatch(old.message!, /warden-writer\.yml/); assert.match(old.message!, /Upgrade step: copy the workflow files that ship with this Warden/); assert.match(old.message!, /warden upgrade --dry-run/);
  const led = checkPairing(reader({ '.github/workflows/warden-writer.yml': wf(pairLine(CLI_VERSION, LEDGER_VERSION + 1)) })); assert.equal(led.state, 'mismatch'); assert.match(led.message!, new RegExp(`records ledger schema ${LEDGER_VERSION + 1}`));
  const bare = checkPairing(reader({ '.github/workflows/warden-events.yml': 'name: warden-events\n' })); assert.equal(bare.state, 'mismatch'); assert.match(bare.message!, /records no Warden version/);
  assert.equal(checkPairing(reader({ '.github/workflows/sweep.yml': wf(pairLine('0.0.1')) })).state, 'none', 'only Warden workflow files are read');
  assert.equal(checkPairing(reader({ '.github/workflows/sweep.yml': wf(pairLine('0.0.1')) }), [...WARDEN_WORKFLOWS, 'sweep.yml']).state, 'mismatch', 'the configured sweep workflow name is read too');
  assert.equal(checkPairing(reader({ '.github/workflows/warden-sweep.yml': wf(`  ${pairLine()}`) })).state, 'mismatch', 'the record is a whole line');
});

test('pairing: every shipped workflow template records this CLI version and ledger schema', () => {
  const dir = new URL('../templates/workflows/', import.meta.url); const files = readdirSync(dir); assert.deepEqual([...files].sort(), [...WARDEN_WORKFLOWS].sort());
  const p = checkPairing((rel) => { const n = rel.replace('.github/workflows/', ''); return files.includes(n) ? readFileSync(new URL(n, dir), 'utf8') : null; });
  assert.equal(p.state, 'paired', JSON.stringify(p.workflows));
});

test('pairing: a version mismatch stops the scan, the writer and the event handler with the upgrade message; a dry run still plans; matching workflows run', async () => {
  const e = await cliEnv(); await e.sim('sim', 'issue', '--title', 'Item', '--body', 'b');
  assert.equal((await e.json('run', '--task', 'sweep')).code, 0, 'no Warden workflow installed: nothing to pair');
  e.write('.github/workflows/warden-sweep.yml', wf(pairLine('0.1.0-p3')));
  const before = readFileSync(e.world, 'utf8');
  const r = await e.json('run', '--task', 'sweep'); assert.equal(r.code, 4, r.out); assert.equal(r.data.outcome, 'blocked'); assert.equal(r.data.reason, 'version-mismatch'); assert.equal(r.data.task, 'sweep'); assert.equal(r.data.pairing.workflows[0].version, '0.1.0-p3');
  const txt = await e.run('run', '--task', 'sweep'); assert.match(txt.out, /run --task sweep blocked: Version mismatch: this Warden is /); assert.match(txt.out, /Upgrade step:/);
  for (const task of ['intake', 'claim', 'triage', 'review']) assert.equal((await e.json('run', '--task', task, '--item', '3')).data.reason, 'version-mismatch', task);
  const w = await e.json('writer', 'drain'); assert.equal(w.code, 4); assert.equal(w.data.halted, 'version-mismatch');
  e.write('event.json', JSON.stringify({ action: 'created', issue: { number: 3 }, comment: { id: 1, body: '/warden claim', user: { login: 'contributor1' }, created_at: new Date().toISOString() } }));
  const ev = await e.json('event', 'handle', '--event-path', `${e.repo}/event.json`); assert.equal(ev.code, 4); assert.equal(ev.data.reason, 'version-mismatch');
  assert.equal(readFileSync(e.world, 'utf8'), before, 'nothing was written');
  assert.equal((await e.json('run', '--task', 'sweep', '--dry-run')).code, 0, 'a dry run makes no effect, so it still plans');
  const st = await e.run('status'); assert.match(st.out, /VERSION MISMATCH: Version mismatch/); assert.equal((await e.json('status')).data.pairing.state, 'mismatch');
  const su = await e.json('setup'); assert.equal(su.code, 1); assert.equal(su.data.checks.find((x: { name: string }) => x.name === 'workflow-versions').status, 'missing');
  e.write('.github/workflows/warden-sweep.yml', wf(pairLine()));
  assert.equal((await e.json('run', '--task', 'sweep')).code, 0); assert.equal((await e.json('writer', 'drain')).code, 0); assert.match((await e.run('status')).out, /workflow versions: warden-sweep\.yml match this Warden/);
  assert.equal((await e.json('setup')).data.checks.find((x: { name: string }) => x.name === 'workflow-versions').status, 'ok');
});
