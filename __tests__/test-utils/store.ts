import { configureStore } from '@reduxjs/toolkit';
import activityReducer from '../../redux/activitySlice';
import { persistMiddleware } from '../../redux/persistMiddleware';
import { syncMiddleware } from '../../redux/syncMiddleware';
import { Activity } from '../../shared/activity';

/**
 * Builds a store from the real reducer and middleware, mirroring
 * redux/store.ts. Keep the two in sync.
 */
export function createTestStore(activities: Activity[] = []) {
  return configureStore({
    reducer: { activities: activityReducer },
    middleware: getDefaultMiddleware =>
      getDefaultMiddleware().concat(persistMiddleware, syncMiddleware),
    preloadedState: {
      activities: { data: activities, loading: false, error: null },
    },
  });
}

export type TestStore = ReturnType<typeof createTestStore>;
