import { NavigationContainer } from '@react-navigation/native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import React from 'react';
import { ActionSheetIOS, Alert } from 'react-native';
import { addActivity, setActivities } from '../../redux/activitySlice';
import { store } from '../../redux/store';
import DayScreen from '../../screens/DayScreen';
import { Activity } from '../../shared/activity';
import {
  benchPress,
  makeActivity,
  makeSet,
  OTHER_DATE,
  SEED_DATE,
  seedWeek,
  SUPERSET_ID,
  triset,
} from '../fixtures/activities';
import { renderWithStore } from '../test-utils/render';
import { TestStore } from '../test-utils/store';

// Pins what DayScreen shows and stores for its inline logic (ordering,
// grouping, progress counts, bulk selection, arrow reordering, superset
// linking, duplicate and copy) before that logic moves to a shared module
// (#66).

jest.mock('../../redux/store', () => ({
  store: jest.requireActual('../test-utils/store').createTestStore(),
}));
// The session control has its own provider and tests.
jest.mock('../../components/DaySessionControl', () => () => null);
// Without the drag list the screen uses its arrow-reordering fallback, which
// is where moveActivity runs.
jest.mock('react-native-draggable-flatlist', () => {
  throw new Error('not available in this test');
});

const testStore = store as unknown as TestStore;
// SEED_DATE (2026-03-02) is a Monday; "today" is the Wednesday after.
const TODAY = '2026-03-04';

function makeNavigation() {
  return { navigate: jest.fn(), setParams: jest.fn(), popToTop: jest.fn() };
}

async function renderDay(date = SEED_DATE, navigation = makeNavigation()) {
  const view = renderWithStore(
    <NavigationContainer>
      <DayScreen navigation={navigation} route={{ params: { date } }} />
    </NavigationContainer>,
    testStore
  );
  await act(async () => {});
  return { ...view, navigation };
}

const stored = (id: string) =>
  testStore.getState().activities.data.find(a => a.id === id) as Activity;
const dayIds = (date = SEED_DATE) =>
  testStore
    .getState()
    .activities.data.filter(a => a.date === date)
    .map(a => a.id);
const orderOf = (...ids: string[]) => ids.map(id => stored(id).order);

/** Activity and superset names in the order they appear on screen. */
function visibleNames(names: string[]) {
  const pattern = new RegExp(
    `^(${names.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})$`
  );
  return screen.getAllByText(pattern).map(node => node.props.children);
}

function pressHeaderButton(name: string) {
  fireEvent.press(screen.getByRole('button', { name }));
}

/**
 * The bulk-mode reorder arrows have no accessible name, so they are found by
 * their icon. Index i belongs to the i-th card in the list.
 */
function pressArrow(direction: 'up' | 'down', index: number) {
  const name = `chevron-${direction}`;
  // Each icon renders as two nested Icon components; keep the outer one.
  const icons = screen
    .UNSAFE_getAllByProps({ name })
    .filter(icon => icon.parent?.props.name !== name);
  fireEvent.press(icons[index]);
}

let actionSheet: jest.SpyInstance;
let alert: jest.SpyInstance;
/** Chooses an option by its label in the next iOS action sheet. */
function chooseAction(label: string) {
  const [[{ options }, callback]] = actionSheet.mock.calls.slice(-1);
  const index = options.indexOf(label);
  expect(index).toBeGreaterThan(0);
  act(() => callback(index));
}
const lastSheetOptions = () => actionSheet.mock.calls.slice(-1)[0][0].options;

beforeEach(() => {
  jest.useFakeTimers({ now: new Date(`${TODAY}T12:00:00`) });
  actionSheet = jest
    .spyOn(ActionSheetIOS, 'showActionSheetWithOptions')
    .mockImplementation(() => {});
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  testStore.dispatch(setActivities(seedWeek()));
});
afterEach(() => {
  jest.useRealTimers();
});

describe('header and date', () => {
  it('shows the long date and returns to today when pressed', async () => {
    const { navigation } = await renderDay();
    expect(screen.getByText('Monday, March 2')).toBeOnTheScreen();
    fireEvent.press(
      screen.getByRole('button', { name: 'Monday, March 2. Return to today' })
    );
    expect(navigation.setParams).toHaveBeenCalledWith({ date: TODAY });
  });

  it('does nothing when the day shown is already today', async () => {
    const { navigation } = await renderDay(TODAY);
    fireEvent.press(
      screen.getByRole('button', {
        name: 'Wednesday, March 4. Return to today',
      })
    );
    expect(navigation.setParams).not.toHaveBeenCalled();
  });

  it('formats dates across a year boundary', async () => {
    testStore.dispatch(setActivities([]));
    await renderDay('2027-01-01');
    expect(screen.getByText('Friday, January 1')).toBeOnTheScreen();
  });
});

