const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const load = require('./helpers/loadTs.cjs')();

const {
  getExpandedTimerMetrics,
  shouldStackFlankedTimer,
  shouldStackTimerActions,
  shouldStackTimerControls,
} = load(path.resolve(__dirname, '../utils/activityControlLayout.ts'));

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

test('Expanded timer metrics scale with screen width', () => {
  for (const width of [320, 375])
    assert.deepEqual(getExpandedTimerMetrics(width, 4), {
      clockFontSize: 48,
      buttonWidth: 68,
      buttonHeight: 52,
    });
  assert.deepEqual(getExpandedTimerMetrics(390, 4), {
    clockFontSize: 54,
    buttonWidth: 72,
    buttonHeight: 56,
  });
  assert.deepEqual(getExpandedTimerMetrics(430, 4), {
    clockFontSize: 60,
    buttonWidth: 76,
    buttonHeight: 56,
  });
});

test('Expanded timer shrinks the clock for 7-character times', () => {
  assert.equal(getExpandedTimerMetrics(375, 7).clockFontSize, 40);
  assert.equal(getExpandedTimerMetrics(390, 7).clockFontSize, 42);
  assert.equal(getExpandedTimerMetrics(430, 7).clockFontSize, 46);
  assert.equal(getExpandedTimerMetrics(430, 6).clockFontSize, 60);
});

test('Flanked timer stays in one row on common phones at default text', () => {
  for (const width of [375, 390, 430])
    assert.equal(shouldStackFlankedTimer(width, 1), false);
});

test('Flanked timer stacks when the clock would get too narrow', () => {
  // 320 - 32 - 68 * 2 - 24 = 128 pt, under the 150 pt minimum.
  assert.equal(shouldStackFlankedTimer(320, 1), true);
});

test('Flanked timer stacks at large text sizes on every width', () => {
  for (const width of [320, 375, 390, 430]) {
    assert.equal(shouldStackFlankedTimer(width, 1.35), width === 320);
    assert.equal(shouldStackFlankedTimer(width, 1.4), true);
    assert.equal(shouldStackFlankedTimer(width, 3.1), true);
  }
});
