// TypeScript 6 vs TypeScript 7 lookup, position by position (docs/research/TYPESCRIPT-7-MIGRATION-2026-12-05.md). Evidence harness, not a production module.
// For every code file of a directory it compares the TS 6.0.3 CodeLookup (main before the migration) with the TS 7 CodeLookup of this branch:
//   tiers per file; the identifiers each AST yields; `isFunctionLike` nodes; definitions() at every identifier; references() at every declaration name.
// Usage: node proof/ts7-lookup/compare.ts --old /abs/<main checkout>/packages/warden/src/lookup/service.ts --dir /abs/<repo snapshot> --out /abs/report.json
//          [--files a.js,b.ts] [--resolution bundler|node16|nodenext]
//   The old checkout needs `npm ci` in packages/warden (typescript 6.0.3). Output holds repository-relative paths, positions and SyntaxKind names only.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CodeLookup, INFERRED_OPTIONS, isCode } from '../../packages/warden/src/lookup/service.ts';
import { isFunctionLike } from '../../packages/warden/src/lookup/ts7.ts';

import { SyntaxKind } from '../../packages/warden/src/lookup/ts7.ts';
type Node = any;

const arg = (k: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : undefined; };
const oldPath = arg('old'); const dir = arg('dir'); const out = arg('out');
if (!oldPath || !dir || !out) throw new Error('--old, --dir and --out are required');
if (arg('resolution')) (INFERRED_OPTIONS as { moduleResolution: string; module: string }).moduleResolution = arg('resolution')!;
if (arg('resolution') === 'node16' || arg('resolution') === 'nodenext') (INFERRED_OPTIONS as { module: string }).module = arg('resolution')!;
const oldMod = await import(pathToFileURL(oldPath).href);
const ts6 = (await import(pathToFileURL(path.join(path.dirname(oldPath), '../../node_modules/typescript/lib/typescript.js')).href)).default;
const kindName = (k: number) => (SyntaxKind as unknown as Record<number, string>)[k];

