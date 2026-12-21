const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const load = require('./helpers/loadTs.cjs')();
const t = load(path.resolve(__dirname, '../shared/timerState.ts'));

const NOW = 1_700_000_000_000;
const timer = (extra = {}) => ({ ...t.initialTimerState, ...extra });

test('initial seconds and countdown length follow the mode', () => {
  const config = { targetSeconds: 90, emomIntervalSeconds: 45 };
  assert.equal(t.initialSecondsForMode('countUp', config), 0);
  assert.equal(t.initialSecondsForMode('countDown', config), 90);
  assert.equal(t.initialSecondsForMode('emom', config), 45);
  assert.equal(t.countdownSeconds({ targetSeconds: 90 }), 90);
  assert.equal(
    t.countdownSeconds({
      targetSeconds: 90,
      activityCountdown: { setId: 's', seconds: 30 },
    }),
    30
  );
});

test('start resets per-run fields and begins EMOM at round 1', () => {
  const prev = timer({
    mode: 'countDown',
    targetSeconds: 60,
    activityCountdown: { setId: 's', seconds: 20 },
    isRest: true,
  });
  const started = t.startedTimerState(prev, 'a1', 'Squat', NOW);
  assert.deepEqual(
    {
      activityId: started.activityId,
      activityName: started.activityName,
      activityCountdown: started.activityCountdown,
      isRest: started.isRest,
      seconds: started.seconds,
      isRunning: started.isRunning,
      startedAt: started.startedAt,
      emomCurrentRound: started.emomCurrentRound,
    },
    {
      activityId: 'a1',
      activityName: 'Squat',
      activityCountdown: undefined,
      isRest: false,
      seconds: 60,
      isRunning: true,
      startedAt: NOW,
      emomCurrentRound: 0,
    }
  );
  const emom = t.startedTimerState(timer({ mode: 'emom' }), 'a1', 'X', NOW);
  assert.equal(emom.seconds, 60);
  assert.equal(emom.emomCurrentRound, 1);
  assert.equal(prev.isRunning, false, 'input is not mutated');
});

test('switch starts the new activity unless EMOM cannot run', () => {
  const running = timer({
    mode: 'countUp',
    activityId: 'a1',
    isRunning: true,
    startedAt: 1,
  });
  const up = t.switchedTimerState(running, 'a2', 'Press', NOW);
  assert.equal(up.activityId, 'a2');
  assert.equal(up.isRunning, true);
  assert.equal(up.startedAt, NOW);
  assert.equal(up.seconds, 0);

  const emomReady = t.switchedTimerState(
    timer({ mode: 'emom', emomCurrentRound: 3 }),
    'a2',
    'Press',
    NOW
  );
  assert.equal(emomReady.isRunning, true);
  assert.equal(emomReady.startedAt, NOW);
  assert.equal(emomReady.emomCurrentRound, 1);

  const emomBlocked = t.switchedTimerState(
    timer({ mode: 'emom', emomTotalRounds: 0, emomCurrentRound: 3 }),
    'a2',
    'Press',
    NOW
  );
  assert.equal(emomBlocked.isRunning, false);
  assert.equal(emomBlocked.startedAt, null);
  assert.equal(emomBlocked.emomCurrentRound, 3);
  assert.equal(emomBlocked.activityId, 'a2');
});

