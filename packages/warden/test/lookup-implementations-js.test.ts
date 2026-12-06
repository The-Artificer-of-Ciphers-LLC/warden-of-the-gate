import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { API } from 'typescript/unstable/sync';
import { Ls } from '../src/lookup/ts7.ts';

// JavaScript (allowJs, checkJs) `Ls.implementationsAt` against the answers of TypeScript 6.0.3 `getImplementationAtPosition`, as recorded by
// proof/ts7-lookup/implementations.ts over proof/ts7-lookup/fixtures/implementations-js (175 of 176 positions equal, the other one is a superset).
const FILES: Record<string, string> = {
  'classes.js': [
    "class Circle { area() { return 1; } }",
    "class Sub extends Circle { area() { return 2; } }",
    "const anon = class extends Circle { area() { return 3; } };",
    "function Old() { this.name = 'old'; }",
    "Old.make = function () { return new Old(); };",
    "module.exports = { Circle, Sub, anon, Old };",
  ].join('\n') + '\n',
  'consumer.cjs': [
    "const { Circle } = require('./classes.js');",
    "module.exports = class Deep extends Circle { area() { return 4; } };",
  ].join('\n') + '\n',
};

function withProject(body: (q: (file: string, line: number, col: number) => string[], d: (file: string, line: number, col: number) => string[]) => void): void {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'impl-js-')));
  try {
    writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({ compilerOptions: { allowJs: true, checkJs: true, noEmit: true, target: 'ES2023', module: 'CommonJS', moduleResolution: 'bundler', strict: true, skipLibCheck: true, types: [] }, include: ['*.js', '*.cjs'] }));
    for (const [n, t] of Object.entries(FILES)) writeFileSync(join(dir, n), t);
    const api = new API({ cwd: dir });
    try {
      const cfg = join(dir, 'tsconfig.json'); const ls = new Ls(api.updateSnapshot({ openProjects: [cfg] }).getProject(cfg)!);
      const offset = (file: string, line: number, col: number) => FILES[file]!.split('\n').slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0) + col - 1;
      const where = (fileName: string, start: number) => { const name = fileName.slice(dir.length + 1); const before = FILES[name]!.slice(0, start); return `${name}:${before.split('\n').length}:${start - before.lastIndexOf('\n')}`; };
      body((file, line, col) => ls.implementationsAt(join(dir, file), offset(file, line, col)).map((r) => where(r.fileName, r.start)).sort(),
        (file, line, col) => ls.definitionsAt(join(dir, file), offset(file, line, col)).map((r) => where(r.fileName, r.start)).sort());
    } finally { api.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('a JavaScript class queried: itself, the subclass and the class expression extending it', () => withProject((q) => {
  assert.deepEqual(q('classes.js', 1, 7), ['classes.js:1:7', 'classes.js:2:7', 'classes.js:3:14']);
  assert.deepEqual(q('classes.js', 6, 20), ['classes.js:1:7', 'classes.js:2:7', 'classes.js:3:14']);
}));

test('a destructured require binding reaches the class and every subclass, in other files too', () => withProject((q) => {
  assert.deepEqual(q('consumer.cjs', 1, 9), ['classes.js:1:7', 'classes.js:2:7', 'classes.js:3:14', 'consumer.cjs:2:24']);
}));

test('module.exports = class: the assignment target is the implementation of module and of exports', () => withProject((q) => {
  assert.deepEqual(q('consumer.cjs', 2, 1), ['consumer.cjs:2:1']);
  assert.deepEqual(q('consumer.cjs', 2, 8), ['consumer.cjs:2:1']);
}));

test('a constructor function lists its Name.member = function assignment', () => withProject((q) => {
  assert.deepEqual(q('classes.js', 4, 10), ['classes.js:4:10', 'classes.js:5:1']);
}));

test('definitions: this.p = in a constructor function names itself; a shorthand of the function adds its Name.member = assignment', () => withProject((_q, d) => {
  assert.deepEqual(d('classes.js', 4, 23), ['classes.js:4:23']);
  assert.deepEqual(d('classes.js', 6, 39), ['classes.js:4:10', 'classes.js:5:1']);
}));
