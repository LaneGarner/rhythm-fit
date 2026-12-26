import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook } from '@testing-library/react-native';
import React from 'react';
import { AppState } from 'react-native';
import {
  TimerProvider,
  useTimer,
  useTimerActions,
} from '../../context/TimerContext';
import {
  useWorkoutSession,
  WorkoutSessionProvider,
} from '../../context/WorkoutSessionContext';
import {
  breakSuperset,
  deleteActivity,
  setActivities,
  updateActivity,
} from '../../redux/activitySlice';
import { store } from '../../redux/store';
import { Activity } from '../../shared/activity';
import {
  buildSessionItems,
  SessionItem,
  WorkoutSession,
} from '../../shared/workoutSession';
import { makeActivity, makeSet, SEED_DATE } from '../fixtures/activities';
import { PreferencesOverride, QUIET_TIMER } from '../test-utils/preferences';
import { TestStore } from '../test-utils/store';

// Pins the session state transitions WorkoutSessionContext exposes (rest
// timing, skip rotation, restore from storage), with the real TimerProvider,
// before its pure parts move to a shared module (#66).

jest.mock('../../redux/store', () => ({
  store: jest.requireActual('../test-utils/store').createTestStore(),
}));
const mockAuth = { user: null as { id: string } | null, isLoading: false };
jest.mock('../../context/AuthContext', () => ({
  useAuth: () => mockAuth,
}));

const mockEndSession = jest.fn((_requestedAt: number) => Promise.resolve());
jest.mock('../../modules/watch-workout', () => ({
  watchWorkout: { endSession: (at: number) => mockEndSession(at) },
}));

const testStore = store as unknown as TestStore;
const T0 = new Date('2026-03-02T09:00:00Z').getTime();
const LOCAL_KEY = 'rhythm_workout_session_v1:local';

const day = (): Activity[] =>
  ['a', 'b', 'c'].map((id, order) =>
    makeActivity(id, {
      name: id.toUpperCase(),
      order,
      sets: [makeSet(`${id}-1`)],
    })
  );
const items = (): SessionItem[] => buildSessionItems(day(), SEED_DATE);

function renderSession() {
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <PreferencesOverride {...QUIET_TIMER}>
      <TimerProvider>
        <WorkoutSessionProvider>{children}</WorkoutSessionProvider>
      </TimerProvider>
    </PreferencesOverride>
  );
  return renderHook(
    () => ({
      ...useWorkoutSession(),
      timer: useTimer().timer,
      timerActions: useTimerActions(),
    }),
    { wrapper }
  );
}
type View = ReturnType<typeof renderSession>;

async function settle() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}
async function ready() {
  const view = renderSession();
  await settle();
  expect(view.result.current.ready).toBe(true);
  return view;
}
async function stored(key = LOCAL_KEY): Promise<WorkoutSession | null> {
  await settle();
  const raw = await AsyncStorage.getItem(key);
  return raw ? JSON.parse(raw) : null;
}
function call<T>(view: View, fn: (value: View['result']['current']) => T): T {
  let result: T;
  act(() => {
    result = fn(view.result.current);
  });
  return result!;
}
const ids = (view: View) => view.result.current.session?.items.map(i => i.id);

beforeEach(async () => {
  jest.useFakeTimers({ now: T0 });
  Object.defineProperty(AppState, 'currentState', {
    configurable: true,
    get: () => 'active',
  });
  mockAuth.user = null;
  mockEndSession.mockClear();
  await AsyncStorage.clear();
  testStore.dispatch(setActivities(day()));
});
afterEach(() => {
  jest.useRealTimers();
});

