export interface Dup { x(): void }
export interface Dup { y(): void }
export class DupImpl implements Dup { x() {} y() {} }
export class Multi implements Dup, Disposable { x() {} y() {} [Symbol.dispose]() {} }
export const objm = { x() {}, y() {} } satisfies Dup;
export const objm2 = { x() {}, y() {} } as Dup;
export function fx(d: Dup) { d.x(); d.y(); }
export interface Cons { new (a: number): { v: number } }
export class ConsImpl { v = 1; constructor(a: number) { void a; } }
export const cons: Cons = ConsImpl;
export interface Idx { [k: string]: number }
export const idx: Idx = { a: 1 };