const t0 = performance.now();
const oldLk = new oldMod.CodeLookup(dir, 'old'); const tOld = performance.now();
const newLk = new CodeLookup(dir, 'new'); const tNew = performance.now();
const only = arg('files')?.split(',');
const files = (newLk.listFiles() as string[]).filter((f) => isCode(f) && (!only || only.includes(f)));
const key = (s: { path: string; line: number; col: number; tier: string }) => `${s.path}:${s.line}:${s.col}:${s.tier}`;
const r = { tierDiffs: [] as unknown[], astDiffs: [] as unknown[], functionLikeDiffs: [] as unknown[], definitions: { positions: 0, equal: 0, diffs: [] as unknown[] }, references: { positions: 0, equal: 0, diffs: [] as unknown[] }, ms: {} as Record<string, number> };
let msOldQ = 0, msNewQ = 0;
try {
  for (const f of files) {
    const to = oldLk.tierOf(f), tn = newLk.tierOf(f); if (to !== tn) r.tierDiffs.push({ file: f, ts6: to, ts7: tn });
    const so = oldLk.sourceFile(f), sn = newLk.sourceFile(f); if (!so || !sn) { if (!!so !== !!sn) r.tierDiffs.push({ file: f, ts6Program: !!so, ts7Program: !!sn }); continue; }
    // Identifiers and function-like nodes, walked the way review/context.ts walks (forEachChild from the SourceFile).
    const idsOld: number[] = []; const fnOld: string[] = [];
    const vo = (n: any): void => { if (ts6.isIdentifier(n)) idsOld.push(n.getStart(so.sf)); if (ts6.isFunctionLike(n)) fnOld.push(`${n.getStart(so.sf)}-${n.getEnd()}:${ts6.SyntaxKind[n.kind]}`); ts6.forEachChild(n, vo); };
    vo(so.sf);
    const idsNew: number[] = []; const declNames: number[] = []; const fnNew: string[] = [];
    const vn = (n: Node): void => {
      if (n.kind === SyntaxKind.Identifier) { idsNew.push(n.getStart(sn.sf)); if ((n.parent as any)?.name === n) declNames.push(n.getStart(sn.sf)); }
      if (isFunctionLike(n)) fnNew.push(`${n.getStart(sn.sf)}-${n.getEnd()}:${kindName(n.kind)}`); n.forEachChild(vn);
    };
    vn(sn.sf);
    const a = JSON.stringify(idsOld), b = JSON.stringify(idsNew); if (a !== b) { const so6 = new Set(idsOld), sn7 = new Set(idsNew); r.astDiffs.push({ file: f, ts6Only: idsOld.filter((x) => !sn7.has(x)), ts7Only: idsNew.filter((x) => !so6.has(x)) }); }
    const fo = new Set(fnOld), fn = new Set(fnNew); const fd = { file: f, ts6Only: fnOld.filter((x) => !fn.has(x)), ts7Only: fnNew.filter((x) => !fo.has(x)) }; if (fd.ts6Only.length || fd.ts7Only.length) r.functionLikeDiffs.push(fd);
    for (const pos of idsNew) {
      let q = performance.now(); const d0 = (oldLk.definitions(f, pos) as any[]).map(key).sort(); msOldQ += performance.now() - q;
      q = performance.now(); const d1 = newLk.definitions(f, pos).map(key).sort(); msNewQ += performance.now() - q;
      r.definitions.positions++; if (JSON.stringify(d0) === JSON.stringify(d1)) r.definitions.equal++; else r.definitions.diffs.push({ file: f, pos, at: sn.sf.getLineAndCharacterOfPosition(pos), ts6: d0, ts7: d1 });
    }
    for (const pos of declNames) {
      let q = performance.now(); const x0 = (oldLk.references(f, pos) as any[]).map(key).sort(); msOldQ += performance.now() - q;
      q = performance.now(); const x1 = newLk.references(f, pos).map(key).sort(); msNewQ += performance.now() - q;
      r.references.positions++; if (JSON.stringify(x0) === JSON.stringify(x1)) { r.references.equal++; continue; }
      // The sites each side labelled isDefinition (left out of references()), to tell a relabelled site from a found or missed one.
      const abs = path.join(dir, f); const rel = (n: string, s: number, sf: any) => { const lc = sf.getLineAndCharacterOfPosition(s); return `${path.relative(dir, n)}:${lc.line + 1}:${lc.character + 1}`; };
      const p6 = so.svc.getProgram(); const defs6: string[] = (so.svc.findReferences(abs, pos) ?? []).flatMap((g: any) => g.references.filter((x: any) => x.isDefinition).map((x: any) => rel(x.fileName, x.textSpan.start, p6.getSourceFile(x.fileName))));
      const ls7 = (newLk as any).program(f).ls; const defs7: string[] = ls7.referencesAt(abs, pos).flatMap((g: any) => g.references.filter((x: any) => x.isDefinition).map((x: any) => rel(x.fileName, x.start, ls7.sourceFile(x.fileName))));
      const bare = (k: string) => k.replace(/:[a-z]+$/, '');
      r.references.diffs.push({ file: f, pos, at: sn.sf.getLineAndCharacterOfPosition(pos), ts6: x0, ts7: x1, ts6Only: x0.filter((k) => !x1.includes(k)), ts7Only: x1.filter((k) => !x0.includes(k)), ts6Defs: defs6, ts7Defs: defs7,
        ts6OnlyLabelledDefinitionByTs7: x0.filter((k) => !x1.includes(k) && defs7.includes(bare(k))).length, ts7OnlyLabelledDefinitionByTs6: x1.filter((k) => !x0.includes(k) && defs6.includes(bare(k))).length });
    }
  }
} finally { oldLk.dispose(); newLk.dispose(); }
r.ms = { buildTs6: Math.round(tOld - t0), buildTs7: Math.round(tNew - tOld), queriesTs6: Math.round(msOldQ), queriesTs7: Math.round(msNewQ) };
writeFileSync(out, JSON.stringify({ dir, files: files.length, inferred: INFERRED_OPTIONS, ...r }, null, 1));
console.log(JSON.stringify({ files: files.length, tierDiffs: r.tierDiffs.length, astDiffs: r.astDiffs.length, functionLikeDiffs: r.functionLikeDiffs.length,
  definitions: `${r.definitions.equal}/${r.definitions.positions}`, references: `${r.references.equal}/${r.references.positions}`, ms: r.ms }));
