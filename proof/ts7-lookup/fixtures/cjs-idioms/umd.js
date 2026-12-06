(function (root, factory) {
  if (typeof define === 'function' && define.amd) define([], factory);
  else if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Lib = factory();
}(this, function () { return { umdFn() { return 1; }, umdVal: 2 }; }));
