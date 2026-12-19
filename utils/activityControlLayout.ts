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
