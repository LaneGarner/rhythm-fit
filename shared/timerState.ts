// Pure timer state transitions used by context/TimerContext.tsx. The context
// owns side effects (notifications, sounds, native timers); these functions
// only compute the next state and the deadlines it implies.

export type TimerMode = 'countUp' | 'countDown' | 'emom';
export type LiveActivityMode = TimerMode | 'rest';
export type TimerNotificationKind = 'timer-completion' | 'rest-timer';

export interface TimerState {
  activityId: string | null;
  activityCountdown?: { setId: string; seconds: number };
  isRest?: boolean;
  activityName: string;
  seconds: number;
  isRunning: boolean;
  startedAt: number | null;
  mode: TimerMode;
  targetSeconds: number; // For countdown mode
  emomIntervalSeconds: number;
  emomTotalRounds: number;
  emomCurrentRound: number; // 1-based while running; 0 when idle
}

export interface LiveActivityView {
  mode: LiveActivityMode;
  endsAt: number | null;
  extra?: {
    emomCurrentRound?: number;
    emomTotalRounds?: number;
  };
}

export const initialTimerState: TimerState = {
  activityId: null,
  activityName: '',
  // Stays 0 so a fresh timer never looks like an edited countdown, which
  // would overwrite a restored session's rest (shouldAdoptRestDuration).
  seconds: 0,
  isRunning: false,
  startedAt: null,
  mode: 'countDown',
  targetSeconds: 120,
  emomIntervalSeconds: 60,
  emomTotalRounds: 5,
  emomCurrentRound: 0,
};

/** Timer modes in the order the mode menu lists them. */
export const TIMER_MODES: readonly TimerMode[] = [
  'countDown',
  'countUp',
  'emom',
];

export const TIMER_MODE_LABELS: Record<TimerMode, string> = {
  countUp: 'Count Up',
  countDown: 'Count Down',
  emom: 'EMOM',
};

/**
 * Names the active timer so it is clear without opening the mode menu: a
 * set's own countdown, an automatic rest, or the selected mode.
 */
export function timerHeading(
  timer: Pick<
    TimerState,
    'activityId' | 'activityCountdown' | 'isRest' | 'mode'
  >
): string {
  if (timer.activityId !== null) {
    if (timer.activityCountdown) return 'Activity timer';
    if (timer.isRest) return 'Rest timer';
  }
  return `${TIMER_MODE_LABELS[timer.mode]} timer`;
}

/** Seconds a timer in `mode` shows before it starts. */
export function initialSecondsForMode(
  mode: TimerMode,
  timer: Pick<TimerState, 'targetSeconds' | 'emomIntervalSeconds'>
): number {
  if (mode === 'countDown') return timer.targetSeconds;
  if (mode === 'emom') return timer.emomIntervalSeconds;
  return 0;
}

/** Full length of the current countdown: a set's own duration or the target. */
export function countdownSeconds(
  timer: Pick<TimerState, 'activityCountdown' | 'targetSeconds'>
): number {
  return timer.activityCountdown?.seconds ?? timer.targetSeconds;
}

/** What an external (Rogue) timer should show for this state. */
export function getExternalTimerSync(timer: TimerState, enabled: boolean) {
  return {
    deadline:
      enabled &&
      timer.mode === 'countDown' &&
      timer.isRunning &&
      timer.startedAt !== null &&
      countdownSeconds(timer) > 0
        ? timer.startedAt + countdownSeconds(timer) * 1000
        : null,
    countUpStartedAt:
      enabled && timer.mode === 'countUp' && timer.isRunning
        ? timer.startedAt
        : null,
    countUpPaused:
      enabled &&
      timer.mode === 'countUp' &&
      !timer.isRunning &&
      timer.seconds > 0,
  };
}

/**
 * Whether `activityId` may start the timer: another running activity blocks
 * it, the same running activity is already started, and EMOM needs a
 * non-zero interval and at least one round.
 */
export function checkTimerStart(
  timer: TimerState,
  activityId: string
): 'blocked' | 'alreadyRunning' | 'ready' {
  if (timer.isRunning && timer.activityId !== activityId) return 'blocked';
  if (timer.isRunning && timer.activityId === activityId)
    return 'alreadyRunning';
  if (
    timer.mode === 'emom' &&
    (timer.emomIntervalSeconds <= 0 || timer.emomTotalRounds <= 0)
  )
    return 'blocked';
  return 'ready';
}

