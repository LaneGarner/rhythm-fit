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

export function shouldStackTimerModes(windowWidth: number, fontScale: number) {
  // Approximate the three labels at the rendered 14 pt semibold size, plus
  // the existing 16 pt horizontal padding on both sides of every segment.
  const labelUnits = 'Count Up'.length + 'Count Down'.length + 'EMOM'.length;
  const estimatedLabelWidth = labelUnits * 7.5 * fontScale;
  return estimatedLabelWidth + 32 * 3 > availableWidth(windowWidth);
}
