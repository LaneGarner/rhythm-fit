import { act, renderHook } from '@testing-library/react-native';
import React from 'react';
import { AppState } from 'react-native';
import {
  TimerProvider,
  useTimer,
  useTimerActions,
  useTimerMetadata,
} from '../../context/TimerContext';
import {
  cancelTimerCompletion,
  scheduleTimerCompletion,
} from '../../services/notifications';
import { PreferencesOverride, QUIET_TIMER } from '../test-utils/preferences';

jest.mock('../../services/notifications', () => ({
  cancelTimerCompletion: jest.fn(() => Promise.resolve()),
  scheduleTimerCompletion: jest.fn(() => Promise.resolve()),
}));
const schedule = scheduleTimerCompletion as jest.Mock;
const cancel = cancelTimerCompletion as jest.Mock;

// Pins the timer math and state transitions TimerContext exposes, before its
// pure parts move to a shared module (#66). Date.now() is controlled by Jest's
// fake timers so every startedAt and remaining value is exact.
const T0 = new Date('2026-03-02T09:00:00Z').getTime();

function renderTimer(
  preferences: React.ComponentProps<typeof PreferencesOverride> | object = {}
) {
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <PreferencesOverride {...QUIET_TIMER} {...preferences}>
      <TimerProvider>{children}</TimerProvider>
    </PreferencesOverride>
  );
  return renderHook(
    () => ({
      ...useTimer(),
      actions: useTimerActions(),
      metadata: useTimerMetadata(),
    }),
    { wrapper }
  );
}
type View = ReturnType<typeof renderTimer>;

function advance(ms: number) {
  act(() => {
    jest.advanceTimersByTime(ms);
  });
}
function run(view: View, fn: (value: View['result']['current']) => void) {
  act(() => fn(view.result.current));
}
const state = (view: View) => view.result.current.timer;

beforeEach(() => {
  jest.useFakeTimers({ now: T0 });
  schedule.mockClear();
  cancel.mockClear();
  // The ticking interval only runs while the app is active.
  Object.defineProperty(AppState, 'currentState', {
    configurable: true,
    get: () => 'active',
  });
});
afterEach(() => {
  jest.useRealTimers();
});

describe('initial state and formatting', () => {
  it('starts idle in a 2:00 count-down with EMOM defaults', () => {
    const view = renderTimer();
    expect(state(view)).toEqual({
      activityId: null,
      activityName: '',
      seconds: 0,
      isRunning: false,
      startedAt: null,
      mode: 'countDown',
      targetSeconds: 120,
      emomIntervalSeconds: 60,
      emomTotalRounds: 5,
      emomCurrentRound: 0,
    });
    expect(view.result.current.metadata.hasTimeRemaining).toBe(false);
    expect(view.result.current.actions.getTimerState()).toBe(state(view));
  });

  it.each([
    [0, '00:00'],
    [5, '00:05'],
    [65, '01:05'],
    [600, '10:00'],
    [3599, '59:59'],
    [3600, '60:00'],
    [6125, '102:05'],
  ])('formats %i seconds as %s', (seconds, text) => {
    const view = renderTimer();
    expect(view.result.current.formatTime(seconds)).toBe(text);
    expect(view.result.current.actions.formatTime(seconds)).toBe(text);
  });
});

