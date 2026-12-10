const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const load = require('./helpers/loadTs.cjs')();

const { shouldStackCenteredHeader } = load(
  path.resolve(__dirname, '../utils/headerLayout.ts')
);

test('centered header stays on one row when at least 40% remains for its title', () => {
  assert.equal(shouldStackCenteredHeader(358, 52, 88), false);
  assert.equal(shouldStackCenteredHeader(408, 80, 120), false);
});

test('centered header stacks when large side actions squeeze the title', () => {
  assert.equal(shouldStackCenteredHeader(358, 105, 120), true);
  assert.equal(shouldStackCenteredHeader(408, 80, 125), true);
});

test('centered header waits for a row measurement before stacking', () => {
  assert.equal(shouldStackCenteredHeader(0, 105, 120), false);
});
