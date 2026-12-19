import type { Activity } from '../shared/activity';
import type { TimerState } from '../shared/timerState';
import type { SessionItem } from '../shared/workoutSession';
import type { WatchActivityTimer } from '../shared/watchActivityTimer';
import type { TimerObservation } from './watchActivityTimerSync';
import { buildExecutionUnits } from '../shared/workoutExecution';

export function observeWatchActivityTimer(
  records: Activity[],
  timer: TimerState,
  current: SessionItem | null,
  cachedTimer: WatchActivityTimer | null
): TimerObservation {
  const activeActivity = records.find(
    activity =>
      (activity.id === timer.activityId ||
        activity.supersetId === timer.activityId) &&
      activity.sets?.some(
        set => set.id === timer.activityCountdown?.setId && !set.completed
      )
  );
  const candidates = current
    ? records.filter(activity => current.activityIds.includes(activity.id))
    : [];
  const unit = buildExecutionUnits(
    candidates,
    current?.route === 'SupersetExecution'
  ).find(unit => !unit.completed);
  const cached = !current ? cachedTimer : null;
  const cachedActivity =
    cached && records.find(activity => activity.id === cached.activityId);
  const cachedSet = cachedActivity?.sets?.find(
    set => set.id === cached?.setId && !set.completed
  );
  const planned = unit?.entries.find(entry => (entry.set.time ?? 0) > 0);
  const activity =
    activeActivity ||
    planned?.activity ||
    (cachedSet ? cachedActivity : undefined);
  const set = activeActivity
    ? activeActivity.sets?.find(
        set => set.id === timer.activityCountdown?.setId
      )
    : planned?.set || cachedSet;
  if (
    !activity ||
    !set ||
    set.completed ||
    activity.completed ||
    !(set.time! > 0)
  )
    return {
      timer: null,
      setFingerprint: '',
      controlFingerprint: '',
      expired: false,
      hasPhoneTimer: false,
    };
  const owns = !!activeActivity;
  const duration = owns ? timer.activityCountdown!.seconds : set.time!;
  const elapsed = owns ? Math.max(0, duration - timer.seconds) : 0;
  return {
    timer: {
      activityId: activity.id,
      setId: set.id,
      title: activity.name,
      duration,
      elapsed,
      isRunning: owns && timer.isRunning,
      startedAt: owns ? timer.startedAt : null,
      completed: false,
    },
    setFingerprint: JSON.stringify([
      activity.id,
      activity.name,
      activity.date,
      activity.completed,
      set,
    ]),
    controlFingerprint: JSON.stringify(
      timer.activityId !== null
        ? [
            timer.mode,
            timer.activityId,
            timer.startedAt,
            timer.isRunning,
            timer.isRunning ? null : timer.seconds,
            timer.activityCountdown,
            timer.targetSeconds,
          ]
        : null
    ),
    expired: owns && !timer.isRunning && timer.seconds === 0,
    hasPhoneTimer: timer.activityId !== null,
  };
}
