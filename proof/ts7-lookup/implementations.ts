// TS 6.0.3 `getImplementationAtPosition` vs the TS 7 `Ls.implementationsAt`, position by position (docs/research/TYPESCRIPT-7-MIGRATION-2026-12-05.md).
// Usage: node proof/ts7-lookup/implementations.ts --old /abs/<pre-migration main>/packages/warden --dir /abs/<fixture dir> [--tsconfig rel/path.json (default tsconfig.json)] --out /abs/report.json
// For every identifier of every source file the fixture's tsconfig includes, both sides are asked for implementations; a position is "equal" when the
// sets of (file, line:column of the result start) match. Output holds fixture-relative paths and positions only.
import { writeFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Ls, SyntaxKind } from '../../packages/warden/src/lookup/ts7.ts';

const arg = (k: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : undefined; };
const old = arg('old'); const dir = arg('dir'); const out = arg('out');
if (!old || !dir || !out) throw new Error('--old, --dir and --out are required');
const { API } = await import(pathToFileURL(path.resolve(import.meta.dirname, '../../packages/warden/node_modules/typescript/dist/api/sync/api.js')).href);
const ts6 = (await import(pathToFileURL(path.join(old, 'node_modules/typescript/lib/typescript.js')).href)).default;
if (ts6.version !== '6.0.3') throw new Error(`expected typescript 6.0.3, got ${ts6.version}`);

const cfgPath = path.resolve(dir, arg('tsconfig') ?? 'tsconfig.json');
const parsed = ts6.parseJsonConfigFileContent(ts6.readConfigFile(cfgPath, ts6.sys.readFile).config, ts6.sys, path.dirname(cfgPath), undefined, cfgPath);
const host = { getScriptFileNames: () => parsed.fileNames, getScriptVersion: () => '0', getScriptSnapshot: (f: string) => (ts6.sys.fileExists(f) ? ts6.ScriptSnapshot.fromString(ts6.sys.readFile(f)!) : undefined),
  getCurrentDirectory: () => dir, getCompilationSettings: () => parsed.options, getDefaultLibFileName: (o: unknown) => ts6.getDefaultLibFilePath(o), fileExists: ts6.sys.fileExists, readFile: ts6.sys.readFile, readDirectory: ts6.sys.readDirectory, directoryExists: ts6.sys.directoryExists, getDirectories: ts6.sys.getDirectories };
const svc6 = ts6.createLanguageService(host, ts6.createDocumentRegistry());
const api = new API({ cwd: dir });
const project = api.updateSnapshot({ openProjects: [cfgPath] }).getProject(cfgPath)!;
const ls7 = new Ls(project);

const lc = (text: string, pos: number) => { const before = text.slice(0, pos); return `${before.split('\n').length}:${pos - before.lastIndexOf('\n')}`; };
// The two compilers ship their own copies of the lib files: a lib site is named by its file name only.
const rel = (f: string) => (/\/lib\/lib\.[^/]*\.d\.ts$/.test(f) && !f.startsWith(dir) ? `<lib>/${path.basename(f)}` : path.relative(dir, f));
const files = (parsed.fileNames as string[]).filter((f) => !f.endsWith('.d.ts')).sort();
const res = { files: files.length, positions: 0, equal: 0, bothEmpty: 0, bothNonEmpty: 0, diffs: [] as unknown[] };
const prog6 = svc6.getProgram();
for (const f of files) {
  const text = readFileSync(f, 'utf8'); const sf6 = prog6.getSourceFile(f); const sf7 = ls7.sourceFile(f); if (!sf6 || !sf7) throw new Error(`missing ${f}`);
  const ids: number[] = []; const v = (n: any): void => { if (n.kind === SyntaxKind.Identifier) ids.push(n.getStart(sf7)); n.forEachChild(v); }; v(sf7 as any);
  for (const pos of ids) {
    const r6 = [...new Set((svc6.getImplementationAtPosition(f, pos) ?? []).map((i: any) => `${rel(i.fileName)}:${lc(readFileSync(i.fileName, 'utf8'), i.textSpan.start)}`))].sort();
    const r7 = [...new Set(ls7.implementationsAt(f, pos).map((i) => `${rel(i.fileName)}:${lc(readFileSync(i.fileName, 'utf8'), i.start)}`))].sort();
    res.positions++; const eq = JSON.stringify(r6) === JSON.stringify(r7);
    if (eq) { res.equal++; if (r6.length) res.bothNonEmpty++; else res.bothEmpty++; }
    else res.diffs.push({ at: `${rel(f)}:${lc(text, pos)}`, text: text.slice(pos).split(/\W/)[0], ts6: r6, ts7: r7, ts6Only: r6.filter((x: string) => !r7.includes(x)), ts7Only: r7.filter((x) => !r6.includes(x)) });
  }
}
api.close(); svc6.dispose();
writeFileSync(out, JSON.stringify(res, null, 1));
console.log(JSON.stringify({ files: res.files, positions: res.positions, equal: res.equal, bothNonEmpty: res.bothNonEmpty, bothEmpty: res.bothEmpty, diffs: res.diffs.length }));
