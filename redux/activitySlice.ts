import { createAsyncThunk, createSlice, PayloadAction } from '@reduxjs/toolkit';
import { Activity } from '../shared/activity';
import { RemoteActivity } from '../utils/activityRow';
import { loadActivities } from '../utils/storage';
import {
  generateSupersetId,
  getNextSupersetPosition,
  getSupersetActivities,
} from '../shared/supersetUtils';

interface ActivityState {
  data: Activity[];
  loading: boolean;
  error: string | null;
}

const initialState: ActivityState = {
  data: [],
  loading: false,
  error: null,
};

// Thunk to load activities from storage on app startup
export const loadActivitiesFromStorage = createAsyncThunk(
  'activities/loadFromStorage',
  async () => {
    const activities = await loadActivities();
    return activities;
  }
);

/**
 * Restores the superset rule after members leave `supersetId`: the remaining
 * members are renumbered 1..n in position order, or the superset dissolves
 * (the last member loses its superset fields) when only one remains.
 */
function repairSuperset(data: Activity[], supersetId: string, now: string) {
  const remaining = data.filter(a => a.supersetId === supersetId);

  if (remaining.length === 1) {
    const idx = data.findIndex(a => a.id === remaining[0].id);
    const { supersetId: _, supersetPosition: __, ...rest } = data[idx];
    data[idx] = { ...rest, updated_at: now };
    return;
  }

  const sorted = [...remaining].sort(
    (a, b) => (a.supersetPosition || 0) - (b.supersetPosition || 0)
  );
  sorted.forEach((act, index) => {
    const idx = data.findIndex(a => a.id === act.id);
    data[idx] = { ...data[idx], supersetPosition: index + 1, updated_at: now };
  });
}

// Treats null and undefined as equal, and compares arrays and objects by
// content, so a server row (nulls) matches the local shape (absent keys).
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b || (a == null && b == null)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) {
    return false;
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  return [...keys].every(key => sameValue(left[key], right[key]));
}

/**
 * Applies a row another client wrote to the server (from Supabase Realtime).
 * The row wins only when its updated_at is strictly newer than the local
 * copy's and its content differs (this device's own upload comes back with
 * the middleware's slightly later timestamp). A replaced copy keeps the
 * remote updated_at. Anything else leaves the state untouched, so the state
 * keeps its reference. Never synced back, and never repairs supersets: the
 * other client's edits to the remaining members arrive as their own rows.
 */
function applyRemoteRow(data: Activity[], row: RemoteActivity) {
  const { deleted_at: deletedAt, ...remote } = row;
  const remoteTime = Date.parse(remote.updated_at);
  if (!Number.isFinite(remoteTime)) return;

  const index = data.findIndex(a => a.id === remote.id);
  if (index === -1) {
    if (!deletedAt) data.push(remote);
    return;
  }
  // Same rule as syncService's merge: a local copy without updated_at is
  // older than any server version.
  const local = data[index];
  const localTime = local.updated_at ? Date.parse(local.updated_at) : 0;
  if (!(remoteTime > localTime)) return;

  if (deletedAt) {
    data.splice(index, 1);
    return;
  }
  // The row carries every field the server stores (activityFromRow). Fields
  // it lacks are local-only (restTimerEnabled, autoAdvanceSets,
  // workoutLocation): they do not count as a change and the local values are
  // kept.
  const localFields = local as unknown as Record<string, unknown>;
  const changed = Object.entries(remote).some(
    ([key, value]) =>
      key !== 'updated_at' && !sameValue(value, localFields[key])
  );
  if (!changed) return;
  const localOnly = Object.fromEntries(
    Object.entries(localFields).filter(([key]) => !(key in remote))
  );
  data[index] = { ...localOnly, ...remote };
}