export function startedTimerState(
  prev: TimerState,
  activityId: string,
  activityName: string,
  now: number
): TimerState {
  return {
    ...prev,
    activityId,
    activityName,
    activityCountdown: undefined,
    isRest: false,
    seconds: initialSecondsForMode(prev.mode, prev),
    isRunning: true,
    startedAt: now,
    emomCurrentRound: prev.mode === 'emom' ? 1 : prev.emomCurrentRound,
  };
}

/** Completion time of a timer started at `now`, or null when it has no end. */
export function startCompletionAt(
  timer: TimerState,
  now: number
): number | null {
  if (timer.mode === 'countDown' && timer.targetSeconds > 0)
    return now + timer.targetSeconds * 1000;
  if (
    timer.mode === 'emom' &&
    timer.emomIntervalSeconds > 0 &&
    timer.emomTotalRounds > 0
  )
    return now + timer.emomIntervalSeconds * timer.emomTotalRounds * 1000;
  return null;
}

/** Live Activity shown when a timer starts at `startedAt`, if any. */
export function liveActivityOnStart(
  timer: TimerState,
  startedAt: number
): LiveActivityView | null {
  if (timer.mode === 'countDown' && timer.targetSeconds > 0)
    return {
      mode: 'countDown',
      endsAt: startedAt + timer.targetSeconds * 1000,
    };
  if (
    timer.mode === 'emom' &&
    timer.emomIntervalSeconds > 0 &&
    timer.emomTotalRounds > 0
  )
    return {
      mode: 'emom',
      endsAt: startedAt + timer.emomIntervalSeconds * 1000,
      extra: { emomCurrentRound: 1, emomTotalRounds: timer.emomTotalRounds },
    };
  if (timer.mode === 'countUp') return { mode: 'countUp', endsAt: null };
  return null;
}

/** Force the timer onto another activity, starting it when it can run. */
export function switchedTimerState(
  prev: TimerState,
  activityId: string,
  activityName: string,
  now: number
): TimerState {
  const emomReady =
    prev.mode === 'emom' &&
    prev.emomIntervalSeconds > 0 &&
    prev.emomTotalRounds > 0;
  return {
    ...prev,
    activityId,
    activityName,
    activityCountdown: undefined,
    isRest: false,
    seconds: initialSecondsForMode(prev.mode, prev),
    isRunning: prev.mode === 'emom' ? emomReady : true,
    startedAt: prev.mode === 'emom' && !emomReady ? null : now,
    emomCurrentRound: emomReady ? 1 : prev.emomCurrentRound,
  };
}

export function pausedTimerState(prev: TimerState): TimerState {
  return { ...prev, isRunning: false, startedAt: null };
}

/** Frozen Live Activity view (remaining time from `now`) for a paused timer. */
export function liveActivityOnPause(
  prev: TimerState,
  now: number
): LiveActivityView {
  return {
    mode: prev.mode,
    endsAt:
      prev.mode === 'countDown' || prev.mode === 'emom'
        ? now + prev.seconds * 1000
        : null,
    extra: {
      emomCurrentRound:
        prev.mode === 'emom' ? prev.emomCurrentRound : undefined,
      emomTotalRounds: prev.mode === 'emom' ? prev.emomTotalRounds : undefined,
    },
  };
}

/**
 * Start time that makes a resumed timer continue from its paused value:
 * elapsed time across the countdown, within the EMOM interval, or the
 * count-up seconds.
 */
export function resumedStartedAt(timer: TimerState, now: number): number {
  let elapsedBeforePause: number;
  if (timer.mode === 'countDown') {
    elapsedBeforePause = countdownSeconds(timer) - timer.seconds;
  } else if (timer.mode === 'emom') {
    elapsedBeforePause = timer.emomIntervalSeconds - timer.seconds;
  } else {
    elapsedBeforePause = timer.seconds;
  }
  return now - elapsedBeforePause * 1000;
}

/** Completion notification for a timer resumed at `now`, if any. */
export function resumeNotification(
  timer: TimerState,
  now: number
): { completionAt: number; kind: TimerNotificationKind } | null {
  if (timer.mode === 'countDown')
    return {
      completionAt: now + timer.seconds * 1000,
      kind: timer.isRest ? 'rest-timer' : 'timer-completion',
    };
  if (timer.mode === 'emom') {
    const remainingRoundsSeconds =
      timer.seconds +
      Math.max(0, timer.emomTotalRounds - timer.emomCurrentRound) *
        timer.emomIntervalSeconds;
    return {
      completionAt: now + remainingRoundsSeconds * 1000,
      kind: 'timer-completion',
    };
  }
  return null;
}

