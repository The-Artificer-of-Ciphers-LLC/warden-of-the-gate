import { Shape, Circle, useShape } from './iface.js';
import { A } from './chain.js';
export class Stat { static make() { return new Stat(); } static count = 0; run() { return Stat.count; } }
export class Stat2 extends Stat { static override make() { return new Stat2(); } override run() { return 2; } }
export class PP { constructor(public readonly area: () => number, private tag: string) { void tag; } }
export const viaArg = useShape({ name: 'arg', area() { return 9; } });
export const viaArg2 = useShape({ name: 'arg2', area: () => 10 });
export function pick(): Shape | undefined { return undefined; }
export interface Multi extends Shape, Disposable { extra(): void }
export class MultiImpl implements Multi { name = 'm'; area() { return 1; } extra() {} [Symbol.dispose]() {} }
export class Acc { get v() { return 1; } set v(x: number) { void x; } }
export class Acc2 extends Acc { override get v() { return 2; } override set v(x: number) { void x; } }
export function useAcc(a: Acc, b: Acc2) { return a.v + b.v; }
export class Sub extends A { override m() { return super.m() + 'sub'; } }
export class Gen<T> { value!: T; get(): T { return this.value; } }
export class GenSub extends Gen<string> { override get() { return 'g'; } }
export function useGen(g: Gen<number>, s: GenSub) { return [g.get(), s.get()]; }
export interface Cb2 { (x: number): string; prop: number }
export const cb2: Cb2 = Object.assign((x: number) => String(x), { prop: 1 });
export namespace NS { export interface I { f(): void } export const o: I = { f() {} }; export class C implements I { f() {} } }
export const { area: destructured } = new Circle();
export function viaThis(this: Shape) { return this.area(); }
export enum E2 { P = 1, Q = P + 1 }
export type M = { [K in 'a' | 'b']: () => K };
export const mm: M = { a: () => 'a', b: () => 'b' };
export abstract class Tmpl { abstract step(): void; run() { this.step(); } }
export const anonTmpl = new (class extends Tmpl { step() {} })();
export function fn1(s: Shape) { return s; }
export const sp = { ...({ name: 'x', area: () => 1 } as Shape) };