const activitySlice = createSlice({
  name: 'activities',
  initialState,
  reducers: {
    applyCoachCalendarPatch(
      state,
      action: PayloadAction<{ remove: string[]; upsert: Activity[] }>
    ) {
      const removed = new Set(action.payload.remove);
      const now = new Date().toISOString();
      const updated = new Map(
        action.payload.upsert.map(activity => [
          activity.id,
          { ...activity, updated_at: now },
        ])
      );
      // Supersets an activity leaves, by removal or by an upsert that clears
      // or changes its supersetId. A group moved together stays intact.
      const leftSupersets = new Set<string>();
      for (const activity of state.data) {
        if (!activity.supersetId) continue;
        const replacement = updated.get(activity.id);
        if (
          replacement
            ? replacement.supersetId !== activity.supersetId
            : removed.has(activity.id)
        ) {
          leftSupersets.add(activity.supersetId);
        }
      }
      state.data = state.data.flatMap(activity => {
        const replacement = updated.get(activity.id);
        if (replacement) {
          updated.delete(activity.id);
          return [replacement];
        }
        return removed.has(activity.id) ? [] : [activity];
      });
      state.data.push(...updated.values());
      for (const supersetId of leftSupersets) {
        repairSuperset(state.data, supersetId, now);
      }
    },
    addActivity(state, action: PayloadAction<Activity>) {
      const activityWithTimestamp = {
        ...action.payload,
        updated_at: new Date().toISOString(),
      };
      state.data.push(activityWithTimestamp);
    },
    updateActivity(state, action: PayloadAction<Activity>) {
      const index = state.data.findIndex(a => a.id === action.payload.id);
      if (index !== -1) {
        state.data[index] = {
          ...action.payload,
          updated_at: new Date().toISOString(),
        };
      }
    },
    batchUpdateActivities(state, action: PayloadAction<Activity[]>) {
      const now = new Date().toISOString();
      for (const updated of action.payload) {
        const index = state.data.findIndex(a => a.id === updated.id);
        if (index !== -1) {
          state.data[index] = { ...updated, updated_at: now };
        }
      }
    },
    /** Applies one remote row; see applyRemoteRow. */
    applyRemoteActivity(state, action: PayloadAction<RemoteActivity>) {
      applyRemoteRow(state.data, action.payload);
    },
    /** Applies a burst of remote rows in order, as one state update. */
    applyRemoteActivities(state, action: PayloadAction<RemoteActivity[]>) {
      for (const row of action.payload) applyRemoteRow(state.data, row);
    },
    deleteActivity(state, action: PayloadAction<string>) {
      const activityToDelete = state.data.find(a => a.id === action.payload);
      const supersetId = activityToDelete?.supersetId;

      state.data = state.data.filter(a => a.id !== action.payload);

      // Handle superset cleanup if the deleted activity was in a superset
      if (supersetId) {
        repairSuperset(state.data, supersetId, new Date().toISOString());
      }
    },
    deleteActivitiesForDate(state, action: PayloadAction<string>) {
      state.data = state.data.filter(a => a.date !== action.payload);
    },
    setActivities(state, action: PayloadAction<Activity[]>) {
      state.data = action.payload;
    },
    markAllActivitiesCompleteForWeek(state, action: PayloadAction<string[]>) {
      const weekDates = action.payload;
      const now = new Date().toISOString();
      state.data = state.data.map(activity =>
        weekDates.includes(activity.date)
          ? { ...activity, completed: true, updated_at: now }
          : activity
      );
    },
    markAllActivitiesIncompleteForWeek(state, action: PayloadAction<string[]>) {
      const weekDates = action.payload;
      const now = new Date().toISOString();
      state.data = state.data.map(activity =>
        weekDates.includes(activity.date)
          ? { ...activity, completed: false, updated_at: now }
          : activity
      );
    },
    clearAllActivities(state) {
      state.data = [];
    },
    reorderActivities(
      state,
      action: PayloadAction<{ date: string; orderedIds: string[] }>
    ) {
      const { orderedIds } = action.payload;
      const now = new Date().toISOString();

      // Update order for each activity based on position in orderedIds array
      orderedIds.forEach((id, index) => {
        const activityIndex = state.data.findIndex(a => a.id === id);
        if (activityIndex !== -1) {
          state.data[activityIndex] = {
            ...state.data[activityIndex],
            order: index,
            updated_at: now,
          };
        }
      });
    },
    createSuperset(state, action: PayloadAction<{ activityIds: string[] }>) {
      // Resolve ids first: unknown and repeated ids must not count toward
      // the two-member minimum or leave gaps in the positions.
      const indices = [...new Set(action.payload.activityIds)]
        .map(id => state.data.findIndex(a => a.id === id))
        .filter(index => index !== -1);
      if (indices.length < 2) return;

      const supersetId = generateSupersetId();
      const now = new Date().toISOString();
      const oldSupersetIds = new Set<string>();

      indices.forEach((activityIndex, index) => {
        const oldSupersetId = state.data[activityIndex].supersetId;
        if (oldSupersetId) oldSupersetIds.add(oldSupersetId);
        state.data[activityIndex] = {
          ...state.data[activityIndex],
          supersetId,
          supersetPosition: index + 1,
          updated_at: now,
        };
      });
      for (const oldSupersetId of oldSupersetIds) {
        repairSuperset(state.data, oldSupersetId, now);
      }
    },
    addToSuperset(
      state,
      action: PayloadAction<{ supersetId: string; activityId: string }>
    ) {
      const { supersetId, activityId } = action.payload;
      const now = new Date().toISOString();

      // Get existing activities in the superset
      const existingActivities = getSupersetActivities(state.data, supersetId);
      const nextPosition = getNextSupersetPosition(existingActivities);

      const activityIndex = state.data.findIndex(a => a.id === activityId);
      if (activityIndex !== -1) {
        const oldSupersetId = state.data[activityIndex].supersetId;
        state.data[activityIndex] = {
          ...state.data[activityIndex],
          supersetId,
          supersetPosition: nextPosition,
          updated_at: now,
        };
        if (oldSupersetId && oldSupersetId !== supersetId) {
          repairSuperset(state.data, oldSupersetId, now);
        }
      }
    },
    removeFromSuperset(state, action: PayloadAction<string>) {
      const activityId = action.payload;
      const now = new Date().toISOString();

      const activity = state.data.find(a => a.id === activityId);
      if (!activity?.supersetId) return;

      const supersetId = activity.supersetId;

      // Remove this activity from the superset
      const activityIndex = state.data.findIndex(a => a.id === activityId);
      if (activityIndex !== -1) {
        const {
          supersetId: _,
          supersetPosition: __,
          ...rest
        } = state.data[activityIndex];
        state.data[activityIndex] = {
          ...rest,
          updated_at: now,
        };
      }

      // Re-number the remaining activities, or break a superset of one
      repairSuperset(state.data, supersetId, now);
    },
    breakSuperset(state, action: PayloadAction<string>) {
      const supersetId = action.payload;
      const now = new Date().toISOString();

      state.data.forEach((activity, index) => {
        if (activity.supersetId === supersetId) {
          const { supersetId: _, supersetPosition: __, ...rest } = activity;
          state.data[index] = {
            ...rest,
            updated_at: now,
          };
        }
      });
    },
    swapSupersetOrder(
      state,
      action: PayloadAction<{ supersetId: string; id1: string; id2: string }>
    ) {
      const { supersetId, id1, id2 } = action.payload;
      const now = new Date().toISOString();

      const idx1 = state.data.findIndex(a => a.id === id1);
      const idx2 = state.data.findIndex(a => a.id === id2);

      if (idx1 !== -1 && idx2 !== -1) {
        const pos1 = state.data[idx1].supersetPosition;
        const pos2 = state.data[idx2].supersetPosition;

        state.data[idx1] = {
          ...state.data[idx1],
          supersetPosition: pos2,
          updated_at: now,
        };
        state.data[idx2] = {
          ...state.data[idx2],
          supersetPosition: pos1,
          updated_at: now,
        };
      }
    },
  },
  extraReducers: builder => {
    builder
      .addCase(loadActivitiesFromStorage.pending, state => {
        state.loading = true;
        state.error = null;
      })
      .addCase(loadActivitiesFromStorage.fulfilled, (state, action) => {
        state.loading = false;
        state.data = action.payload;
      })
      .addCase(loadActivitiesFromStorage.rejected, (state, action) => {
        state.loading = false;
        state.error = action.error.message || 'Failed to load activities';
      });
  },
});

export const {
  addActivity,
  updateActivity,
  batchUpdateActivities,
  applyCoachCalendarPatch,
  applyRemoteActivity,
  applyRemoteActivities,
  deleteActivity,
  setActivities,
  deleteActivitiesForDate,
  markAllActivitiesCompleteForWeek,
  markAllActivitiesIncompleteForWeek,
  clearAllActivities,
  reorderActivities,
  createSuperset,
  addToSuperset,
  removeFromSuperset,
  breakSuperset,
  swapSupersetOrder,
} = activitySlice.actions;
export default activitySlice.reducer;
