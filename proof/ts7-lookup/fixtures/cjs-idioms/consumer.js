const { a, b, K, c, d, e } = require('./objform');
const fn = require('./chain');
const { extra } = require('./chain');
const data = require('./data.json');
const { k } = require('./data.json');
const name = './objform';
const dyn = require(name);
const lib = require('./umd');
const dp = require('./defprop');
const { plain, Svc, viaDef, value } = require('./defprop');
class Sub extends K { m() { return 9; } }
class Impl extends dp.Svc { run() { return 10; } }
module.exports = { a, b, c, d, e, fn, extra, data, k, dyn, lib, plain, Svc, viaDef, value, Sub, Impl };
fn.helper(); dp.plain(); dp.value; dyn.a; lib.umdFn(); data.list; fn();
