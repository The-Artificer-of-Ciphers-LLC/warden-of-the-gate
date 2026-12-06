import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sum } from '../src/sum.ts';

test('sum of nothing is zero', () => { assert.equal(sum([]), 0); });