describe('starting', () => {
  it('starts at the first item with a 120 second default rest', async () => {
    const view = await ready();
    expect(view.result.current.session).toBeNull();
    call(view, v => v.start(SEED_DATE, items()));
    expect(view.result.current.session).toEqual({
      version: 1,
      date: SEED_DATE,
      items: items(),
      index: 0,
      restDuration: 120,
    });
    expect(view.result.current.current?.id).toBe('a');
    expect(await stored()).toEqual(view.result.current.session);
  });

  it('uses the timer target as the rest duration when one is set', async () => {
    const view = await ready();
    call(view, v => v.timerActions.setTargetSeconds(75));
    call(view, v => v.start(SEED_DATE, items()));
    expect(view.result.current.session?.restDuration).toBe(75);
  });

  it('ignores a start with no items', async () => {
    const view = await ready();
    call(view, v => v.start(SEED_DATE, []));
    expect(view.result.current.session).toBeNull();
  });

  it('stores the session under the signed-in user', async () => {
    mockAuth.user = { id: 'user-1' };
    const view = await ready();
    call(view, v => v.start(SEED_DATE, items()));
    expect(await stored('rhythm_workout_session_v1:user-1')).not.toBeNull();
    expect(await stored()).toBeNull();
  });
});

describe('advancing', () => {
  it('moves to the next item and starts a rest countdown for it', async () => {
    const view = await ready();
    call(view, v => v.start(SEED_DATE, items()));
    const next = call(view, v => v.advance());
    expect(next?.id).toBe('b');
    expect(view.result.current.session).toMatchObject({
      index: 1,
      rest: { remaining: 120, endsAt: T0 + 120000 },
    });
    expect(view.result.current.timer).toMatchObject({
      activityId: 'b',
      activityName: 'B',
      seconds: 120,
      isRest: true,
      isRunning: true,
    });
  });

  it('skips items that are already complete', async () => {
    testStore.dispatch(
      setActivities(
        day().map(a => (a.id === 'b' ? { ...a, completed: true } : a))
      )
    );
    const view = await ready();
    call(view, v => v.start(SEED_DATE, items()));
    expect(call(view, v => v.advance())?.id).toBe('c');
    expect(view.result.current.session?.index).toBe(2);
  });

  it('ends the session after the last item without a rest', async () => {
    const view = await ready();
    call(view, v => v.start(SEED_DATE, items()));
    call(view, v => v.advance());
    call(view, v => v.advance());
    expect(call(view, v => v.advance())).toBeNull();
    expect(view.result.current.session).toBeNull();
    expect(view.result.current.timer.activityId).toBeNull();
    expect(await stored()).toBeNull();
  });

  it('returns the current item when advanced from another item', async () => {
    const view = await ready();
    call(view, v => v.start(SEED_DATE, items()));
    expect(call(view, v => v.advance('c'))?.id).toBe('a');
    expect(view.result.current.session?.index).toBe(0);
  });

  it('resumes on the current item when it is still open', async () => {
    const view = await ready();
    call(view, v => v.start(SEED_DATE, items()));
    expect(call(view, v => v.resume())?.id).toBe('a');
    expect(view.result.current.session?.rest).toBeUndefined();
  });

  it('resumes on the next open item once the current one is complete', async () => {
    const view = await ready();
    call(view, v => v.start(SEED_DATE, items()));
    act(() => {
      testStore.dispatch(
        setActivities(
          day().map(a => (a.id === 'a' ? { ...a, completed: true } : a))
        )
      );
    });
    expect(call(view, v => v.resume())?.id).toBe('b');
    expect(view.result.current.session?.rest?.remaining).toBe(120);
  });
});

describe('skipping', () => {
  it('moves the current item to the end and rests before the next one', async () => {
    const view = await ready();
    call(view, v => v.start(SEED_DATE, items()));
    expect(call(view, v => v.skip())?.id).toBe('b');
    expect(ids(view)).toEqual(['b', 'c', 'a']);
    expect(view.result.current.session).toMatchObject({
      index: 0,
      rest: { remaining: 120, endsAt: T0 + 120000 },
    });
  });

  it('keeps the last open item instead of ending', async () => {
    const view = await ready();
    call(view, v => v.start(SEED_DATE, items()));
    call(view, v => v.advance());
    call(view, v => v.advance());
    call(view, v => v.skipRest());
    expect(call(view, v => v.skip())?.id).toBe('c');
    expect(ids(view)).toEqual(['a', 'b', 'c']);
    expect(view.result.current.session?.index).toBe(2);
  });
});

