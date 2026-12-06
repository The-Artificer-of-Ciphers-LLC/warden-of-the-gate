// What the TypeScript 7.0.2 sync API does with tsconfig `plugins`, `references` and `composite` (docs/research/TYPESCRIPT-7-MIGRATION-2026-12-05.md).
// Usage: node proof/ts7-lookup/tsconfig-probe.mjs   (needs `npm ci` in packages/warden; prints JSON; fixtures are in fixtures/tsconfig-probe)
// Each probe opens one tsconfig through `API.updateSnapshot({ openProjects })` and prints the project's root files, program files, the compiler options the
// API reports, and the config, program, global and semantic diagnostics. "Warden override" probes serve the same synthesized
// `tsconfig.warden-precise.json` that packages/warden/src/lookup/service.ts serves from memory (extends + plugins: [] + composite: false ...).
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { API } = await import(pathToFileURL(path.resolve(import.meta.dirname, '../../packages/warden/node_modules/typescript/dist/api/sync/api.js')).href);
const here = path.join(import.meta.dirname, 'fixtures/tsconfig-probe');

function probe(label, dir, cfgRel, extraFs) {
  const cfg = path.join(here, dir, cfgRel);
  const api = new API({ cwd: path.join(here, dir), ...(extraFs ? { fs: extraFs(cfg) } : {}) });
  const out = { label };
  try {
    const snap = api.updateSnapshot({ openProjects: [cfg] });
    const p = snap.getProject(cfg);
    if (!p) { out.project = 'none'; return out; }
    const prog = p.program;
    const rel = (f) => path.relative(here, f);
    out.rootFiles = [...p.rootFiles].map(rel);
    out.programFiles = [...prog.getSourceFileNames()].map(rel).filter((f) => !f.includes('node_modules'));
    out.options = Object.fromEntries(['composite', 'incremental', 'plugins', 'noEmit', 'declaration'].map((k) => [k, p.compilerOptions[k]]).filter(([, v]) => v !== undefined));
    out.hasPluginsOption = 'plugins' in p.compilerOptions;
    const diag = (d) => `TS${d.code}: ${typeof d.text === 'string' ? d.text.replaceAll(here, '<fixtures>') : JSON.stringify(d).slice(0, 120)}`;
    out.configDiagnostics = prog.getConfigFileParsingDiagnostics?.().map(diag);
    out.programDiagnostics = prog.getProgramDiagnostics().map(diag);
    out.globalDiagnostics = prog.getGlobalDiagnostics().map(diag);
    out.semantic = {};
    for (const f of prog.getSourceFileNames().filter((f) => !f.includes('node_modules') && f.startsWith(here))) out.semantic[rel(f)] = prog.getSemanticDiagnostics(f).map(diag);
  } catch (e) { out.error = String(e?.message ?? e).split('\n').slice(0, 3).join(' | '); }
  finally { try { api.close(); } catch { /* already closed */ } }
  return out;
}

const overrideFs = (cfgBase) => { const o = path.join(path.dirname(cfgBase), 'tsconfig.warden-precise.json'); return { readFile: (p) => (p === o ? JSON.stringify({ extends: './tsconfig.json', compilerOptions: { plugins: [], noEmit: true, composite: false, incremental: false, tsBuildInfoFile: null, skipLibCheck: true } }) : undefined), fileExists: (p) => (p === o ? true : undefined) }; };
const res = [
  probe('plugins: tsconfig lists a plugin whose package does not exist', 'plugins', 'tsconfig.json'),
  probe('plugins: Warden override (extends + plugins: [])', 'plugins', 'tsconfig.warden-precise.json', overrideFs),
  probe('composite: include lists only a.ts; a.ts imports b.ts', 'comp', 'tsconfig.json'),
  probe('composite: Warden override (extends + composite: false)', 'comp', 'tsconfig.warden-precise.json', overrideFs),
  probe('references: app -> composite lib; lib/dist holds a hand-written lib.d.ts with a DIFFERENT signature (libFn(string): number; src has libFn(number): string); redirect to dist would give TS2345 in app.ts', 'refs/app', 'tsconfig.json'),
  probe('references: same app through the Warden override (references are not inherited through extends)', 'refs/app', 'tsconfig.warden-precise.json', overrideFs),
  probe('references: the referenced composite project opened directly', 'refs/lib', 'tsconfig.json'),
];
console.log(JSON.stringify(res, null, 1));
