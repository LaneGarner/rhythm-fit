const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const load = require('./helpers/loadTs.cjs')();

const { shouldStackTimerActions, shouldStackTimerControls } = load(
  path.resolve(__dirname, '../utils/activityControlLayout.ts')
);

test('Activity controls keep their default horizontal layout', () => {
  assert.equal(shouldStackTimerActions(390, 1), false);
  assert.equal(shouldStackTimerControls(390, 1), false);
});

for (const width of [390, 440]) {
  test(`Activity controls reflow at 3.1x text on a ${width} pt screen`, () => {
    assert.equal(shouldStackTimerActions(width, 3.1), true);
    assert.equal(shouldStackTimerControls(width, 3.1), true);
  });
}
