import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { cliEnv } from './cli-env.ts';

/** Issue #110 / plan P2: the workflow templates' own commands, run exactly as written, do Intake and Claim without any model, against the simulated GitHub.
 *  The commands are read out of the template files, so a change to a template changes what this test runs. The only edits are the ones a simulated
 *  backend needs: the Actions-only credential flags are dropped (the simulation has no tokens) and the event placeholders are filled in. */
const dir = new URL('../templates/workflows/', import.meta.url);
const CLI = 'node packages/warden/dist/cli.js ';
type Step = { run?: string };
const commands = (file: string): string[][] => {
  const d = parse(readFileSync(new URL(file, dir), 'utf8')) as { jobs: Record<string, { steps: Step[] }> };
  return Object.values(d.jobs).flatMap((j) => j.steps).flatMap((s) => (s.run ?? '').split('\n')).map((l) => l.trim()).filter((l) => l.startsWith(CLI))
    .map((l) => l.slice(CLI.length).split(/\s+/));
};
const NO_ACTIONS_CREDENTIALS = new Set(['--submit-auth', '--writer-auth', '--control-auth']);
const forSim = (argv: string[], eventPath?: string, eventName?: string): string[] => {
  const out: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (NO_ACTIONS_CREDENTIALS.has(argv[i])) { i++; continue; }
    out.push(argv[i] === '"$GITHUB_EVENT_PATH"' ? eventPath! : argv[i] === '"$GITHUB_EVENT_NAME"' ? eventName! : argv[i]);
  }
  return out;
};
const ledger = (e: { worldJson: () => any }, n: number) => {
  const c = (e.worldJson().comments as Array<{ issue: number; c: { body: string } }>).find((x) => x.issue === n && x.c.body.startsWith('<!-- warden-ledger:v1 -->'));
  const m = c?.c.body.match(/```json\n([\s\S]*?)\n```/); return m ? JSON.parse(m[1]) : null;
};
const readyLedger = (item: number) => ({ v: 1, repository: 'acme/widgets', item, kind: 'issue', epoch: 0, seq: 0, state: 'ready', facets: {}, owner: null, attempts: { launchRetries: 0, reworkCycles: 0, contributorFixRounds: 0, review: 0 }, evidence: {}, obligations: [], approvals: {}, linked: [], ops: {}, order: [], dropped: 0 });

test('each template installs from the lockfile and builds packages/warden from the checkout: no vendored tarball, no ad hoc package, no scripts', () => {
  for (const f of ['warden-events.yml', 'warden-writer.yml', 'warden-sweep.yml']) {
    const text = readFileSync(new URL(f, dir), 'utf8'); const d = parse(text) as { jobs: Record<string, { steps: Array<{ run?: string; 'working-directory'?: string }> }> };
    assert.ok(!/\.tgz|adhoc-packages|npx warden|\.\/vendor/.test(text), f);   // comments may say 'vendored tarball' when explaining the change; no step or ignore may use one
    const steps = Object.values(d.jobs)[0].steps; const ci = steps.findIndex((s) => s.run === 'npm ci --no-audit --no-fund --ignore-scripts'); const build = steps.findIndex((s) => s.run === 'npm run build');
    assert.ok(ci >= 0 && build > ci, `${f}: npm ci, then build`); assert.equal(steps[ci]['working-directory'], 'packages/warden'); assert.equal(steps[build]['working-directory'], 'packages/warden');
    assert.ok(steps.findIndex((s) => s.run?.startsWith('node packages/warden/dist/cli.js')) > build, `${f}: the CLI runs only after the build`);
  }
});

test('the templates call only deterministic tasks: no model runner or endpoint flag anywhere', () => {
  for (const f of ['warden-events.yml', 'warden-writer.yml', 'warden-sweep.yml']) {
    const cs = commands(f); assert.ok(cs.length > 0, f);
    for (const c of cs) assert.ok(!c.some((a) => /^--(runner|model|endpoint|context-limit|harness)/.test(a)), `${f}: ${c.join(' ')}`);
  }
  assert.deepEqual(commands('warden-sweep.yml').map((c) => `${c[0]} ${c[1]} ${c[2]}`), ['run --task sweep', 'run --task claim']);
});