/** Live Activity view for a timer resumed at `now`. */
export function liveActivityOnResume(
  timer: TimerState,
  now: number
): LiveActivityView {
  if (timer.mode === 'countDown')
    return { mode: 'countDown', endsAt: now + timer.seconds * 1000 };
  if (timer.mode === 'emom')
    return {
      mode: 'emom',
      endsAt: now + timer.seconds * 1000,
      extra: {
        emomCurrentRound: timer.emomCurrentRound,
        emomTotalRounds: timer.emomTotalRounds,
      },
    };
  return { mode: 'countUp', endsAt: null };
}

export function resetTimerState(prev: TimerState): TimerState {
  return {
    ...prev,
    activityCountdown: undefined,
    isRest: false,
    seconds: initialSecondsForMode(prev.mode, prev),
    isRunning: false,
    startedAt: null,
    emomCurrentRound: prev.mode === 'emom' ? 0 : prev.emomCurrentRound,
  };
}

/** Clear the timer but keep its configuration. */
export function stoppedTimerState(prev: TimerState): TimerState {
  return {
    ...initialTimerState,
    mode: prev.mode,
    targetSeconds: prev.targetSeconds,
    emomIntervalSeconds: prev.emomIntervalSeconds,
    emomTotalRounds: prev.emomTotalRounds,
  };
}

export function timerStateWithMode(
  prev: TimerState,
  mode: TimerMode
): TimerState {
  return {
    ...prev,
    mode,
    activityCountdown: undefined,
    isRest: false,
    seconds: initialSecondsForMode(mode, prev),
    isRunning: false,
    startedAt: null,
    emomCurrentRound: 0,
  };
}

export function timerStateWithTarget(
  prev: TimerState,
  seconds: number
): TimerState {
  return {
    ...prev,
    targetSeconds: seconds,
    seconds:
      prev.mode === 'countDown' && !prev.isRunning ? seconds : prev.seconds,
  };
}

/** Negative intervals become 0. */
export function timerStateWithEmomInterval(
  prev: TimerState,
  seconds: number
): TimerState {
  const next = Math.max(0, seconds);
  return {
    ...prev,
    emomIntervalSeconds: next,
    seconds: prev.mode === 'emom' && !prev.isRunning ? next : prev.seconds,
  };
}

/** Rounds are floored; negative counts become 0. */
export function timerStateWithEmomRounds(
  prev: TimerState,
  rounds: number
): TimerState {
  return { ...prev, emomTotalRounds: Math.max(0, Math.floor(rounds)) };
}

/**
 * Start a countdown. Without `setId` it is a rest timer and also becomes the
 * target; with `setId` it times that set and keeps the configured target.
 */
export function countdownTimerState(
  prev: TimerState,
  activityId: string,
  activityName: string,
  seconds: number,
  setId: string | undefined,
  now: number
): TimerState {
  return {
    ...prev,
    activityId,
    activityName,
    seconds,
    isRunning: true,
    startedAt: now,
    mode: 'countDown',
    activityCountdown: setId === undefined ? undefined : { setId, seconds },
    isRest: setId === undefined,
    targetSeconds: setId === undefined ? seconds : prev.targetSeconds,
    emomCurrentRound: 0,
  };
}

/**
 * Mirror a set's timer from another device. A running timer counts down from
 * `startedAt`; a paused one from `elapsed`. A timer with no time left stops.
 */
export function activityTimerState(
  prev: TimerState,
  timer: {
    activityId: string;
    activityName: string;
    setId: string;
    duration: number;
    elapsed: number;
    isRunning: boolean;
    startedAt: number | null;
  },
  now: number
): TimerState {
  const { activityId, activityName, setId, duration, elapsed, startedAt } =
    timer;
  const running = timer.isRunning && startedAt !== null;
  const remaining = Math.max(
    0,
    duration - (running ? Math.floor((now - startedAt) / 1000) : elapsed)
  );
  return {
    ...prev,
    activityId,
    activityName,
    mode: 'countDown',
    activityCountdown: { setId, seconds: duration },
    isRest: false,
    seconds: remaining,
    isRunning: running && remaining > 0,
    startedAt: running && remaining > 0 ? startedAt : null,
    emomCurrentRound: 0,
  };
}

/** `MM:SS`; minutes are not capped at 59. */
export function formatTimerClock(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}
