import dayjs, { Dayjs } from 'dayjs';
import {
  getMondayOfWeek,
  getMondayOfWeekByOffset,
  getSundayOfWeek,
  getWeekEnd,
  getWeekStart,
  getWeekStartByOffset,
} from '../../shared/dateUtils';

// Every date here is built from local wall-clock parts, so results are the
// same in America/Chicago and in UTC. Chicago DST in 2026 starts on Sunday
// March 8 and ends on Sunday November 1.
const local = (iso: string) => dayjs(iso);
const day = (value: Dayjs) => value.format('YYYY-MM-DD');
const stamp = (value: Dayjs) => value.format('YYYY-MM-DD HH:mm:ss.SSS');

afterEach(() => {
  jest.useRealTimers();
});

describe('getWeekStart', () => {
  // Monday 2026-03-02 through Sunday 2026-03-08.
  it.each([
    ['2026-03-02', '2026-03-02', '2026-03-01'],
    ['2026-03-03', '2026-03-02', '2026-03-01'],
    ['2026-03-04', '2026-03-02', '2026-03-01'],
    ['2026-03-05', '2026-03-02', '2026-03-01'],
    ['2026-03-06', '2026-03-02', '2026-03-01'],
    ['2026-03-07', '2026-03-02', '2026-03-01'],
    ['2026-03-08', '2026-03-02', '2026-03-08'],
  ])('%s starts on %s (Monday) or %s (Sunday)', (date, monday, sunday) => {
    expect(day(getWeekStart(local(date), 1))).toBe(monday);
    expect(day(getWeekStart(local(date), 0))).toBe(sunday);
  });

  it('defaults to a Monday start', () => {
    expect(day(getWeekStart(local('2026-03-08')))).toBe('2026-03-02');
  });

  it('returns the start of that day and drops the time of day', () => {
    expect(stamp(getWeekStart(local('2026-03-05T23:59:59.999'), 1))).toBe(
      '2026-03-02 00:00:00.000'
    );
    expect(stamp(getWeekStart(local('2026-03-05T00:00:00.000'), 0))).toBe(
      '2026-03-01 00:00:00.000'
    );
  });

  it('does not change the date it was given', () => {
    const input = local('2026-03-05T10:00');
    getWeekStart(input, 1);
    expect(stamp(input)).toBe('2026-03-05 10:00:00.000');
  });

  it('crosses month, year, and leap-day boundaries', () => {
    // Sunday 2026-11-01 belongs to the week of Monday 2026-10-26.
    expect(day(getWeekStart(local('2026-11-01'), 1))).toBe('2026-10-26');
    // Friday 2027-01-01 belongs to the week of Monday 2026-12-28.
    expect(day(getWeekStart(local('2027-01-01'), 1))).toBe('2026-12-28');
    expect(day(getWeekStart(local('2027-01-01'), 0))).toBe('2026-12-27');
    // Thursday 2024-02-29 (leap day).
    expect(day(getWeekStart(local('2024-02-29'), 1))).toBe('2024-02-26');
    // Sunday 2024-03-03, the first Sunday after the leap day.
    expect(day(getWeekStart(local('2024-03-03'), 1))).toBe('2024-02-26');
    expect(day(getWeekStart(local('2024-03-03'), 0))).toBe('2024-03-03');
  });

  it('keeps local midnight across the spring-forward DST change', () => {
    // Late Sunday 2026-03-08, after clocks moved forward at 2:00.
    const lateSunday = local('2026-03-08T23:30');
    expect(stamp(getWeekStart(lateSunday, 1))).toBe('2026-03-02 00:00:00.000');
    expect(stamp(getWeekStart(lateSunday, 0))).toBe('2026-03-08 00:00:00.000');
    // Tuesday after the change counts back over it.
    expect(stamp(getWeekStart(local('2026-03-10T00:30'), 0))).toBe(
      '2026-03-08 00:00:00.000'
    );
  });

  it('keeps local midnight across the fall-back DST change', () => {
    // Sunday 2026-11-01 has an extra hour; 23:30 is still that Sunday.
    const lateSunday = local('2026-11-01T23:30');
    expect(stamp(getWeekStart(lateSunday, 1))).toBe('2026-10-26 00:00:00.000');
    expect(stamp(getWeekStart(lateSunday, 0))).toBe('2026-11-01 00:00:00.000');
    expect(stamp(getWeekStart(local('2026-11-03T00:15'), 1))).toBe(
      '2026-11-02 00:00:00.000'
    );
  });
});

