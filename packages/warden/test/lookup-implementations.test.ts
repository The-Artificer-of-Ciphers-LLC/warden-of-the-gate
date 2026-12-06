import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { API } from 'typescript/unstable/sync';
import { Ls } from '../src/lookup/ts7.ts';

// `Ls.implementationsAt` against the answers of TypeScript 6.0.3 `getImplementationAtPosition`, as recorded by proof/ts7-lookup/implementations.ts
// (514 of 514 fixture positions equal). Positions are `file:line:column` of the result.
const FILES: Record<string, string> = {
  'shape.ts': [
    'export interface Shape { area(): number; name: string }',                       // 1
    'export class Circle implements Shape { name = "c"; area() { return 3; } }',     // 2
    'export const lit: Shape = { name: "l", area() { return 1; } };',                // 3
    'export const viaSatisfies = { name: "s", area: () => 2 } satisfies Shape;',     // 4
    'export function use(s: Shape) { return s.area(); }',                            // 5
    'export class A { m() { return "a"; } }',                                        // 6
    'export class B extends A { override m() { return "b"; } }',                     // 7
    'export class C extends B { override m() { return "c"; } }',                     // 8
    'export const anon = class extends A { override m() { return "x"; } };',         // 9
    'export abstract class Base { abstract run(): void }',                           // 10
    'export class Impl extends Base { run() {} }',                                   // 11
    'export declare function ambient(x: number): number;',                           // 12
  ].join('\n') + '\n',
  'reexport.ts': 'export { Circle as CircleRe, Shape } from "./shape.ts";\n',
};

function withProject(body: (q: (file: string, line: number, col: number) => string[]) => void): void {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'impl-')));
  try {
    writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({ compilerOptions: { target: 'ES2023', module: 'NodeNext', moduleResolution: 'NodeNext', strict: true, noEmit: true, skipLibCheck: true, allowImportingTsExtensions: true, types: [] }, include: ['*.ts'] }));
    for (const [n, t] of Object.entries(FILES)) writeFileSync(join(dir, n), t);
    const api = new API({ cwd: dir });
    try {
      const cfg = join(dir, 'tsconfig.json'); const ls = new Ls(api.updateSnapshot({ openProjects: [cfg] }).getProject(cfg)!);
      const offset = (file: string, line: number, col: number) => FILES[file]!.split('\n').slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0) + col - 1;
      const where = (fileName: string, start: number) => { const name = fileName.slice(dir.length + 1); const before = FILES[name]!.slice(0, start); return `${name}:${before.split('\n').length}:${start - before.lastIndexOf('\n')}`; };
      body((file, line, col) => ls.implementationsAt(join(dir, file), offset(file, line, col)).map((r) => where(r.fileName, r.start)).sort());
    } finally { api.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('an interface member queried: the class member and the object literals typed by the interface (not the interface)', () => withProject((q) => {
  assert.deepEqual(q('shape.ts', 1, 26), ['shape.ts:2:52', 'shape.ts:3:40', 'shape.ts:4:42']);
  assert.deepEqual(q('shape.ts', 5, 42), ['shape.ts:2:52', 'shape.ts:3:40', 'shape.ts:4:42']);   // `s.area()`: through a property access
}));

test('an interface name queried: the implementing class, the typed object literals and the specifier that re-exports it', () => withProject((q) => {
  assert.deepEqual(q('shape.ts', 1, 18), ['reexport.ts:1:10', 'shape.ts:2:14', 'shape.ts:3:27', 'shape.ts:4:29']);
}));

test('a member queried at an override: the override and those below it, never the base or a sibling', () => withProject((q) => {
  assert.deepEqual(q('shape.ts', 7, 37), ['shape.ts:7:37', 'shape.ts:8:37']);
  assert.deepEqual(q('shape.ts', 8, 37), ['shape.ts:8:37']);
  assert.deepEqual(q('shape.ts', 6, 18), ['shape.ts:6:18', 'shape.ts:7:37', 'shape.ts:8:37', 'shape.ts:9:48']);
}));

test('a class queried: itself and every subclass, through an anonymous class expression too', () => withProject((q) => {
  assert.deepEqual(q('shape.ts', 6, 14), ['shape.ts:6:14', 'shape.ts:7:14', 'shape.ts:8:14', 'shape.ts:9:21']);
  assert.deepEqual(q('shape.ts', 7, 14), ['shape.ts:7:14', 'shape.ts:8:14']);
}));

test('an abstract member queried: the concrete members of the subclasses', () => withProject((q) => {
  assert.deepEqual(q('shape.ts', 10, 39), ['shape.ts:11:34']);
}));

test('an ambient declaration is its own implementation; an interface or type alias has none', () => withProject((q) => {
  assert.deepEqual(q('shape.ts', 12, 25), ['shape.ts:12:25']);
}));