test('pause, reset and stop', () => {
  const running = timer({
    activityId: 'a1',
    activityName: 'Squat',
    mode: 'emom',
    seconds: 12,
    isRunning: true,
    startedAt: NOW,
    emomIntervalSeconds: 40,
    emomTotalRounds: 8,
    emomCurrentRound: 4,
    isRest: true,
    activityCountdown: { setId: 's', seconds: 10 },
  });
  const paused = t.pausedTimerState(running);
  assert.equal(paused.isRunning, false);
  assert.equal(paused.startedAt, null);
  assert.equal(paused.seconds, 12);

  const reset = t.resetTimerState(running);
  assert.equal(reset.seconds, 40);
  assert.equal(reset.isRunning, false);
  assert.equal(reset.startedAt, null);
  assert.equal(reset.emomCurrentRound, 0);
  assert.equal(reset.isRest, false);
  assert.equal(reset.activityCountdown, undefined);
  assert.equal(reset.activityId, 'a1', 'reset keeps the activity');
  assert.equal(
    t.resetTimerState(timer({ mode: 'countUp', emomCurrentRound: 2 }))
      .emomCurrentRound,
    2
  );

  assert.deepEqual(t.stoppedTimerState(running), {
    ...t.initialTimerState,
    mode: 'emom',
    targetSeconds: 120,
    emomIntervalSeconds: 40,
    emomTotalRounds: 8,
  });
});

test('mode, target and EMOM setters update idle seconds and clamp input', () => {
  const withMode = t.timerStateWithMode(
    timer({
      targetSeconds: 75,
      isRunning: true,
      startedAt: NOW,
      emomCurrentRound: 2,
      isRest: true,
      activityCountdown: { setId: 's', seconds: 5 },
    }),
    'countDown'
  );
  assert.equal(withMode.mode, 'countDown');
  assert.equal(withMode.seconds, 75);
  assert.equal(withMode.isRunning, false);
  assert.equal(withMode.startedAt, null);
  assert.equal(withMode.emomCurrentRound, 0);
  assert.equal(withMode.isRest, false);
  assert.equal(withMode.activityCountdown, undefined);

  const idleDown = timer({ mode: 'countDown', seconds: 10 });
  assert.equal(t.timerStateWithTarget(idleDown, 30).seconds, 30);
  assert.equal(t.timerStateWithTarget(idleDown, 30).targetSeconds, 30);
  const runningDown = timer({
    mode: 'countDown',
    seconds: 10,
    isRunning: true,
  });
  assert.equal(t.timerStateWithTarget(runningDown, 30).seconds, 10);
  assert.equal(
    t.timerStateWithTarget(timer({ mode: 'countUp', seconds: 7 }), 30).seconds,
    7
  );

  const idleEmom = timer({ mode: 'emom', seconds: 60 });
  assert.equal(t.timerStateWithEmomInterval(idleEmom, 45).seconds, 45);
  assert.equal(
    t.timerStateWithEmomInterval(idleEmom, -5).emomIntervalSeconds,
    0
  );
  assert.equal(t.timerStateWithEmomInterval(idleEmom, -5).seconds, 0);
  assert.equal(
    t.timerStateWithEmomInterval({ ...idleEmom, isRunning: true }, 45).seconds,
    60
  );
  assert.equal(
    t.timerStateWithEmomInterval(timer({ seconds: 3 }), 45).seconds,
    3
  );

  assert.equal(t.timerStateWithEmomRounds(timer(), 3.9).emomTotalRounds, 3);
  assert.equal(t.timerStateWithEmomRounds(timer(), -2).emomTotalRounds, 0);
});

test('countdown timer: rest without a set, set timer keeps the target', () => {
  const prev = timer({ targetSeconds: 200, emomCurrentRound: 2 });
  const rest = t.countdownTimerState(prev, 'a1', 'Squat', 90, undefined, NOW);
  assert.equal(rest.mode, 'countDown');
  assert.equal(rest.isRest, true);
  assert.equal(rest.activityCountdown, undefined);
  assert.equal(rest.targetSeconds, 90);
  assert.equal(rest.seconds, 90);
  assert.equal(rest.isRunning, true);
  assert.equal(rest.startedAt, NOW);
  assert.equal(rest.emomCurrentRound, 0);

  const set = t.countdownTimerState(prev, 'a1', 'Plank', 45, 'set-1', NOW);
  assert.equal(set.isRest, false);
  assert.deepEqual(set.activityCountdown, { setId: 'set-1', seconds: 45 });
  assert.equal(set.targetSeconds, 200);
  assert.equal(set.seconds, 45);
});

