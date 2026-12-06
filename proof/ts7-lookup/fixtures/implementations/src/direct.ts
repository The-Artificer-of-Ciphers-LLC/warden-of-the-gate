import { Shape, Circle, useShape } from './iface.js';
import type { Fn } from './typeonly.js';
export { Circle as Circle3 };
export const q: Shape = new Circle();
export const q2: Shape = { name: 'q2', area: () => 0 };
export function mk(): Shape { return { name: 'mk', area() { return 1; } }; }
export function mk2(): Shape { return (({ name: 'mk2', area: () => 2 })); }
export const asd = { name: 'asd', area: () => 3 } as Shape;
export const sat = { name: 'sat', area: () => 4 } satisfies Shape;
export const arr: Shape[] = [{ name: 'a', area: () => 5 }];
export const fnImpl: Fn = { call: (x) => String(x), id: 3 };
export class WithParam { constructor(public readonly s: Shape) {} use() { return useShape(this.s); } }
export const fe: Shape = function () { return 1; } as unknown as Shape;
export class Viaq extends Circle { override area() { return 7; } }
export function useV(v: Viaq, c: Circle) { return v.area() + c.area(); }
