import AsyncStorage from '@react-native-async-storage/async-storage';
import { NavigationContainer } from '@react-navigation/native';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import React from 'react';
import { AccessibilityInfo, AppState, AppStateStatus } from 'react-native';
import { AuthProvider } from '../../context/AuthContext';
import { TimedSetAutoCompleteProvider } from '../../context/TimedSetAutoComplete';
import { TimerProvider, useTimerActions } from '../../context/TimerContext';
import { WorkoutSessionProvider } from '../../context/WorkoutSessionContext';
import {
  loadActivitiesFromStorage,
  setActivities,
} from '../../redux/activitySlice';
import { store } from '../../redux/store';
import WorkoutExecutionScreen from '../../screens/WorkoutExecutionScreen';
import { Activity } from '../../shared/activity';
import {
  benchPress,
  makeActivity,
  makeSet,
  SUPERSET_ID,
  supersetPair,
} from '../fixtures/activities';
import { PreferencesOverride, QUIET_TIMER } from '../test-utils/preferences';
import { renderWithStore } from '../test-utils/render';
import { TestStore } from '../test-utils/store';

// The screen (and the hooks it uses) read the app's singleton store directly,
// so the singleton is replaced by one built from the real reducer/middleware.
jest.mock('../../redux/store', () => ({
  store: jest.requireActual('../test-utils/store').createTestStore(),
}));

const testStore = store as unknown as TestStore;

function makeNavigation() {
  return {
    goBack: jest.fn(),
    navigate: jest.fn(),
    replace: jest.fn(),
  };
}

let timerActions: ReturnType<typeof useTimerActions>;
function TimerProbe() {
  timerActions = useTimerActions();
  return null;
}

async function renderScreen(
  params: { activityId?: string; supersetId?: string },
  navigation = makeNavigation(),
  preferences: Partial<React.ComponentProps<typeof PreferencesOverride>> = {}
) {
  const view = renderWithStore(
    <NavigationContainer>
      <PreferencesOverride {...QUIET_TIMER} {...preferences}>
        <AuthProvider>
          <TimerProvider>
            <TimerProbe />
            <WorkoutSessionProvider>
              <TimedSetAutoCompleteProvider>
                <WorkoutExecutionScreen
                  navigation={navigation}
                  route={{ params }}
                />
              </TimedSetAutoCompleteProvider>
            </WorkoutSessionProvider>
          </TimerProvider>
        </AuthProvider>
      </PreferencesOverride>
    </NavigationContainer>,
    testStore
  );
  // Let the providers finish restoring auth and the saved workout session.
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  return { ...view, navigation };
}

const activity = (id: string) =>
  testStore.getState().activities.data.find(a => a.id === id) as Activity;
const setButton = (n: number, done = false) =>
  screen.getByRole('button', {
    name: `Set ${n} ${done ? 'completed' : 'incomplete'}. Tap to ${
      done ? 'mark incomplete' : 'mark complete'
    }`,
  });

// The progress summary names the current (first incomplete) set or round,
// e.g. "Set 2 of 3", not a completed count. The count is checked through the
// per-set (or per-round) completion controls, and the "Completed, N" divider
// that separates completed sets only while the list is mixed.
function expectProgress(summary: string, completed: number, total: number) {
  expect(screen.getByLabelText(summary)).toBeOnTheScreen();
  expect(
    screen.queryAllByRole('button', {
      name: /^[A-Za-z0-9 ]+ \d+ completed\. Tap to mark incomplete$/,
    })
  ).toHaveLength(completed);
  expect(
    screen.queryAllByRole('button', {
      name: /^[A-Za-z0-9 ]+ \d+ incomplete\. Tap to mark complete$/,
    })
  ).toHaveLength(total - completed);
  const divider = screen.queryByRole('header', {
    name: `Completed, ${completed}`,
  });
  if (completed > 0 && completed < total) {
    expect(divider).toBeOnTheScreen();
  } else {
    expect(divider).toBeNull();
  }
}

