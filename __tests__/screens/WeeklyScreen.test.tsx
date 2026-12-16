import { NavigationContainer } from '@react-navigation/native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import React from 'react';
import { ActionSheetIOS, Alert } from 'react-native';
import { setActivities } from '../../redux/activitySlice';
import { store } from '../../redux/store';
import WeeklyScreen from '../../screens/WeeklyScreen';
import { Activity } from '../../shared/activity';
import { WeekStartDay } from '../../shared/dateUtils';
import { makeActivity, makeSet } from '../fixtures/activities';
import { PreferencesOverride } from '../test-utils/preferences';
import { renderWithStore } from '../test-utils/render';
import { TestStore } from '../test-utils/store';

// Pins what WeeklyScreen shows and stores for its inline date math (week
// days, labels, date ranges), per-day ordering, grouping and counts, and the
// long-press day actions, before that logic moves to a shared module (#66).

jest.mock('../../redux/store', () => ({
  store: jest.requireActual('../test-utils/store').createTestStore(),
}));

const testStore = store as unknown as TestStore;
// A Wednesday whose Monday-start week crosses into 2027.
const TODAY = '2026-12-30';

async function renderWeek(firstDayOfWeek: WeekStartDay = 1) {
  const navigation = {
    navigate: jest.fn(),
    addListener: jest.fn(() => jest.fn()),
  };
  const view = renderWithStore(
    <NavigationContainer>
      <PreferencesOverride firstDayOfWeek={firstDayOfWeek}>
        <WeeklyScreen navigation={navigation} />
      </PreferencesOverride>
    </NavigationContainer>,
    testStore
  );
  await act(async () => {});
  return { ...view, navigation };
}

const dayCards = () =>
  screen
    .getAllByRole('button', { name: /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d+/ })
    .map(card => card.props.accessibilityLabel);
const press = (label: string) => fireEvent.press(screen.getByLabelText(label));
const header = () => [
  screen.getByText(/Week|Weeks/).props.children,
  screen.getByText(/, \d{4}$/).props.children,
];

const weekActivities = (): Activity[] => [
  makeActivity('squat', { name: 'Squat', date: TODAY, order: 1 }),
  makeActivity('done', {
    name: 'Done Run',
    type: 'cardio',
    date: TODAY,
    order: 0,
    sets: [makeSet('done-1', { completed: true })],
  }),
  makeActivity('pull', {
    name: 'Pull',
    date: TODAY,
    order: 2,
    supersetId: 'pair',
    supersetPosition: 2,
  }),
  makeActivity('push', {
    name: 'Push',
    date: TODAY,
    order: 3,
    supersetId: 'pair',
    supersetPosition: 1,
  }),
  makeActivity('newyear', {
    name: 'New Year Ride',
    date: '2027-01-01',
    completed: true,
  }),
  makeActivity('outside', { name: 'Outside', date: '2027-01-04' }),
];

let actionSheet: jest.SpyInstance;
let alert: jest.SpyInstance;
const lastSheet = () => actionSheet.mock.calls.slice(-1)[0];
function chooseAction(label: string) {
  const [{ options }, callback] = lastSheet();
  const index = options.indexOf(label);
  expect(index).toBeGreaterThan(0);
  act(() => callback(index));
}
/** Presses a button in the most recent Alert (some handlers are async). */
async function confirmAlert(text: string) {
  const buttons = alert.mock.calls.slice(-1)[0][2];
  const button = buttons.find((b: { text: string }) => b.text === text);
  await act(async () => {
    await button.onPress();
  });
}

beforeEach(() => {
  jest.useFakeTimers({ now: new Date(`${TODAY}T12:00:00`) });
  actionSheet = jest
    .spyOn(ActionSheetIOS, 'showActionSheetWithOptions')
    .mockImplementation(() => {});
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  testStore.dispatch(setActivities(weekActivities()));
});
afterEach(() => {
  jest.useRealTimers();
});

