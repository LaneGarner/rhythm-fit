import AsyncStorage from '@react-native-async-storage/async-storage';
import { NavigationContainer } from '@react-navigation/native';
import { act, screen } from '@testing-library/react-native';
import React from 'react';
import { AuthProvider } from '../../context/AuthContext';
import { TimerProvider } from '../../context/TimerContext';
import { WorkoutSessionProvider } from '../../context/WorkoutSessionContext';
import { setActivities } from '../../redux/activitySlice';
import { store } from '../../redux/store';
import WorkoutExecutionScreen from '../../screens/WorkoutExecutionScreen';
import { benchPress } from '../fixtures/activities';
import { PreferencesOverride, QUIET_TIMER } from '../test-utils/preferences';
import { renderWithStore } from '../test-utils/render';
import { TestStore } from '../test-utils/store';

jest.mock('../../redux/store', () => ({
  store: jest.requireActual('../test-utils/store').createTestStore(),
}));

let mockWatchState: 'running' | 'paused' | null = null;
jest.mock('../../modules/watch-workout', () => ({
  ...jest.requireActual('../../utils/watchWorkoutType'),
  watchWorkout: {
    state: () => Promise.resolve(mockWatchState),
    start: jest.fn(() => Promise.resolve()),
    matches: () => Promise.resolve(true),
    control: jest.fn(() => Promise.resolve()),
    addListener: () => ({ remove: () => {} }),
  },
}));

const testStore = store as unknown as TestStore;

async function renderInSession(autoRecordWatch: boolean) {
  const bench = benchPress();
  testStore.dispatch(setActivities([bench]));
  await AsyncStorage.setItem(
    'rhythm_workout_session_v1:local',
    JSON.stringify({
      version: 1,
      date: bench.date,
      items: [
        {
          id: 'bench',
          activityIds: ['bench'],
          label: 'Bench Press',
          route: 'ActivityExecution',
          params: { activityId: 'bench' },
        },
      ],
      index: 0,
      restDuration: 120,
    })
  );
  renderWithStore(
    <NavigationContainer>
      <PreferencesOverride {...QUIET_TIMER} autoRecordWatch={autoRecordWatch}>
        <AuthProvider>
          <TimerProvider>
            <WorkoutSessionProvider>
              <WorkoutExecutionScreen
                navigation={{
                  goBack: jest.fn(),
                  navigate: jest.fn(),
                  replace: jest.fn(),
                }}
                route={{ params: { activityId: 'bench' } }}
              />
            </WorkoutSessionProvider>
          </TimerProvider>
        </AuthProvider>
      </PreferencesOverride>
    </NavigationContainer>,
    testStore
  );
  expect(await screen.findByText('Session active')).toBeOnTheScreen();
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
  });
}

beforeEach(async () => {
  await AsyncStorage.clear();
  testStore.dispatch(setActivities([]));
});

describe('Apple Watch row (#82)', () => {
  it('shows the status with Pause and End on one row when recording', async () => {
    mockWatchState = 'running';
    await renderInSession(true);
    expect(screen.getByText('Recording on Apple Watch')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Pause' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'End' })).toBeOnTheScreen();
    expect(screen.queryByText('Apple Watch workout')).toBeNull();
  });

  it('shows Resume with the paused status', async () => {
    mockWatchState = 'paused';
    await renderInSession(true);
    expect(screen.getByText('Apple Watch workout paused')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Resume' })).toBeOnTheScreen();
  });

  it('shows only the status without Pause or End when the Watch is idle', async () => {
    mockWatchState = null;
    await renderInSession(true);
    expect(screen.getByText('Watch recording unconfirmed')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'End' })).toBeNull();
  });

  it('labels the controls when auto-record is off', async () => {
    mockWatchState = 'running';
    await renderInSession(false);
    expect(screen.getByText('Apple Watch workout')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Pause' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'End' })).toBeOnTheScreen();
    expect(screen.queryByText('Recording on Apple Watch')).toBeNull();
  });

  it('shows nothing when auto-record is off and the Watch is idle', async () => {
    mockWatchState = null;
    await renderInSession(false);
    expect(screen.queryByText('Apple Watch workout')).toBeNull();
    expect(screen.queryByText('Watch recording unconfirmed')).toBeNull();
    expect(screen.queryByRole('button', { name: 'End' })).toBeNull();
  });
});
