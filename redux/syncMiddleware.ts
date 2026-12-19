import { Middleware, UnknownAction } from '@reduxjs/toolkit';
import {
  addManyToPendingSync,
  flushPendingSync,
} from '../services/syncService';
import { Activity } from '../shared/activity';

// Type guard for actions with payload
interface ActionWithPayload<T = unknown> extends UnknownAction {
  payload: T;
}

// Auth token storage - set from AuthContext
let authToken: string | null = null;
let isConfigured = false;
let autoSyncTimer: ReturnType<typeof setTimeout> | null = null;
let retryDelayMs = 1000;
let retryAttempts = 0;

const AUTO_SYNC_DEBOUNCE_MS = 750;
const AUTO_SYNC_MAX_RETRY_MS = 60_000;
const AUTO_SYNC_MAX_RETRIES = 5;

function clearAutoSyncTimer() {
  if (autoSyncTimer) {
    clearTimeout(autoSyncTimer);
    autoSyncTimer = null;
  }
}

function scheduleAutoSync(delayMs = AUTO_SYNC_DEBOUNCE_MS, isRetry = false) {
  if (!isRetry) {
    retryDelayMs = 1000;
    retryAttempts = 0;
  }

  clearAutoSyncTimer();
  autoSyncTimer = setTimeout(async () => {
    autoSyncTimer = null;
    const token = authToken;
    if (!token || !isConfigured) return;

    const drained = await flushPendingSync(token);
    if (drained) {
      retryDelayMs = 1000;
      retryAttempts = 0;
      return;
    }

    if (retryAttempts >= AUTO_SYNC_MAX_RETRIES) return;

    const nextDelay = retryDelayMs;
    retryAttempts += 1;
    retryDelayMs = Math.min(retryDelayMs * 2, AUTO_SYNC_MAX_RETRY_MS);
    scheduleAutoSync(nextDelay, true);
  }, delayMs);
}

export function setSyncAuth(token: string | null, configured: boolean) {
  const authChanged = authToken !== token;
  authToken = token;
  isConfigured = configured;

  if (authChanged) {
    retryDelayMs = 1000;
    retryAttempts = 0;
  }
  if (!token || !configured) clearAutoSyncTimer();
}

// Activity action types to sync. 'activities/applyRemoteActivity' and
// 'activities/applyRemoteActivities' are left out on purpose: they apply rows
// that are already on the server (from Realtime), so uploading them would
// only echo them back.
const SYNC_ACTIONS = [
  'activities/addActivity',
  'activities/updateActivity',
  'activities/batchUpdateActivities',
  'activities/applyCoachCalendarPatch',
  'activities/deleteActivity',
  'activities/deleteActivitiesForDate',
  'activities/markAllActivitiesCompleteForWeek',
  'activities/markAllActivitiesIncompleteForWeek',
  'activities/reorderActivities',
  'activities/createSuperset',
  'activities/addToSuperset',
  'activities/removeFromSuperset',
  'activities/breakSuperset',
  'activities/swapSupersetOrder',
];

