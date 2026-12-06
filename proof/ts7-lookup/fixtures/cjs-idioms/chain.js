exports = module.exports = fn;
function fn() { return 1; }
fn.helper = function helper() { return 2; };
exports.extra = function extra() { return 3; };
