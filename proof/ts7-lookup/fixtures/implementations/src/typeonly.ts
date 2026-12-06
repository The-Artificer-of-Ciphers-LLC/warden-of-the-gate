export type Fn = { call(x: number): string; readonly id: number };
export const f1: Fn = { call: (x) => String(x), id: 1 };
export const f2: Fn = { call(x) { return String(x); }, id: 2 };
export type Cb = (x: number) => void;
export const cb: Cb = (x) => { void x; };
export type U = { kind: 'a'; a(): void } | { kind: 'b'; b(): void };
export const u: U = { kind: 'a', a() {} };
export declare function ambientFn(x: number): number;
export declare class AmbientCls { m(): void; }
export declare const ambientConst: number;
export function overloaded(x: string): string;
export function overloaded(x: number): number;
export function overloaded(x: any): any { return x; }
export type Alias = Fn;
export function useAlias(a: Alias, c: Cb) { a.call(1); c(1); ambientFn(1); new AmbientCls().m(); return ambientConst; }
export enum En { X, Y }
export namespace Ns { export function nf() { return 1; } }
export const t = [En.X, Ns.nf()];
