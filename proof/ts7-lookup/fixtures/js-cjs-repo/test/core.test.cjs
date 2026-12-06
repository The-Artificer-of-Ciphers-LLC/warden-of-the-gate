const { Store, load, save, helpers } = require('../lib/core.cjs');
const { run, Special } = require('../lib/util.js');
const s = load({}); save(s, 'a', 1);
const sp = new Special(); sp.get('x');
console.log(helpers.trim(' x '), run(), process.env.HOME, new Store().get('z'));
