import type {
  RealtimeChannel,
  RealtimePostgresChangesPayload,
} from '@supabase/supabase-js';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useDispatch, useStore } from 'react-redux';
import { isBackendConfigured } from '../config/api';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { applyRemoteActivities, setActivities } from '../redux/activitySlice';
import type { AppDispatch, RootState } from '../redux/store';
import { fetchEquipment } from '../services/equipmentService';
import { fetchLibrary } from '../services/libraryService';
import { refreshServerPreferences } from '../services/preferencesService';
import {
  filterRemoteActivities,
  getSyncGeneration,
  onPendingPushSettled,
  syncActivities,
  waitForActiveHistorySync,
} from '../services/syncService';
import { activityFromRow, RemoteActivity } from '../utils/activityRow';

// Collapses a flapping connection into one catch-up sync.
const CATCH_UP_DEBOUNCE_MS = 500;
// Least time between catch-ups started by a channel joining, listening or
// failing to listen. The first one for each new channel always runs; later
// ones wait out the rest of the interval instead of being dropped.
const MIN_CATCH_UP_INTERVAL_MS = 30_000;
// SUBSCRIBED can come before postgres_changes delivers; the server then sends
// a `system` message. If it never comes, catch up anyway after this long.
const LISTEN_TIMEOUT_MS = 5000;
// Collapses a burst of library, equipment or profile changes into one fetch.
const REFRESH_DEBOUNCE_MS = 1000;
// Join rejections in a row (socket open, join refused) before the channel is
// dropped and retried later. Only a join that starts listening ends the run.
// Socket drops do not count: realtime-js reconnects and rejoins on its own
// with backoff.
const MAX_JOIN_REJECTIONS = 3;
// Waits before opening a new channel after the server closed one or refused
// it too often. Slow and capped; the next foreground retries at once.
const RETRY_DELAYS_MS = [30_000, 60_000, 120_000];

// Tables whose changes are applied by refetching through the existing
// fetchers, which update the same caches and contexts as the launch load.
type RefreshedTable = 'activity_library' | 'equipment' | 'profiles';
const REFRESHERS: Record<
  RefreshedTable,
  (token: string, shouldApply: () => boolean) => Promise<unknown>
> = {
  activity_library: fetchLibrary,
  equipment: fetchEquipment,
  profiles: refreshServerPreferences,
};

let channelCount = 0;
// Sync generation of each running session.
const runningSessions = new Set<{ generation: number }>();

/**
 * True while realtime sync runs for a signed-in user. It then runs the
 * foreground sync itself, once postgres_changes is listening, so
 * useAppInitialization skips its own. A session started before the last
 * clearSyncData does not count: it does nothing until it is restarted.
 */
export function realtimeOwnsForegroundSync(): boolean {
  const generation = getSyncGeneration();
  for (const session of runningSessions) {
    if (session.generation === generation) return true;
  }
  return false;
}

interface RealtimeSyncOptions {
  userId: string;
  getToken: () => string | null;
  dispatch: AppDispatch;
  getActivities: () => RootState['activities']['data'];
}

type RowPayload = RealtimePostgresChangesPayload<Record<string, unknown>>;
type Timer = ReturnType<typeof setTimeout> | null;