describe('configuration', () => {
  it('resets the display to the mode starting value', () => {
    const view = renderTimer();
    run(view, v => v.setTimerMode('countUp'));
    run(view, v => v.setTargetSeconds(90));
    expect(state(view).seconds).toBe(0); // count-up keeps its display
    run(view, v => v.setTimerMode('countDown'));
    expect(state(view)).toMatchObject({
      mode: 'countDown',
      seconds: 90,
      emomCurrentRound: 0,
    });
    run(view, v => v.setTimerMode('emom'));
    expect(state(view)).toMatchObject({ mode: 'emom', seconds: 60 });
    run(view, v => v.setTimerMode('countUp'));
    expect(state(view)).toMatchObject({ mode: 'countUp', seconds: 0 });
  });

  it('updates an idle countdown display but not a running one', () => {
    const view = renderTimer();
    run(view, v => v.setTimerMode('countDown'));
    run(view, v => v.setTargetSeconds(45));
    expect(state(view)).toMatchObject({ targetSeconds: 45, seconds: 45 });
    run(view, v => v.startTimer('a', 'A'));
    advance(5000);
    run(view, v => v.setTargetSeconds(200));
    expect(state(view)).toMatchObject({ targetSeconds: 200, seconds: 40 });
  });

  it('clamps the EMOM interval and rounds', () => {
    const view = renderTimer();
    run(view, v => v.setTimerMode('emom'));
    run(view, v => v.setEmomInterval(-10));
    expect(state(view)).toMatchObject({ emomIntervalSeconds: 0, seconds: 0 });
    run(view, v => v.setEmomInterval(30));
    expect(state(view)).toMatchObject({ emomIntervalSeconds: 30, seconds: 30 });
    run(view, v => v.setEmomRounds(3.9));
    expect(state(view).emomTotalRounds).toBe(3);
    run(view, v => v.setEmomRounds(-2));
    expect(state(view).emomTotalRounds).toBe(0);
  });

  it('leaves the display alone when the EMOM interval changes in another mode', () => {
    const view = renderTimer();
    run(view, v => v.setEmomInterval(30));
    expect(state(view)).toMatchObject({ emomIntervalSeconds: 30, seconds: 0 });
  });
});

describe('starting', () => {
  it('starts a countdown from the target and refuses a second activity', () => {
    const view = renderTimer();
    run(view, v => v.setTimerMode('countDown'));
    run(view, v => v.setTargetSeconds(60));
    let started: boolean | undefined;
    run(view, v => {
      started = v.startTimer('a', 'Row');
    });
    expect(started).toBe(true);
    expect(state(view)).toMatchObject({
      activityId: 'a',
      activityName: 'Row',
      seconds: 60,
      isRunning: true,
      startedAt: T0,
      isRest: false,
      activityCountdown: undefined,
    });
    run(view, v => {
      started = v.startTimer('b', 'Other');
    });
    expect(started).toBe(false);
    run(view, v => {
      started = v.startTimer('a', 'Row');
    });
    expect(started).toBe(true);
    expect(state(view).activityId).toBe('a');
  });

  it('starts EMOM at round one, but not with zero rounds or interval', () => {
    const view = renderTimer();
    run(view, v => v.setTimerMode('emom'));
    run(view, v => v.setEmomRounds(0));
    let started: boolean | undefined;
    run(view, v => {
      started = v.startTimer('a', 'A');
    });
    expect(started).toBe(false);
    expect(state(view).isRunning).toBe(false);
    run(view, v => v.setEmomRounds(3));
    run(view, v => v.setEmomInterval(0));
    run(view, v => {
      started = v.startTimer('a', 'A');
    });
    expect(started).toBe(false);
    run(view, v => v.setEmomInterval(40));
    run(view, v => {
      started = v.startTimer('a', 'A');
    });
    expect(started).toBe(true);
    expect(state(view)).toMatchObject({
      seconds: 40,
      emomCurrentRound: 1,
      isRunning: true,
    });
  });

  it('switches to a new activity, but leaves an unready EMOM stopped', () => {
    const view = renderTimer();
    run(view, v => v.setTimerMode('countUp'));
    run(view, v => v.startTimer('a', 'A'));
    advance(3000);
    run(view, v => v.switchTimer('b', 'B'));
    expect(state(view)).toMatchObject({
      activityId: 'b',
      seconds: 0,
      isRunning: true,
      startedAt: T0 + 3000,
    });
    run(view, v => v.setTimerMode('emom'));
    run(view, v => v.setEmomRounds(0));
    run(view, v => v.switchTimer('c', 'C'));
    expect(state(view)).toMatchObject({
      activityId: 'c',
      isRunning: false,
      startedAt: null,
      emomCurrentRound: 0,
      seconds: 60,
    });
    run(view, v => v.setEmomRounds(2));
    run(view, v => v.switchTimer('d', 'D'));
    expect(state(view)).toMatchObject({
      activityId: 'd',
      isRunning: true,
      emomCurrentRound: 1,
      seconds: 60,
    });
  });

  it('starts a rest countdown that becomes the new rest target', () => {
    const view = renderTimer();
    run(view, v => v.startCountdown('a', 'A', 90));
    expect(state(view)).toMatchObject({
      mode: 'countDown',
      seconds: 90,
      targetSeconds: 90,
      isRest: true,
      activityCountdown: undefined,
      isRunning: true,
      startedAt: T0,
      emomCurrentRound: 0,
    });
  });

  it('starts a set countdown without changing the rest target', () => {
    const view = renderTimer();
    run(view, v => v.setTargetSeconds(120));
    run(view, v => v.startCountdown('a', 'Plank', 30, 'set-1'));
    expect(state(view)).toMatchObject({
      seconds: 30,
      targetSeconds: 120,
      isRest: false,
      activityCountdown: { setId: 'set-1', seconds: 30 },
    });
  });
});

