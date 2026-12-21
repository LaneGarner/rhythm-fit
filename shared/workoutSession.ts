import { Activity, DEFAULT_TRACKING_FIELDS } from './activity';
import {
  groupActivitiesWithSupersets,
  getSupersetActivities,
  getSupersetNames,
  isActivityComplete,
} from './supersetUtils';

export interface SessionItem {
  id: string;
  activityIds: string[];
  label: string;
  route: 'ActivityExecution' | 'SupersetExecution';
  params: { activityId?: string; supersetId?: string };
}
export interface WorkoutSession {
  version: 1;
  date: string;
  items: SessionItem[];
  index: number;
  restDuration: number;
  rest?: { remaining: number; endsAt?: number };
}

export type WorkoutRest = NonNullable<WorkoutSession['rest']>;

/** Rest length for a new session when no countdown target is set. */
export const DEFAULT_REST_SECONDS = 120;

export function workoutSessionStorageKey(userId?: string | null): string {
  return `rhythm_workout_session_v1:${userId || 'local'}`;
}

export function createWorkoutSession(
  date: string,
  items: SessionItem[],
  targetSeconds: number
): WorkoutSession {
  return {
    version: 1,
    date,
    items,
    index: 0,
    restDuration: targetSeconds > 0 ? targetSeconds : DEFAULT_REST_SECONDS,
  };
}

/** Start a running rest of `seconds` at `now`. */
export function withRest(
  session: WorkoutSession,
  seconds: number,
  now: number
): WorkoutSession {
  return {
    ...session,
    rest: { remaining: seconds, endsAt: now + seconds * 1000 },
  };
}

/** Seconds left on a saved rest: to its deadline, or the paused remainder. */
export function restRemaining(rest: WorkoutRest, now: number): number {
  return rest.endsAt
    ? Math.max(0, Math.ceil((rest.endsAt - now) / 1000))
    : rest.remaining;
}

/**
 * The rest to save for the current timer: a deadline while it runs, the
 * remainder while paused, or none once it is not a rest or has finished.
 */
export function restFromTimer(
  timer: { isRest?: boolean; isRunning: boolean },
  seconds: number,
  now: number
): WorkoutRest | undefined {
  return timer.isRest && seconds > 0
    ? {
        remaining: seconds,
        ...(timer.isRunning ? { endsAt: now + seconds * 1000 } : {}),
      }
    : undefined;
}

/**
 * Whether an edited idle countdown target should become the session's rest
 * duration. A restored remainder or finished countdown never does.
 */
export function shouldAdoptRestDuration(
  session: WorkoutSession,
  timer: {
    isRunning: boolean;
    activityCountdown?: unknown;
    mode: string;
    targetSeconds: number;
  },
  seconds: number
): boolean {
  return (
    !session.rest &&
    !timer.isRunning &&
    !timer.activityCountdown &&
    timer.mode === 'countDown' &&
    timer.targetSeconds > 0 &&
    seconds === timer.targetSeconds &&
    session.restDuration !== timer.targetSeconds
  );
}

/**
 * Move the current item to the end. `nextIndex` is the next open item before
 * the move (see nextSessionIndex); it shifts down by one.
 */
export function skipCurrentItem(
  session: WorkoutSession,
  nextIndex: number
): WorkoutSession {
  const items = [...session.items];
  const [skipped] = items.splice(session.index, 1);
  items.push(skipped);
  return { ...session, items, index: nextIndex - 1 };
}

export function buildSessionItems(
  activities: Activity[],
  date: string,
  includeCompleted = false
): SessionItem[] {
  const day = activities
    .filter(activity => activity.date === date)
    .sort(
      (a, b) =>
        (a.order ?? Number.MAX_SAFE_INTEGER) -
        (b.order ?? Number.MAX_SAFE_INTEGER)
    );
  return groupActivitiesWithSupersets(day)
    .filter(group => includeCompleted || !group.activities.every(isActivityComplete))
    .map(group => ({
      id: group.supersetId || group.activities[0].id,
      activityIds: group.activities.map(activity => activity.id),
      label: getSupersetNames(group.activities),
      route:
        group.type === 'superset' ? 'SupersetExecution' : 'ActivityExecution',
      params:
        group.type === 'superset'
          ? { supersetId: group.supersetId }
          : { activityId: group.activities[0].id },
    }));
}

