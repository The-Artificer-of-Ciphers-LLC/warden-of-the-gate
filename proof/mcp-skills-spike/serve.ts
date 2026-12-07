// Spike harness (issue #293): starts the pinned OpenCode inside Warden's own Seatbelt boundary exactly as
// packages/warden/src/runner/opencode.ts start() does, plus an optional MCP server entry and an optional skills directory.
// Evidence spike, not a production module. Never touches warden.yml.
//   node proof/mcp-skills-spike/serve.ts --workspace DIR --model ID --info FILE [--mcp 'name cmd arg arg'] [--ro PATH]... [--config-extra JSON] [--writable] [--skill ID=FILE]... [--scratch-copy SRC=NAME]...   ({SCRATCH} in --mcp is the per-run writable dir)
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawnContained } from '../../packages/warden/src/runner/seatbelt.ts';

const a = process.argv.slice(2);
const get = (k: string) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
const all = (k: string) => a.flatMap((x, i) => (x === k ? [a[i + 1]] : []));
const workspace = realpathSync(get('--workspace')!); const model = get('--model')!; const info = get('--info')!;
const mcp = get('--mcp'); const ro = all('--ro'); const extra = get('--config-extra'); const writable = a.includes('--writable');
const baseURL = 'http://127.0.0.1:11234/v1'; const mport = 11234;
const freePort = () => new Promise<number>((r) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => r(p)); }); });
const stateDir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'warden-oc-')));
for (const d of ['home', 'config/opencode', 'data', 'state', 'cache', 'tmp']) mkdirSync(path.join(stateDir, d), { recursive: true });
const cfg: Record<string, unknown> = {
  model: `mlx-serve/${model}`,
  providers: { 'mlx-serve': { name: 'mlx-serve', package: '@ai-sdk/openai-compatible', settings: { baseURL }, models: { [model]: { name: model, limit: { context: 1048576 }, body: { max_completion_tokens: null } } } } },
  update: 'disable', share: 'disabled',
  policies: ['opencode'].map((resource) => ({ action: 'provider.use', resource, effect: 'deny' })),
};
for (const c of all('--scratch-copy')) { const [src, name] = c.split('='); cpSync(src, path.join(stateDir, name), { recursive: true }); }
if (mcp) { const [name, ...cmd] = mcp.replaceAll('{SCRATCH}', stateDir).split(' ').filter(Boolean); cfg.mcp = { servers: { [name]: { type: 'local', command: cmd } } }; }
if (extra) Object.assign(cfg, JSON.parse(extra));
for (const sk of all('--skill')) { const [id, file] = sk.split('='); mkdirSync(path.join(stateDir, 'config/opencode/skills', id), { recursive: true }); copyFileSync(file, path.join(stateDir, 'config/opencode/skills', id, 'SKILL.md')); }
writeFileSync(path.join(stateDir, 'config/opencode/opencode.json'), JSON.stringify(cfg, null, 2));
const port = await freePort();
const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin', HOME: path.join(stateDir, 'home'), XDG_CONFIG_HOME: path.join(stateDir, 'config'), XDG_DATA_HOME: path.join(stateDir, 'data'), XDG_STATE_HOME: path.join(stateDir, 'state'), XDG_CACHE_HOME: path.join(stateDir, 'cache'), TMPDIR: path.join(stateDir, 'tmp') };
const child = spawnContained({ workspace, workspaceWritable: writable, scratch: stateDir, allowTcp: [{ port: mport }], listenPorts: [port], readonlyPaths: ['/opt/homebrew/bin', '/opt/homebrew/Cellar/opencode', ...ro], env }, '/opt/homebrew/bin/opencode', ['serve', '--hostname', '127.0.0.1', '--port', String(port)], { cwd: workspace });
let log = ''; child.stdout!.on('data', (d) => { log += d; process.stdout.write(d); }); child.stderr!.on('data', (d) => { log += d; process.stderr.write(d); });
const t0 = Date.now(); let password = '';
while (Date.now() - t0 < 60000) { const m = log.match(/server password (\S+)/); if (m && log.includes('listening')) { password = m[1]; break; } if (child.exitCode !== null) break; await new Promise((r) => setTimeout(r, 100)); }
writeFileSync(info, JSON.stringify({ base: `http://127.0.0.1:${port}`, auth: 'Basic ' + Buffer.from('opencode:' + password).toString('base64'), stateDir, pid: child.pid }));
console.log('READY', info);
await new Promise(() => {});