describe('week header', () => {
  it('shows the current Monday-start week across a year boundary', async () => {
    await renderWeek();
    expect(header()).toEqual(['This Week', 'Dec 28-Jan 3, 2026']);
  });

  it('labels other weeks and formats same-month and cross-month ranges', async () => {
    await renderWeek();
    press('Next week');
    expect(header()).toEqual(['Next Week', 'January 4-10, 2027']);
    press('Next week');
    expect(header()).toEqual(['In 2 Weeks', 'January 11-17, 2027']);
    press('Previous week');
    press('Previous week');
    press('Previous week');
    expect(header()).toEqual(['Last Week', 'December 21-27, 2026']);
    press('Previous week');
    press('Previous week');
    press('Previous week');
    expect(header()).toEqual(['4 Weeks Ago', 'Nov 30-Dec 6, 2026']);
    fireEvent.press(screen.getByText('4 Weeks Ago'));
    expect(header()).toEqual(['This Week', 'Dec 28-Jan 3, 2026']);
  });

  it('follows a Sunday week start', async () => {
    await renderWeek(0);
    expect(header()).toEqual(['This Week', 'Dec 27-Jan 2, 2026']);
    expect(dayCards()[0]).toMatch(/^Sun 27, /);
    expect(dayCards()[6]).toMatch(/^Sat 2, /);
  });
});

describe('day cards', () => {
  it('lists seven days with today marked and completion counts', async () => {
    await renderWeek();
    expect(dayCards()).toEqual([
      'Mon 28, no activities',
      'Tue 29, no activities',
      'Wed 30, today, 1 of 4 activities completed',
      'Thu 31, no activities',
      'Fri 1, 1 of 1 activities completed',
      'Sat 2, no activities',
      'Sun 3, no activities',
    ]);
    expect(screen.getAllByText('No activities planned')).toHaveLength(5);
    expect(screen.getByText('1/4 complete')).toBeOnTheScreen();
    expect(screen.getByText('1/1 complete')).toBeOnTheScreen();
    expect(screen.queryByText('Outside')).toBeNull();
  });

  it('orders a day by saved order and shows supersets by position', async () => {
    await renderWeek();
    const names = screen
      .getAllByText(/^(Squat|Done Run|Push → Pull|Pull → Push|Push|Pull)$/)
      .map(node => node.props.children);
    expect(names).toEqual(['Done Run', 'Squat', 'Push → Pull']);
  });

  it('opens the day when pressed', async () => {
    const { navigation } = await renderWeek();
    press('Fri 1, 1 of 1 activities completed');
    expect(navigation.navigate).toHaveBeenCalledWith('Day', {
      date: '2027-01-01',
    });
  });
});

