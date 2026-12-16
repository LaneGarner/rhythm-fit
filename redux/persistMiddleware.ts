import { AppState } from 'react-native';
import { Middleware } from '@reduxjs/toolkit';
import { saveActivities } from '../utils/storage';

const PERSIST_ACTIONS = [
  'activities/addActivity',
  'activities/updateActivity',
  'activities/batchUpdateActivities',
  'activities/applyCoachCalendarPatch',
  'activities/applyRemoteActivity',
  'activities/applyRemoteActivities',
  'activities/deleteActivity',
  'activities/deleteActivitiesForDate',
  'activities/setActivities',
  'activities/markAllActivitiesCompleteForWeek',
  'activities/markAllActivitiesIncompleteForWeek',
  'activities/clearAllActivities',
  'activities/reorderActivities',
  'activities/createSuperset',
  'activities/addToSuperset',
  'activities/removeFromSuperset',
  'activities/breakSuperset',
  'activities/swapSupersetOrder',
];

// Echoes of this device's own uploads arrive as remote rows that change
// nothing. Skip the write when such an action leaves the state as it was.
const SKIP_WHEN_UNCHANGED = [
  'activities/applyRemoteActivity',
  'activities/applyRemoteActivities',
];

let debounceTimer: ReturnType<typeof setTimeout> | null = null;

export const persistMiddleware: Middleware = store => {
  const flush = () => {
    if (!debounceTimer) return;
    clearTimeout(debounceTimer);
    debounceTimer = null;
    saveActivities(store.getState().activities.data).catch(error =>
      console.error('Error saving workouts:', error)
    );
  };
  AppState.addEventListener('change', state => {
    if (state !== 'active') flush();
  });
  return next => action => {
    const previousActivities = store.getState().activities.data;
    const result = next(action);

    if (
      typeof action === 'object' &&
      action !== null &&
      'type' in action &&
      typeof (action as { type: unknown }).type === 'string' &&
      PERSIST_ACTIONS.includes((action as { type: string }).type) &&
      !(
        SKIP_WHEN_UNCHANGED.includes((action as { type: string }).type) &&
        store.getState().activities.data === previousActivities
      )
    ) {
      if (debounceTimer) {
        clearTimeout(debounceTimer);
      }

      debounceTimer = setTimeout(() => {
        const state = store.getState();
        saveActivities(state.activities.data).catch(error => {
          console.error('Error persisting activities to storage:', error);
        });
        debounceTimer = null;
      }, 150);
    }

    return result;
  };
};