export const syncMiddleware: Middleware = store => next => unknownAction => {
  const previousState = store.getState();

  // Always let the action pass through first (local update)
  const result = next(unknownAction);
  const action = unknownAction as ActionWithPayload;

  // Then sync in background if authenticated
  if (SYNC_ACTIONS.includes(action.type) && authToken && isConfigured) {
    const state = store.getState();

    const queued: (Activity & { updated_at: string; deleted_at?: string })[] =
      [];
    // An activity is queued at most once per batch, and a deletion always
    // wins: a live entry or tombstone after a tombstone is dropped, and
    // otherwise the first entry wins. The branch where a tombstone replaces
    // an earlier live entry for the same id (in place) is defensive: no
    // current action queues a live entry before a tombstone for one id.
    const queuedIndex = new Map<string, number>();
    const enqueueForSync = (activity: Activity, deleted = false) => {
      const index = queuedIndex.get(activity.id);
      if (index !== undefined && (!deleted || queued[index].deleted_at)) {
        return;
      }
      const now = new Date().toISOString();
      const entry = {
        ...activity,
        updated_at: now,
        deleted_at: deleted ? now : undefined,
      };
      if (index === undefined) {
        queuedIndex.set(activity.id, queued.length);
        queued.push(entry);
      } else {
        queued[index] = entry;
      }
    };

    // The post-reducer version of each id still in state, once per id, in
    // state order. Ids the action deleted (or that never existed) are absent.
    const storedActivities = (ids: Iterable<string>): Activity[] => {
      const wanted = new Set(ids);
      return (state.activities.data as Activity[]).filter(a =>
        wanted.has(a.id)
      );
    };
    // The post-reducer versions of the activities that had `supersetId`
    // before this action.
    const previousSupersetMembers = (supersetId: string): Activity[] =>
      storedActivities(
        (previousState.activities.data as Activity[])
          .filter(a => a.supersetId === supersetId)
          .map(a => a.id)
      );

    // The other members of the supersets that `activityIds` left in this
    // action (deleted, or now in no or another superset). Their post-reducer
    // versions are returned, so renumbered or dissolved members upload their
    // new state, and an activity the action deleted is never returned (it is
    // absent from `state`).
    const formerSupersetMates = (activityIds: Iterable<string>): Activity[] => {
      const ids = new Set(activityIds);
      const previous = previousState.activities.data as Activity[];
      const current = new Map(
        (state.activities.data as Activity[]).map(a => [a.id, a])
      );
      const leftSupersets = new Set<string>();
      for (const a of previous) {
        if (
          ids.has(a.id) &&
          a.supersetId &&
          current.get(a.id)?.supersetId !== a.supersetId
        ) {
          leftSupersets.add(a.supersetId);
        }
      }
      return storedActivities(
        previous
          .filter(
            a =>
              !ids.has(a.id) &&
              a.supersetId !== undefined &&
              leftSupersets.has(a.supersetId)
          )
          .map(a => a.id)
      );
    };

    // The superset reducers return early when nothing changes. Queuing then
    // would only stamp a fresh updated_at that can overwrite a newer edit
    // from another device.
    const unchanged = previousState.activities.data === state.activities.data;

    // Build the batch synchronously and hand it to the queue in this same
    // tick. The queue lock serves callers in call order, so batches land in
    // dispatch order however many entries each action adds.
    try {
      if (action.type === 'activities/addActivity') {
        const activity = action.payload as Activity;
        enqueueForSync(activity);
      } else if (action.type === 'activities/updateActivity') {
        // Queue what the reducer stored. An update of a deleted or unknown
        // activity is ignored by the reducer and must not queue a live copy
        // that would replace its tombstone.
        const { id } = action.payload as Activity;
        for (const activity of storedActivities([id])) {
          enqueueForSync(activity);
        }
      } else if (action.type === 'activities/batchUpdateActivities') {
        const updatedActivities = action.payload as Activity[];
        for (const activity of storedActivities(
          updatedActivities.map(a => a.id)
        )) {
          enqueueForSync(activity);
        }
      } else if (action.type === 'activities/applyCoachCalendarPatch') {
        const { remove, upsert } = action.payload as {
          remove: string[];
          upsert: Activity[];
        };
        // Tombstone only what the reducer removed. An id that is also
        // upserted stays in state, and its live copy must be queued instead.
        const kept = new Set(storedActivities(remove).map(a => a.id));
        const removed = new Set(remove.filter(id => !kept.has(id)));
        for (const activity of previousState.activities.data as Activity[]) {
          if (removed.has(activity.id)) enqueueForSync(activity, true);
        }
        const upsertIds = upsert.map(a => a.id);
        for (const activity of storedActivities(upsertIds)) {
          enqueueForSync(activity);
        }
        // The reducer renumbers or dissolves the supersets activities left.
        for (const survivor of formerSupersetMates([...remove, ...upsertIds])) {
          enqueueForSync(survivor);
        }
      } else if (action.type === 'activities/deleteActivity') {
        const activityId = action.payload as string;
        const previousActivities = previousState.activities.data as Activity[];
        const previousActivity = previousActivities.find(
          a => a.id === activityId
        );
        const deletedActivity: Activity = previousActivity || {
          id: activityId,
          date: '',
          type: 'other',
          name: '',
          completed: false,
        };
        enqueueForSync(deletedActivity, true);
        // The reducer renumbers or dissolves the surviving members.
        for (const survivor of formerSupersetMates([activityId])) {
          enqueueForSync(survivor);
        }
      } else if (action.type === 'activities/deleteActivitiesForDate') {
        const deletedDate = action.payload as string;
        const previousActivities = previousState.activities.data as Activity[];
        const deletedActivities = previousActivities.filter(
          a => a.date === deletedDate
        );
        for (const activity of deletedActivities) {
          enqueueForSync(activity, true);
        }
      } else if (
        action.type === 'activities/markAllActivitiesCompleteForWeek' ||
        action.type === 'activities/markAllActivitiesIncompleteForWeek'
      ) {
        const weekDates = action.payload as string[];
        const activities = state.activities.data as Activity[];
        const affectedActivities = activities.filter(a =>
          weekDates.includes(a.date)
        );
        for (const activity of affectedActivities) {
          enqueueForSync(activity);
        }
      } else if (action.type === 'activities/reorderActivities') {
        const { orderedIds } = action.payload as {
          date: string;
          orderedIds: string[];
        };
        const activities = state.activities.data as Activity[];
        for (const id of orderedIds) {
          const activity = activities.find(a => a.id === id);
          if (activity) {
            enqueueForSync(activity);
          }
        }
      } else if (action.type === 'activities/createSuperset') {
        if (unchanged) return result;
        // Sync all activities that were added to the superset
        const { activityIds } = action.payload as { activityIds: string[] };
        const activities = state.activities.data as Activity[];
        // A repeated id must be queued once.
        for (const id of new Set(activityIds)) {
          const activity = activities.find(a => a.id === id);
          if (activity) {
            enqueueForSync(activity);
          }
        }
        // The reducer renumbers or dissolves the members' old supersets.
        for (const survivor of formerSupersetMates(activityIds)) {
          enqueueForSync(survivor);
        }
      } else if (action.type === 'activities/addToSuperset') {
        if (unchanged) return result;
        // Sync the activity that was added
        const { activityId } = action.payload as {
          supersetId: string;
          activityId: string;
        };
        const activities = state.activities.data as Activity[];
        const activity = activities.find(a => a.id === activityId);
        if (activity) {
          enqueueForSync(activity);
        }
        // The reducer renumbers or dissolves the activity's old superset.
        for (const survivor of formerSupersetMates([activityId])) {
          enqueueForSync(survivor);
        }
      } else if (action.type === 'activities/removeFromSuperset') {
        if (unchanged) return result;
        // Sync the removed activity and any remaining superset activities
        const activityId = action.payload as string;
        const activities = state.activities.data as Activity[];
        const activity = activities.find(a => a.id === activityId);
        if (activity) {
          enqueueForSync(activity);
        }
        // The reducer renumbers the remaining members, or dissolves a pair.
        for (const survivor of formerSupersetMates([activityId])) {
          enqueueForSync(survivor);
        }
      } else if (action.type === 'activities/breakSuperset') {
        // Sync exactly the activities that were in the superset, with the
        // superset fields the reducer cleared. An unknown id queues nothing.
        const supersetId = action.payload as string;
        for (const activity of previousSupersetMembers(supersetId)) {
          enqueueForSync(activity);
        }
      } else if (action.type === 'activities/swapSupersetOrder') {
        if (unchanged) return result;
        // Sync both swapped activities
        const { id1, id2 } = action.payload as {
          supersetId: string;
          id1: string;
          id2: string;
        };
        const activities = state.activities.data as Activity[];
        const activity1 = activities.find(a => a.id === id1);
        const activity2 = activities.find(a => a.id === id2);
        if (activity1) enqueueForSync(activity1);
        if (activity2) enqueueForSync(activity2);
      }

      // Nothing to upload, so there is nothing to write or flush.
      if (queued.length === 0) return result;

      // Fire and forget - don't block the UI. Upload shortly after the burst
      // of activity changes settles. This keeps the server (and Daily Brief)
      // current without issuing one request per Redux action.
      addManyToPendingSync(queued)
        .then(() => scheduleAutoSync())
        .catch(err => {
          console.error('Background sync failed:', err);
        });
    } catch (err) {
      console.error('Background sync failed:', err);
    }
  }

  return result;
};
