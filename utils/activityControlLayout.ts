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

/**
 * Sizes the expanded flanked timer (side buttons around a hero clock).
 * Long times such as `1:00:00` (7+ characters) get a smaller clock.
 */
export function getExpandedTimerMetrics(
  windowWidth: number,
  textLength: number
): ExpandedTimerMetrics {
  const long = textLength >= 7;
  if (windowWidth >= 420)
    return { buttonWidth: 76, buttonHeight: 56, clockFontSize: long ? 46 : 60 };
  if (windowWidth >= 385)
    return { buttonWidth: 72, buttonHeight: 56, clockFontSize: long ? 42 : 54 };
  return { buttonWidth: 68, buttonHeight: 52, clockFontSize: long ? 40 : 48 };
}

const FLANKED_ROW_GAPS = 24;
const MIN_FLANKED_CLOCK_WIDTH = 150;

/**
 * Whether the flanked timer should stack the clock above its buttons:
 * at large text sizes, or when the clock would get under 150 pt.
 */
export function shouldStackFlankedTimer(
  windowWidth: number,
  fontScale: number
) {
  if (fontScale > 1.35) return true;
  const { buttonWidth } = getExpandedTimerMetrics(windowWidth, 0);
  const clockWidth =
    availableWidth(windowWidth) - buttonWidth * 2 - FLANKED_ROW_GAPS;
  return clockWidth < MIN_FLANKED_CLOCK_WIDTH;
}
