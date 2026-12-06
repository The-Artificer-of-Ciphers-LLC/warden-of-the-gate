'use strict';
class Store { get(k) { return this.m.get(k); } set(k, v) { this.m.set(k, v); } constructor() { this.m = new Map(); } }
class CachedStore extends Store { get(k) { return super.get(k); } }
function load(cfg) { return new CachedStore(cfg); }
function save(s, k, v) { s.set(k, v); return s.get(k); }
const helpers = { trim: (x) => x.trim(), upper(x) { return x.toUpperCase(); } };
module.exports = { Store, CachedStore, load, save, helpers };
