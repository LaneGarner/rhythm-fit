import { Activity, SetData } from './activity';
import { buildSupersetRounds, getSupersetActivities } from './supersetUtils';

export interface ExecutionSetChange {
  activityId: string;
  setId: string;
  updates: Partial<SetData>;
}

export function buildExecutionUnits(activities: Activity[], grouped: boolean) {
  const units = grouped
    ? buildSupersetRounds(activities).map(round => ({
        id: `round-${round.roundNumber}`,
        number: round.roundNumber,
        entries: round.sets.flatMap(({ activity, set, setIndex }) =>
          set ? [{ activity, set, setIndex }] : []
        ),
      }))
    : (activities[0]?.sets || []).map((set, setIndex) => ({
        id: set.id,
        number: setIndex + 1,
        entries: [{ activity: activities[0], set, setIndex }],
      }));
  return units
    .map(unit => ({
      ...unit,
      completed:
        unit.entries.length > 0 &&
        unit.entries.every(entry => entry.set.completed),
    }))
    .sort((a, b) => Number(a.completed) - Number(b.completed));
}

// Work from current records, never a screen-local copy. Editing one set or a
// whole round follows the same completion rules and preserves all other data.
export function applyExecutionChanges(
  activities: Activity[],
  changes: ExecutionSetChange[]
): Activity[] {
  return activities.flatMap(activity => {
    const ownChanges = changes.filter(
      change =>
        change.activityId === activity.id &&
        activity.sets?.some(set => set.id === change.setId)
    );
    if (!ownChanges.length) return [];
    const sets = (activity.sets || []).map(set => {
      const change = ownChanges.find(candidate => candidate.setId === set.id);
      return change ? { ...set, ...change.updates } : set;
    });
    return [
      {
        ...activity,
        sets,
        completed: ownChanges.some(
          change => change.updates.completed !== undefined
        )
          ? sets.length > 0 && sets.every(set => set.completed)
          : activity.completed,
      },
    ];
  });
}

export function getExecutionOutcome(
  activities: Activity[],
  changes: ExecutionSetChange[]
) {
  const updated = applyExecutionChanges(activities, changes);
  const next = activities.map(
    activity => updated.find(item => item.id === activity.id) || activity
  );
  const markedComplete =
    changes.some(change => change.updates.completed === true) &&
    updated.length > 0;
  const allComplete =
    next.length > 0 && next.every(activity => activity.completed);
  return {
    updated,
    finished:
      markedComplete &&
      allComplete &&
      !activities.every(activity => activity.completed),
    startRest: markedComplete && !allComplete,
  };
}

export type ExecutionUnit = ReturnType<typeof buildExecutionUnits>[number];
export type ExecutionEntry = ExecutionUnit['entries'][number];

/**
 * The set or superset round to work on next, and its first unfinished entry
 * in round order. Returns null when every set is complete.
 */
export function getNextUnit(
  activities: Activity[],
  grouped: boolean
): { unit: ExecutionUnit; entry: ExecutionEntry } | null {
  const unit = buildExecutionUnits(activities, grouped).find(
    candidate => !candidate.completed
  );
  const entry = unit?.entries.find(candidate => !candidate.set.completed);
  return unit && entry ? { unit, entry } : null;
}

interface SetCountdownSnapshot {
  activityId: string | null;
  activityCountdown?: { setId: string };
  isRunning: boolean;
  hasTimeRemaining: boolean;
}

/**
 * The set whose countdown ran out between two timer snapshots. Only a running
 * set countdown that reaches zero counts: a pause keeps time remaining, and a
 * reset, stop, or skip clears the set countdown.
 */
export function getFinishedSetCountdown(
  previous: SetCountdownSnapshot,
  next: SetCountdownSnapshot,
  activityId: string
): string | null {
  const setId = previous.activityCountdown?.setId;
  if (
    !setId ||
    !previous.isRunning ||
    previous.activityId !== activityId ||
    next.activityId !== activityId ||
    next.activityCountdown?.setId !== setId ||
    next.isRunning ||
    next.hasTimeRemaining
  )
    return null;
  return setId;
}

/** The activities a timer id runs: a superset group, or one activity. */
export function getTimerActivities(activities: Activity[], timerId: string) {
  const group = getSupersetActivities(activities, timerId);
  return group.length
    ? { activities: group, grouped: true }
    : {
        activities: activities.filter(activity => activity.id === timerId),
        grouped: false,
      };
}

/**
 * The change that completes a timed set whose countdown ran out. Null when
 * auto-complete is off for any activity in the group (an activity's own
 * setting overrides the default) or the set is already complete.
 */
export function getAutoCompleteChange(
  activities: Activity[],
  grouped: boolean,
  setId: string,
  autoAdvanceDefault: boolean
): { entry: ExecutionEntry; change: ExecutionSetChange } | null {
  if (
    !activities.length ||
    !activities.every(
      activity => activity.autoAdvanceSets ?? autoAdvanceDefault
    )
  )
    return null;
  const entry = buildExecutionUnits(activities, grouped)
    .flatMap(unit => unit.entries)
    .find(candidate => candidate.set.id === setId);
  if (!entry || entry.set.completed) return null;
  return {
    entry,
    change: {
      activityId: entry.activity.id,
      setId,
      updates: { completed: true },
    },
  };
}

/** "Set 2 complete." and "Next: Plank set 3" for the auto-complete status. */
export function describeAutoAdvance(
  completed: ExecutionEntry,
  next: { unit: ExecutionUnit; entry: ExecutionEntry } | null,
  grouped: boolean
) {
  const set = grouped
    ? `${completed.activity.name} set ${completed.setIndex + 1}`
    : `Set ${completed.setIndex + 1}`;
  return {
    set,
    done: `${set} complete.`,
    next: next
      ? `Next: ${next.entry.activity.name} set ${next.entry.setIndex + 1}`
      : null,
  };
}