describe('rest', () => {
  it('skipRest clears the rest and stops its countdown', async () => {
    const view = await ready();
    call(view, v => v.start(SEED_DATE, items()));
    call(view, v => v.advance());
    call(view, v => v.skipRest());
    expect(view.result.current.session?.rest).toBeUndefined();
    expect(view.result.current.session?.index).toBe(1);
    expect(view.result.current.timer.isRunning).toBe(false);
    expect(view.result.current.timer.activityId).toBeNull();
  });

  it('startRest only applies to the current item', async () => {
    const view = await ready();
    call(view, v => v.start(SEED_DATE, items()));
    call(view, v => v.startRest(items()[1], 30));
    expect(view.result.current.session?.rest).toBeUndefined();
    call(view, v => v.startRest(items()[0], 30));
    expect(view.result.current.session?.rest).toEqual({
      remaining: 30,
      endsAt: T0 + 30000,
    });
    expect(view.result.current.timer).toMatchObject({
      activityId: 'a',
      seconds: 30,
      isRest: true,
    });
  });

  it('stores a paused rest as its remaining seconds only', async () => {
    const view = await ready();
    call(view, v => v.start(SEED_DATE, items()));
    call(view, v => v.advance());
    act(() => {
      jest.advanceTimersByTime(20000);
    });
    call(view, v => v.timerActions.pauseTimer());
    expect(view.result.current.session?.rest).toEqual({ remaining: 100 });
    expect((await stored())?.rest).toEqual({ remaining: 100 });
    call(view, v => v.timerActions.resumeTimer());
    expect(view.result.current.session?.rest).toEqual({
      remaining: 100,
      endsAt: T0 + 20000 + 100000,
    });
  });

  it('drops the rest when the timer moves to another activity', async () => {
    const view = await ready();
    call(view, v => v.start(SEED_DATE, items()));
    call(view, v => v.advance());
    call(view, v => v.timerActions.switchTimer('other', 'Other'));
    expect(view.result.current.session?.rest).toBeUndefined();
    expect(view.result.current.session?.index).toBe(1);
  });

  it('adopts an edited idle countdown target as the rest duration', async () => {
    const view = await ready();
    call(view, v => v.start(SEED_DATE, items()));
    call(view, v => v.timerActions.setTimerMode('countDown'));
    call(view, v => v.timerActions.setTargetSeconds(45));
    expect(view.result.current.session?.restDuration).toBe(45);
    expect(call(view, v => v.advance())?.id).toBe('b');
    expect(view.result.current.session?.rest?.remaining).toBe(45);
  });
});

describe('end', () => {
  it('clears the session, its storage, and its countdown', async () => {
    const view = await ready();
    call(view, v => v.start(SEED_DATE, items()));
    call(view, v => v.advance());
    call(view, v => v.end());
    expect(view.result.current.session).toBeNull();
    expect(view.result.current.current).toBeNull();
    expect(view.result.current.timer.activityId).toBeNull();
    expect(await stored()).toBeNull();
  });
});

