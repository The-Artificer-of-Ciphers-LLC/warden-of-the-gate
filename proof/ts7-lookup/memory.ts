// RSS of the `tsgo` child process during a TS 7 lookup (docs/research/TYPESCRIPT-7-MIGRATION-2026-12-05.md). Measurement only: no limit is applied.
// Usage: node proof/ts7-lookup/memory.ts --dir /abs/<repo dir> --out /abs/report.json
// Phases: (0) before the lookup is built; (1) CodeLookup constructed; (2) first sourceFile() has opened the project; (3) after definitions() at every
// identifier and references() at every declaration name of every code file; (4) after dispose(). RSS (KB) is read with `ps` for the node process's
// descendants; `peakKb` is the highest value of a sample taken between queries (every 200 queries) and is a lower bound of the true peak.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { CodeLookup, isCode } from '../../packages/warden/src/lookup/service.ts';
import { SyntaxKind } from '../../packages/warden/src/lookup/ts7.ts';

const arg = (k: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : undefined; };
const dir = arg('dir'); const out = arg('out'); if (!dir || !out) throw new Error('--dir and --out are required');

const ps = () => execFileSync('ps', ['-axo', 'pid=,ppid=,rss=,command='], { encoding: 'utf8' }).split('\n').filter(Boolean).map((l) => { const m = l.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/)!; return { pid: +m[1], ppid: +m[2], rssKb: +m[3], cmd: m[4] }; });
const children = () => { const all = ps(); const mine = new Set([process.pid]); let grew = true; while (grew) { grew = false; for (const p of all) if (!mine.has(p.pid) && mine.has(p.ppid)) { mine.add(p.pid); grew = true; } } return all.filter((p) => p.pid !== process.pid && mine.has(p.pid)); };
const snap = (phase: string) => { const kids = children(); const r = { phase, nodeRssKb: ps().find((p) => p.pid === process.pid)!.rssKb, tsgo: kids.map((k) => ({ pid: k.pid, rssKb: k.rssKb, cmd: k.cmd.replace(/^.*\/(lib\/tsc.*)$/, '$1').slice(0, 60) })) }; phases.push(r); return r; };
const phases: ReturnType<typeof snap>[] = [];
let peakKb = 0; const tick = () => { for (const k of children()) peakKb = Math.max(peakKb, k.rssKb); };

snap('0 before lookup');
const lk = new CodeLookup(dir, 'new'); snap('1 CodeLookup constructed'); tick();
const files = (lk.listFiles() as string[]).filter(isCode);
const first = files.find((f) => lk.sourceFile(f)); snap(`2 project opened (first sourceFile: ${first})`); tick();
let n = 0, defs = 0, refs = 0;
try {
  for (const f of files) {
    const s = lk.sourceFile(f); if (!s) continue;
    const ids: number[] = []; const decl: number[] = []; const v = (x: any): void => { if (x.kind === SyntaxKind.Identifier) { ids.push(x.getStart(s.sf)); if (x.parent?.name === x) decl.push(x.getStart(s.sf)); } x.forEachChild(v); }; v(s.sf);
    for (const p of ids) { lk.definitions(f, p); defs++; if (++n % 200 === 0) tick(); }
    for (const p of decl) { lk.references(f, p); refs++; if (++n % 200 === 0) tick(); }
  }
  snap(`3 after ${files.length} files, ${defs} definitions(), ${refs} references()`); tick();
} finally { lk.dispose(); }
snap('4 after dispose()');
writeFileSync(out, JSON.stringify({ dir, files: files.length, defs, refs, peakKb, phases }, null, 1));
console.log(JSON.stringify({ files: files.length, defs, refs, peakChildKb: peakKb, phases: phases.map((p) => `${p.phase}: node ${p.nodeRssKb} KB, tsgo ${p.tsgo.map((t) => t.rssKb).join('+') || 'none'} KB`) }, null, 1));
