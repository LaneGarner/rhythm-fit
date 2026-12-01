export const WEIGHT_INCREMENT_OPTIONS = [0.5, 1, 2.5, 5, 10] as const;
export const DEFAULT_WEIGHT_INCREMENT = 5;

export function normalizeWeightIncrement(value: unknown): number {
  const number = typeof value === 'string' ? Number(value) : value;
  return WEIGHT_INCREMENT_OPTIONS.some(option => option === number)
    ? (number as number)
    : DEFAULT_WEIGHT_INCREMENT;
}

// Anchor the wheel to the existing value: 47.5 with a 5 lb step offers
// 42.5, 47.5, 52.5, rather than silently replacing it with a multiple of 5.
export function buildWheelValues(
  min: number,
  max: number,
  step: number,
  anchor = min
): number[] {
  if (!Number.isFinite(step) || step <= 0) return [anchor];
  const lower = Math.min(min, anchor);
  const upper = Math.max(max, anchor);
  const first = Math.ceil((lower - anchor) / step);
  const last = Math.floor((upper - anchor) / step);
  const values = Array.from({ length: last - first + 1 }, (_, i) => {
    const offset = first + i;
    return offset === 0
      ? anchor
      : Math.round((anchor + offset * step) * 1e8) / 1e8;
  });
  if (values[0] !== lower) values.unshift(lower);
  if (values[values.length - 1] !== upper) values.push(upper);
  return values;
}