describe('ending the Apple Watch workout (#83)', () => {
  it('ends it once when the session is ended', async () => {
    const view = await ready();
    call(view, v => v.start(SEED_DATE, items()));
    act(() => {
      jest.advanceTimersByTime(5000);
    });
    call(view, v => v.end());
    call(view, v => v.end());
    expect(mockEndSession).toHaveBeenCalledTimes(1);
    expect(mockEndSession).toHaveBeenCalledWith(T0 + 5000);
  });

  it('ends it once when advancing past the last item', async () => {
    const view = await ready();
    call(view, v => v.start(SEED_DATE, items()));
    call(view, v => v.advance());
    call(view, v => v.advance());
    expect(mockEndSession).not.toHaveBeenCalled();
    call(view, v => v.advance());
    call(view, v => v.advance());
    expect(mockEndSession).toHaveBeenCalledTimes(1);
  });

  it('ends it once when edits remove every session activity', async () => {
    const view = await ready();
    call(view, v => v.start(SEED_DATE, items()));
    act(() => {
      testStore.dispatch(
        setActivities([makeActivity('other', { date: '2026-03-09' })])
      );
    });
    expect(view.result.current.session).toBeNull();
    expect(mockEndSession).toHaveBeenCalledTimes(1);
  });

  it('does not end it when no session existed', async () => {
    const view = await ready();
    call(view, v => v.end());
    expect(call(view, v => v.advance())).toBeNull();
    expect(mockEndSession).not.toHaveBeenCalled();
  });

  it('does not end it when a session is started or replaced', async () => {
    const view = await ready();
    call(view, v => v.start(SEED_DATE, items()));
    call(view, v => v.advance());
    call(view, v => v.start(SEED_DATE, items()));
    expect(view.result.current.current?.id).toBe('a');
    expect(mockEndSession).not.toHaveBeenCalled();
  });

  it('does not end it when the signed-in user changes', async () => {
    const view = await ready();
    call(view, v => v.start(SEED_DATE, items()));
    mockAuth.user = { id: 'user-2' };
    view.rerender({});
    await settle();
    expect(view.result.current.session).toBeNull();
    expect(mockEndSession).not.toHaveBeenCalled();
  });
});

describe('following activity edits (#78)', () => {
  const S = 'superset-1';
  const withSuperset = (): Activity[] => [
    makeActivity('a', { name: 'A', order: 0, sets: [makeSet('a-1')] }),
    makeActivity('row', {
      name: 'Row',
      order: 1,
      supersetId: S,
      supersetPosition: 1,
      sets: [makeSet('row-1')],
    }),
    makeActivity('curl', {
      name: 'Curl',
      order: 2,
      supersetId: S,
      supersetPosition: 2,
      sets: [makeSet('curl-1')],
    }),
    makeActivity('b', { name: 'B', order: 3, sets: [makeSet('b-1')] }),
  ];
  async function onSuperset() {
    testStore.dispatch(setActivities(withSuperset()));
    const view = await ready();
    call(view, v =>
      v.start(SEED_DATE, buildSessionItems(withSuperset(), SEED_DATE))
    );
    expect(call(view, v => v.advance())?.id).toBe(S);
    return view;
  }

  it('replaces a split current superset in place and keeps its running rest', async () => {
    const view = await onSuperset();
    act(() => {
      jest.advanceTimersByTime(20000);
    });
    act(() => {
      testStore.dispatch(breakSuperset(S));
    });
    expect(ids(view)).toEqual(['a', 'row', 'curl', 'b']);
    expect(view.result.current.current?.id).toBe('row');
    expect(view.result.current.timer).toMatchObject({
      activityId: 'row',
      activityName: 'Row',
      seconds: 100,
      isRest: true,
      isRunning: true,
    });
    expect(view.result.current.session?.rest).toEqual({
      remaining: 100,
      endsAt: T0 + 120000,
    });
    expect(await stored()).toEqual(view.result.current.session);
  });

  it('advances from the first split activity to the next one', async () => {
    const view = await onSuperset();
    call(view, v => v.skipRest());
    act(() => {
      testStore.dispatch(breakSuperset(S));
    });
    act(() => {
      testStore.dispatch(
        updateActivity({
          ...testStore.getState().activities.data.find(a => a.id === 'row')!,
          sets: [makeSet('row-1', { completed: true })],
        })
      );
    });
    expect(call(view, v => v.advance('row'))?.id).toBe('curl');
    expect(view.result.current.current?.params).toEqual({
      activityId: 'curl',
    });
  });

  it('keeps a paused count-up timer, elapsed time and mode across a split', async () => {
    const view = await onSuperset();
    call(view, v => v.skipRest());
    call(view, v => v.timerActions.setTimerMode('countUp'));
    call(view, v => v.timerActions.startTimer(S, 'Superset'));
    act(() => {
      jest.advanceTimersByTime(30000);
    });
    call(view, v => v.timerActions.pauseTimer());
    act(() => {
      testStore.dispatch(breakSuperset(S));
    });
    expect(view.result.current.timer).toMatchObject({
      activityId: 'row',
      activityName: 'Row',
      seconds: 30,
      isRunning: false,
      mode: 'countUp',
    });
  });

  it('moves past a deleted current item and stops its rest', async () => {
    const view = await onSuperset();
    act(() => {
      testStore.dispatch(deleteActivity('row'));
      testStore.dispatch(deleteActivity('curl'));
    });
    expect(ids(view)).toEqual(['a', 'b']);
    expect(view.result.current.current?.id).toBe('b');
    expect(view.result.current.session?.rest).toBeUndefined();
    expect(view.result.current.timer.activityId).toBeNull();
  });

  it('writes nothing when the session is unaffected', async () => {
    const view = await onSuperset();
    await stored();
    const session = view.result.current.session;
    jest.mocked(AsyncStorage.setItem).mockClear();
    act(() => {
      testStore.dispatch(
        updateActivity({
          ...testStore.getState().activities.data.find(a => a.id === 'a')!,
          notes: 'edited',
        })
      );
    });
    await settle();
    expect(view.result.current.session).toBe(session);
    expect(AsyncStorage.setItem).not.toHaveBeenCalledWith(
      LOCAL_KEY,
      expect.anything()
    );
  });
});

