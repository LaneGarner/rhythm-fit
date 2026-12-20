const SCREEN_HORIZONTAL_PADDING = 32;

function availableWidth(windowWidth: number) {
  return Math.max(0, windowWidth - SCREEN_HORIZONTAL_PADDING);
}

export function shouldStackTimerActions(
  windowWidth: number,
  fontScale: number
) {
  const buttonWidth = Math.ceil(32 + 56 * fontScale);
  return buttonWidth * 2 + 8 > availableWidth(windowWidth);
}

/**
 * Whether a centered row of timer controls (EMOM rounds, timed-set actions)
 * should stack full width. Budgets about 22 characters of 14 pt semibold
 * text plus three 32 pt paddings, so these rows reflow at large text sizes.
 */
export function shouldStackTimerControls(
  windowWidth: number,
  fontScale: number
) {
  const estimatedLabelWidth = 22 * 7.5 * fontScale;
  return estimatedLabelWidth + 32 * 3 > availableWidth(windowWidth);
}

export interface ExpandedTimerMetrics {
  clockFontSize: number;
  buttonWidth: number;
  buttonHeight: number;
}

// "Resume" is the widest side-button label: about 58 pt in 15 pt semibold,
// plus 8 pt padding and a 1.5 pt border on each side and a little air.
const WIDEST_TIMER_LABEL_WIDTH = 58;
const TIMER_BUTTON_CHROME = 22;

/**
 * One fixed width for both timer side buttons (Start/Pause/Resume and
 * Reset/Skip). It fits "Resume" at the current text size and never depends
 * on the label shown, so the buttons and the clock between them never shift.
 */
export function getTimerSideButtonWidth(fontScale: number, minWidth = 0) {
  return Math.max(
    minWidth,
    Math.ceil(WIDEST_TIMER_LABEL_WIDTH * fontScale + TIMER_BUTTON_CHROME)
  );
}

/**
 * Sizes the expanded flanked timer (side buttons around a hero clock).
 * Long times such as `1:00:00` (7+ characters) get a smaller clock.
 */
export function getExpandedTimerMetrics(
  windowWidth: number,
  textLength: number,
  fontScale = 1
): ExpandedTimerMetrics {
  const long = textLength >= 7;
  const [baseWidth, buttonHeight, clockFontSize] =
    windowWidth >= 420
      ? [88, 56, long ? 46 : 60]
      : windowWidth >= 385
        ? [84, 56, long ? 42 : 54]
        : [80, 52, long ? 40 : 48];
  return {
    buttonWidth: getTimerSideButtonWidth(fontScale, baseWidth),
    buttonHeight,
    clockFontSize,
  };
}

const FLANKED_ROW_GAPS = 24;
// The clock box has 14 pt padding per side. 115 pt leaves 87 pt for digits.
// Bold system tabular digits are about 0.62 em and colons 0.3 em, so
// "1:00:00" (3.7 em) fits at about 24 pt and "10:00" (2.8 em) at about 31 pt,
// both still larger than body text at iOS xxxLarge (23/17, about 1.353x).
const MIN_FLANKED_CLOCK_WIDTH = 115;

/**
 * Whether the flanked timer should stack the clock above its buttons:
 * at 1.4x text and up, or when the clock would get under 115 pt. iOS
 * xxxLarge (about 1.353x) stays one row when the width allows it.
 */
export function shouldStackFlankedTimer(
  windowWidth: number,
  fontScale: number
) {
  if (fontScale >= 1.4) return true;
  const { buttonWidth } = getExpandedTimerMetrics(windowWidth, 0, fontScale);
  const clockWidth =
    availableWidth(windowWidth) - buttonWidth * 2 - FLANKED_ROW_GAPS;
  return clockWidth < MIN_FLANKED_CLOCK_WIDTH;
}
