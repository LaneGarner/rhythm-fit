import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import React, { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useAuth } from './AuthContext';
import { useTimerActions } from './TimerContext';
import { useWorkoutSession } from './WorkoutSessionContext';
import { watchWorkout } from '../modules/watch-workout';
import { observeWatchActivityTimer } from '../services/watchActivityTimerObservation';
import { saveActivities } from '../utils/storage';
import { batchUpdateActivities } from '../redux/activitySlice';
import { store } from '../redux/store';
import { getExecutionOutcome } from '../shared/workoutExecution';
import {
  ActivityTimerSync,
  TimerObservation,
  TimerSyncState,
} from '../services/watchActivityTimerSync';

/** App-scoped: browsing or editing another screen cannot stop timer exchange. */
export default function WatchActivityTimerSync({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, isLoading } = useAuth();
  const session = useWorkoutSession();
  const actions = useTimerActions();
  const latest = useRef({ session, actions });
  latest.current = { session, actions };
  const key = `rhythm.watchActivityTimer.v1:${user?.id || 'local'}`;

  useEffect(() => {
    if (isLoading || !session.ready || !watchWorkout?.exchangeActivityTimer)
      return;
    const exchange = watchWorkout.exchangeActivityTimer.bind(watchWorkout);
    let active = true;
    let busy = false;
    let activitiesChanged = false;
    let sync: ActivityTimerSync | null = null;
    const read = (): TimerObservation => {
      return observeWatchActivityTimer(
        store.getState().activities.data,
        latest.current.actions.getTimerState(),
        latest.current.session.current,
        sync?.state.timer ?? null
      );
    };
    const apply = (
      timer: NonNullable<TimerSyncState['timer']>,
      stop: boolean
    ) => {
      if (!active) return;
      const records = store.getState().activities.data;
      const activity = records.find(
        activity => activity.id === timer.activityId
      );
      const set = activity?.sets?.find(set => set.id === timer.setId);
      if (!activity || !set || activity.completed || set.completed) return;
      const owner = activity.supersetId || activity.id;
      const controls = latest.current;
      if (!stop) {
        controls.actions.applyActivityTimer(
          owner,
          timer.title,
          timer.setId,
          timer.duration,
          timer.elapsed,
          timer.isRunning,
          timer.startedAt
        );
        return;
      }
      const grouped = activity.supersetId
        ? records.filter(item => item.supersetId === activity.supersetId)
        : [activity];
      const outcome = getExecutionOutcome(grouped, [
        {
          activityId: activity.id,
          setId: set.id,
          updates: { time: timer.elapsed, completed: true },
        },
      ]);
      store.dispatch(batchUpdateActivities(outcome.updated));
      activitiesChanged = true;
      controls.actions.stopTimer();
      if (controls.session.current?.id === owner) {
        if (outcome.finished) controls.session.advance(owner);
        else if (outcome.startRest)
          controls.session.startRest(
            controls.session.current,
            controls.session.session?.restDuration || 120
          );
      }
    };
    const persist = async () => {
      // Make the result durable before acknowledging it to the Watch.
      if (activitiesChanged) {
        await saveActivities(store.getState().activities.data);
        activitiesChanged = false;
      }
      if (sync && active)
        await AsyncStorage.setItem(key, JSON.stringify(sync.state));
    };
    const poll = async () => {
      if (!active || busy || !sync) return;
      busy = true;
      try {
        const restored = sync.observe(read());
        if (restored) sync.state.controlFingerprint = read().controlFingerprint;
        const snapshot = JSON.stringify(sync.snapshot(Date.now()));
        await persist();
        if (!active) return;
        const pending = await exchange(snapshot);
        if (!active) return;
        // A phone edit may happen while the native call is in flight.
        sync.observe(read());
        for (const json of pending) {
          if (sync.accept(json, Date.now()))
            sync.state.controlFingerprint = read().controlFingerprint;
        }
        const acknowledged = JSON.stringify(sync.snapshot(Date.now()));
        await persist();
        if (active && pending.length) await exchange(acknowledged);
      } catch (error) {
        console.warn('Watch activity timer sync failed:', error);
      } finally {
        busy = false;
      }
    };
    void (async () => {
      let saved: TimerSyncState | null = null;
      try {
        const parsed = JSON.parse((await AsyncStorage.getItem(key)) || 'null');
        if (
          parsed &&
          typeof parsed.setFingerprint === 'string' &&
          typeof parsed.controlFingerprint === 'string' &&
          Array.isArray(parsed.acknowledgedActionIds) &&
          parsed.acknowledgedActionIds.every(
            (id: unknown) => typeof id === 'string'
          ) &&
          (parsed.timer === null ||
            (typeof parsed.timer?.revision === 'string' &&
              typeof parsed.timer?.setId === 'string' &&
              typeof parsed.timer?.activityId === 'string' &&
              Number.isFinite(parsed.timer?.duration) &&
              parsed.timer.duration > 0 &&
              Number.isFinite(parsed.timer?.elapsed)))
        )
          saved = parsed;
      } catch {
        /* Ignore an invalid cache; never modify saved activities. */
      }
      if (!active) return;
      sync = new ActivityTimerSync(saved, randomUUID, apply);
      await poll();
    })();
    const interval = setInterval(() => {
      if (AppState.currentState === 'active') void poll();
    }, 750);
    const subscription = watchWorkout.addListener('onCompanionUpdate', () => {
      void poll();
    });
    const foreground = AppState.addEventListener('change', state => {
      if (state === 'active') void poll();
    });
    return () => {
      active = false;
      clearInterval(interval);
      subscription.remove();
      foreground.remove();
    };
  }, [key, isLoading, session.ready]);

  return <>{children}</>;
}
