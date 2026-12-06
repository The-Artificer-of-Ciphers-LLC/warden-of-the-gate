import fnDefault from './chain.js';
import * as chainNs from './chain.js';
import objDefault, { a as aa, b } from './objform.js';
import * as objNs from './objform.js';
import dp, { plain, Svc } from './defprop.js';
import data from './data.json';
export class Sub2 extends Svc { run() { return 11; } }
export { fnDefault, chainNs, objDefault, aa, b, objNs, dp, plain, data };
fnDefault(); chainNs.default(); objNs.default.a(); objNs.a(); dp.plain(); data.k;
