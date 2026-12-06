const { Circle, use } = require('./classes.js');
class Local extends Circle { area() { return 12; } }
exports.Local = Local;
exports.fn = function fn() { return use({ name: 'x', area: () => 1 }); };
exports.obj = { area() { return 13; }, name: 'obj' };
