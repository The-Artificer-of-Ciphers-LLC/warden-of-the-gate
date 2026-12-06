import { Circle as C2, type Shape as S2, useShape } from './iface.js';
import * as I from './iface.js';
export { Circle as CircleRe, Shape } from './iface.js';
export * from './chain.js';
export * as chain from './chain.js';
export { C2 };
export const viaAlias: S2 = new C2();
export const viaNs: I.Shape = new I.Rect();
export function f(s: S2, shape: Shape) { return useShape(s) + shape.area() + s.area(); }
