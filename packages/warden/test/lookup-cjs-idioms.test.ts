import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { API } from 'typescript/unstable/sync';
import { Ls } from '../src/lookup/ts7.ts';

// CommonJS idioms against the answers of TypeScript 6.0.3 on proof/ts7-lookup/fixtures/cjs-idioms and js-cjs-repo (see the research note); positions are `file:line:column`.
const FIXTURES = resolve(import.meta.dirname, '../../../proof/ts7-lookup/fixtures');

function withFixture(name: string, config: object | undefined, body: (ls: Ls, dir: string) => void): void {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'cjs-')));
  try {
    cpSync(join(FIXTURES, name), dir, { recursive: true });
    if (config) writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify(config));
    const api = new API({ cwd: dir });
    try { const cfg = join(dir, 'tsconfig.json'); body(new Ls(api.updateSnapshot({ openProjects: [cfg] }).getProject(cfg)!), dir); } finally { api.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const where = (dir: string, fileName: string, start: number) => { const rel = fileName.slice(dir.length + 1); const before = readFileSync(fileName, 'utf8').slice(0, start); return `${rel}:${before.split('\n').length}:${start - before.lastIndexOf('\n')}`; };
const offset = (dir: string, file: string, line: number, col: number) => readFileSync(join(dir, file), 'utf8').split('\n').slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0) + col - 1;

test('implementations of module.exports, exports, exports.x and an aliased factory parameter', () => withFixture('cjs-idioms', undefined, (ls, dir) => {
  const impl = (file: string, line: number, col: number) => ls.implementationsAt(join(dir, file), offset(dir, file, line, col)).map((r) => where(dir, r.fileName, r.start)).sort();
  // an object literal with a non-shorthand property is an export of its own: the assignment and every module specifier naming the file
  assert.deepEqual(impl('objform.js', 4, 1), ['consumer.js:1:39', 'interop.mjs:3:41', 'interop.mjs:4:25', 'objform.js:4:1']);
  assert.deepEqual(impl('objform.js', 4, 8), ['consumer.js:1:39', 'interop.mjs:3:41', 'interop.mjs:4:25', 'objform.js:4:1']);
  // `exports = module.exports = fn`
  assert.deepEqual(impl('chain.js', 1, 11), ['chain.js:1:11', 'consumer.js:2:21', 'consumer.js:3:28', 'interop.mjs:1:24', 'interop.mjs:2:27']);
  assert.deepEqual(impl('chain.js', 1, 1), ['chain.js:1:11', 'consumer.js:2:21', 'consumer.js:2:7', 'consumer.js:3:28', 'interop.mjs:1:24', 'interop.mjs:2:27']);
  // `exports.Svc = class` answers for the property
  assert.deepEqual(impl('defprop.js', 6, 1), ['interop.mjs:7:14']);
  // UMD: the factory parameter and the `require` of the file
  assert.deepEqual(impl('umd.js', 1, 18), ['consumer.js:8:7']);
  // a destructured require binding listed through the shorthand of module.exports
  assert.deepEqual(impl('consumer.js', 1, 9), ['consumer.js:1:9', 'objform.js:1:7']);
}));

test('definitions of module.exports = name, Object.defineProperty(exports, …)', () => withFixture('cjs-idioms', undefined, (ls, dir) => {
  const def = (file: string, line: number, col: number) => ls.definitionsAt(join(dir, file), offset(dir, file, line, col)).map((r) => where(dir, r.fileName, r.start)).sort();
  assert.deepEqual(def('chain.js', 1, 11), ['chain.js:2:10']);
  assert.deepEqual(def('defprop.js', 2, 1), ['defprop.js:1:32', 'defprop.js:2:9']);
  assert.deepEqual(def('defprop.js', 8, 1), ['defprop.js:3:10']);
}));

test('references of exports.run include the destructured consumer', () => withFixture('js-cjs-repo', { compilerOptions: { allowJs: true, noEmit: true, module: 'CommonJS', moduleResolution: 'bundler', target: 'ES2022', types: [] }, include: ['**/*.js', '**/*.cjs', '**/*.mjs'] }, (ls, dir) => {
  const sites = ls.referencesAt(join(dir, 'lib/util.js'), offset(dir, 'lib/util.js', 2, 9)).flatMap((g) => g.references.filter((r) => !r.isDefinition).map((r) => where(dir, r.fileName, r.start)));
  assert.ok(sites.includes('test/core.test.cjs:2:9'), sites.join(','));
}));