describe('day actions', () => {
  const todayCard = 'Wed 30, today, 1 of 4 activities completed';

  it('offers copy, completion and delete actions with counts', async () => {
    await renderWeek();
    fireEvent(screen.getByLabelText(todayCard), 'longPress');
    expect(lastSheet()[0]).toMatchObject({
      options: [
        'Cancel',
        'Copy 4 activities to...',
        'Mark All Complete (3)',
        'Mark All Incomplete (1)',
        'Delete 4 activities',
      ],
      cancelButtonIndex: 0,
      destructiveButtonIndex: 4,
    });
  });

  it('uses the singular for one activity and offers nothing for an empty day', async () => {
    await renderWeek();
    fireEvent(
      screen.getByLabelText('Fri 1, 1 of 1 activities completed'),
      'longPress'
    );
    expect(lastSheet()[0].options).toEqual([
      'Cancel',
      'Copy 1 activity to...',
      'Mark All Incomplete (1)',
      'Delete 1 activity',
    ]);
    fireEvent(screen.getByLabelText('Mon 28, no activities'), 'longPress');
    expect(lastSheet()[0]).toMatchObject({
      options: ['Cancel'],
      destructiveButtonIndex: undefined,
    });
  });

  it('marks every incomplete activity complete without touching sets', async () => {
    await renderWeek();
    fireEvent(screen.getByLabelText(todayCard), 'longPress');
    chooseAction('Mark All Complete (3)');
    expect(alert.mock.calls.slice(-1)[0].slice(0, 2)).toEqual([
      'Mark All Complete',
      'Mark all 3 incomplete activitys as complete?',
    ]);
    await confirmAlert('Mark Complete');
    const today = testStore
      .getState()
      .activities.data.filter(a => a.date === TODAY);
    // "Done Run" already counted as complete (all sets done), so its own
    // flag is left as it was.
    expect(today.map(a => [a.id, a.completed])).toEqual([
      ['squat', true],
      ['done', false],
      ['pull', true],
      ['push', true],
    ]);
    expect(today.find(a => a.id === 'squat')?.sets).toBeUndefined();
    expect(screen.getByText('4/4 complete')).toBeOnTheScreen();
  });

  it('marks complete activities incomplete', async () => {
    await renderWeek();
    fireEvent(screen.getByLabelText(todayCard), 'longPress');
    chooseAction('Mark All Incomplete (1)');
    expect(alert.mock.calls.slice(-1)[0][1]).toBe(
      'Mark all 1 complete activity as incomplete?'
    );
    await confirmAlert('Mark Incomplete');
    // Only the flag changes; a set-complete activity still counts as done.
    const done = testStore
      .getState()
      .activities.data.find(a => a.id === 'done');
    expect(done?.completed).toBe(false);
    expect(done?.sets?.[0].completed).toBe(true);
  });

  it('deletes every activity on the day after confirming', async () => {
    await renderWeek();
    fireEvent(screen.getByLabelText(todayCard), 'longPress');
    chooseAction('Delete 4 activities');
    expect(alert.mock.calls.slice(-1)[0][1]).toBe(
      'Are you sure you want to delete all 4 activities from Wednesday, December 30? This cannot be undone.'
    );
    await confirmAlert('Delete');
    expect(testStore.getState().activities.data.map(a => a.id)).toEqual([
      'newyear',
      'outside',
    ]);
  });

  it('copies a day to the chosen date with fresh ids and superset ids', async () => {
    await renderWeek();
    fireEvent(
      screen.getByLabelText('Fri 1, 1 of 1 activities completed'),
      'longPress'
    );
    chooseAction('Copy 1 activity to...');
    expect(screen.getByText('From Friday, January 1')).toBeOnTheScreen();
    // The target defaults to today.
    expect(screen.getByText('Wednesday, December 30, 2026')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Copy'));
    expect(alert).toHaveBeenCalledWith(
      'Copied',
      '1 activity copied to Wednesday, December 30'
    );

    fireEvent(screen.getByLabelText(/^Wed 30, today/), 'longPress');
    chooseAction('Copy 5 activities to...');
    fireEvent.press(screen.getByText('Copy'));
    expect(alert).toHaveBeenLastCalledWith(
      'Copied',
      '5 activities copied to Wednesday, December 30'
    );
    const copies = testStore
      .getState()
      .activities.data.filter(
        a =>
          a.date === TODAY && !['squat', 'done', 'pull', 'push'].includes(a.id)
      );
    // The first copy (from Jan 1) plus five copied from today, in day order.
    expect(copies.map(a => [a.name, a.completed, a.order])).toEqual([
      ['New Year Ride', false, undefined],
      ['Done Run', false, 0],
      ['Squat', false, 1],
      ['Pull', false, 2],
      ['Push', false, 3],
      ['New Year Ride', false, undefined],
    ]);
    const [push, pull] = [copies[4], copies[3]];
    expect(pull.supersetId).toMatch(/^superset-\d+-[a-z0-9]+$/);
    expect(push.supersetId).toBe(pull.supersetId);
    expect(pull.supersetId).not.toBe('pair');
    // Positions are kept as they were.
    expect([push.supersetPosition, pull.supersetPosition]).toEqual([1, 2]);
    expect(copies[1].sets?.[0].completed).toBe(false);
    expect(copies[1].id).toMatch(/^\d+-0-[a-z0-9]+$/);
    expect(copies[5].id).toMatch(/^\d+-4-[a-z0-9]+$/);
  });
});