describe('ticking, pause, and resume', () => {
  it('counts a countdown down and stops at zero', () => {
    const view = renderTimer();
    run(view, v => v.startCountdown('a', 'A', 10));
    advance(4000);
    expect(state(view).seconds).toBe(6);
    expect(view.result.current.metadata.hasTimeRemaining).toBe(true);
    advance(6000);
    expect(state(view)).toMatchObject({
      seconds: 0,
      isRunning: false,
      startedAt: null,
    });
    expect(view.result.current.metadata.hasTimeRemaining).toBe(false);
  });

  it('pauses and resumes a countdown from its remaining time', () => {
    const view = renderTimer();
    run(view, v => v.startCountdown('a', 'A', 60));
    advance(15000);
    run(view, v => v.pauseTimer());
    expect(state(view)).toMatchObject({
      seconds: 45,
      isRunning: false,
      startedAt: null,
    });
    advance(30000);
    expect(state(view).seconds).toBe(45);
    run(view, v => v.resumeTimer());
    // Resumed as if started (60 - 45) seconds ago.
    expect(state(view)).toMatchObject({
      isRunning: true,
      startedAt: T0 + 45000 - 15000,
    });
    advance(5000);
    expect(state(view).seconds).toBe(40);
  });

  it('resumes a set countdown from the set duration, not the rest target', () => {
    const view = renderTimer();
    run(view, v => v.setTargetSeconds(120));
    run(view, v => v.startCountdown('a', 'A', 30, 'set-1'));
    advance(10000);
    run(view, v => v.pauseTimer());
    run(view, v => v.resumeTimer());
    expect(state(view).startedAt).toBe(T0 + 10000 - 10000);
    advance(1000);
    expect(state(view).seconds).toBe(19);
  });

  it('pauses and resumes count-up from the elapsed time', () => {
    const view = renderTimer();
    run(view, v => v.setTimerMode('countUp'));
    run(view, v => v.startTimer('a', 'A'));
    advance(12000);
    expect(state(view).seconds).toBe(12);
    run(view, v => v.pauseTimer());
    advance(60000);
    run(view, v => v.resumeTimer());
    expect(state(view).startedAt).toBe(T0 + 72000 - 12000);
    advance(3000);
    expect(state(view).seconds).toBe(15);
  });

  it('advances EMOM rounds and resumes within the current interval', () => {
    const view = renderTimer();
    run(view, v => v.setTimerMode('emom'));
    run(view, v => v.setEmomInterval(20));
    run(view, v => v.setEmomRounds(2));
    run(view, v => v.startTimer('a', 'A'));
    advance(25000);
    expect(state(view)).toMatchObject({ emomCurrentRound: 2, seconds: 15 });
    run(view, v => v.pauseTimer());
    run(view, v => v.resumeTimer());
    // (interval - seconds) = 5 seconds into the current round.
    expect(state(view).startedAt).toBe(T0 + 25000 - 5000);
    advance(15000);
    expect(state(view)).toMatchObject({
      isRunning: false,
      seconds: 0,
      emomCurrentRound: 0,
    });
  });

  it('does nothing on resume without an activity', () => {
    const view = renderTimer();
    run(view, v => v.resumeTimer());
    expect(state(view).isRunning).toBe(false);
  });
});

