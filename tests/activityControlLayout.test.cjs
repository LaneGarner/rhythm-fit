const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const load = require('./helpers/loadTs.cjs')();

const {
  getExpandedTimerMetrics,
  getTimerSideButtonWidth,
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
      buttonWidth: 80,
      buttonHeight: 52,
    });
  assert.deepEqual(getExpandedTimerMetrics(390, 4), {
    clockFontSize: 54,
    buttonWidth: 84,
    buttonHeight: 56,
  });
  assert.deepEqual(getExpandedTimerMetrics(430, 4), {
    clockFontSize: 60,
    buttonWidth: 88,
    buttonHeight: 56,
  });
});

test('Timer side buttons fit "Resume" at every supported text size', () => {
  // About 58 pt of 15 pt semibold text plus 2 x 8 pt padding and borders.
  for (const fontScale of [0.8, 1, 1.2, 1.35, 2]) {
    const width = getTimerSideButtonWidth(fontScale);
    assert.ok(width >= Math.ceil(58 * fontScale + 19), `${fontScale}x`);
  }
  assert.equal(getTimerSideButtonWidth(1, 90), 90);
});

test('Expanded timer buttons grow with text size, never below the tier', () => {
  for (const width of [375, 390, 430]) {
    const base = getExpandedTimerMetrics(width, 4).buttonWidth;
    assert.equal(getExpandedTimerMetrics(width, 4, 0.8).buttonWidth, base);
    assert.equal(
      getExpandedTimerMetrics(width, 4, 1.35).buttonWidth,
      Math.max(base, getTimerSideButtonWidth(1.35))
    );
  }
});

test('Expanded timer shrinks the clock for 7-character times', () => {
  assert.equal(getExpandedTimerMetrics(375, 7).clockFontSize, 40);
  assert.equal(getExpandedTimerMetrics(390, 7).clockFontSize, 42);
  assert.equal(getExpandedTimerMetrics(430, 7).clockFontSize, 46);
  assert.equal(getExpandedTimerMetrics(430, 6).clockFontSize, 60);
});

test('Flanked timer stays in one row on common phones at default text', () => {
  // 360 pt Android phones too: 360 - 32 - 80 * 2 - 24 = 144 pt of clock.
  for (const width of [360, 375, 390, 430])
    assert.equal(shouldStackFlankedTimer(width, 1), false);
});

// iOS xxxLarge ("extra-extra-extra-large") scales 17 pt body text to 23 pt.
const IOS_XXX_LARGE = 23 / 17;

test('Flanked timer stays in one row on 375 pt and wider phones at iOS xxxLarge', () => {
  // Resume-sized buttons are 101 pt: 375 - 32 - 101 * 2 - 24 = 117 pt.
  for (const fontScale of [1.35, IOS_XXX_LARGE]) {
    for (const width of [375, 390, 430])
      assert.equal(shouldStackFlankedTimer(width, fontScale), false);
  }
});

test('Flanked timer stacks when the clock would get too narrow', () => {
  // 320 - 32 - 80 * 2 - 24 = 104 pt, under the 115 pt minimum.
  assert.equal(shouldStackFlankedTimer(320, 1), true);
  // 360 - 32 - 101 * 2 - 24 = 102 pt at 1.35x and iOS xxxLarge.
  for (const fontScale of [1.35, IOS_XXX_LARGE]) {
    assert.equal(shouldStackFlankedTimer(360, fontScale), true);
    assert.equal(shouldStackFlankedTimer(320, fontScale), true);
  }
});

test('Flanked timer stacks at 1.4x text and up on every width', () => {
  for (const width of [320, 375, 390, 430]) {
    assert.equal(shouldStackFlankedTimer(width, 1.4), true);
    assert.equal(shouldStackFlankedTimer(width, 3.1), true);
  }
});
