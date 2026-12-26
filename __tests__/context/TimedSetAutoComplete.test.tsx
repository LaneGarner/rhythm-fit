import AsyncStorage from '@react-native-async-storage/async-storage';
import { NavigationContainer } from '@react-navigation/native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import React from 'react';
import { AccessibilityInfo, AppState, AppStateStatus } from 'react-native';
import { AuthProvider } from '../../context/AuthContext';
import { TimedSetAutoCompleteProvider } from '../../context/TimedSetAutoComplete';
import { TimerProvider, useTimerActions } from '../../context/TimerContext';
import {
  useWorkoutSession,
  WorkoutSessionProvider,
} from '../../context/WorkoutSessionContext';
import { setActivities } from '../../redux/activitySlice';
import { store } from '../../redux/store';
import WorkoutExecutionScreen from '../../screens/WorkoutExecutionScreen';
import { Activity } from '../../shared/activity';
import { benchPress, makeActivity, makeSet } from '../fixtures/activities';
import { PreferencesOverride, QUIET_TIMER } from '../test-utils/preferences';
import { renderWithStore } from '../test-utils/render';
import { TestStore } from '../test-utils/store';

jest.mock('../../redux/store', () => ({
  store: jest.requireActual('../test-utils/store').createTestStore(),
}));

const testStore = store as unknown as TestStore;

let timerActions: ReturnType<typeof useTimerActions>;
let session: ReturnType<typeof useWorkoutSession>;
function Probe() {
  timerActions = useTimerActions();
  session = useWorkoutSession();
  return null;
}

const navigation = {
  goBack: jest.fn(),
  navigate: jest.fn(),
  replace: jest.fn(),
};

function Tree({
  showScreen,
  autoAdvanceSets,
}: {
  showScreen: boolean;
  autoAdvanceSets?: boolean;
}) {
  return (
    <NavigationContainer>
      <PreferencesOverride
        {...QUIET_TIMER}
        {...(autoAdvanceSets === undefined ? {} : { autoAdvanceSets })}
      >
        <AuthProvider>
          <TimerProvider>
            <WorkoutSessionProvider>
              <Probe />
              <TimedSetAutoCompleteProvider>
                {showScreen && (
                  <WorkoutExecutionScreen
                    navigation={navigation}
                    route={{ params: { activityId: 'plank' } }}
                  />
                )}
              </TimedSetAutoCompleteProvider>
            </WorkoutSessionProvider>
          </TimerProvider>
        </AuthProvider>
      </PreferencesOverride>
    </NavigationContainer>
  );
}

async function renderTree(props: React.ComponentProps<typeof Tree>) {
  const view = renderWithStore(<Tree {...props} />, testStore);
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  return view;
}

const plank = (completed = [false, false, false]): Activity =>
  makeActivity('plank', {
    name: 'Plank',
    trackingFields: ['time'],
    sets: ['plank-1', 'plank-2', 'plank-3'].map((id, i) =>
      makeSet(id, {
        reps: undefined,
        weight: undefined,
        time: 30,
        completed: completed[i],
      })
    ),
  });
const plankSets = () =>
  testStore
    .getState()
    .activities.data.find(item => item.id === 'plank')
    ?.sets?.map(set => set.completed);
const elapse = (ms: number) =>
  act(() => {
    jest.advanceTimersByTime(ms);
  });
const startSetTimer = (setId: string) =>
  act(() => timerActions.startCountdown('plank', 'Plank', 30, setId));

let appState: AppStateStatus;
let appStateListeners: ((state: AppStateStatus) => void)[];
const originalAppState = Object.getOwnPropertyDescriptor(
  AppState,
  'currentState'
);
const setAppState = (next: AppStateStatus) =>
  act(() => {
    appState = next;
    appStateListeners.forEach(listener => listener(next));
  });

