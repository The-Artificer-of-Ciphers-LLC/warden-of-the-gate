import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esc } from '../src/render.ts';

test('esc escapes the backslash before the pipe, so a trailing backslash cannot cancel the pipe escape', () => {
  assert.equal(esc('a|b'), 'a\\|b');
  assert.equal(esc('a\\|b'), 'a\\\\\\|b', 'a literal backslash then pipe becomes escaped backslash then escaped pipe');
  assert.equal(esc('c:\\dir\\'), 'c:\\\\dir\\\\');
  assert.equal(esc('x\ny'), 'x y');
});