describe('list order and grouping', () => {
  it('orders by saved order, then id, and groups supersets once', async () => {
    testStore.dispatch(
      setActivities([
        makeActivity('z-none', { name: 'Unordered Z' }),
        makeActivity('a-none', { name: 'Unordered A' }),
        makeActivity('b2', { name: 'Order 2 B', order: 2 }),
        makeActivity('a2', { name: 'Order 2 A', order: 2 }),
        makeActivity('first', { name: 'Order 0', order: 0 }),
        makeActivity('other-day', { name: 'Other Day', date: OTHER_DATE }),
      ])
    );
    await renderDay();
    expect(
      visibleNames([
        'Unordered Z',
        'Unordered A',
        'Order 2 B',
        'Order 2 A',
        'Order 0',
        'Other Day',
      ])
    ).toEqual([
      'Order 0',
      'Order 2 A',
      'Order 2 B',
      'Unordered A',
      'Unordered Z',
    ]);
  });

  it('shows supersets as one card named in position order with a count', async () => {
    const members = triset().reverse();
    members[1] = { ...members[1], completed: true };
    testStore.dispatch(setActivities([benchPress(), ...members]));
    await renderDay();
    expect(screen.getByText('press → raise → dip')).toBeOnTheScreen();
    expect(screen.getByText('Triset')).toBeOnTheScreen();
    expect(screen.getByText('1/3 complete')).toBeOnTheScreen();
    expect(screen.queryByText('raise')).toBeNull();
  });

  it('opens single activities and supersets in their execution screens', async () => {
    const { navigation } = await renderDay();
    fireEvent.press(screen.getByText('Bench Press'));
    expect(navigation.navigate).toHaveBeenCalledWith('ActivityExecution', {
      activityId: 'bench',
    });
    fireEvent.press(screen.getByText('Band Row → Curl'));
    expect(navigation.navigate).toHaveBeenCalledWith('SupersetExecution', {
      supersetId: SUPERSET_ID,
    });
  });
});

describe('progress', () => {
  it('counts flagged and all-sets-done activities as complete', async () => {
    const [bench, run, row, curl] = seedWeek();
    testStore.dispatch(
      setActivities([
        {
          ...bench,
          sets: bench.sets?.map(set => ({ ...set, completed: true })),
        },
        { ...run, completed: true },
        // One of two sets done is not complete.
        {
          ...row,
          sets: [makeSet('row-1', { completed: true }), makeSet('row-2')],
        },
        curl,
      ])
    );
    await renderDay();
    expect(screen.getByText('2/4 complete')).toBeOnTheScreen();
    // The bar is labelled but not marked accessible, so it is found by label.
    expect(screen.getByLabelText('2 of 4 completed').props).toMatchObject({
      accessibilityRole: 'progressbar',
      accessibilityValue: { min: 0, max: 4, now: 2 },
    });
  });

  it('shows the empty state without progress or edit controls', async () => {
    const { navigation } = await renderDay('2026-03-05');
    expect(
      screen.getByText('No activities yet for this day')
    ).toBeOnTheScreen();
    expect(screen.queryByLabelText(/completed$/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'Add activity' }));
    expect(navigation.navigate).toHaveBeenCalledWith('Activity', {
      date: '2026-03-05',
    });
  });
});