test('activity timer mirror: running, paused and expired', () => {
  const base = {
    activityId: 'a1',
    activityName: 'Plank',
    setId: 'set-1',
    duration: 60,
    elapsed: 0,
  };
  const running = t.activityTimerState(
    timer({ emomCurrentRound: 2, isRest: true }),
    { ...base, isRunning: true, startedAt: NOW - 20_500 },
    NOW
  );
  assert.equal(running.mode, 'countDown');
  assert.deepEqual(running.activityCountdown, { setId: 'set-1', seconds: 60 });
  assert.equal(running.seconds, 40);
  assert.equal(running.isRunning, true);
  assert.equal(running.startedAt, NOW - 20_500);
  assert.equal(running.isRest, false);
  assert.equal(running.emomCurrentRound, 0);

  const paused = t.activityTimerState(
    timer(),
    { ...base, elapsed: 25, isRunning: false, startedAt: NOW - 1000 },
    NOW
  );
  assert.equal(paused.seconds, 35);
  assert.equal(paused.isRunning, false);
  assert.equal(paused.startedAt, null);

  // isRunning without a start time is treated as paused.
  const noStart = t.activityTimerState(
    timer(),
    { ...base, elapsed: 10, isRunning: true, startedAt: null },
    NOW
  );
  assert.equal(noStart.seconds, 50);
  assert.equal(noStart.isRunning, false);

  const expired = t.activityTimerState(
    timer(),
    { ...base, isRunning: true, startedAt: NOW - 90_000 },
    NOW
  );
  assert.equal(expired.seconds, 0);
  assert.equal(expired.isRunning, false);
  assert.equal(expired.startedAt, null);

  const pausedPastEnd = t.activityTimerState(
    timer(),
    { ...base, elapsed: 75, isRunning: false, startedAt: null },
    NOW
  );
  assert.equal(pausedPastEnd.seconds, 0);
});

test('checkTimerStart', () => {
  const running = timer({ activityId: 'a1', isRunning: true });
  assert.equal(t.checkTimerStart(running, 'a2'), 'blocked');
  assert.equal(t.checkTimerStart(running, 'a1'), 'alreadyRunning');
  assert.equal(t.checkTimerStart(timer(), 'a1'), 'ready');
  assert.equal(t.checkTimerStart(timer({ mode: 'emom' }), 'a1'), 'ready');
  assert.equal(
    t.checkTimerStart(timer({ mode: 'emom', emomIntervalSeconds: 0 }), 'a1'),
    'blocked'
  );
  assert.equal(
    t.checkTimerStart(timer({ mode: 'emom', emomTotalRounds: 0 }), 'a1'),
    'blocked'
  );
  assert.equal(
    t.checkTimerStart(timer({ mode: 'countDown', targetSeconds: 0 }), 'a1'),
    'ready'
  );
});

test('start completion time and Live Activity', () => {
  const down = timer({ mode: 'countDown', targetSeconds: 30 });
  const emom = timer({
    mode: 'emom',
    emomIntervalSeconds: 40,
    emomTotalRounds: 3,
  });
  assert.equal(t.startCompletionAt(down, NOW), NOW + 30_000);
  assert.equal(t.startCompletionAt(emom, NOW), NOW + 120_000);
  assert.equal(t.startCompletionAt(timer({ mode: 'countUp' }), NOW), null);
  assert.equal(t.startCompletionAt({ ...down, targetSeconds: 0 }, NOW), null);
  assert.equal(t.startCompletionAt({ ...emom, emomTotalRounds: 0 }, NOW), null);
  assert.equal(
    t.startCompletionAt({ ...emom, emomIntervalSeconds: 0 }, NOW),
    null
  );

  assert.deepEqual(t.liveActivityOnStart(down, NOW), {
    mode: 'countDown',
    endsAt: NOW + 30_000,
  });
  assert.deepEqual(t.liveActivityOnStart(emom, NOW), {
    mode: 'emom',
    endsAt: NOW + 40_000,
    extra: { emomCurrentRound: 1, emomTotalRounds: 3 },
  });
  assert.deepEqual(t.liveActivityOnStart(timer({ mode: 'countUp' }), NOW), {
    mode: 'countUp',
    endsAt: null,
  });
  assert.equal(t.liveActivityOnStart({ ...down, targetSeconds: 0 }, NOW), null);
  assert.equal(
    t.liveActivityOnStart({ ...emom, emomTotalRounds: 0 }, NOW),
    null
  );
});