function startRealtimeSync({
  userId,
  getToken,
  dispatch,
  getActivities,
}: RealtimeSyncOptions): () => void {
  // Sign-out (clearSyncData) moves to a new generation before it clears
  // local data. Nothing from this session may be written after that.
  const generation = getSyncGeneration();
  let disposed = false;
  const isCurrent = () => !disposed && getSyncGeneration() === generation;

  const session = { generation };
  runningSessions.add(session);
  let channel: RealtimeChannel | null = null;
  let joinRejections = 0;
  let retryAttempt = 0;
  let retryTimer: Timer = null;
  // Rows skipped because their activity had a queued upload. Once an upload
  // finishes, a catch-up sync brings their latest server state.
  let skippedPending = false;
  let pushesSettled = 0;
  let catchUpTimer: Timer = null;
  let lastCatchUpAt = 0;
  // False until the current channel has run its first catch-up.
  let channelCaughtUp = false;
  let listenTimer: Timer = null;
  let refreshTimer: Timer = null;
  let batchTimer: Timer = null;
  let rows: RemoteActivity[] = [];
  const tablesToRefresh = new Set<RefreshedTable>();
  const refreshSeq: Record<RefreshedTable, number> = {
    activity_library: 0,
    equipment: 0,
    profiles: 0,
  };
  const clear = (timer: Timer) => {
    if (timer) clearTimeout(timer);
    return null;
  };

  // A full sync restores anything missed while nothing was listening. A sync
  // already running may have downloaded before listening started, so let it
  // finish and start a fresh one.
  const catchUp = async () => {
    await waitForActiveHistorySync();
    const token = getToken();
    if (!isCurrent() || !token) return;
    try {
      await syncActivities(
        token,
        getActivities(),
        activities => {
          if (isCurrent()) dispatch(setActivities(activities));
        },
        { userId, getLatestActivities: getActivities }
      );
    } catch (err) {
      console.error('Realtime catch-up sync failed:', err);
    }
  };

  const runCatchUp = () => {
    catchUpTimer = null;
    lastCatchUpAt = Date.now();
    channelCaughtUp = true;
    void catchUp();
  };

  // For rows that need a full sync.
  const scheduleCatchUp = () => {
    catchUpTimer = clear(catchUpTimer);
    catchUpTimer = setTimeout(runCatchUp, CATCH_UP_DEBOUNCE_MS);
  };

  // For channel events, which can repeat while the channel keeps rejoining.
  // Once the channel has caught up, a catch-up already scheduled covers the
  // new request. Before that, the request replaces it, so a deferred one
  // left from an earlier channel cannot hold back this channel's first.
  const requestCatchUp = (delay = CATCH_UP_DEBOUNCE_MS) => {
    if (catchUpTimer && channelCaughtUp) return;
    catchUpTimer = clear(catchUpTimer);
    const wait = channelCaughtUp
      ? Math.max(delay, lastCatchUpAt + MIN_CATCH_UP_INTERVAL_MS - Date.now())
      : delay;
    if (wait <= 0) runCatchUp();
    else catchUpTimer = setTimeout(runCatchUp, wait);
  };

  // Catches up once postgres_changes should be delivering. `onListening`
  // runs if the channel is still joined then.
  const awaitListening = (onListening?: () => void) => {
    listenTimer = clear(listenTimer);
    listenTimer = setTimeout(() => {
      listenTimer = null;
      onListening?.();
      requestCatchUp(0);
    }, LISTEN_TIMEOUT_MS);
  };

  const scheduleRefresh = (table: RefreshedTable) => {
    tablesToRefresh.add(table);
    refreshTimer = clear(refreshTimer);
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      const token = getToken();
      if (!isCurrent() || !token) return;
      const tables = [...tablesToRefresh];
      tablesToRefresh.clear();
      for (const name of tables) {
        // Only the latest refresh of a table may write its result.
        const seq = ++refreshSeq[name];
        REFRESHERS[name](
          token,
          () => isCurrent() && refreshSeq[name] === seq
        ).catch(() => console.error(`Realtime refresh of ${name} failed`));
      }
    }, REFRESH_DEBOUNCE_MS);
  };

  // Rows that arrive together are checked against the queue once and
  // applied as one store update.
  const applyRows = () => {
    batchTimer = null;
    const batch = rows;
    rows = [];
    if (!isCurrent()) return;
    const settledBefore = pushesSettled;
    filterRemoteActivities(batch)
      .then(({ apply, pendingIds }) => {
        if (!isCurrent()) return;
        if (apply.length > 0) dispatch(applyRemoteActivities(apply));
        if (pendingIds.length === 0) return;
        // An upload that finished while the queue was being checked has
        // already notified; catch up now instead of waiting for the next.
        if (pushesSettled !== settledBefore) scheduleCatchUp();
        else skippedPending = true;
      })
      .catch(() => console.error('Realtime activity check failed'));
  };

  const handleActivityRow = (payload: RowPayload) => {
    if (payload.eventType !== 'INSERT' && payload.eventType !== 'UPDATE') {
      return;
    }
    const row = payload.new;
    if (typeof row.user_id === 'string' && row.user_id !== userId) return;
    const activity = activityFromRow(row);
    if (!activity) {
      // Incomplete or malformed: let a full sync bring the change instead.
      scheduleCatchUp();
      return;
    }
    rows.push(activity);
    if (!batchTimer) batchTimer = setTimeout(applyRows, 0);
  };

  const removeChannel = () => {
    const current = channel;
    channel = null;
    if (current) {
      supabase
        .removeChannel(current)
        .catch(() => console.error('Failed to remove Realtime channel'));
    }
  };

  const stopPushListener = onPendingPushSettled(() => {
    pushesSettled += 1;
    if (!skippedPending || !isCurrent()) return;
    skippedPending = false;
    scheduleCatchUp();
  });

  const scheduleRetry = () => {
    retryTimer = clear(retryTimer);
    if (!isCurrent() || AppState.currentState === 'background') return;
    const delay =
      RETRY_DELAYS_MS[Math.min(retryAttempt, RETRY_DELAYS_MS.length - 1)];
    retryAttempt += 1;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      subscribe();
    }, delay);
  };

  const subscribe = () => {
    if (!isCurrent() || channel) return;
    joinRejections = 0;
    channelCaughtUp = false;
    // True from SUBSCRIBED until the next failure report.
    let joined = false;
    const listening = () => {
      joinRejections = 0;
      retryAttempt = 0;
    };
    // A fresh topic each time: a channel that is still leaving keeps its
    // topic, and supabase.channel() would hand that one back.
    const next = supabase.channel(`rhythm-sync:${userId}:${++channelCount}`);
    const onTable = (payload: RowPayload) =>
      scheduleRefresh(payload.table as RefreshedTable);
    // INSERT and UPDATE only. Deletes are soft (an UPDATE of deleted_at).
    const listen = (
      table: string,
      filter: string,
      onRow: (payload: RowPayload) => void
    ) => {
      next
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table, filter },
          onRow
        )
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table, filter },
          onRow
        );
    };
    listen('activities', `user_id=eq.${userId}`, handleActivityRow);
    listen('activity_library', `user_id=eq.${userId}`, onTable);
    listen('equipment', `user_id=eq.${userId}`, onTable);
    listen('profiles', `id=eq.${userId}`, onTable);
    next.on('system', {}, (payload: unknown) => {
      if (channel !== next) return;
      const { extension, status } = (payload ?? {}) as Record<string, unknown>;
      if (extension !== 'postgres_changes') return;
      if (status === 'ok') {
        listenTimer = clear(listenTimer);
        listening();
        requestCatchUp();
      } else if (status === 'error') {
        // postgres_changes cannot start, for example when the tables are not
        // in the Realtime publication. Nothing will be delivered, so catch up
        // now and retry slowly instead of letting the channel rejoin fast.
        console.warn('Realtime postgres_changes failed');
        listenTimer = clear(listenTimer);
        requestCatchUp(0);
        removeChannel();
        scheduleRetry();
      }
    });

    channel = next;
    awaitListening();
    // supabase-js keeps the Realtime connection on the signed-in user's JWT:
    // it reads the session when connecting and on every join, and pushes
    // each refreshed token to open channels.
    next.subscribe(status => {
      if (channel !== next) return;
      joined = status === 'SUBSCRIBED';
      if (status === 'SUBSCRIBED') {
        awaitListening(() => {
          if (channel === next && joined) listening();
        });
      } else if (status === 'CLOSED') {
        removeChannel();
        scheduleRetry();
      } else if (supabase.realtime.isConnected()) {
        joinRejections += 1;
        console.warn(`Realtime channel ${status}`);
        if (joinRejections >= MAX_JOIN_REJECTIONS) {
          removeChannel();
          scheduleRetry();
        }
      }
    });
  };

  const appState = AppState.addEventListener('change', state => {
    if (state === 'active') {
      retryTimer = clear(retryTimer);
      retryAttempt = 0;
      subscribe();
    } else if (state === 'background') {
      catchUpTimer = clear(catchUpTimer);
      listenTimer = clear(listenTimer);
      retryTimer = clear(retryTimer);
      removeChannel();
    }
  });
  if (AppState.currentState !== 'background') subscribe();

  return () => {
    disposed = true;
    runningSessions.delete(session);
    appState.remove();
    stopPushListener();
    retryTimer = clear(retryTimer);
    catchUpTimer = clear(catchUpTimer);
    listenTimer = clear(listenTimer);
    refreshTimer = clear(refreshTimer);
    batchTimer = clear(batchTimer);
    removeChannel();
  };
}

/**
 * Applies changes other clients make to the signed-in user's rows while the
 * app is in the foreground, using Supabase Realtime. Each time the channel
 * starts listening it runs a catch-up sync so nothing missed is lost.
 */
export function useRealtimeSync(activitiesLoaded: boolean): void {
  const dispatch = useDispatch<AppDispatch>();
  const store = useStore<RootState>();
  const { user, isConfigured, getAccessToken, failedSignOuts } = useAuth();
  const getTokenRef = useRef(getAccessToken);
  getTokenRef.current = getAccessToken;

  const userId = user?.id ?? null;
  const enabled = isConfigured && isBackendConfigured() && activitiesLoaded;

  // A failed sign-out has already cleared local data and moved to a new sync
  // generation, which stops the running session. The user stays signed in,
  // so start a new one (failedSignOuts changes).
  useEffect(() => {
    if (!enabled || !userId) return;
    return startRealtimeSync({
      userId,
      getToken: () => getTokenRef.current(),
      dispatch,
      getActivities: () => store.getState().activities.data,
    });
  }, [enabled, userId, dispatch, store, failedSignOuts]);
}
