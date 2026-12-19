// getWeekStart/getWeekEnd and the offset helpers are covered in
// __tests__/utils/dateUtils.test.ts; this file covers the week view helpers.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const dayjs = require('dayjs');
const load = require('./helpers/loadTs.cjs')();
const { formatWeekDateRange, getWeekDays, getWeekLabel } = load(
  path.resolve(__dirname, '../shared/dateUtils.ts')
);

test('getWeekDays lists seven labelled days and marks today', () => {
  const days = getWeekDays(dayjs('2026-10-26'), dayjs('2026-10-28T23:30:00'));
  assert.deepEqual(
    days.map(d => [d.date, d.dayName, d.dayNumber, d.isToday]),
    [
      ['2026-10-26', 'Mon', '26', false],
      ['2026-10-27', 'Tue', '27', false],
      ['2026-10-28', 'Wed', '28', true],
      ['2026-10-29', 'Thu', '29', false],
      ['2026-10-30', 'Fri', '30', false],
      ['2026-10-31', 'Sat', '31', false],
      ['2026-11-01', 'Sun', '1', false],
    ]
  );
  const other = getWeekDays(dayjs('2026-11-02'), dayjs('2026-10-28'));
  assert.ok(other.every(d => !d.isToday));
});

test('getWeekDays defaults today to now', () => {
  // The default reads the clock, so build the week around the real today.
  const today = dayjs();
  const days = getWeekDays(today.startOf('day').subtract(2, 'day'));
  assert.deepEqual(
    days.filter(d => d.isToday).map(d => d.date),
    [today.format('YYYY-MM-DD')]
  );
});

test('formatWeekDateRange within a month, across months and across years', () => {
  assert.equal(formatWeekDateRange(dayjs('2025-06-02')), 'June 2-8, 2025');
  assert.equal(formatWeekDateRange(dayjs('2025-06-30')), 'Jun 30-Jul 6, 2025');
  // The year is always the week start's, even when the week ends in January.
  assert.equal(formatWeekDateRange(dayjs('2025-12-29')), 'Dec 29-Jan 4, 2025');
});

test('getWeekLabel', () => {
  assert.equal(getWeekLabel(0), 'This Week');
  assert.equal(getWeekLabel(-1), 'Last Week');
  assert.equal(getWeekLabel(1), 'Next Week');
  assert.equal(getWeekLabel(-2), '2 Weeks Ago');
  assert.equal(getWeekLabel(-10), '10 Weeks Ago');
  assert.equal(getWeekLabel(2), 'In 2 Weeks');
  assert.equal(getWeekLabel(12), 'In 12 Weeks');
  // The singular form is only reachable with a fractional offset.
  assert.equal(getWeekLabel(0.5), 'In 0.5 Week');
});