describe('reset and stop', () => {
  it('resets to the mode starting value and keeps the activity', () => {
    const view = renderTimer();
    run(view, v => v.setTimerMode('emom'));
    run(view, v => v.startTimer('a', 'A'));
    advance(70000);
    run(view, v => v.resetTimer());
    expect(state(view)).toMatchObject({
      activityId: 'a',
      seconds: 60,
      isRunning: false,
      startedAt: null,
      emomCurrentRound: 0,
      isRest: false,
    });
  });

  it('stops by clearing the activity but keeping the configuration', () => {
    const view = renderTimer();
    run(view, v => v.setTimerMode('emom'));
    run(view, v => v.setEmomInterval(45));
    run(view, v => v.setEmomRounds(8));
    run(view, v => v.setTargetSeconds(75));
    run(view, v => v.startTimer('a', 'A'));
    run(view, v => v.stopTimer());
    expect(state(view)).toEqual({
      activityId: null,
      activityName: '',
      seconds: 0,
      isRunning: false,
      startedAt: null,
      mode: 'emom',
      targetSeconds: 75,
      emomIntervalSeconds: 45,
      emomTotalRounds: 8,
      emomCurrentRound: 0,
    });
  });

  it('keeps a chosen Count Up through stop and reset', () => {
    const view = renderTimer();
    run(view, v => v.setTimerMode('countUp'));
    run(view, v => v.startTimer('a', 'A'));
    advance(3000);
    run(view, v => v.resetTimer());
    expect(state(view)).toMatchObject({ mode: 'countUp', seconds: 0 });
    run(view, v => v.stopTimer());
    expect(state(view)).toMatchObject({ mode: 'countUp', targetSeconds: 120 });
  });
});

describe('default count-down', () => {
  it('counts down from 2:00 when a fresh timer starts', () => {
    const view = renderTimer();
    run(view, v => v.startTimer('a', 'A'));
    expect(state(view)).toMatchObject({
      mode: 'countDown',
      seconds: 120,
      isRunning: true,
    });
    advance(5000);
    expect(state(view).seconds).toBe(115);
  });
});

describe('applyActivityTimer (Watch and saved set timers)', () => {
  it('derives remaining time from a running start time', () => {
    const view = renderTimer();
    run(view, v =>
      v.applyActivityTimer('a', 'Plank', 's1', 60, 0, true, T0 - 20500)
    );
    expect(state(view)).toMatchObject({
      activityId: 'a',
      mode: 'countDown',
      activityCountdown: { setId: 's1', seconds: 60 },
      isRest: false,
      seconds: 40,
      isRunning: true,
      startedAt: T0 - 20500,
      emomCurrentRound: 0,
    });
    expect(view.result.current.actions.getTimerState().seconds).toBe(40);
  });

  it('uses the stored elapsed time while paused', () => {
    const view = renderTimer();
    run(view, v => v.applyActivityTimer('a', 'Plank', 's1', 60, 25, false, T0));
    expect(state(view)).toMatchObject({
      seconds: 35,
      isRunning: false,
      startedAt: null,
    });
  });

  it('treats a running timer without a start time as paused', () => {
    const view = renderTimer();
    run(view, v =>
      v.applyActivityTimer('a', 'Plank', 's1', 60, 10, true, null)
    );
    expect(state(view)).toMatchObject({ seconds: 50, isRunning: false });
  });

  it('stops at zero when the time has already run out', () => {
    const view = renderTimer();
    run(view, v =>
      v.applyActivityTimer('a', 'Plank', 's1', 30, 0, true, T0 - 45000)
    );
    expect(state(view)).toMatchObject({
      seconds: 0,
      isRunning: false,
      startedAt: null,
    });
    run(view, v =>
      v.applyActivityTimer('a', 'Plank', 's1', 30, 99, false, null)
    );
    expect(state(view).seconds).toBe(0);
  });
});