describe('restoring a saved session', () => {
  const saved = (rest?: WorkoutSession['rest']): WorkoutSession => ({
    version: 1,
    date: SEED_DATE,
    items: items(),
    index: 1,
    restDuration: 90,
    ...(rest ? { rest } : {}),
  });

  it('restores position and restarts a running rest from its deadline', async () => {
    await AsyncStorage.setItem(
      LOCAL_KEY,
      JSON.stringify(saved({ remaining: 90, endsAt: T0 + 40500 }))
    );
    const view = await ready();
    expect(view.result.current.current?.id).toBe('b');
    // Rounds a partial second up: 40.5 s left shows as 41.
    expect(view.result.current.timer).toMatchObject({
      activityId: 'b',
      seconds: 41,
      isRunning: true,
      isRest: true,
    });
  });

  it('restores a paused rest as a paused countdown', async () => {
    await AsyncStorage.setItem(
      LOCAL_KEY,
      JSON.stringify(saved({ remaining: 25 }))
    );
    const view = await ready();
    expect(view.result.current.timer).toMatchObject({
      activityId: 'b',
      seconds: 25,
      isRunning: false,
    });
    expect(view.result.current.session?.rest).toEqual({ remaining: 25 });
  });

  it('clears a rest whose deadline has passed', async () => {
    await AsyncStorage.setItem(
      LOCAL_KEY,
      JSON.stringify(saved({ remaining: 90, endsAt: T0 - 1 }))
    );
    const view = await ready();
    expect(view.result.current.session?.index).toBe(1);
    expect(view.result.current.session?.rest).toBeUndefined();
    expect(view.result.current.timer.activityId).toBeNull();
    expect((await stored())?.rest).toBeUndefined();
  });

  it('ignores corrupt saved data', async () => {
    await AsyncStorage.setItem(LOCAL_KEY, '{"version":1');
    const view = await ready();
    expect(view.result.current.session).toBeNull();
  });
});