beforeEach(async () => {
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
  await AsyncStorage.clear();
  testStore.dispatch(setActivities([]));
});
afterEach(() => {
  jest.useRealTimers();
  if (originalAppState)
    Object.defineProperty(AppState, 'currentState', originalAppState);
});

it('completes a timed set when its timer ends with no workout screen open', async () => {
  testStore.dispatch(setActivities([plank()]));
  await renderTree({ showScreen: false });

  startSetTimer('plank-1');
  elapse(31000);

  expect(plankSets()).toEqual([true, false, false]);
  expect(timerActions.getTimerState().activityCountdown).toBeUndefined();
  expect(AccessibilityInfo.announceForAccessibility).not.toHaveBeenCalled();
});

it('completes the set after the user goes Back from the screen', async () => {
  testStore.dispatch(setActivities([plank()]));
  const view = await renderTree({ showScreen: true });

  fireEvent.press(
    (
      await screen.findAllByRole('button', { name: 'Start Plank timer, 0:30' })
    )[0]
  );
  elapse(5000);
  view.rerender(<Tree showScreen={false} />);
  elapse(26000);

  expect(plankSets()).toEqual([true, false, false]);
});

it('completes the set once, with feedback, while the screen is open', async () => {
  testStore.dispatch(setActivities([plank()]));
  await renderTree({ showScreen: true });

  fireEvent.press(
    (
      await screen.findAllByRole('button', { name: 'Start Plank timer, 0:30' })
    )[0]
  );
  elapse(31000);

  expect(plankSets()).toEqual([true, false, false]);
  expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledTimes(1);
  expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);
  fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
  elapse(1000);
  expect(plankSets()).toEqual([false, false, false]);
});

it('leaves the set alone when the setting is off', async () => {
  testStore.dispatch(setActivities([plank()]));
  await renderTree({ showScreen: false, autoAdvanceSets: false });

  startSetTimer('plank-1');
  elapse(31000);

  expect(plankSets()).toEqual([false, false, false]);
});

it('does not complete a paused or stopped timer', async () => {
  testStore.dispatch(setActivities([plank()]));
  await renderTree({ showScreen: false });

  startSetTimer('plank-1');
  elapse(10000);
  act(() => timerActions.pauseTimer());
  elapse(60000);
  act(() => timerActions.stopTimer());
  elapse(1000);

  expect(plankSets()).toEqual([false, false, false]);
});

it('completes a timer that ended in the background once the app returns', async () => {
  testStore.dispatch(setActivities([plank()]));
  await renderTree({ showScreen: false });

  startSetTimer('plank-1');
  setAppState('background');
  elapse(45000);
  expect(plankSets()).toEqual([false, false, false]);

  setAppState('active');
  expect(plankSets()).toEqual([true, false, false]);
});

it('advances the session after the last set when the screen is closed', async () => {
  testStore.dispatch(setActivities([plank([true, true, false]), benchPress()]));
  await AsyncStorage.setItem(
    'rhythm_workout_session_v1:local',
    JSON.stringify({
      version: 1,
      date: plank().date,
      items: [
        {
          id: 'plank',
          activityIds: ['plank'],
          label: 'Plank',
          route: 'ActivityExecution',
          params: { activityId: 'plank' },
        },
        {
          id: 'bench',
          activityIds: ['bench'],
          label: 'Bench Press',
          route: 'ActivityExecution',
          params: { activityId: 'bench' },
        },
      ],
      index: 0,
      restDuration: 90,
    })
  );
  await renderTree({ showScreen: false });
  expect(session.current?.id).toBe('plank');

  startSetTimer('plank-3');
  elapse(31000);

  expect(plankSets()).toEqual([true, true, true]);
  expect(
    testStore.getState().activities.data.find(item => item.id === 'plank')
      ?.completed
  ).toBe(true);
  expect(session.current?.id).toBe('bench');
  expect(timerActions.getTimerState()).toMatchObject({
    activityId: 'bench',
    isRest: true,
    isRunning: true,
  });
});
