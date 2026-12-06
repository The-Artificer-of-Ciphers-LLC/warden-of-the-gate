/** @implements {import('./types.d.ts').Disposer} */
class D1 { dispose() {} }
/** @implements {import('./types.d.ts').Disposer} @implements {import('./types.d.ts').Shape} */
class D2 { dispose() {} area() { return 0; } name = 'd2'; }
/** @type {import('./types.d.ts').Disposer} */
const d3 = { dispose() {} };
module.exports = { D1, D2, d3 };
