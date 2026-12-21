import type { SetData } from './activity';

/**
 * Pure validators for typed input in modals and forms. Each returns either
 * the parsed value or a short, user-facing error message to show inline.
 */

export type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

const ok = <T>(value: T): ParseResult<T> => ({ ok: true, value });
const fail = <T>(error: string): ParseResult<T> => ({ ok: false, error });

/** A YYYY-MM-DD string naming a real calendar date. */
export function validateIsoDate(text: string): ParseResult<string> {
  const trimmed = text.trim();
  if (!trimmed) return fail('Enter a date.');
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return fail('Use the format YYYY-MM-DD, for example 2026-03-14.');
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return fail(`${trimmed} isn't a real date.`);
  }
  return ok(trimmed);
}

interface NumberRules {
  /** Name used in messages, for example "weight" or "count". */
  label: string;
  /** Required fields reject an empty entry; optional ones parse it as undefined. */
  required?: boolean;
  integer?: boolean;
  /** Smallest allowed value. Defaults to 0. */
  min?: number;
  /** Rejects the minimum itself, for values that must be above it. */
  exclusiveMin?: boolean;
  max?: number;
}

/**
 * Parses a typed number. Rejects partial or mixed input such as ".", "1.2.3",
 * "12abc" and "-", which parseFloat would silently accept or turn into NaN.
 */
export function parseNumberInput(
  text: string,
  rules: NumberRules & { required: true }
): ParseResult<number>;
export function parseNumberInput(
  text: string,
  rules: NumberRules
): ParseResult<number | undefined>;
export function parseNumberInput(
  text: string,
  rules: NumberRules
): ParseResult<number | undefined> {
  const { label, required = false, integer = false, max } = rules;
  const min = rules.min ?? 0;
  const trimmed = text.trim();
  if (!trimmed) {
    return required ? fail(`Enter a ${label}.`) : ok(undefined);
  }
  const pattern = integer ? /^-?\d+$/ : /^-?(\d+\.?\d*|\.\d+)$/;
  if (!pattern.test(trimmed)) {
    return fail(
      integer
        ? `Enter the ${label} as a whole number.`
        : `Enter the ${label} as a number.`
    );
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return fail(`Enter the ${label} as a number.`);
  if (rules.exclusiveMin ? value <= min : value < min) {
    return fail(
      rules.exclusiveMin
        ? `The ${label} must be more than ${min}.`
        : `The ${label} can't be less than ${min}.`
    );
  }
  if (max !== undefined && value > max) {
    return fail(`The ${label} can't be more than ${max}.`);
  }
  return ok(value);
}

/** Most days or weeks a recurring activity may repeat for. */
export const MAX_RECURRING_OCCURRENCES = { daily: 365, weekly: 52 } as const;

/** Number of days or weeks a recurring activity repeats for. */
export function validateOccurrences(
  text: string,
  pattern: keyof typeof MAX_RECURRING_OCCURRENCES
): ParseResult<number> {
  const unit = pattern === 'daily' ? 'days' : 'weeks';
  const max = MAX_RECURRING_OCCURRENCES[pattern];
  const result = parseNumberInput(text, {
    label: `number of ${unit}`,
    required: true,
    integer: true,
    min: 1,
    max,
  });
  if (result.ok) return result;
  return fail(`Enter a whole number of ${unit} from 1 to ${max}.`);
}

/** Distance typed into a set, in miles. Empty clears the field. */
export function parseSetDistance(text: string) {
  return parseNumberInput(text, { label: 'distance', min: 0 });
}

const SET_NUMBER_FIELDS = ['weight', 'reps', 'time', 'distance'] as const;
export type SetNumberField = (typeof SET_NUMBER_FIELDS)[number];
const SET_FIELD_LABELS: Record<SetNumberField, string> = {
  weight: 'weight',
  reps: 'number of reps',
  time: 'time',
  distance: 'distance',
};

/** Key for a set field's inline error, for example "set-1-distance". */
export const setFieldErrorKey = (setId: string, field: SetNumberField) =>
  `${setId}-${field}`;

/**
 * Commits typed-but-uncommitted distance text into the sets and checks every
 * numeric set value. Invalid entries are left unchanged and reported in
 * `errors`, keyed by setFieldErrorKey, so the caller can block saving.
 */
export function resolveSetInputs(
  sets: SetData[],
  pendingDistance: Record<string, string> = {}
): { sets: SetData[]; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const resolved = sets.map(set => {
    let next = set;
    const pending = pendingDistance[set.id];
    if (pending != null) {
      const result = parseSetDistance(pending);
      if (result.ok) next = { ...set, distance: result.value };
      else errors[setFieldErrorKey(set.id, 'distance')] = result.error;
    }
    for (const field of SET_NUMBER_FIELDS) {
      const key = setFieldErrorKey(set.id, field);
      const value = next[field];
      if (errors[key] || value == null) continue;
      if (!Number.isFinite(value) || value < 0) {
        errors[key] = `Enter a valid ${SET_FIELD_LABELS[field]}, 0 or more.`;
      }
    }
    return next;
  });
  return { sets: resolved, errors };
}
