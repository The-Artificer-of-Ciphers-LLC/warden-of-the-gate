/** @typedef {import('./types.d.ts').Shape} Shape */
/** @typedef {import('./types.d.ts').Handler} Handler */
const { Base } = require('./types.d.ts');

/** @implements {Shape} */
class Circle { constructor() { this.name = 'c'; } area() { return 3; } scale(k) { void k; } }

/** @implements {import('./types.d.ts').Shape} */
class Square { get name() { return 's'; } area() { return 4; } }

class Sub extends Circle { area() { return 5; } }
class SubSub extends Sub { area() { return 6; } }

/** @extends {Base} */
class Impl extends Base { run() {} }

/** @type {Shape} */
const lit = { name: 'lit', area() { return 1; } };
/** @type {Shape} */
const lit2 = { name: 'lit2', area: () => 2, scale: function (k) { void k; } };
/** @type {Handler} */
const h = { handle(x) { return x.length; } };
const sat = /** @satisfies {Shape} */ ({ name: 'sat', area: () => 7 });
/** @type {Shape[]} */
const arr = [{ name: 'a', area: () => 8 }];

/** @param {Shape} s */
function use(s) { return s.area() + s.name.length; }
/** @param {Circle} c @param {Sub} d */
function useC(c, d) { c.scale(1); return c.area() + d.area(); }

/** @returns {Shape} */
function mk() { return { name: 'mk', area() { return 9; } }; }

function Old() { this.name = 'old'; }
Old.prototype.area = function () { return 10; };
Old.make = function () { return new Old(); };
/** @type {Shape} */
const oldShape = new Old();

const anon = class extends Circle { area() { return 11; } };

module.exports = { Circle, Square, Sub, SubSub, Impl, lit, lit2, h, sat, arr, use, useC, mk, Old, oldShape, anon };
