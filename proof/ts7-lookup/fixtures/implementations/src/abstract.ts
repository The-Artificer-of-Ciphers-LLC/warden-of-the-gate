export abstract class Base { abstract run(): void; abstract val: number; concrete() { return this.val; } abstract get acc(): number; }
export class Impl1 extends Base { run() {} val = 1; get acc() { return 1; } }
export class Impl2 extends Base { run() { this.concrete(); } val = 2; get acc() { return 2; } }
export abstract class Mid extends Base { run() {} }
export class Leaf extends Mid { val = 3; get acc() { return 3; } }
export function go(b: Base, m: Mid) { b.run(); m.run(); return b.val + b.acc; }
export const objBase = new (class extends Base { run() {} val = 9; get acc() { return 9; } })();
