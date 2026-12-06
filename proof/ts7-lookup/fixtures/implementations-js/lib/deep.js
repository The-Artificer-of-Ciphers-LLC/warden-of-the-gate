const { Circle } = require('../classes.js');
/** @implements {import('../types.d.ts').Shape} */
module.exports = class Deep extends Circle { area() { return 15; } };