test('Live Activity on pause freezes the remaining time', () => {
  assert.deepEqual(
    t.liveActivityOnPause(timer({ mode: 'countDown', seconds: 25 }), NOW),
    {
      mode: 'countDown',
      endsAt: NOW + 25_000,
      extra: { emomCurrentRound: undefined, emomTotalRounds: undefined },
    }
  );
  assert.deepEqual(
    t.liveActivityOnPause(
      timer({
        mode: 'emom',
        seconds: 10,
        emomCurrentRound: 2,
        emomTotalRounds: 5,
      }),
      NOW
    ),
    {
      mode: 'emom',
      endsAt: NOW + 10_000,
      extra: { emomCurrentRound: 2, emomTotalRounds: 5 },
    }
  );
  const pausedUp = timer({ mode: 'countUp', seconds: 99 });
  assert.deepEqual(t.liveActivityOnPause(pausedUp, NOW), {
    mode: 'countUp',
    endsAt: null,
    extra: { emomCurrentRound: undefined, emomTotalRounds: undefined },
  });
});

test('resume: start time, notification and Live Activity', () => {
  const down = timer({ mode: 'countDown', targetSeconds: 60, seconds: 20 });
  assert.equal(t.resumedStartedAt(down, NOW), NOW - 40_000);
  const setDown = {
    ...down,
    activityCountdown: { setId: 's', seconds: 30 },
  };
  assert.equal(t.resumedStartedAt(setDown, NOW), NOW - 10_000);
  const emom = timer({
    mode: 'emom',
    seconds: 15,
    emomIntervalSeconds: 60,
    emomTotalRounds: 5,
    emomCurrentRound: 2,
  });
  assert.equal(t.resumedStartedAt(emom, NOW), NOW - 45_000);
  assert.equal(
    t.resumedStartedAt(timer({ mode: 'countUp', seconds: 70 }), NOW),
    NOW - 70_000
  );

  assert.deepEqual(t.resumeNotification(down, NOW), {
    completionAt: NOW + 20_000,
    kind: 'timer-completion',
  });
  assert.deepEqual(t.resumeNotification({ ...down, isRest: true }, NOW), {
    completionAt: NOW + 20_000,
    kind: 'rest-timer',
  });
  assert.deepEqual(t.resumeNotification(emom, NOW), {
    completionAt: NOW + (15 + 3 * 60) * 1000,
    kind: 'timer-completion',
  });
  assert.deepEqual(
    t.resumeNotification({ ...emom, emomCurrentRound: 7 }, NOW),
    { completionAt: NOW + 15_000, kind: 'timer-completion' }
  );
  assert.equal(
    t.resumeNotification(timer({ mode: 'countUp', seconds: 5 }), NOW),
    null
  );

  assert.deepEqual(t.liveActivityOnResume(down, NOW), {
    mode: 'countDown',
    endsAt: NOW + 20_000,
  });
  assert.deepEqual(t.liveActivityOnResume(emom, NOW), {
    mode: 'emom',
    endsAt: NOW + 15_000,
    extra: { emomCurrentRound: 2, emomTotalRounds: 5 },
  });
  assert.deepEqual(t.liveActivityOnResume(timer({ mode: 'countUp' }), NOW), {
    mode: 'countUp',
    endsAt: null,
  });
});