test('Intake and Claim through the events template then the writer template, on the simulated GitHub, with no model', async (t) => {
  const e = await cliEnv(); t.after(() => rmSync(e.dir, { recursive: true, force: true }));
  const events = commands('warden-events.yml'); const writer = commands('warden-writer.yml'); assert.equal(events.length, 1); assert.equal(writer.length, 1);
  const fire = async (name: string, body: unknown) => {
    const path = join(e.repo, `event-${name}.json`); writeFileSync(path, JSON.stringify(body));
    const ev = await e.json(...forSim(events[0].filter((a) => a !== '--drain'), path, name.split('-')[0]));   // the events workflow only submits; it never drains
    assert.equal(ev.code, 0, ev.out);
    const dr = await e.json(...forSim(writer[0])); assert.equal(dr.code, 0, dr.out);                          // the writer workflow is the one effect path
  };
  // Intake: an opened issue becomes a tracked item awaiting triage.
  await e.sim('sim', 'issue', '--title', 'Saving crashes the app', '--body', 'Steps: open, save, crash.', '--as', 'reporter');   // #3
  await fire('issues-opened', { action: 'opened', issue: { number: 3 }, repository: { full_name: 'acme/widgets' } });
  assert.equal(ledger(e, 3)?.state, 'needs-triage'); assert.ok(e.worldJson().issues.find((i: any) => i.number === 3).labels.includes('warden:needs-triage'));
  // Claim: a /warden claim comment on a ready issue becomes a verified claim for the commenter.
  await e.sim('sim', 'issue', '--title', 'Ready issue title', '--body', 'b');   // #4
  const w = e.worldJson(); w.comments.push({ issue: 4, c: { id: w.nextId++, body: `<!-- warden-ledger:v1 -->\n**Warden item ledger**\n\`\`\`json\n${JSON.stringify(readyLedger(4))}\n\`\`\``, author: 'warden-writer', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } }); writeFileSync(e.world, JSON.stringify(w));
  const evPath = join(e.repo, 'event-claim.json');
  await e.sim('sim', 'comment', '--issue', '4', '--as', 'alice', '--body', '/warden claim', '--repo', 'acme/widgets', '--event-out', evPath);
  const ev = await e.json(...forSim(events[0].filter((a) => a !== '--drain'), evPath, 'issue_comment')); assert.equal(ev.code, 0, ev.out);
  assert.equal(ledger(e, 4)?.owner, null, 'the events workflow submits only: nothing changes until the writer runs');
  const dr = await e.json(...forSim(writer[0])); assert.equal(dr.code, 0, dr.out);
  assert.equal(ledger(e, 4)?.owner?.id, 'alice'); assert.deepEqual(e.worldJson().issues.find((i: any) => i.number === 4).assignees, ['alice']);
});

test('the sweep template (sweep then claim) catches a claim whose event was never delivered, with no model', async (t) => {
  const e = await cliEnv(); t.after(() => rmSync(e.dir, { recursive: true, force: true }));
  const sweep = commands('warden-sweep.yml'); const writer = commands('warden-writer.yml');
  await e.sim('sim', 'issue', '--title', 'Ready issue title', '--body', 'b');   // #3
  const w = e.worldJson(); w.comments.push({ issue: 3, c: { id: w.nextId++, body: `<!-- warden-ledger:v1 -->\n**Warden item ledger**\n\`\`\`json\n${JSON.stringify(readyLedger(3))}\n\`\`\``, author: 'warden-writer', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } }); writeFileSync(e.world, JSON.stringify(w));
  await e.sim('sim', 'comment', '--issue', '3', '--as', 'alice', '--body', '/warden claim', '--repo', 'acme/widgets');   // no event doorbell is ever handled
  for (const c of sweep) { const r = await e.json(...forSim(c)); assert.equal(r.code, 0, `${c.join(' ')}: ${r.out}`); }
  const dr = await e.json(...forSim(writer[0])); assert.equal(dr.code, 0, dr.out);
  assert.equal(ledger(e, 3)?.owner?.id, 'alice');
});
