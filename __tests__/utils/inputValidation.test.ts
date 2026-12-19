import {
  parseNumberInput,
  parseSetDistance,
  resolveSetInputs,
  validateIsoDate,
  validateOccurrences,
} from '../../shared/inputValidation';
import { makeSet } from '../fixtures/activities';

describe('validateIsoDate', () => {
  it.each(['2026-03-14', ' 2028-02-29 '])('accepts %p', text => {
    expect(validateIsoDate(text)).toEqual({ ok: true, value: text.trim() });
  });

  it.each([
    ['', 'Enter a date.'],
    ['   ', 'Enter a date.'],
    ['2026-3-14', 'Use the format YYYY-MM-DD, for example 2026-03-14.'],
    ['14/03/2026', 'Use the format YYYY-MM-DD, for example 2026-03-14.'],
    ['tomorrow', 'Use the format YYYY-MM-DD, for example 2026-03-14.'],
    ['2026-02-30', "2026-02-30 isn't a real date."],
    ['2027-02-29', "2027-02-29 isn't a real date."],
    ['2026-13-01', "2026-13-01 isn't a real date."],
    ['2026-00-10', "2026-00-10 isn't a real date."],
  ])('rejects %p', (text, error) => {
    expect(validateIsoDate(text)).toEqual({ ok: false, error });
  });
});

describe('validateOccurrences', () => {
  it('keeps a valid whole number', () => {
    expect(validateOccurrences('4', 'weekly')).toEqual({ ok: true, value: 4 });
    expect(validateOccurrences('52', 'weekly')).toEqual({
      ok: true,
      value: 52,
    });
    expect(validateOccurrences('365', 'daily')).toEqual({
      ok: true,
      value: 365,
    });
  });

  it.each(['', 'abc', '0', '-2', '2.5', '53', '4x'])(
    'rejects %p for weeks instead of falling back to 4',
    text => {
      expect(validateOccurrences(text, 'weekly')).toEqual({
        ok: false,
        error: 'Enter a whole number of weeks from 1 to 52.',
      });
    }
  );

  it('uses days and a 365 limit for daily patterns', () => {
    expect(validateOccurrences('366', 'daily')).toEqual({
      ok: false,
      error: 'Enter a whole number of days from 1 to 365.',
    });
  });
});

describe('parseNumberInput', () => {
  const weight = { label: 'weight', required: true, exclusiveMin: true };

  it('parses decimals and whole numbers', () => {
    expect(parseNumberInput('45', weight)).toEqual({ ok: true, value: 45 });
    expect(parseNumberInput('2.5', weight)).toEqual({ ok: true, value: 2.5 });
    expect(parseNumberInput('.5', weight)).toEqual({ ok: true, value: 0.5 });
  });

  it.each([
    ['', 'Enter a weight.'],
    ['.', 'Enter the weight as a number.'],
    ['12abc', 'Enter the weight as a number.'],
    ['1.2.3', 'Enter the weight as a number.'],
    ['0', 'The weight must be more than 0.'],
    ['-5', 'The weight must be more than 0.'],
  ])('rejects %p', (text, error) => {
    expect(parseNumberInput(text, weight)).toEqual({ ok: false, error });
  });

  it('enforces whole numbers and the minimum for counts', () => {
    const count = { label: 'count', required: true, integer: true };
    expect(parseNumberInput('0', count)).toEqual({ ok: true, value: 0 });
    expect(parseNumberInput('2.5', count)).toEqual({
      ok: false,
      error: 'Enter the count as a whole number.',
    });
    expect(parseNumberInput('-1', count)).toEqual({
      ok: false,
      error: "The count can't be less than 0.",
    });
  });

  it('treats empty optional input as no value', () => {
    expect(parseSetDistance('')).toEqual({ ok: true, value: undefined });
  });
});

describe('resolveSetInputs', () => {
  it('commits valid typed distances', () => {
    const sets = [makeSet('a'), makeSet('b', { distance: 2 })];
    const result = resolveSetInputs(sets, { a: '3.1', b: '' });
    expect(result.errors).toEqual({});
    expect(result.sets.map(set => set.distance)).toEqual([3.1, undefined]);
  });

  it('reports a bad typed distance and leaves the stored value alone', () => {
    const sets = [makeSet('a', { distance: 2 })];
    const result = resolveSetInputs(sets, { a: '.' });
    expect(result.errors).toEqual({
      'a-distance': 'Enter the distance as a number.',
    });
    expect(result.sets[0].distance).toBe(2);
  });

  it('reports stored values that are not a number or are negative', () => {
    const sets = [makeSet('a', { weight: NaN, reps: -1, time: 30 })];
    expect(resolveSetInputs(sets).errors).toEqual({
      'a-weight': 'Enter a valid weight, 0 or more.',
      'a-reps': 'Enter a valid number of reps, 0 or more.',
    });
  });
});
