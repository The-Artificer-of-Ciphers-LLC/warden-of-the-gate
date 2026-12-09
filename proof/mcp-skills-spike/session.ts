// Spike client: drives one session against a server started by serve.ts (issue #293). Prints every message part so
// tool names, tool inputs, tool outputs and the final text are visible. Evidence spike, not a production module.
//   node proof/mcp-skills-spike/session.ts --info FILE --model ID --dir DIR --prompt TEXT [--allow action[@resource]]... [--deny-all|--allow-all] [--out FILE]
import { readFileSync, writeFileSync } from 'node:fs';

const a = process.argv.slice(2);
const get = (k: string) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
const all = (k: string) => a.flatMap((x, i) => (x === k ? [a[i + 1]] : []));
const info = JSON.parse(readFileSync(get('--info')!, 'utf8')); const model = get('--model')!; const dir = get('--dir')!; const prompt = get('--prompt')!; const out = get('--out');
const api = async (method: string, p: string, body?: unknown) => {
  const r = await fetch(info.base + p, { method, headers: { authorization: info.auth, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let j: any = t; try { j = JSON.parse(t); } catch { /* text */ } return { status: r.status, body: j };
};
const permissions = a.includes('--ask-all') ? [{ action: '*', resource: '*', effect: 'ask' }] : a.includes('--allow-all') ? [{ action: '*', resource: '*', effect: 'allow' }] : [{ action: '*', resource: '*', effect: 'deny' }, ...all('--allow').map((x) => { const [action, resource] = x.split('@'); return { action, resource: resource ?? '*', effect: 'allow' }; })];
const ses = await api('POST', '/api/session', { title: 'spike', model: { id: model, providerID: 'mlx-serve' }, location: { directory: dir }, permissions });
if (ses.status !== 200) { console.log('create session failed', ses.status, JSON.stringify(ses.body)); process.exit(1); }
const sid = ses.body.data.id as string; const t0 = Date.now();
const p = await api('POST', `/api/session/${sid}/prompt`, { text: prompt }); if (p.status !== 200) { console.log('prompt failed', p.status, JSON.stringify(p.body)); process.exit(1); }
const created = (p.body.data.time?.created ?? 0) - 1; let msgs: any[] = [];
for (;;) {
  const r = await api('GET', `/api/session/${sid}/message`); msgs = r.body?.data ?? [];
  if (a.includes('--ask-all')) { const pr = await api('GET', `/api/session/${sid}/permission`); if ((pr.body?.data ?? []).length) { console.log('PERMISSION REQUESTS', JSON.stringify(pr.body.data).slice(0, 2500)); await api('POST', `/api/session/${sid}/interrupt`, {}); process.exit(0); } }
  if (msgs.some((m) => m.type === 'idle' && (m.time?.created ?? 0) >= created)) break;
  await new Promise((r2) => setTimeout(r2, 500));
}
const idle = msgs.find((m) => m.type === 'idle'); console.log('idle outcome:', idle?.outcome, 'wall s:', Math.round((Date.now() - t0) / 1000));
for (const m of msgs.filter((x) => x.type === 'assistant')) for (const c of m.content ?? []) {
  if (c.type === 'text') console.log('TEXT:', String(c.text).slice(0, 1500));
  else if (c.type === 'reasoning') console.log('REASONING chars:', String(c.text ?? '').length);
  else console.log('PART', JSON.stringify(c).slice(0, 1200));
}
console.log('non-assistant types:', JSON.stringify(msgs.filter((x) => x.type !== 'assistant').map((x) => x.type + (x.outcome ? ':' + x.outcome : ''))));
if (out) writeFileSync(out, JSON.stringify(msgs, null, 1));
