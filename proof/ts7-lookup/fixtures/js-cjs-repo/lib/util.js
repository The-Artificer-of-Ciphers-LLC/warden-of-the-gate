const { load, helpers, Store } = require('./core.cjs');
exports.run = function run() { return helpers.upper(helpers.trim(' a ')) + load({}).get('k'); };
exports.Special = class Special extends Store { get(k) { return k; } };
