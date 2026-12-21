// Pure logic for a day's activity list (screens/DayScreen.tsx and
// screens/WeeklyScreen.tsx): ordering, selection, supersets, copies.

import { Activity, DEFAULT_TRACKING_FIELDS } from './activity';
import {
  ActivityGroup,
  generateSupersetId,
  isActivityComplete,
} from './supersetUtils';

/** A day's activities in display order: custom order, then id (older first). */
export function getActivitiesForDate(
  activities: Activity[],
  date: string
): Activity[] {
  return activities
    .filter(activity => activity.date === date)
    .sort((a, b) => {
      const orderA = a.order ?? Number.MAX_SAFE_INTEGER;
      const orderB = b.order ?? Number.MAX_SAFE_INTEGER;
      if (orderA !== orderB) {
        return orderA - orderB;
      }
      return a.id.localeCompare(b.id);
    });
}

export function getCompletionSummary(activities: Activity[]) {
  const completed = activities.filter(isActivityComplete).length;
  return {
    completed,
    total: activities.length,
    allCompleted:
      activities.length > 0 && activities.every(isActivityComplete),
  };
}

export function splitByCompletion(activities: Activity[]) {
  return {
    incomplete: activities.filter(activity => !isActivityComplete(activity)),
    complete: activities.filter(activity => isActivityComplete(activity)),
  };
}

/** Apply an unsaved order; ids no longer on the day are dropped. */
export function applyPendingOrder(
  saved: Activity[],
  pendingIds: string[] | null
): Activity[] {
  if (!pendingIds) return saved;
  return pendingIds
    .map((id, index) => {
      const activity = saved.find(a => a.id === id);
      return activity ? ({ ...activity, order: index } as Activity) : null;
    })
    .filter((a): a is Activity => a !== null);
}

/**
 * Keep an unsaved order in step with the saved list: drop ids that left the
 * day and append new ones. Returns `pendingIds` itself when nothing changed,
 * and null when every pending id is gone and nothing new arrived.
 */
export function syncPendingOrder(
  pendingIds: string[],
  saved: Activity[]
): string[] | null {
  const savedIds = new Set(saved.map(a => a.id));
  const validIds = pendingIds.filter(id => savedIds.has(id));
  const pendingSet = new Set(pendingIds);
  const newIds = saved.filter(a => !pendingSet.has(a.id)).map(a => a.id);
  if (newIds.length > 0) return [...validIds, ...newIds];
  if (validIds.length !== pendingIds.length)
    return validIds.length === 0 ? null : validIds;
  return pendingIds;
}

/**
 * The superset id when the selection is exactly one whole superset (two or
 * more activities); otherwise null.
 */
export function getSelectedSupersetId(
  dayActivities: Activity[],
  selected: Set<string>
): string | null {
  if (selected.size < 2) return null;
  const selectedList = dayActivities.filter(a => selected.has(a.id));
  if (!selectedList.every(a => a.supersetId)) return null;
  const supersetIds = new Set(selectedList.map(a => a.supersetId));
  if (supersetIds.size !== 1) return null;
  const supersetId = selectedList[0].supersetId!;
  const allInSuperset = dayActivities.filter(a => a.supersetId === supersetId);
  if (allInSuperset.length !== selectedList.length) return null;
  return supersetId;
}

/** Toggle one activity, or a whole superset together. */
export function toggleActivitySelection(
  dayActivities: Activity[],
  selected: Set<string>,
  activityId: string
): Set<string> {
  const activity = dayActivities.find(a => a.id === activityId);
  const next = new Set(selected);
  if (activity?.supersetId) {
    const members = dayActivities.filter(
      a => a.supersetId === activity.supersetId
    );
    if (members.every(a => next.has(a.id))) {
      members.forEach(a => next.delete(a.id));
    } else {
      members.forEach(a => next.add(a.id));
    }
  } else if (next.has(activityId)) {
    next.delete(activityId);
  } else {
    next.add(activityId);
  }
  return next;
}

/**
 * Ids after moving an activity one step. A superset moves as a block, and a
 * single activity steps over a whole superset. Null when it cannot move.
 */