beforeEach(async () => {
  await AsyncStorage.clear();
  testStore.dispatch(setActivities([]));
});

describe('rendering', () => {
  it('shows the activity, its sets, and progress', async () => {
    testStore.dispatch(setActivities([benchPress()]));
    await renderScreen({ activityId: 'bench' });

    expect(await screen.findAllByText('Bench Press')).not.toHaveLength(0);
    expectProgress('Set 1 of 3', 0, 3);
    expect(setButton(1)).toBeOnTheScreen();
    expect(setButton(3)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Back' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeOnTheScreen();
  });

  it('shows superset rounds with one completion control per round', async () => {
    testStore.dispatch(setActivities(supersetPair()));
    await renderScreen({ supersetId: SUPERSET_ID });

    expect(await screen.findAllByText('Band Row → Curl')).not.toHaveLength(0);
    expectProgress('Set 1 of 3', 0, 3);
    expect(
      screen.getByRole('button', {
        name: 'Superset 1 incomplete. Tap to mark complete',
      })
    ).toBeOnTheScreen();
  });

  it('navigates back and to the editor', async () => {
    testStore.dispatch(setActivities([benchPress()]));
    const { navigation } = await renderScreen({ activityId: 'bench' });

    fireEvent.press(await screen.findByRole('button', { name: 'Edit' }));
    expect(navigation.navigate).toHaveBeenCalledWith('EditActivity', {
      activityId: 'bench',
    });
    fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(navigation.goBack).toHaveBeenCalled();
  });
});

describe('marking sets', () => {
  it('marks a set complete in the store and updates progress', async () => {
    testStore.dispatch(setActivities([benchPress()]));
    await renderScreen({ activityId: 'bench' });

    fireEvent.press(
      await screen.findByRole('button', {
        name: 'Set 1 incomplete. Tap to mark complete',
      })
    );

    expect(activity('bench').sets?.[0].completed).toBe(true);
    expect(activity('bench').completed).toBe(false);
    expectProgress('Set 2 of 3', 1, 3);
    // The set's state is announced through its accessibility label.
    expect(setButton(1, true)).toBeOnTheScreen();
  });

  it('undoes a completed set', async () => {
    testStore.dispatch(setActivities([benchPress()]));
    await renderScreen({ activityId: 'bench' });

    fireEvent.press(
      await screen.findByRole('button', {
        name: 'Set 2 incomplete. Tap to mark complete',
      })
    );
    fireEvent.press(setButton(2, true));

    expect(activity('bench').sets?.[1].completed).toBe(false);
    expectProgress('Set 1 of 3', 0, 3);
    expect(setButton(2)).toBeOnTheScreen();
  });

  it('completes the workout and leaves the screen after the last set', async () => {
    const almost = benchPress();
    almost.sets = almost.sets?.map((set, i) => ({ ...set, completed: i < 2 }));
    testStore.dispatch(setActivities([almost]));
    const { navigation } = await renderScreen({ activityId: 'bench' });

    fireEvent.press(
      await screen.findByRole('button', {
        name: 'Set 3 incomplete. Tap to mark complete',
      })
    );
    expect(activity('bench').completed).toBe(true);
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
  });

  it('marks a whole superset round at once', async () => {
    testStore.dispatch(setActivities(supersetPair()));
    await renderScreen({ supersetId: SUPERSET_ID });

    fireEvent.press(
      await screen.findByRole('button', {
        name: 'Superset 1 incomplete. Tap to mark complete',
      })
    );
    expect(activity('row').sets?.[0].completed).toBe(true);
    expect(activity('curl').sets?.[0].completed).toBe(true);
    expectProgress('Set 2 of 3', 1, 3);
  });

  it('persists the change to storage', async () => {
    testStore.dispatch(setActivities([benchPress()]));
    await renderScreen({ activityId: 'bench' });
    fireEvent.press(
      await screen.findByRole('button', {
        name: 'Set 1 incomplete. Tap to mark complete',
      })
    );
    await waitFor(async () => {
      const saved = JSON.parse(
        (await AsyncStorage.getItem('activities')) || '[]'
      );
      expect(saved[0]?.sets?.[0]?.completed).toBe(true);
    });
  });

  it('keeps the update on screen when saving fails, and logs the error', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    jest
      .mocked(AsyncStorage.setItem)
      .mockRejectedValueOnce(new Error('disk full'));
    testStore.dispatch(setActivities([benchPress()]));
    await renderScreen({ activityId: 'bench' });

    fireEvent.press(
      await screen.findByRole('button', {
        name: 'Set 1 incomplete. Tap to mark complete',
      })
    );
    expectProgress('Set 2 of 3', 1, 3);
    await waitFor(() =>
      expect(error).toHaveBeenCalledWith(
        'Error persisting activities to storage:',
        expect.any(Error)
      )
    );
    error.mockRestore();
  });
});

