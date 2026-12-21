import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
} from 'react';
import { Alert, AppState, AppStateStatus, Vibration } from 'react-native';
import type { AudioPlayer } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { projectTimer } from '../shared/timerClock';
import {
  activityTimerState,
  checkTimerStart,
  countdownTimerState,
  formatTimerClock,
  getExternalTimerSync,
  initialTimerState,
  liveActivityOnPause,
  liveActivityOnResume,
  liveActivityOnStart,
  pausedTimerState,
  resetTimerState,
  resumedStartedAt,
  resumeNotification,
  startCompletionAt,
  startedTimerState,
  stoppedTimerState,
  switchedTimerState,
  timerStateWithEmomInterval,
  timerStateWithEmomRounds,
  timerStateWithMode,
  timerStateWithTarget,
  type LiveActivityMode,
  type TimerMode,
  type TimerState,
} from '../shared/timerState';
import { rogueTimer } from '../modules/rogue-timer';
import { usePreferences } from './PreferencesContext';
import {
  cancelTimerCompletion,
  scheduleTimerCompletion,
} from '../services/notifications';

type ExpoAudioApi = typeof import('expo-audio');

interface TimerContextValue {
  timer: TimerState;
  startTimer: (activityId: string, activityName: string) => boolean;
  switchTimer: (activityId: string, activityName: string) => void;
  pauseTimer: () => void;
  resumeTimer: () => void;
  resetTimer: () => void;
  stopTimer: () => void;
  setTimerMode: (mode: TimerMode) => void;
  setTargetSeconds: (seconds: number) => void;
  setEmomInterval: (seconds: number) => void;
  setEmomRounds: (rounds: number) => void;
  startCountdown: (
    activityId: string,
    activityName: string,
    seconds: number,
    setId?: string
  ) => void;
  applyActivityTimer: (
    activityId: string,
    activityName: string,
    setId: string,
    duration: number,
    elapsed: number,
    isRunning: boolean,
    startedAt: number | null
  ) => void;
  formatTime: (seconds: number) => string;
  rekeyTimer: (fromId: string, toId: string, activityName: string) => void;
}

type TimerActions = Omit<TimerContextValue, 'timer'> & {
  getTimerState: () => TimerState;
};
type TimerMetadata = Omit<TimerState, 'seconds'> & {
  hasTimeRemaining: boolean;
};
const TimerActionsContext = createContext<TimerActions | undefined>(undefined);
const TimerMetadataContext = createContext<TimerMetadata | undefined>(
  undefined
);

const TimerContext = createContext<TimerContextValue | undefined>(undefined);