export function moveActivityInDay(
  dayActivities: Activity[],
  activityId: string,
  direction: 'up' | 'down'
): string[] | null {
  const activity = dayActivities.find(a => a.id === activityId);
  if (!activity) return null;

  if (activity.supersetId) {
    const memberIds = new Set(
      dayActivities
        .filter(a => a.supersetId === activity.supersetId)
        .map(a => a.id)
    );
    const indices = dayActivities
      .map((a, i) => (memberIds.has(a.id) ? i : -1))
      .filter(i => i >= 0);
    const firstIndex = Math.min(...indices);
    const lastIndex = Math.max(...indices);

    if (direction === 'up' && firstIndex === 0) return null;
    if (direction === 'down' && lastIndex === dayActivities.length - 1)
      return null;

    const reordered = [...dayActivities];
    if (direction === 'up') {
      // Move the item before the superset to after it.
      const itemToMove = reordered[firstIndex - 1];
      if (!itemToMove) return null;
      reordered.splice(firstIndex - 1, 1);
      reordered.splice(lastIndex, 0, itemToMove);
    } else {
      // Move the item after the superset to before it.
      const itemToMove = reordered[lastIndex + 1];
      if (!itemToMove) return null;
      reordered.splice(lastIndex + 1, 1);
      reordered.splice(firstIndex, 0, itemToMove);
    }
    return reordered.map(a => a.id);
  }

  const currentIndex = dayActivities.findIndex(a => a.id === activityId);
  let targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
  if (targetIndex < 0 || targetIndex >= dayActivities.length) return null;

  const targetActivity = dayActivities[targetIndex];
  if (!targetActivity) return null;

  if (targetActivity.supersetId) {
    const supersetIndices = dayActivities
      .map((a, i) => (a.supersetId === targetActivity.supersetId ? i : -1))
      .filter(i => i >= 0);
    targetIndex =
      direction === 'up'
        ? Math.min(...supersetIndices)
        : Math.max(...supersetIndices) + 1;
  }

  const reordered = [...dayActivities];
  if (targetActivity.supersetId) {
    // Step past the whole superset.
    const [movedActivity] = reordered.splice(currentIndex, 1);
    if (!movedActivity) return null;
    const adjustedTarget =
      targetIndex > currentIndex ? targetIndex - 1 : targetIndex;
    reordered.splice(adjustedTarget, 0, movedActivity);
  } else {
    [reordered[currentIndex], reordered[targetIndex]] = [
      reordered[targetIndex],
      reordered[currentIndex],
    ];
  }
  return reordered.map(a => a.id);
}

export function flattenGroupIds(groups: ActivityGroup[]): string[] {
  const ids: string[] = [];
  for (const group of groups) {
    for (const activity of group.activities) {
      ids.push(activity.id);
    }
  }
  return ids;
}

/** Where an activity sits inside its superset, in the day's current order. */
export function getSupersetPositionInfo(
  dayActivities: Activity[],
  activity: Activity
) {
  if (!activity.supersetId) return { isInSuperset: false };
  const members = dayActivities.filter(
    a => a.supersetId === activity.supersetId
  );
  const position = members.findIndex(a => a.id === activity.id);
  return {
    isInSuperset: true,
    supersetId: activity.supersetId,
    isFirstInSuperset: position === 0,
    isLastInSuperset: position === members.length - 1,
    supersetSize: members.length,
  };
}

/** The superset member before or after `activity` by superset position. */
export function getAdjacentSupersetMember(
  dayActivities: Activity[],
  activity: Activity,
  direction: 'up' | 'down'
): Activity | undefined {
  const members = dayActivities
    .filter(a => a.supersetId === activity.supersetId)
    .sort((a, b) => (a.supersetPosition || 0) - (b.supersetPosition || 0));
  const position = members.findIndex(a => a.id === activity.id);
  if (direction === 'up') return position > 0 ? members[position - 1] : undefined;
  return position < members.length - 1 ? members[position + 1] : undefined;
}

/**
 * Turn a selection into a superset. When a selected activity is already in
 * one, the other selected activities join it; otherwise a new superset is
 * made in list order.
 */
