import AsyncStorage from '@react-native-async-storage/async-storage';
import { NavigationContainer } from '@react-navigation/native';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { AuthProvider } from '../../context/AuthContext';
import { TimerProvider } from '../../context/TimerContext';
import { WorkoutSessionProvider } from '../../context/WorkoutSessionContext';
import {
  loadActivitiesFromStorage,
  setActivities,
} from '../../redux/activitySlice';
import { store } from '../../redux/store';
import WorkoutExecutionScreen from '../../screens/WorkoutExecutionScreen';
import { Activity } from '../../shared/activity';
import { benchPress, SUPERSET_ID, supersetPair } from '../fixtures/activities';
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

async function renderScreen(
  params: { activityId?: string; supersetId?: string },
  navigation = makeNavigation()
) {
  const view = renderWithStore(
    <NavigationContainer>
      <AuthProvider>
        <TimerProvider>
          <WorkoutSessionProvider>
            <WorkoutExecutionScreen
              navigation={navigation}
              route={{ params }}
            />
          </WorkoutSessionProvider>
        </TimerProvider>
      </AuthProvider>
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
    await renderScreen({ activityId: 'deleted-elsewhere' });
    expect(await screen.findByText('Activity not found')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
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