export function nextSessionIndex(
  session: WorkoutSession,
  activities: Activity[],
  start = session.index + 1
): number {
  for (let index = start; index < session.items.length; index++) {
    const records = activities.filter(activity =>
      session.items[index].activityIds.includes(activity.id)
    );
    if (records.some(activity => !isActivityComplete(activity))) return index;
  }
  return -1;
}

function sameItem(a: SessionItem, b: SessionItem): boolean {
  return (
    a.id === b.id &&
    a.label === b.label &&
    a.route === b.route &&
    a.params.activityId === b.params.activityId &&
    a.params.supersetId === b.params.supersetId &&
    a.activityIds.length === b.activityIds.length &&
    a.activityIds.every((id, index) => id === b.activityIds[index])
  );
}

/**
 * Brings a session in line with the latest activities without changing its
 * order (only Skip reorders a session). Items keep their place; labels and
 * members follow edits; activities deleted or moved off the session date
 * drop out; a split or dissolved superset is replaced in place by its
 * surviving activities in day order; an activity that left a superset stays
 * in the session right after it. Activities never in the session are not
 * added. The cursor stays on the same logical item: a replaced current item
 * moves to its first open replacement, and a removed one to the next open
 * item (the session ends when none is left, as advancing would). Returns the
 * same session object when nothing changed.
 */
export function reconcileSession(
  session: WorkoutSession,
  activities: Activity[]
): WorkoutSession | null {
  const day = activities.filter(activity => activity.date === session.date);
  const byId = new Map(day.map(activity => [activity.id, activity]));
  const dayOrder = (a: Activity, b: Activity) =>
    (a.order ?? Number.MAX_SAFE_INTEGER) -
      (b.order ?? Number.MAX_SAFE_INTEGER) || a.id.localeCompare(b.id);
  const groupItem = (key: string): SessionItem | null => {
    const members = getSupersetActivities(day, key);
    if (members.length)
      return {
        id: key,
        activityIds: members.map(activity => activity.id),
        label: getSupersetNames(members),
        route: 'SupersetExecution',
        params: { supersetId: key },
      };
    const activity = byId.get(key);
    return activity
      ? {
          id: key,
          activityIds: [key],
          label: getSupersetNames([activity]),
          route: 'ActivityExecution',
          params: { activityId: key },
        }
      : null;
  };

  const itemIds = new Set(session.items.map(item => item.id));
  const items: SessionItem[] = [];
  const origins: number[] = [];
  session.items.forEach((item, origin) => {
    const keys: string[] = [];
    if (
      item.route === 'SupersetExecution' &&
      getSupersetActivities(day, item.id).length
    )
      keys.push(item.id);
    const survivors = item.activityIds
      .flatMap(id => byId.get(id) ?? [])
      .sort(dayOrder);
    for (const activity of survivors) {
      const key = activity.supersetId || activity.id;
      // An activity that joined another session item continues there.
      if (keys.includes(key) || (key !== item.id && itemIds.has(key))) continue;
      keys.push(key);
    }
    for (const key of keys) {
      if (items.some(existing => existing.id === key)) continue;
      const next = groupItem(key);
      if (!next) continue;
      items.push(next);
      origins.push(origin);
    }
  });
  if (!items.length) return null;

  const current = session.items[session.index];
  const isOpen = (item: SessionItem) =>
    item.activityIds.some(id => {
      const activity = byId.get(id);
      return activity !== undefined && !isActivityComplete(activity);
    });
  let candidates = items.filter((_, index) => origins[index] === session.index);
  if (!candidates.length)
    candidates = items.filter(item =>
      item.activityIds.some(id => current.activityIds.includes(id))
    );
  let index: number;
  let rest = session.rest;
  if (candidates.length) {
    const target =
      candidates.find(item => item.id === current.id) ??
      candidates.find(isOpen) ??
      candidates[candidates.length - 1];
    index = items.indexOf(target);
  } else {
    const after = origins.findIndex(origin => origin > session.index);
    index = nextSessionIndex(
      { ...session, items },
      activities,
      after < 0 ? items.length : after
    );
    if (index < 0) return null;
    rest = undefined;
  }

  if (
    index === session.index &&
    rest === session.rest &&
    items.length === session.items.length &&
    items.every((item, position) => sameItem(item, session.items[position]))
  )
    return session;
  const { rest: _, ...base } = session;
  return { ...base, items, index, ...(rest ? { rest } : {}) };
}

