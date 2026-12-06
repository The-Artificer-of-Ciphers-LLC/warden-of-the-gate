export class A { m(): string { return 'a'; } p = 1; static s() { return 1; } get g() { return 1; } }
export class B extends A { override m(): string { return 'b'; } }
export class C extends B { override m(): string { return 'c'; } }
export class D extends C { }
export class E extends A { p = 2; static s() { return 2; } }
export function call(x: A, b: B, c: C, d: D) { x.m(); b.m(); c.m(); d.m(); return [x.p, A.s(), E.s()]; }
export const anon = class extends A { override m() { return 'anon'; } };
