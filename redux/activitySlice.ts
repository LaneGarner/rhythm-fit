import { createAsyncThunk, createSlice, PayloadAction } from '@reduxjs/toolkit';
import { Activity } from '../types/activity';
import { loadActivities } from '../utils/storage';
import {
  generateSupersetId,
  getNextSupersetPosition,
  getSupersetActivities,
} from '../utils/supersetUtils';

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

const activitySlice = createSlice({
  name: 'activities',
  initialState,
  reducers: {
    applyCoachCalendarPatch(state, action: PayloadAction<{ remove: string[]; upsert: Activity[] }>) {
      const removed = new Set(action.payload.remove);
      const now = new Date().toISOString();
      const updated = new Map(action.payload.upsert.map(activity => [
        activity.id, { ...activity, updated_at: now },
      ]));
      state.data = state.data.flatMap(activity => {
        const replacement = updated.get(activity.id);
        if (replacement) {
          updated.delete(activity.id);
          return [replacement];
        }
        return removed.has(activity.id) ? [] : [activity];
      });
      state.data.push(...updated.values());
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
    deleteActivity(state, action: PayloadAction<string>) {
      const activityToDelete = state.data.find(a => a.id === action.payload);
      const supersetId = activityToDelete?.supersetId;

      state.data = state.data.filter(a => a.id !== action.payload);

      // Handle superset cleanup if the deleted activity was in a superset
      if (supersetId) {
        const now = new Date().toISOString();
        const remainingInSuperset = state.data.filter(
          a => a.supersetId === supersetId
        );

        if (remainingInSuperset.length === 1) {
          // Only one activity left - break the superset
          const lastIdx = state.data.findIndex(
            a => a.id === remainingInSuperset[0].id
          );
          if (lastIdx !== -1) {
            const {
              supersetId: _,
              supersetPosition: __,
              ...rest
            } = state.data[lastIdx];
            state.data[lastIdx] = { ...rest, updated_at: now };
          }
        } else if (remainingInSuperset.length > 1) {
          // Re-number positions
          const sorted = [...remainingInSuperset].sort(
            (a, b) => (a.supersetPosition || 0) - (b.supersetPosition || 0)
          );
          sorted.forEach((act, index) => {
            const idx = state.data.findIndex(a => a.id === act.id);
            if (idx !== -1) {
              state.data[idx] = {
                ...state.data[idx],
                supersetPosition: index + 1,
                updated_at: now,
              };
            }
          });
        }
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

      indices.forEach((activityIndex, index) => {
        state.data[activityIndex] = {
          ...state.data[activityIndex],
          supersetId,
          supersetPosition: index + 1,
          updated_at: now,
        };
      });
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
        state.data[activityIndex] = {
          ...state.data[activityIndex],
          supersetId,
          supersetPosition: nextPosition,
          updated_at: now,
        };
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

      // Check remaining activities in the superset
      const remainingActivities = state.data.filter(
        a => a.supersetId === supersetId
      );

      // If only one activity remains, break the superset
      if (remainingActivities.length === 1) {
        const lastActivityIndex = state.data.findIndex(
          a => a.id === remainingActivities[0].id
        );
        if (lastActivityIndex !== -1) {
          const {
            supersetId: _,
            supersetPosition: __,
            ...rest
          } = state.data[lastActivityIndex];
          state.data[lastActivityIndex] = {
            ...rest,
            updated_at: now,
          };
        }
      } else {
        // Re-number positions for remaining activities
        const sorted = [...remainingActivities].sort(
          (a, b) => (a.supersetPosition || 0) - (b.supersetPosition || 0)
        );
        sorted.forEach((act, index) => {
          const idx = state.data.findIndex(a => a.id === act.id);
          if (idx !== -1) {
            state.data[idx] = {
              ...state.data[idx],
              supersetPosition: index + 1,
              updated_at: now,
            };
          }
        });
      }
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