describe('completion notifications', () => {
  // Scheduling waits for the stale kind to be cancelled first.
  async function scheduled() {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    return schedule.mock.calls;
  }

  it('schedules a countdown for its target and a rest for its length', async () => {
    const view = renderTimer();
    run(view, v => v.setTimerMode('countDown'));
    run(view, v => v.setTargetSeconds(60));
    run(view, v => v.startTimer('a', 'Row'));
    run(view, v => v.startCountdown('b', 'Rest', 90));
    run(view, v => v.startCountdown('c', 'Plank', 30, 'set-1'));
    expect(await scheduled()).toEqual([
      ['Row', T0 + 60000, 'timer-completion'],
      ['Rest', T0 + 90000, 'rest-timer'],
      ['Plank', T0 + 30000, 'timer-completion'],
    ]);
  });

  it('schedules EMOM for the end of the last round, and count-up not at all', async () => {
    const view = renderTimer();
    run(view, v => v.setTimerMode('countUp'));
    run(view, v => v.startTimer('a', 'Up'));
    run(view, v => v.stopTimer());
    run(view, v => v.setTimerMode('emom'));
    run(view, v => v.setEmomInterval(20));
    run(view, v => v.setEmomRounds(3));
    run(view, v => v.startTimer('b', 'Emom'));
    expect(await scheduled()).toEqual([
      ['Emom', T0 + 60000, 'timer-completion'],
    ]);
  });

  it('reschedules on resume from what remains', async () => {
    const view = renderTimer();
    run(view, v => v.startCountdown('a', 'Rest', 90));
    advance(30000);
    run(view, v => v.pauseTimer());
    expect(cancel).toHaveBeenCalledWith('timer-completion');
    expect(cancel).toHaveBeenCalledWith('rest-timer');
    advance(5000);
    await scheduled();
    schedule.mockClear();
    run(view, v => v.resumeTimer());
    expect(await scheduled()).toEqual([
      ['Rest', T0 + 35000 + 60000, 'rest-timer'],
    ]);
  });

  it('reschedules a resumed EMOM for the remaining rounds', async () => {
    const view = renderTimer();
    run(view, v => v.setTimerMode('emom'));
    run(view, v => v.setEmomInterval(20));
    run(view, v => v.setEmomRounds(3));
    run(view, v => v.startTimer('a', 'Emom'));
    advance(25000); // round 2, 15 s left in it
    run(view, v => v.pauseTimer());
    await scheduled();
    schedule.mockClear();
    run(view, v => v.resumeTimer());
    // 15 s of this round plus one more 20 s round.
    expect(await scheduled()).toEqual([
      ['Emom', T0 + 25000 + 35000, 'timer-completion'],
    ]);
  });

  it('schedules an applied running set timer and cancels a stopped one', async () => {
    const view = renderTimer();
    run(view, v =>
      v.applyActivityTimer('a', 'Plank', 's1', 60, 0, true, T0 - 20000)
    );
    expect(await scheduled()).toEqual([
      ['Plank', T0 + 40000, 'timer-completion'],
    ]);
    cancel.mockClear();
    run(view, v =>
      v.applyActivityTimer('a', 'Plank', 's1', 60, 60, false, null)
    );
    expect(cancel).toHaveBeenCalledTimes(2);
  });

  it('schedules nothing when timer notifications are off', async () => {
    const view = renderTimer({
      notificationSettings: {
        ...jest.requireActual('../../types/preferences')
          .DEFAULT_NOTIFICATION_SETTINGS,
        timerCompletion: false,
      },
    });
    run(view, v => v.startCountdown('a', 'Rest', 90));
    expect(await scheduled()).toEqual([]);
  });
});