export function TimerProvider({ children }: { children: React.ReactNode }) {
  const [timer, setTimer] = useState<TimerState>(initialTimerState);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const {
    timerVibration,
    timerSound,
    notificationSettings,
    rogueTimerEnabled,
  } = usePreferences();

  const {
    deadline: rogueDeadline,
    countUpStartedAt: rogueCountUpStartedAt,
    countUpPaused,
  } = getExternalTimerSync(timer, rogueTimerEnabled);
  useEffect(() => {
    const subscription = rogueTimer?.addListener(
      'onTimerChoices',
      ({ devices }) => {
        Alert.alert(
          'Choose a workout timer',
          'Match the device identifier, or bring only your timer into range.',
          [
            ...devices.map(({ id, name }) => ({
              text: `${name} · ${id.slice(-4)}`,
              onPress: () => rogueTimer?.selectTimer(id).catch(console.warn),
            })),
            { text: 'Cancel', style: 'cancel' },
          ]
        );
      }
    );
    return () => subscription?.remove();
  }, []);

  const alignedCountUpStart = useRef<number | null>(null);
  const countUpOffset = useRef(0);
  useEffect(() => {
    if (!rogueTimer?.syncWorkoutTimer) return;
    const subscription = rogueTimer.addListener(
      'onCountUpStarted',
      ({ request, startedAt, resumed }) => {
        setTimer(prev => {
          if (
            !prev.isRunning ||
            prev.mode !== 'countUp' ||
            prev.startedAt !== request
          )
            return prev;
          const seconds = resumed ? countUpOffset.current : 0;
          const alignedStart = startedAt - seconds * 1000;
          alignedCountUpStart.current = alignedStart;
          return { ...prev, startedAt: alignedStart, seconds };
        });
      }
    );
    return () => subscription.remove();
  }, []);

  const hadExternalTimer = useRef(false);
  useEffect(() => {
    const active = rogueDeadline !== null || rogueCountUpStartedAt !== null;
    if (
      rogueCountUpStartedAt !== null &&
      rogueCountUpStartedAt === alignedCountUpStart.current
    )
      return;
    alignedCountUpStart.current = null;
    if (!active && !countUpPaused && !hadExternalTimer.current) return;
    hadExternalTimer.current = active || countUpPaused;
    if (rogueTimer?.syncWorkoutTimer) {
      rogueTimer
        .syncWorkoutTimer(rogueDeadline, rogueCountUpStartedAt, countUpPaused)
        .catch(console.warn);
      return;
    }
    rogueTimer
      ?.setWorkoutTimer(rogueDeadline, rogueCountUpStartedAt !== null)
      .catch(console.warn);
  }, [rogueDeadline, rogueCountUpStartedAt, countUpPaused]);

  const timerVibrationRef = useRef(timerVibration);
  const timerSoundRef = useRef(timerSound);
  const notificationSettingsRef = useRef(notificationSettings);
  const audioPlayerRef = useRef<AudioPlayer | null>(null);
  const audioModeConfiguredRef = useRef(false);

  const getTimerAudioPlayer =
    useCallback(async (): Promise<AudioPlayer | null> => {
      try {
        const { createAudioPlayer, setAudioModeAsync } =
          require('expo-audio') as ExpoAudioApi;

        if (!audioModeConfiguredRef.current) {
          await setAudioModeAsync({ playsInSilentMode: true });
          audioModeConfiguredRef.current = true;
        }

        if (!audioPlayerRef.current) {
          audioPlayerRef.current = createAudioPlayer(
            require('../assets/sounds/timer-complete.wav')
          );
        }

        return audioPlayerRef.current;
      } catch (error) {
        console.error('Failed to load timer audio:', error);
        return null;
      }
    }, []);

  useEffect(() => {
    return () => {
      audioPlayerRef.current?.remove();
      audioPlayerRef.current = null;
      audioModeConfiguredRef.current = false;
    };
  }, []);

  // Keep refs in sync with preference values (refs needed inside setInterval callback)
  useEffect(() => {
    timerVibrationRef.current = timerVibration;
  }, [timerVibration]);

  useEffect(() => {
    timerSoundRef.current = timerSound;
  }, [timerSound]);

  useEffect(() => {
    notificationSettingsRef.current = notificationSettings;
    if (
      !notificationSettings.enabled ||
      !notificationSettings.timerCompletion
    ) {
      Promise.all([
        cancelTimerCompletion('timer-completion'),
        cancelTimerCompletion('rest-timer'),
      ]).catch(() => {});
    }
  }, [notificationSettings]);

  const scheduleTimerNotification = useCallback(
    (
      activityName: string,
      completionAt: number,
      kind: 'timer-completion' | 'rest-timer' = 'timer-completion'
    ) => {
      const settings = notificationSettingsRef.current;
      if (!settings.enabled || !settings.timerCompletion) return;
      const staleKind =
        kind === 'rest-timer' ? 'timer-completion' : 'rest-timer';
      cancelTimerCompletion(staleKind)
        .then(() => scheduleTimerCompletion(activityName, completionAt, kind))
        .catch(() => {});
    },
    []
  );

  const cancelTimerNotification = useCallback(() => {
    Promise.all([
      cancelTimerCompletion('timer-completion'),
      cancelTimerCompletion('rest-timer'),
    ]).catch(() => {});
  }, []);

  const startLiveActivity = useCallback(
    async (
      activityId: string,
      activityName: string,
      mode: LiveActivityMode,
      startedAt: number,
      endsAt: number | null,
      extra?: {
        emomCurrentRound?: number;
        emomTotalRounds?: number;
      }
    ) => {
      void activityId;
      void activityName;
      void mode;
      void startedAt;
      void endsAt;
      void extra;
    },
    []
  );

  const updateLiveActivity = useCallback(
    async (
      mode: LiveActivityMode,
      startedAt: number,
      endsAt: number | null,
      isPaused: boolean,
      extra?: {
        emomCurrentRound?: number;
        emomTotalRounds?: number;
      }
    ) => {
      void mode;
      void startedAt;
      void endsAt;
      void isPaused;
      void extra;
    },
    []
  );

  const endLiveActivity = useCallback(async (dismissAfterSeconds = 4) => {
    void dismissAfterSeconds;
  }, []);

  const endLiveActivityImmediate = useCallback(async () => {
    return;
  }, []);

  const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

  const playCompletionFeedback = useCallback(async () => {
    if (timerSoundRef.current) {
      const player = await getTimerAudioPlayer();
      if (player) {
        await player.seekTo(0);
        player.play();
      }
    }
    if (!timerVibrationRef.current) return;
    Vibration.vibrate();
    await delay(500);
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    await delay(150);
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
  }, [getTimerAudioPlayer]);

  const timerRef = useRef(timer);
  timerRef.current = timer;

  // Recompute from the deadline, never from the number of JS ticks delivered.
  // Keep the heartbeat alive across background and navigation transitions.
  useEffect(() => {
    const tick = () => {
      const previous = timerRef.current;
      const next = projectTimer(previous, Date.now());
      if (next === previous) return;
      timerRef.current = next;
      setTimer(next);
      if (previous.isRunning && !next.isRunning) {
        playCompletionFeedback();
        cancelTimerNotification();
        endLiveActivity();
      } else if (
        next.mode === 'emom' &&
        next.emomCurrentRound !== previous.emomCurrentRound
      ) {
        if (appStateRef.current === 'active') playCompletionFeedback();
        updateLiveActivity(
          'emom',
          next.startedAt!,
          next.startedAt! + next.emomIntervalSeconds * 1000,
          false,
          {
            emomCurrentRound: next.emomCurrentRound,
            emomTotalRounds: next.emomTotalRounds,
          }
        );
      }
    };
    if (timer.isRunning)
      intervalRef.current = setInterval(() => {
        if (appStateRef.current === 'active') tick();
      }, 250);
    const subscription = AppState.addEventListener('change', nextState => {
      appStateRef.current = nextState;
      if (nextState === 'active') tick();
    });
    return () => {
      subscription.remove();
      if (intervalRef.current) clearInterval(intervalRef.current);
      intervalRef.current = null;
    };
  }, [
    timer.isRunning,
    playCompletionFeedback,
    cancelTimerNotification,
    endLiveActivity,
    updateLiveActivity,
  ]);

  const startTimer = useCallback(
    (activityId: string, activityName: string): boolean => {
      const check = checkTimerStart(timer, activityId);
      if (check !== 'ready') return check === 'alreadyRunning';

      const now = Date.now();
      setTimer(prev => startedTimerState(prev, activityId, activityName, now));

      // Schedule background-safe notification for modes with a finite end time
      const completionAt = startCompletionAt(timer, now);
      if (completionAt !== null)
        scheduleTimerNotification(activityName, completionAt);
      const live = liveActivityOnStart(timer, now);
      if (live)
        startLiveActivity(
          activityId,
          activityName,
          live.mode,
          now,
          live.endsAt,
          live.extra
        );
      return true;
    },
    [timer, scheduleTimerNotification, startLiveActivity]
  );

  const switchTimer = useCallback(
    (activityId: string, activityName: string): void => {
      // Force switch to a new activity, stopping any existing timer
      const now = Date.now();
      endLiveActivityImmediate();
      setTimer(prev => {
        const next = switchedTimerState(prev, activityId, activityName, now);
        const live =
          next.isRunning && next.startedAt !== null
            ? liveActivityOnStart(prev, next.startedAt)
            : null;
        if (live && next.startedAt !== null)
          startLiveActivity(
            activityId,
            activityName,
            live.mode,
            next.startedAt,
            live.endsAt,
            live.extra
          );
        return next;
      });
    },
    [endLiveActivityImmediate, startLiveActivity]
  );

  const pauseTimer = useCallback(() => {
    setTimer(prev => {
      // Update Live Activity with frozen remaining/elapsed view.
      const freezeStartedAt = Date.now();
      const live = liveActivityOnPause(prev, freezeStartedAt);
      updateLiveActivity(
        live.mode,
        freezeStartedAt,
        live.endsAt,
        true,
        live.extra
      );
      return pausedTimerState(prev);
    });
    cancelTimerNotification();
  }, [cancelTimerNotification, updateLiveActivity]);

  const resumeTimer = useCallback(() => {
    if (timer.activityId) {
      const now = Date.now();
      if (timer.mode === 'countUp') countUpOffset.current = timer.seconds;
      const newStartedAt = resumedStartedAt(timer, now);
      setTimer(prev => ({
        ...prev,
        isRunning: true,
        startedAt: newStartedAt,
      }));

      const notification = resumeNotification(timer, now);
      if (notification)
        scheduleTimerNotification(
          timer.activityName,
          notification.completionAt,
          notification.kind
        );
      const live = liveActivityOnResume(timer, now);
      updateLiveActivity(
        live.mode,
        newStartedAt,
        live.endsAt,
        false,
        live.extra
      );
    }
  }, [timer, scheduleTimerNotification, updateLiveActivity]);

  const resetTimer = useCallback(() => {
    setTimer(resetTimerState);
    cancelTimerNotification();
    endLiveActivity();
  }, [cancelTimerNotification, endLiveActivity]);

  const stopTimer = useCallback(() => {
    setTimer(stoppedTimerState);
    cancelTimerNotification();
    endLiveActivity();
  }, [cancelTimerNotification, endLiveActivity]);

  const setTimerMode = useCallback((mode: TimerMode) => {
    setTimer(prev => timerStateWithMode(prev, mode));
  }, []);

  const setTargetSeconds = useCallback((seconds: number) => {
    setTimer(prev => timerStateWithTarget(prev, seconds));
  }, []);

  const setEmomInterval = useCallback((seconds: number) => {
    setTimer(prev => timerStateWithEmomInterval(prev, seconds));
  }, []);

  const setEmomRounds = useCallback((rounds: number) => {
    setTimer(prev => timerStateWithEmomRounds(prev, rounds));
  }, []);

  const startCountdown = useCallback(
    (
      activityId: string,
      activityName: string,
      seconds: number,
      setId?: string
    ): void => {
      const now = Date.now();
      setTimer(prev =>
        countdownTimerState(prev, activityId, activityName, seconds, setId, now)
      );
      if (seconds > 0) {
        scheduleTimerNotification(
          activityName,
          now + seconds * 1000,
          setId === undefined ? 'rest-timer' : 'timer-completion'
        );
        endLiveActivityImmediate();
        startLiveActivity(
          activityId,
          activityName,
          setId === undefined ? 'rest' : 'countDown',
          now,
          now + seconds * 1000
        );
      }
    },
    [scheduleTimerNotification, endLiveActivityImmediate, startLiveActivity]
  );

  const applyActivityTimer = useCallback(
    (
      activityId: string,
      activityName: string,
      setId: string,
      duration: number,
      elapsed: number,
      isRunning: boolean,
      startedAt: number | null
    ) => {
      const now = Date.now();
      const next = activityTimerState(
        timerRef.current,
        {
          activityId,
          activityName,
          setId,
          duration,
          elapsed,
          isRunning,
          startedAt,
        },
        now
      );
      timerRef.current = next;
      setTimer(next);
      if (next.isRunning)
        scheduleTimerNotification(activityName, now + next.seconds * 1000);
      else cancelTimerNotification();
    },
    [scheduleTimerNotification, cancelTimerNotification]
  );

  // Moves a timer to a new owner; time, pause state and mode carry over.
  const rekeyTimer = useCallback(
    (fromId: string, toId: string, activityName: string) => {
      const rekey = (prev: TimerState) =>
        prev.activityId === fromId
          ? { ...prev, activityId: toId, activityName }
          : prev;
      // getTimerState must see the new owner before the next render.
      timerRef.current = rekey(timerRef.current);
      setTimer(rekey);
    },
    []
  );

  const formatTime = formatTimerClock;

  const value: TimerContextValue = {
    timer,
    startTimer,
    switchTimer,
    pauseTimer,
    resumeTimer,
    resetTimer,
    stopTimer,
    setTimerMode,
    setTargetSeconds,
    setEmomInterval,
    setEmomRounds,
    startCountdown,
    formatTime,
    applyActivityTimer,
    rekeyTimer,
  };

  const latest = useRef(value);
  latest.current = value;
  const actions = useMemo<TimerActions>(
    () => ({
      startTimer: (...args) => latest.current.startTimer(...args),
      switchTimer: (...args) => latest.current.switchTimer(...args),
      pauseTimer: (...args) => latest.current.pauseTimer(...args),
      resumeTimer: (...args) => latest.current.resumeTimer(...args),
      resetTimer: (...args) => latest.current.resetTimer(...args),
      stopTimer: (...args) => latest.current.stopTimer(...args),
      setTimerMode: (...args) => latest.current.setTimerMode(...args),
      setTargetSeconds: (...args) => latest.current.setTargetSeconds(...args),
      setEmomInterval: (...args) => latest.current.setEmomInterval(...args),
      setEmomRounds: (...args) => latest.current.setEmomRounds(...args),
      startCountdown: (...args) => latest.current.startCountdown(...args),
      formatTime: (...args) => latest.current.formatTime(...args),
      applyActivityTimer: (...args) =>
        latest.current.applyActivityTimer(...args),
      rekeyTimer: (...args) => latest.current.rekeyTimer(...args),
      getTimerState: () => timerRef.current,
    }),
    []
  );
  const metadata = useMemo<TimerMetadata>(() => {
    const { seconds, ...rest } = timer;
    return { ...rest, hasTimeRemaining: seconds > 0 };
  }, [
    timer.activityId,
    timer.activityCountdown,
    timer.isRest,
    timer.activityName,
    timer.isRunning,
    timer.startedAt,
    timer.mode,
    timer.targetSeconds,
    timer.emomIntervalSeconds,
    timer.emomTotalRounds,
    timer.emomCurrentRound,
    timer.seconds > 0,
  ]);
  return (
    <TimerActionsContext.Provider value={actions}>
      <TimerMetadataContext.Provider value={metadata}>
        <TimerContext.Provider value={value}>{children}</TimerContext.Provider>
      </TimerMetadataContext.Provider>
    </TimerActionsContext.Provider>
  );
}

export function useTimer(): TimerContextValue {
  const context = useContext(TimerContext);
  if (context === undefined) {
    throw new Error('useTimer must be used within a TimerProvider');
  }
  return context;
}

export function useTimerActions(): TimerActions {
  const value = useContext(TimerActionsContext);
  if (!value) throw new Error('TimerProvider is required');
  return value;
}
export function useTimerMetadata(): TimerMetadata {
  const value = useContext(TimerMetadataContext);
  if (!value) throw new Error('TimerProvider is required');
  return value;
}