describe('empty, loading, and error states', () => {
  it('explains when the activity no longer exists', async () => {
    testStore.dispatch(setActivities([benchPress()]));
    const { navigation } = await renderScreen({
      activityId: 'deleted-elsewhere',
    });
    expect(await screen.findByText('Activity not found')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
  });

  it('shows the empty-sets hint for an activity without sets', async () => {
    testStore.dispatch(setActivities([{ ...benchPress(), sets: [] }]));
    await renderScreen({ activityId: 'bench' });
    expect(
      await screen.findByText('No sets yet. Tap "Edit" to add sets.')
    ).toBeOnTheScreen();
    expectProgress('Sets · 0', 0, 0);
  });

  // KNOWN UX GAP: these two tests pin down current behavior, not the desired
  // one. The screen has no distinct loading or load-error UI, so both states
  // fall through to "Activity not found". AGENTS.md calls for a skeleton
  // loader while loading and a clear error with a recovery path. When the
  // screen is fixed, change these tests to assert the skeleton and the error
  // state instead of "Activity not found".
  it('shows "Activity not found" while activities are still loading', async () => {
    testStore.dispatch({ type: loadActivitiesFromStorage.pending.type });
    await renderScreen({ activityId: 'bench' });
    expect(testStore.getState().activities.loading).toBe(true);
    expect(await screen.findByText('Activity not found')).toBeOnTheScreen();
  });

  it('shows "Activity not found" when loading activities failed', async () => {
    testStore.dispatch({
      type: loadActivitiesFromStorage.rejected.type,
      error: { message: 'disk' },
    });
    await renderScreen({ activityId: 'bench' });
    expect(testStore.getState().activities.error).toBe('disk');
    expect(await screen.findByText('Activity not found')).toBeOnTheScreen();
  });

  it('renders the workout once loading finishes', async () => {
    testStore.dispatch({ type: loadActivitiesFromStorage.pending.type });
    await renderScreen({ activityId: 'bench' });
    await screen.findByText('Activity not found');
    act(() => {
      testStore.dispatch({
        type: loadActivitiesFromStorage.fulfilled.type,
        payload: [benchPress()],
      });
    });
    // Wait for the loaded workout; expectProgress asserts the summary itself.
    await screen.findByLabelText('Set 1 of 3');
    expectProgress('Set 1 of 3', 0, 3);
  });
});

describe('auto-completing a timed set (#67)', () => {
  const plank = (overrides: Partial<Activity> = {}): Activity =>
    makeActivity('plank', {
      name: 'Plank',
      trackingFields: ['time'],
      sets: ['plank-1', 'plank-2', 'plank-3'].map(id =>
        makeSet(id, { reps: undefined, weight: undefined, time: 30 })
      ),
      ...overrides,
    });
  const timedSuperset = () =>
    supersetPair().map(item => ({
      ...item,
      trackingFields: ['time' as const],
      sets: item.sets?.map(set => ({
        ...set,
        reps: undefined,
        weight: undefined,
        time: 30,
      })),
    }));
  let appState: AppStateStatus;
  let appStateListeners: ((state: AppStateStatus) => void)[];
  const ON = { autoAdvanceSets: true };
  const OFF = { autoAdvanceSets: false };
  const originalAppState = Object.getOwnPropertyDescriptor(
    AppState,
    'currentState'
  );

  beforeEach(() => {
    jest.useFakeTimers({ advanceTimers: true });
    appState = 'active';
    appStateListeners = [];
    Object.defineProperty(AppState, 'currentState', {
      configurable: true,
      get: () => appState,
    });
    jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((_type, listener) => {
        appStateListeners.push(listener);
        return {
          remove: () => {
            appStateListeners = appStateListeners.filter(l => l !== listener);
          },
        };
      });
    jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockClear();
    jest.mocked(Haptics.impactAsync).mockClear();
  });
  afterEach(() => {
    jest.useRealTimers();
    if (originalAppState)
      Object.defineProperty(AppState, 'currentState', originalAppState);
  });

  const elapse = (ms: number) =>
    act(() => {
      jest.advanceTimersByTime(ms);
    });
  // Each open timed set has a start button; the first is the current set.
  const startTimer = async (name: string) =>
    fireEvent.press(
      (
        await screen.findAllByRole('button', {
          name: `Start ${name} timer, 0:30`,
        })
      )[0]
    );
  const setAppState = (next: AppStateStatus) =>
    act(() => {
      appState = next;
      appStateListeners.forEach(listener => listener(next));
    });
  const sets = (id: string) =>
    activity(id).sets?.map(set => set.completed) ?? [];

  it('completes that set and shows the next one when the timer finishes', async () => {
    testStore.dispatch(setActivities([plank()]));
    await renderScreen({ activityId: 'plank' }, undefined, ON);

    await startTimer('Plank');
    elapse(31000);

    expect(sets('plank')).toEqual([true, false, false]);
    expectProgress('Set 2 of 3', 1, 3);
    expect(screen.getByText('Set 1 complete.')).toBeOnTheScreen();
    expect(screen.getByText(/Next: Plank set 2/)).toBeOnTheScreen();
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(
      'Set 1 complete. Next: Plank set 2'
    );
    expect(Haptics.impactAsync).toHaveBeenCalledWith(
      Haptics.ImpactFeedbackStyle.Light
    );
    // The undo window closes on its own.
    elapse(5000);
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('uses the per-activity override over the global setting', async () => {
    testStore.dispatch(setActivities([plank({ autoAdvanceSets: true })]));
    await renderScreen({ activityId: 'plank' }, undefined, OFF);

    fireEvent.press(screen.getByRole('button', { name: 'Timer options' }));
    expect(
      screen.getByRole('switch', { name: 'Complete timed sets automatically' })
    ).toHaveProp('value', true);
    fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await startTimer('Plank');
    elapse(31000);
    expect(sets('plank')).toEqual([true, false, false]);
  });

  it('is on by default', async () => {
    testStore.dispatch(setActivities([plank()]));
    await renderScreen({ activityId: 'plank' });

    fireEvent.press(screen.getByRole('button', { name: 'Timer options' }));
    expect(
      screen.getByRole('switch', { name: 'Complete timed sets automatically' })
    ).toHaveProp('value', true);
    fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await startTimer('Plank');
    elapse(31000);
    expect(sets('plank')).toEqual([true, false, false]);
  });

  it('changes nothing when the setting is off', async () => {
    testStore.dispatch(setActivities([plank()]));
    await renderScreen({ activityId: 'plank' }, undefined, OFF);

    await startTimer('Plank');
    elapse(31000);

    expect(sets('plank')).toEqual([false, false, false]);
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(AccessibilityInfo.announceForAccessibility).not.toHaveBeenCalled();
  });

  it.each([
    ['paused', () => timerActions.pauseTimer()],
    ['reset', () => timerActions.resetTimer()],
    ['stopped', () => timerActions.stopTimer()],
  ])('does not complete the set when the timer is %s', async (_, interrupt) => {
    testStore.dispatch(setActivities([plank()]));
    await renderScreen({ activityId: 'plank' }, undefined, ON);

    await startTimer('Plank');
    elapse(10000);
    act(interrupt);
    elapse(60000);

    expect(sets('plank')).toEqual([false, false, false]);
  });

  it('advances superset round entries in order', async () => {
    testStore.dispatch(setActivities(timedSuperset()));
    await renderScreen({ supersetId: SUPERSET_ID }, undefined, ON);

    await startTimer('Band Row');
    elapse(31000);
    expect(sets('row')).toEqual([true, false, false]);
    expect(screen.getByText(/Next: Curl set 1/)).toBeOnTheScreen();

    await startTimer('Curl');
    elapse(31000);
    expect(sets('curl')).toEqual([true, false]);
    expect(screen.getByText(/Next: Band Row set 2/)).toBeOnTheScreen();
    expectProgress('Set 2 of 3', 1, 3);
  });

  it('applies the activity-advance rules after the last set', async () => {
    const almost = plank();
    almost.sets = almost.sets?.map((set, i) => ({ ...set, completed: i < 2 }));
    testStore.dispatch(setActivities([almost]));
    const { navigation } = await renderScreen(
      { activityId: 'plank' },
      undefined,
      ON
    );

    await startTimer('Plank');
    elapse(31000);

    expect(activity('plank').completed).toBe(true);
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('starts the rest timer, and Undo restores the set and stops that rest', async () => {
    testStore.dispatch(setActivities([plank()]));
    await renderScreen({ activityId: 'plank' }, undefined, {
      ...ON,
      autoRestTimer: true,
    });

    await startTimer('Plank');
    elapse(31000);
    expect(timerActions.getTimerState()).toMatchObject({
      activityId: 'plank',
      isRest: true,
      isRunning: true,
    });

    fireEvent.press(screen.getByRole('button', { name: 'Undo' }));

    expect(sets('plank')).toEqual([false, false, false]);
    expectProgress('Set 1 of 3', 0, 3);
    expect(timerActions.getTimerState().isRunning).toBe(false);
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenLastCalledWith(
      'Set 1 marked incomplete.'
    );
  });

  it('completes a timer that finished in the background once on return', async () => {
    testStore.dispatch(setActivities([plank()]));
    await renderScreen({ activityId: 'plank' }, undefined, ON);

    await startTimer('Plank');
    setAppState('background');
    elapse(45000);
    expect(sets('plank')).toEqual([false, false, false]);

    setAppState('active');
    setAppState('background');
    setAppState('active');

    expect(sets('plank')).toEqual([true, false, false]);
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledTimes(1);
  });
});

describe('session after splitting a superset (#78)', () => {
  it('keeps the split activity in the session and advances to the next one', async () => {
    const [row, curl] = supersetPair().map(
      ({ supersetId: _id, supersetPosition: _position, ...rest }) => rest
    );
    testStore.dispatch(
      setActivities([
        benchPress(),
        {
          ...row,
          sets: row.sets?.map((set, i) => ({ ...set, completed: i < 2 })),
        },
        curl,
      ])
    );
    // Saved before the split: the superset is the current item.
    await AsyncStorage.setItem(
      'rhythm_workout_session_v1:local',
      JSON.stringify({
        version: 1,
        date: row.date,
        items: [
          {
            id: 'bench',
            activityIds: ['bench'],
            label: 'Bench Press',
            route: 'ActivityExecution',
            params: { activityId: 'bench' },
          },
          {
            id: SUPERSET_ID,
            activityIds: ['row', 'curl'],
            label: 'Band Row → Curl',
            route: 'SupersetExecution',
            params: { supersetId: SUPERSET_ID },
          },
        ],
        index: 1,
        restDuration: 120,
      })
    );
    const { navigation } = await renderScreen({ activityId: 'row' });

    // The banner (and Watch set sync) only show while the screen is in session.
    expect(await screen.findByText('Session active')).toBeOnTheScreen();
    expect(screen.getByText(/2 of 3/)).toBeOnTheScreen();
    fireEvent.press(setButton(3));
    expect(navigation.replace).toHaveBeenCalledWith('ActivityExecution', {
      activityId: 'curl',
    });
  });
});
