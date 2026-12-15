import { Middleware, UnknownAction } from '@reduxjs/toolkit';
import {
  addManyToPendingSync,
  flushPendingSync,
} from '../services/syncService';
import { Activity } from '../types/activity';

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

// Activity action types to sync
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
    const enqueueForSync = (activity: Activity, deleted = false) => {
      const now = new Date().toISOString();
      queued.push({
        ...activity,
        updated_at: now,
        deleted_at: deleted ? now : undefined,
      });
    };

    // The other members of the superset `activityId` belonged to before this
    // action. Their post-reducer versions are returned, so renumbered or
    // dissolved members upload their new state, and an activity the action
    // deleted is never returned (it is absent from `state`).
    const formerSupersetMates = (activityId: string): Activity[] => {
      const previousActivities = previousState.activities.data as Activity[];
      const supersetId = previousActivities.find(
        a => a.id === activityId
      )?.supersetId;
      if (!supersetId) return [];
      const mateIds = new Set(
        previousActivities
          .filter(a => a.supersetId === supersetId && a.id !== activityId)
          .map(a => a.id)
      );
      return (state.activities.data as Activity[]).filter(a =>
        mateIds.has(a.id)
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
        const activity = action.payload as Activity;
        enqueueForSync(activity);
      } else if (action.type === 'activities/batchUpdateActivities') {
        const updatedActivities = action.payload as Activity[];
        for (const activity of updatedActivities) {
          enqueueForSync(activity);
        }
      } else if (action.type === 'activities/applyCoachCalendarPatch') {
        const { remove, upsert } = action.payload as {
          remove: string[];
          upsert: Activity[];
        };
        const removed = new Set(remove);
        for (const activity of previousState.activities.data as Activity[]) {
          if (removed.has(activity.id)) enqueueForSync(activity, true);
        }
        for (const activity of upsert) enqueueForSync(activity);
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
        for (const survivor of formerSupersetMates(activityId)) {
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
        for (const survivor of formerSupersetMates(activityId)) {
          enqueueForSync(survivor);
        }
      } else if (action.type === 'activities/breakSuperset') {
        // Sync all activities that were in the superset
        const activities = state.activities.data as Activity[];
        // Find activities that just had their superset cleared
        // (they won't have supersetId anymore but were just updated)
        const recentlyUpdated = activities.filter(
          a =>
            a.updated_at &&
            new Date().getTime() - new Date(a.updated_at).getTime() < 1000
        );
        for (const activity of recentlyUpdated) {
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
