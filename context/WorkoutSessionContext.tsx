import AsyncStorage from '@react-native-async-storage/async-storage';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useAuth } from './AuthContext';
import { useTimerActions, useTimerMetadata } from './TimerContext';
import { watchWorkout } from '../modules/watch-workout';
import { store } from '../redux/store';
import {
  createWorkoutSession,
  nextSessionIndex,
  parseWorkoutSession,
  reconcileSession,
  restFromTimer,
  restRemaining,
  SessionItem,
  shouldAdoptRestDuration,
  skipCurrentItem,
  withRest,
  WorkoutSession,
  workoutSessionStorageKey,
} from '../shared/workoutSession';

interface SessionControls {
  session: WorkoutSession | null;
  ready: boolean;
  current: SessionItem | null;
  start: (date: string, items: SessionItem[]) => void;
  advance: (fromId?: string) => SessionItem | null;
  skip: () => SessionItem | null;
  end: () => void;
  startRest: (item: SessionItem, seconds: number) => void;
  skipRest: () => void;
  resume: () => SessionItem | null;
}
const Context = createContext<SessionControls | null>(null);

export function WorkoutSessionProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, isLoading: authLoading } = useAuth();
  const timer = useTimerMetadata();
  const { startCountdown, pauseTimer, stopTimer, getTimerState, rekeyTimer } =
    useTimerActions();
  const key = workoutSessionStorageKey(user?.id);
  const [session, setSession] = useState<WorkoutSession | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const sessionRef = useRef<WorkoutSession | null>(null);
  const writes = useRef(Promise.resolve());
  const restoring = useRef(false);
  const timerActions = useRef({ startCountdown, pauseTimer });
  timerActions.current = { startCountdown, pauseTimer };
  const commit = useCallback(
    (next: WorkoutSession | null) => {
      // Every way a session finishes ends the Watch workout too. The request
      // time lets the Watch ignore a late delivery once a newer workout starts.
      if (!next && sessionRef.current)
        watchWorkout?.endSession?.(Date.now()).catch(console.warn);
      sessionRef.current = next;
      setSession(next);
      writes.current = writes.current
        .catch(() => {})
        .then(() =>
          next
            ? AsyncStorage.setItem(key, JSON.stringify(next))
            : AsyncStorage.removeItem(key)
        )
        .catch(error =>
          console.error('Could not save workout session:', error)
        );
    },
    [key]
  );

  useEffect(() => {
    if (authLoading) return;
    let active = true;
    setLoadedKey(null);
    sessionRef.current = null;
    setSession(null);
    (async () => {
      await writes.current;
      const saved = parseWorkoutSession(await AsyncStorage.getItem(key));
      if (!active) return;
      sessionRef.current = saved;
      setSession(saved);
      setLoadedKey(key);
      if (saved?.rest) {
        const remaining = restRemaining(saved.rest, Date.now());
        if (remaining > 0) {
          const item = saved.items[saved.index];
          restoring.current = true;
          timerActions.current.startCountdown(item.id, item.label, remaining);
          if (!saved.rest.endsAt) timerActions.current.pauseTimer();
        } else {
          commit({ ...saved, rest: undefined });
        }
      }
    })().catch(error => {
      console.error('Could not restore workout session:', error);
      if (active) setLoadedKey(key);
    });
    return () => {
      active = false;
    };
  }, [key, authLoading, commit]);

  // Keep a running deadline (or paused remainder) rather than persisting one
  // write per tick. Leaving the view never changes session position.
  useEffect(() => {
    if (loadedKey !== key) return;
    const value = sessionRef.current;
    if (!value?.rest) return;
    if (timer.activityId !== value.items[value.index]?.id) {
      if (!restoring.current) commit({ ...value, rest: undefined });
      return;
    }
    if (restoring.current) {
      restoring.current = false;
      return;
    }
    const rest = restFromTimer(
      { isRest: timer.isRest, isRunning: timer.isRunning },
      getTimerState().seconds,
      Date.now()
    );
    commit({ ...value, rest });
  }, [
    timer.isRunning,
    timer.startedAt,
    timer.activityId,
    timer.mode,
    timer.isRest,
    loadedKey,
    key,
    commit,
  ]);

  // Editing an idle countdown changes the session's rest duration too. A
  // restored remainder or a finished countdown must not shorten future rests.
  useEffect(() => {
    const value = sessionRef.current;
    if (loadedKey !== key || !value) return;
    const idleTimer = {
      isRunning: timer.isRunning,
      activityCountdown: timer.activityCountdown,
      mode: timer.mode,
      targetSeconds: timer.targetSeconds,
    };
    if (shouldAdoptRestDuration(value, idleTimer, getTimerState().seconds))
      commit({ ...value, restDuration: timer.targetSeconds });
  }, [
    timer.targetSeconds,
    timer.activityCountdown,
    timer.isRunning,
    timer.mode,
    loadedKey,
    key,
    commit,
    getTimerState,
  ]);

  // Follow edits to the session's activities (a split superset, a rename, a
  // delete). An empty or loading activity list is not hydrated yet: never
  // reconcile against it.
  useEffect(() => {
    if (loadedKey !== key) return;
    let seen: unknown = null;
    const sync = () => {
      const { data, loading } = store.getState().activities;
      if (data === seen) return;
      seen = data;
      const value = sessionRef.current;
      if (!value || loading || !data.length) return;
      const next = reconcileSession(value, data);
      if (next === value) return;
      const timerId = getTimerState().activityId;
      const bound = value.items.find(item => item.id === timerId);
      if (bound && !next?.items.some(item => item.id === bound.id)) {
        const isCurrent = bound === value.items[value.index];
        const shares = (item?: SessionItem) =>
          item?.activityIds.some(id => bound.activityIds.includes(id));
        const target = isCurrent
          ? next?.items[next.index]
          : next?.items.find(shares);
        if (target && shares(target))
          rekeyTimer(bound.id, target.id, target.label);
        else if (isCurrent) stopTimer();
      }
      commit(next);
    };
    sync();
    return store.subscribe(sync);
  }, [loadedKey, key, commit, getTimerState, rekeyTimer, stopTimer]);

  const start = (date: string, items: SessionItem[]) => {
    if (loadedKey !== key || !items.length) return;
    if (
      timer.activityId ===
      sessionRef.current?.items[sessionRef.current.index]?.id
    )
      stopTimer();
    commit(createWorkoutSession(date, items, timer.targetSeconds));
  };
  const goToNext = (includeCurrent = false, fromId?: string) => {
    const value = sessionRef.current;
    if (!value) return null;
    // A viewed or edited activity never becomes the session cursor.
    if (fromId && fromId !== value.items[value.index]?.id)
      return value.items[value.index];
    const startIndex = value.index;
    const index = nextSessionIndex(
      value,
      store.getState().activities.data,
      startIndex + (includeCurrent ? 0 : 1)
    );
    if (index < 0) {
      commit(null);
      if (timer.activityId === value.items[value.index]?.id) stopTimer();
      return null;
    }
    if (includeCurrent && index === value.index) return value.items[index];
    if (timer.activityId === value.items[value.index]?.id) stopTimer();
    const item = value.items[index];
    const seconds = value.restDuration;
    commit(withRest({ ...value, index }, seconds, Date.now()));
    startCountdown(item.id, item.label, seconds);
    return value.items[index];
  };
  const advance = (fromId?: string) => goToNext(false, fromId);
  const resume = () => goToNext(true);
  const skip = () => {
    const value = sessionRef.current;
    if (!value) return null;
    const nextIndex = nextSessionIndex(value, store.getState().activities.data);
    // With only the current activity left, keep it available rather than end.
    if (nextIndex < 0) return value.items[value.index];
    const skipped = skipCurrentItem(value, nextIndex);
    const item = skipped.items[skipped.index];
    const seconds = value.restDuration;
    commit(withRest(skipped, seconds, Date.now()));
    startCountdown(item.id, item.label, seconds);
    return item;
  };
  const skipRest = () => {
    const value = sessionRef.current;
    if (value) commit({ ...value, rest: undefined });
    if (timer.activityId === value?.items[value.index]?.id) stopTimer();
  };
  const end = () => {
    if (
      timer.activityId ===
      sessionRef.current?.items[sessionRef.current.index]?.id
    )
      stopTimer();
    commit(null);
  };
  const startRest = (item: SessionItem, seconds: number) => {
    const value = sessionRef.current;
    if (!value || value.items[value.index]?.id !== item.id) return;
    commit(withRest(value, seconds, Date.now()));
    startCountdown(item.id, item.label, seconds);
  };
  const visible = loadedKey === key ? session : null;
  return (
    <Context.Provider
      value={{
        session: visible,
        ready: loadedKey === key,
        current: visible?.items[visible.index] || null,
        start,
        advance,
        skip,
        end,
        startRest,
        skipRest,
        resume,
      }}
    >
      {children}
    </Context.Provider>
  );
}

export function useWorkoutSession() {
  const value = useContext(Context);
  if (!value) throw new Error('WorkoutSessionProvider is missing');
  return value;
}