export function planSupersetFromSelection(
  dayActivities: Activity[],
  selected: Set<string>
):
  | { kind: 'add'; supersetId: string; activityIds: string[] }
  | { kind: 'create'; activityIds: string[] } {
  const selectedIds = Array.from(selected);
  const orderedIds = dayActivities
    .filter(a => selectedIds.includes(a.id))
    .map(a => a.id);
  const existing = dayActivities.find(
    a => selectedIds.includes(a.id) && a.supersetId
  );
  if (!existing) return { kind: 'create', activityIds: orderedIds };
  return {
    kind: 'add',
    supersetId: existing.supersetId!,
    activityIds: orderedIds.filter(id => {
      const activity = dayActivities.find(a => a.id === id);
      return activity && !activity.supersetId;
    }),
  };
}

/** The selected activities (in selection order) moved to `date`. */
export function moveActivitiesToDate(
  activities: Activity[],
  ids: Iterable<string>,
  date: string
): Activity[] {
  const moved: Activity[] = [];
  for (const id of ids) {
    const activity = activities.find(a => a.id === id);
    if (activity) moved.push({ ...activity, date });
  }
  return moved;
}

/** Marking incomplete also clears every set. */
export function toggleActivityCompletion(activity: Activity): Activity {
  const completed = !activity.completed;
  return {
    ...activity,
    completed,
    sets:
      !completed && activity.sets
        ? activity.sets.map(set => ({ ...set, completed: false }))
        : activity.sets,
  };
}

/** Mark superset members complete, or incomplete with every set cleared. */
export function setSupersetCompletion(
  activities: Activity[],
  completed: boolean
): Activity[] {
  return activities.map(a => ({
    ...a,
    completed,
    sets: completed ? a.sets : a.sets?.map(s => ({ ...s, completed: false })),
  }));
}

/** `<base>-<slot>-<random>`, the id shape used for copied activities. */
export function makeActivityId(base: number, slot: number | string): string {
  return `${base}-${slot}-${Math.random().toString(36).substr(2, 9)}`;
}

/** A fresh, incomplete copy outside any superset, recurrence or order. */
export function duplicateActivity(activity: Activity, date?: string): Activity {
  return {
    ...activity,
    id: makeActivityId(Date.now(), 0),
    ...(date === undefined ? {} : { date }),
    completed: false,
    sets: activity.sets?.map(set => ({ ...set, completed: false })),
    trackingFields:
      activity.trackingFields || DEFAULT_TRACKING_FIELDS[activity.type],
    supersetId: undefined,
    supersetPosition: undefined,
    recurring: undefined,
    order: undefined,
    updated_at: new Date().toISOString(),
  };
}

/** Fresh, incomplete copies sharing a new superset id; positions are kept. */
export function duplicateSuperset(activities: Activity[]): Activity[] {
  const base = Date.now();
  const supersetId = makeActivityId(base, 'ss');
  return activities.map((activity, i) => ({
    ...activity,
    id: makeActivityId(base, i),
    completed: false,
    sets: activity.sets?.map(set => ({ ...set, completed: false })),
    trackingFields:
      activity.trackingFields || DEFAULT_TRACKING_FIELDS[activity.type],
    supersetId,
    supersetPosition: activity.supersetPosition ?? i,
    recurring: undefined,
    order: undefined,
    updated_at: new Date().toISOString(),
  }));
}

/**
 * Copy a whole day to `date`: new ids, sets reset, each superset gets a new
 * id. Order and superset positions are kept.
 */
export function copyDayActivities(
  sourceActivities: Activity[],
  date: string
): Activity[] {
  const supersetIdMap = new Map<string, string>();
  return sourceActivities.map((activity, i) => {
    let supersetId: string | undefined = undefined;
    if (activity.supersetId) {
      if (!supersetIdMap.has(activity.supersetId)) {
        supersetIdMap.set(activity.supersetId, generateSupersetId());
      }
      supersetId = supersetIdMap.get(activity.supersetId);
    }
    return {
      ...activity,
      id: makeActivityId(Date.now(), i),
      date,
      completed: false,
      supersetId,
      sets: activity.sets?.map(set => ({ ...set, completed: false })),
    };
  });
}