export function getUpcomingActivities(
  items: SessionItem[],
  currentIndex: number,
  activities: Activity[]
): Activity[] {
  const byId = new Map(activities.map(activity => [activity.id, activity]));

  if (currentIndex < 0) return [];
  for (const item of items.slice(currentIndex + 1)) {
    const upcoming = item.activityIds.flatMap(id => {
      const activity = byId.get(id);
      return activity &&
        !isActivityComplete(activity)
        ? [activity]
        : [];
    });
    if (upcoming.length) return upcoming;
  }
  return [];
}

export function summarizeUpcomingSets(activity: Activity): string {
  const fields = activity.trackingFields || DEFAULT_TRACKING_FIELDS[activity.type];
  const groups: { targets: string; count: number }[] = [];

  for (const set of activity.sets || []) {
    if (set.completed) continue;
    const values = {
      reps: set.reps ? `${set.reps} reps` : '',
      weight: set.weight ? `${set.weight} lbs` : '',
      time: set.time ? `${Math.floor(set.time / 60)}:${String(set.time % 60).padStart(2, '0')}` : '',
      distance: set.distance ? `${set.distance} mi` : '',
      band: set.band ? `${set.band} band` : '',
    };
    const targets = fields.map(field => values[field]).filter(Boolean).join(' · ');
    const previous = groups[groups.length - 1];
    if (previous?.targets === targets) previous.count++;
    else groups.push({ targets, count: 1 });
  }

  return groups.map(({ count, targets }) =>
    [`${count} ${count === 1 ? 'set' : 'sets'}`, targets].filter(Boolean).join(' · ')
  ).join(' / ');
}

export function parseWorkoutSession(
  value: string | null
): WorkoutSession | null {
  try {
    const session = JSON.parse(value || 'null');
    if (
      session?.version !== 1 ||
      typeof session.date !== 'string' ||
      !Array.isArray(session.items) ||
      !Number.isInteger(session.index) ||
      session.index < 0 ||
      session.index >= session.items.length ||
      !Number.isFinite(session.restDuration) ||
      session.restDuration <= 0 ||
      session.items.some(
        (item: SessionItem) =>
          !item ||
          typeof item.id !== 'string' ||
          typeof item.label !== 'string' ||
          !Array.isArray(item.activityIds) ||
          !item.activityIds.length ||
          item.activityIds.some(id => typeof id !== 'string') ||
          !item.params ||
          (item.route !== 'ActivityExecution' &&
            item.route !== 'SupersetExecution') ||
          (item.route === 'ActivityExecution'
            ? typeof item.params.activityId !== 'string'
            : typeof item.params.supersetId !== 'string')
      ) ||
      (session.rest &&
        (!Number.isFinite(session.rest.remaining) ||
          session.rest.remaining < 0 ||
          (session.rest.endsAt !== undefined &&
            !Number.isFinite(session.rest.endsAt))))
    )
      return null;
    return session;
  } catch {
    return null;
  }
}
