import React, { createContext, useContext, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { usePreferences } from './PreferencesContext';
import { useTimerActions, useTimerMetadata } from './TimerContext';
import { useWorkoutSession } from './WorkoutSessionContext';
import { batchUpdateActivities } from '../redux/activitySlice';
import { store } from '../redux/store';
import {
  getAutoCompleteChange,
  getExecutionOutcome,
  getFinishedSetCountdown,
  getTimerActivities,
} from '../shared/workoutExecution';

type FinishHandler = (setId: string) => void;
type Register = (timerId: string, handler: FinishHandler) => () => void;
const RegisterContext = createContext<Register | null>(null);

/**
 * App-scoped and the single place that notices a set countdown running out.
 * An open workout screen for that timer completes the set with its feedback
 * and navigation; otherwise the set is completed here, without UI. A pause
 * keeps time remaining and a reset, stop, or skip clears the countdown, so
 * only a timer that runs out gets here.
 */
export function TimedSetAutoCompleteProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const timer = useTimerMetadata();
  const actions = useTimerActions();
  const session = useWorkoutSession();
  const { autoAdvanceSets } = usePreferences();
  const latest = useRef({ actions, session, autoAdvanceSets });
  latest.current = { actions, session, autoAdvanceSets };
  const handlers = useRef(new Map<string, FinishHandler[]>());
  const register = useRef<Register>((timerId, handler) => {
    const map = handlers.current;
    map.set(timerId, [...(map.get(timerId) ?? []), handler]);
    return () =>
      map.set(
        timerId,
        (map.get(timerId) ?? []).filter(item => item !== handler)
      );
  }).current;
  const previousTimer = useRef(timer);
  const handledFinish = useRef<string | null>(null);
  const pendingFinish = useRef<{ timerId: string; setId: string } | null>(null);

  const completeWithoutScreen = (timerId: string, setId: string) => {
    const { actions, session, autoAdvanceSets } = latest.current;
    const { activities, grouped } = getTimerActivities(
      store.getState().activities.data,
      timerId
    );
    const autoComplete = getAutoCompleteChange(
      activities,
      grouped,
      setId,
      autoAdvanceSets
    );
    if (!autoComplete) return;
    const outcome = getExecutionOutcome(activities, [autoComplete.change]);
    if (!outcome.updated.length) return;
    store.dispatch(batchUpdateActivities(outcome.updated));
    const active = actions.getTimerState();
    if (
      active.activityId === timerId &&
      active.activityCountdown?.setId === setId
    )
      actions.stopTimer();
    // The session follows the same rules as the screen, without navigation.
    if (!session.current || session.current.id !== timerId) return;
    if (outcome.finished) session.advance(timerId);
    else if (outcome.startRest)
      session.startRest(session.current, session.session?.restDuration || 120);
  };
  const complete = useRef(completeWithoutScreen);
  complete.current = (timerId: string, setId: string) => {
    const screens = handlers.current.get(timerId) ?? [];
    const screen = screens[screens.length - 1];
    if (screen) screen(setId);
    else completeWithoutScreen(timerId, setId);
  };

  useEffect(() => {
    const previous = previousTimer.current;
    previousTimer.current = timer;
    const timerId = previous.activityId;
    if (!timerId) return;
    const setId = getFinishedSetCountdown(previous, timer, timerId);
    if (!setId) return;
    const key = `${timerId}:${setId}:${previous.startedAt}`;
    if (handledFinish.current === key) return;
    handledFinish.current = key;
    if (AppState.currentState === 'active') complete.current(timerId, setId);
    else pendingFinish.current = { timerId, setId };
  }, [timer]);

  useEffect(() => {
    // A countdown that ends in the background completes once on return.
    const subscription = AppState.addEventListener('change', state => {
      const finish = pendingFinish.current;
      if (state !== 'active' || !finish) return;
      pendingFinish.current = null;
      complete.current(finish.timerId, finish.setId);
    });
    return () => subscription.remove();
  }, []);

  return (
    <RegisterContext.Provider value={register}>
      {children}
    </RegisterContext.Provider>
  );
}

/** While mounted, the screen completes finished sets for this timer. */
export function useTimedSetFinishHandler(
  timerId: string,
  handler: FinishHandler
) {
  const register = useContext(RegisterContext);
  const latestHandler = useRef(handler);
  latestHandler.current = handler;
  useEffect(() => {
    if (!register || !timerId) return;
    return register(timerId, setId => latestHandler.current(setId));
  }, [register, timerId]);
}