describe('bulk selection', () => {
  it('selects and deselects everything', async () => {
    await renderDay();
    pressHeaderButton('Edit');
    expect(screen.getByText('0 selected')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Select All'));
    expect(screen.getByText('4 selected')).toBeOnTheScreen();
    // Mixed singles and a superset can be linked, not unlinked.
    expect(screen.getByText('Link as Superset')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Deselect All'));
    expect(screen.getByText('0 selected')).toBeOnTheScreen();
  });

  it('selects a whole superset from any member', async () => {
    await renderDay();
    pressHeaderButton('Edit');
    fireEvent.press(screen.getByText('Curl'));
    expect(screen.getByText('2 selected')).toBeOnTheScreen();
    // Exactly one complete superset selected offers to unlink it.
    expect(screen.getByText('Unlink Superset')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Band Row'));
    expect(screen.getByText('0 selected')).toBeOnTheScreen();
    expect(screen.queryByText('Unlink Superset')).toBeNull();
  });

  it('unlinks the selected superset', async () => {
    await renderDay();
    pressHeaderButton('Edit');
    fireEvent.press(screen.getByText('Curl'));
    fireEvent.press(screen.getByText('Unlink Superset'));
    expect(stored('row').supersetId).toBeUndefined();
    expect(stored('curl').supersetId).toBeUndefined();
    expect(screen.getByText('0 selected')).toBeOnTheScreen();
  });

  it('links selected singles in list order', async () => {
    await renderDay();
    pressHeaderButton('Edit');
    fireEvent.press(screen.getByText('Morning Run'));
    fireEvent.press(screen.getByText('Bench Press'));
    fireEvent.press(screen.getByText('Link as Superset'));
    const bench = stored('bench');
    const run = stored('run');
    expect(bench.supersetId).toBeTruthy();
    expect(run.supersetId).toBe(bench.supersetId);
    expect([bench.supersetPosition, run.supersetPosition]).toEqual([1, 2]);
  });

  it('adds selected singles to an already selected superset', async () => {
    await renderDay();
    pressHeaderButton('Edit');
    fireEvent.press(screen.getByText('Bench Press'));
    fireEvent.press(screen.getByText('Curl'));
    expect(screen.getByText('3 selected')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Link as Superset'));
    expect(stored('bench')).toMatchObject({
      supersetId: SUPERSET_ID,
      supersetPosition: 3,
    });
  });
});

describe('arrow reordering in bulk mode', () => {
  const names = ['Bench Press', 'Morning Run', 'Band Row', 'Curl'];

  it('swaps adjacent single activities and saves the new order', async () => {
    await renderDay();
    pressHeaderButton('Edit');
    pressArrow('down', 0);
    expect(visibleNames(names)).toEqual([
      'Morning Run',
      'Bench Press',
      'Band Row',
      'Curl',
    ]);
    // Nothing is stored until Save.
    expect(orderOf('bench', 'run')).toEqual([0, 1]);
    pressHeaderButton('Save');
    expect(orderOf('run', 'bench', 'row', 'curl')).toEqual([0, 1, 2, 3]);
  });

  it('moves a single activity past a whole superset', async () => {
    await renderDay();
    pressHeaderButton('Edit');
    pressArrow('down', 1);
    expect(visibleNames(names)).toEqual([
      'Bench Press',
      'Band Row',
      'Curl',
      'Morning Run',
    ]);
    pressArrow('up', 3);
    expect(visibleNames(names)).toEqual([
      'Bench Press',
      'Morning Run',
      'Band Row',
      'Curl',
    ]);
  });

  it('moves a superset as one block', async () => {
    await renderDay();
    pressHeaderButton('Edit');
    // Up from its second member moves both members above Morning Run.
    pressArrow('up', 3);
    expect(visibleNames(names)).toEqual([
      'Bench Press',
      'Band Row',
      'Curl',
      'Morning Run',
    ]);
    pressArrow('up', 1);
    expect(visibleNames(names)).toEqual([
      'Band Row',
      'Curl',
      'Bench Press',
      'Morning Run',
    ]);
    // Already at the top: nothing changes.
    pressArrow('up', 1);
    expect(visibleNames(names)).toEqual([
      'Band Row',
      'Curl',
      'Bench Press',
      'Morning Run',
    ]);
    pressArrow('down', 0);
    expect(visibleNames(names)).toEqual([
      'Bench Press',
      'Band Row',
      'Curl',
      'Morning Run',
    ]);
    pressHeaderButton('Save');
    expect(orderOf('bench', 'row', 'curl', 'run')).toEqual([0, 1, 2, 3]);
  });

  it('discards unsaved moves on Cancel', async () => {
    const { navigation } = await renderDay();
    pressHeaderButton('Edit');
    pressArrow('down', 0);
    pressHeaderButton('Cancel');
    expect(navigation.popToTop).toHaveBeenCalled();
    expect(orderOf('bench', 'run')).toEqual([0, 1]);
    expect(visibleNames(['Bench Press', 'Morning Run'])).toEqual([
      'Bench Press',
      'Morning Run',
    ]);
  });

  it('keeps unsaved moves and appends new activities added meanwhile', async () => {
    await renderDay();
    pressHeaderButton('Edit');
    pressArrow('down', 0);
    act(() => {
      testStore.dispatch(
        addActivity(makeActivity('late', { name: 'Late Add', order: -1 }))
      );
    });
    expect(visibleNames([...names, 'Late Add'])).toEqual([
      'Morning Run',
      'Bench Press',
      'Band Row',
      'Curl',
      'Late Add',
    ]);
    pressHeaderButton('Save');
    expect(orderOf('run', 'bench', 'row', 'curl', 'late')).toEqual([
      0, 1, 2, 3, 4,
    ]);
  });

  it('swaps superset positions with the in-superset arrows', async () => {
    await renderDay();
    pressHeaderButton('Edit');
    expect(
      screen.queryByRole('button', { name: 'Move Band Row up in superset' })
    ).toBeNull();
    fireEvent.press(
      screen.getByRole('button', { name: 'Move Curl up in superset' })
    );
    expect([
      stored('row').supersetPosition,
      stored('curl').supersetPosition,
    ]).toEqual([2, 1]);
  });
});

describe('activity options', () => {
  it('lists the single-activity actions and toggles completion', async () => {
    await renderDay();
    fireEvent(screen.getByText('Bench Press'), 'longPress');
    expect(lastSheetOptions()).toEqual([
      'Cancel',
      'Mark Complete',
      'Edit Activity',
      'Duplicate',
      'Copy to Date',
      'Delete Activity',
    ]);
    chooseAction('Mark Complete');
    // Marking complete leaves the sets as they were.
    expect(stored('bench').completed).toBe(true);
    expect(stored('bench').sets?.every(set => !set.completed)).toBe(true);
  });

  it('marking incomplete also clears every set', async () => {
    const bench = benchPress();
    testStore.dispatch(
      setActivities([
        {
          ...bench,
          completed: true,
          sets: bench.sets?.map(set => ({ ...set, completed: true })),
        },
      ])
    );
    await renderDay();
    fireEvent(screen.getByText('Bench Press'), 'longPress');
    chooseAction('Mark Incomplete');
    expect(stored('bench').completed).toBe(false);
    expect(stored('bench').sets?.map(set => set.completed)).toEqual([
      false,
      false,
      false,
    ]);
  });

  it('duplicates an activity as a fresh, unordered copy', async () => {
    const bench = benchPress();
    testStore.dispatch(
      setActivities([
        {
          ...bench,
          completed: true,
          recurring: { pattern: 'weekly' } as Activity['recurring'],
          sets: bench.sets?.map(set => ({ ...set, completed: true })),
        },
      ])
    );
    await renderDay();
    fireEvent(screen.getByText('Bench Press'), 'longPress');
    chooseAction('Duplicate');
    const copies = testStore
      .getState()
      .activities.data.filter(a => a.id !== 'bench');
    expect(copies).toHaveLength(1);
    expect(copies[0].id).toMatch(/^\d+-0-[a-z0-9]+$/);
    expect(copies[0]).toMatchObject({
      name: 'Bench Press',
      date: SEED_DATE,
      completed: false,
      recurring: undefined,
      order: undefined,
      supersetId: undefined,
      // Missing tracking fields get the defaults for the activity type.
      trackingFields: ['weight', 'reps'],
    });
    expect(copies[0].sets?.map(set => [set.id, set.completed])).toEqual([
      ['bench-1', false],
      ['bench-2', false],
      ['bench-3', false],
    ]);
    expect(alert).toHaveBeenCalledWith(
      'Duplicated',
      'Bench Press has been duplicated.'
    );
  });

  it('copies an activity to the chosen date (today by default)', async () => {
    await renderDay();
    fireEvent(screen.getByText('Bench Press'), 'longPress');
    chooseAction('Copy to Date');
    expect(screen.getByText('Wednesday, March 4, 2026')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Copy'));
    const copy = testStore
      .getState()
      .activities.data.find(a => a.date === TODAY) as Activity;
    expect(copy).toMatchObject({
      name: 'Bench Press',
      completed: false,
      order: undefined,
      supersetId: undefined,
    });
    expect(alert).toHaveBeenCalledWith(
      'Copied',
      'Bench Press copied to Wednesday, March 4'
    );
  });

  it('lists superset actions and toggles every member', async () => {
    await renderDay();
    fireEvent(screen.getByText('Band Row → Curl'), 'longPress');
    expect(lastSheetOptions()).toEqual([
      'Cancel',
      'Edit Superset',
      'Duplicate Superset',
      'Mark Complete',
      'Break Superset',
      'Delete Superset',
    ]);
    chooseAction('Mark Complete');
    expect([stored('row').completed, stored('curl').completed]).toEqual([
      true,
      true,
    ]);
    expect(screen.getByText('2/2 complete')).toBeOnTheScreen();
    fireEvent(screen.getByText('Band Row → Curl'), 'longPress');
    expect(lastSheetOptions()).toContain('Mark Incomplete');
  });

  it('duplicates a superset under a new id, keeping positions', async () => {
    await renderDay();
    fireEvent(screen.getByText('Band Row → Curl'), 'longPress');
    chooseAction('Duplicate Superset');
    const before = new Set(['bench', 'run', 'row', 'curl', 'legs']);
    const copies = testStore
      .getState()
      .activities.data.filter(a => !before.has(a.id));
    expect(copies.map(a => [a.name, a.supersetPosition, a.order])).toEqual([
      ['Band Row', 1, undefined],
      ['Curl', 2, undefined],
    ]);
    expect(copies[0].supersetId).toMatch(/^\d+-ss-[a-z0-9]+$/);
    expect(copies[1].supersetId).toBe(copies[0].supersetId);
    expect(copies.map(a => a.id)).toEqual([
      expect.stringMatching(/^\d+-0-/),
      expect.stringMatching(/^\d+-1-/),
    ]);
    expect(dayIds()).toHaveLength(6);
  });
});

describe('bulk delete and move', () => {
  it('confirms with a count and deletes the selection', async () => {
    await renderDay();
    pressHeaderButton('Edit');
    fireEvent.press(screen.getByText('Bench Press'));
    fireEvent.press(screen.getByText('Delete'));
    const [title, message, buttons] = alert.mock.calls.slice(-1)[0];
    expect(title).toBe('Delete Activities');
    expect(message).toBe(
      'Are you sure you want to delete 1 activity? This cannot be undone.'
    );
    await act(async () => {
      await buttons[1].onPress();
    });
    expect(dayIds()).toEqual(['run', 'row', 'curl']);
  });

  it('moves the selection to the typed date', async () => {
    await renderDay();
    pressHeaderButton('Edit');
    fireEvent.press(screen.getByText('Curl'));
    fireEvent.press(screen.getByText('Change Date'));
    fireEvent.changeText(
      screen.getByPlaceholderText('YYYY-MM-DD'),
      '2026-03-09'
    );
    fireEvent.press(screen.getByText('Move'));
    expect(dayIds('2026-03-09')).toEqual(['row', 'curl']);
    expect(stored('row')).toMatchObject({
      supersetId: SUPERSET_ID,
      order: 2,
    });
    expect(screen.queryByText('Edit')).toBeOnTheScreen();
  });

  it.each([
    ['', 'Enter a date.'],
    ['2026-3-9', 'Use the format YYYY-MM-DD, for example 2026-03-14.'],
    ['2026-02-30', "2026-02-30 isn't a real date."],
  ])(
    'keeps the move modal open with an inline error for %p (#76)',
    async (text, error) => {
      await renderDay();
      pressHeaderButton('Edit');
      fireEvent.press(screen.getByText('Curl'));
      fireEvent.press(screen.getByText('Change Date'));
      fireEvent.changeText(screen.getByPlaceholderText('YYYY-MM-DD'), text);
      fireEvent.press(screen.getByRole('button', { name: 'Move' }));
      expect(screen.getByText(error)).toBeOnTheScreen();
      expect(screen.getByPlaceholderText('YYYY-MM-DD')).toBeOnTheScreen();
      expect(stored('curl').date).toBe(SEED_DATE);
      expect(alert).not.toHaveBeenCalled();

      // Editing clears the error; a valid date then moves.
      fireEvent.changeText(
        screen.getByPlaceholderText('YYYY-MM-DD'),
        '2026-03-09'
      );
      expect(screen.queryByText(error)).toBeNull();
      fireEvent.press(screen.getByRole('button', { name: 'Move' }));
      expect(stored('curl').date).toBe('2026-03-09');
    }
  );

  it('pluralizes the delete confirmation', async () => {
    await renderDay();
    pressHeaderButton('Edit');
    fireEvent.press(screen.getByText('Curl'));
    fireEvent.press(screen.getByText('Delete'));
    expect(alert.mock.calls.slice(-1)[0][1]).toBe(
      'Are you sure you want to delete 2 activities? This cannot be undone.'
    );
  });

  it('keeps the action buttons disabled until something is selected', async () => {
    await renderDay();
    pressHeaderButton('Edit');
    fireEvent.press(screen.getByText('Delete'));
    fireEvent.press(screen.getByText('Change Date'));
    expect(alert).not.toHaveBeenCalled();
    expect(screen.queryByText('Link as Superset')).toBeNull();
    expect(screen.queryByText('Unlink Superset')).toBeNull();
  });
});
