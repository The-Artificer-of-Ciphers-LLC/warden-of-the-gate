Object.defineProperty(exports, '__esModule', { value: true });
exports.__esModule = true;
function impl() { return 1; }
Object.defineProperty(exports, 'viaDef', { enumerable: true, get() { return impl; } });
exports.plain = function plain() { return 2; };
exports.Svc = class Svc { run() { return 3; } };
exports.value = 42;
exports.default = impl;