describe('getWeekEnd', () => {
  it('is six days after the week start, at the start of that day', () => {
    expect(stamp(getWeekEnd(local('2026-03-04T18:45'), 1))).toBe(
      '2026-03-08 00:00:00.000'
    );
    expect(stamp(getWeekEnd(local('2026-03-04T18:45'), 0))).toBe(
      '2026-03-07 00:00:00.000'
    );
  });

  it('defaults to a Monday start', () => {
    expect(day(getWeekEnd(local('2026-03-02')))).toBe('2026-03-08');
  });

  it('crosses month and year boundaries', () => {
    expect(day(getWeekEnd(local('2026-12-30'), 1))).toBe('2027-01-03');
    expect(day(getWeekEnd(local('2026-12-30'), 0))).toBe('2027-01-02');
    expect(day(getWeekEnd(local('2026-02-25'), 1))).toBe('2026-03-01');
    expect(day(getWeekEnd(local('2024-02-26'), 1))).toBe('2024-03-03');
  });

  it('lands on local midnight even when the week contains a DST change', () => {
    expect(stamp(getWeekEnd(local('2026-03-02T12:00'), 1))).toBe(
      '2026-03-08 00:00:00.000'
    );
    expect(stamp(getWeekEnd(local('2026-10-26T12:00'), 1))).toBe(
      '2026-11-01 00:00:00.000'
    );
    expect(stamp(getWeekEnd(local('2026-11-01T12:00'), 0))).toBe(
      '2026-11-07 00:00:00.000'
    );
  });
});

describe('week offsets from today', () => {
  function today(iso: string) {
    jest.useFakeTimers({ now: new Date(iso).getTime() });
  }

  it('counts whole weeks from the current week', () => {
    today('2026-12-16T12:00:00'); // Wednesday
    expect(day(getWeekStartByOffset())).toBe('2026-12-14');
    expect(day(getWeekStartByOffset(0, 1))).toBe('2026-12-14');
    expect(day(getWeekStartByOffset(0, 0))).toBe('2026-12-13');
    expect(day(getWeekStartByOffset(-1, 1))).toBe('2026-12-07');
    expect(day(getWeekStartByOffset(1, 1))).toBe('2026-12-21');
    expect(day(getWeekStartByOffset(3, 1))).toBe('2027-01-04');
    expect(day(getWeekStartByOffset(-52, 1))).toBe('2025-12-15');
  });

  it('uses the Sunday-start week when today is Sunday', () => {
    today('2026-12-20T08:00:00'); // Sunday
    expect(day(getWeekStartByOffset(0, 1))).toBe('2026-12-14');
    expect(day(getWeekStartByOffset(0, 0))).toBe('2026-12-20');
    expect(day(getWeekStartByOffset(1, 0))).toBe('2026-12-27');
  });

  it('stays on the right day late at night across DST changes', () => {
    today('2026-03-04T23:30:00'); // Wednesday before spring-forward
    expect(stamp(getWeekStartByOffset(1, 1))).toBe('2026-03-09 00:00:00.000');
    expect(stamp(getWeekStartByOffset(1, 0))).toBe('2026-03-08 00:00:00.000');
    today('2026-11-04T23:30:00'); // Wednesday after fall-back
    expect(stamp(getWeekStartByOffset(-1, 1))).toBe('2026-10-26 00:00:00.000');
    expect(stamp(getWeekStartByOffset(-1, 0))).toBe('2026-10-25 00:00:00.000');
  });

  it('defaults the date argument of every helper to today', () => {
    today('2026-12-16T12:00:00');
    expect(day(getWeekStart())).toBe('2026-12-14');
    expect(day(getWeekEnd())).toBe('2026-12-20');
    expect(day(getMondayOfWeek())).toBe('2026-12-14');
    expect(day(getSundayOfWeek())).toBe('2026-12-20');
    expect(day(getMondayOfWeekByOffset())).toBe('2026-12-14');
  });
});

describe('deprecated Monday/Sunday aliases', () => {
  it('match the Monday-start helpers', () => {
    for (const date of [
      '2026-03-01',
      '2026-03-08',
      '2026-12-31',
      '2027-01-03',
    ]) {
      expect(stamp(getMondayOfWeek(local(date)))).toBe(
        stamp(getWeekStart(local(date), 1))
      );
      expect(stamp(getSundayOfWeek(local(date)))).toBe(
        stamp(getWeekEnd(local(date), 1))
      );
    }
  });

  it('offsets by whole weeks from a Monday start', () => {
    jest.useFakeTimers({ now: new Date('2026-12-20T08:00:00').getTime() });
    expect(day(getMondayOfWeekByOffset(-1))).toBe('2026-12-07');
    expect(day(getMondayOfWeekByOffset(2))).toBe('2026-12-28');
  });
});
