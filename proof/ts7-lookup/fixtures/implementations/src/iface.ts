export interface Shape { area(): number; readonly name: string; scale?(k: number): void; }
export class Circle implements Shape { name = 'c'; area() { return 3; } scale(k: number) { void k; } }
export class Square implements Shape { get name() { return 's'; } area() { return 4; } }
export class Lazy implements Shape { name!: string; area!: () => number; }
export const lit: Shape = { name: 'lit', area() { return 1; } };
export const lit2: Shape = { name: 'lit2', area: () => 2, scale: function (k) { void k; } };
export function useShape(s: Shape) { return s.area() + s.name.length; }
export function useCircle(c: Circle) { c.scale(2); return c.area(); }
export interface Ext extends Shape { perimeter(): number }
export class Rect implements Ext { name = 'r'; area() { return 5; } perimeter() { return 6; } }
export interface Gen<T> { get(): T }
export class GenImpl implements Gen<string> { get() { return 'x'; } }
export const genLit: Gen<number> = { get: () => 1 };
