const DEFAULT_MIN_TITLE_FRACTION = 0.4;

export function shouldStackCenteredHeader(
  rowWidth: number,
  leftActionWidth: number,
  rightActionWidth: number,
  minTitleFraction = DEFAULT_MIN_TITLE_FRACTION
) {
  if (rowWidth <= 0) return false;

  const reservedSideWidth = Math.max(leftActionWidth, rightActionWidth);
  const titleWidth = Math.max(0, rowWidth - reservedSideWidth * 2);

  return titleWidth < rowWidth * minTitleFraction;
}