test('external timer sync', () => {
  const off = { deadline: null, countUpStartedAt: null, countUpPaused: false };
  const down = timer({
    mode: 'countDown',
    targetSeconds: 60,
    isRunning: true,
    startedAt: NOW,
  });
  assert.deepEqual(t.getExternalTimerSync(down, true), {
    deadline: NOW + 60_000,
    countUpStartedAt: null,
    countUpPaused: false,
  });
  assert.equal(
    t.getExternalTimerSync(
      { ...down, activityCountdown: { setId: 's', seconds: 30 } },
      true
    ).deadline,
    NOW + 30_000
  );
  assert.deepEqual(t.getExternalTimerSync(down, false), off);
  assert.deepEqual(
    t.getExternalTimerSync({ ...down, targetSeconds: 0 }, true),
    off
  );
  assert.deepEqual(
    t.getExternalTimerSync({ ...down, isRunning: false }, true),
    off
  );
  assert.deepEqual(
    t.getExternalTimerSync({ ...down, startedAt: null }, true),
    off
  );

  const up = timer({ mode: 'countUp', isRunning: true, startedAt: NOW });
  assert.deepEqual(t.getExternalTimerSync(up, true), {
    deadline: null,
    countUpStartedAt: NOW,
    countUpPaused: false,
  });
  assert.deepEqual(
    t.getExternalTimerSync({ ...up, isRunning: false, seconds: 12 }, true),
    { deadline: null, countUpStartedAt: null, countUpPaused: true }
  );
  assert.deepEqual(
    t.getExternalTimerSync({ ...up, isRunning: false, seconds: 0 }, true),
    off
  );
  assert.deepEqual(t.getExternalTimerSync(up, false), off);
  assert.deepEqual(
    t.getExternalTimerSync(
      timer({ mode: 'emom', isRunning: true, startedAt: NOW }),
      true
    ),
    off
  );
});

test('formatTimerClock pads and does not cap minutes', () => {
  assert.equal(t.formatTimerClock(0), '00:00');
  assert.equal(t.formatTimerClock(5), '00:05');
  assert.equal(t.formatTimerClock(65), '01:05');
  assert.equal(t.formatTimerClock(3599), '59:59');
  assert.equal(t.formatTimerClock(3600), '60:00');
  assert.equal(t.formatTimerClock(6125), '102:05');
});

test('timer heading names an activity countdown, a rest, or the mode (#77)', () => {
  assert.deepEqual(t.TIMER_MODES, ['countDown', 'countUp', 'emom']);
  assert.equal(t.timerHeading(timer()), 'Count Down timer');
  assert.equal(t.timerHeading(timer({ mode: 'countUp' })), 'Count Up timer');
  assert.equal(t.timerHeading(timer({ mode: 'emom' })), 'EMOM timer');
  const active = { activityId: 'a', mode: 'countDown' };
  assert.equal(
    t.timerHeading(timer({ ...active, isRest: true })),
    'Rest timer'
  );
  assert.equal(
    t.timerHeading(
      timer({ ...active, activityCountdown: { setId: 's', seconds: 30 } })
    ),
    'Activity timer'
  );
  // A stale rest flag without an owning activity falls back to the mode.
  assert.equal(
    t.timerHeading(timer({ mode: 'countUp', isRest: true })),
    'Count Up timer'
  );
});

test('a fresh timer is a 2:00 count-down that keeps a chosen mode (#77)', () => {
  assert.equal(t.initialTimerState.mode, 'countDown');
  assert.equal(t.initialTimerState.targetSeconds, 120);
  assert.equal(t.initialTimerState.emomIntervalSeconds, 60);
  const started = t.startedTimerState(timer(), 'a', 'A', NOW);
  assert.equal(started.seconds, 120);
  assert.equal(t.startCompletionAt(timer(), NOW), NOW + 120_000);

  const countUp = timer({ mode: 'countUp', activityId: 'a', seconds: 9 });
  assert.equal(t.stoppedTimerState(countUp).mode, 'countUp');
  assert.equal(t.resetTimerState(countUp).mode, 'countUp');
});
