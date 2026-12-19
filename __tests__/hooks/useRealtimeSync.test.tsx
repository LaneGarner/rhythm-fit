import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import React from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { Provider } from 'react-redux';
import { isBackendConfigured } from '../../config/api';
import { AuthProvider, useAuth } from '../../context/AuthContext';
import {
  realtimeOwnsForegroundSync,
  useRealtimeSync,
} from '../../hooks/useRealtimeSync';
import * as slice from '../../redux/activitySlice';
import { setSyncAuth } from '../../redux/syncMiddleware';
import { fetchEquipment } from '../../services/equipmentService';
import { fetchLibrary } from '../../services/libraryService';
import { refreshServerPreferences } from '../../services/preferencesService';
import {
  addManyToPendingSync,
  clearSyncData,
  filterRemoteActivities,
  flushPendingSync,
  syncActivities,
} from '../../services/syncService';
import { Activity } from '../../shared/activity';
import {
  benchPress,
  legDay,
  morningRun,
  SEED_TIMESTAMP,
} from '../fixtures/activities';
import { makeAuthError, makeSession, testUser } from '../fixtures/users';
import { installFetch, RecordedRequest } from '../test-utils/fetch';
import { createTestStore, TestStore } from '../test-utils/store';
import {
  channels,
  emitAuthChange,
  FakeChannel,
  isSupabaseConfigured,
  supabase,
} from '../test-utils/supabaseMock';

jest.mock('../../config/api', () => ({
  API_URL: 'https://api.rhythm.test',
  getApiEndpoint: (path: string) => `https://api.rhythm.test${path}`,
  isBackendConfigured: jest.fn(() => true),
}));
// The real pending queue is used; the network parts are stubbed.
jest.mock('../../services/syncService', () => {
  const actual = jest.requireActual('../../services/syncService');
  return {
    ...actual,
    syncActivities: jest.fn(() => Promise.resolve()),
    addManyToPendingSync: jest.fn(actual.addManyToPendingSync),
    filterRemoteActivities: jest.fn(actual.filterRemoteActivities),
    flushPendingSync: jest.fn(() => Promise.resolve(true)),
  };
});
jest.mock('../../services/libraryService', () => ({
  fetchLibrary: jest.fn(() => Promise.resolve([])),
}));
jest.mock('../../services/equipmentService', () => ({
  fetchEquipment: jest.fn(() => Promise.resolve({})),
}));
jest.mock('../../services/preferencesService', () => ({
  refreshServerPreferences: jest.fn(() => Promise.resolve()),
}));

const TOKEN = makeSession().access_token;
const USER_FILTER = `user_id=eq.${testUser.id}`;
const NEWER = '2026-03-04T00:00:00.000Z';
const addMany = jest.mocked(addManyToPendingSync);
const sync = jest.mocked(syncActivities);
const filterRows = jest.mocked(filterRemoteActivities);
// The real uploader (the module's flushPendingSync is stubbed above).
const realFlush: typeof flushPendingSync = jest.requireActual(
  '../../services/syncService'
).flushPendingSync;
const uploadsOk = (request: RecordedRequest) => {
  const { activities } = request.body as { activities: unknown[] };
  return {
    body: {
      synced: activities.length,
      conflicts: [],
      serverActivities: [],
      syncTime: NEWER,
    },
  };
};
const RETRY_DELAYS_MS = [30_000, 60_000, 120_000, 120_000];
const PENDING_KEY = 'rhythm_pending_sync';
// Delays in hooks/useRealtimeSync.ts.
const CATCH_UP_DEBOUNCE_MS = 500;
const LISTEN_TIMEOUT_MS = 5000;
const REFRESH_DEBOUNCE_MS = 1000;
const MIN_CATCH_UP_INTERVAL_MS = 30_000;
const POSTGRES_OK = {
  extension: 'postgres_changes',
  status: 'ok',
  message: 'Subscribed to PostgreSQL',
  channel: 'rhythm-sync',
};
// Sent when postgres_changes cannot start, for example when a table is not
// in the supabase_realtime publication.
const POSTGRES_ERROR = {
  ...POSTGRES_OK,
  status: 'error',
  message: 'Unable to subscribe to changes with given parameters',
};

/** A public.activities row as Realtime delivers it. */
function activityRow(activity: Activity, overrides: object = {}) {
  return {
    id: activity.id,
    user_id: testUser.id,
    date: activity.date,
    type: activity.type,
    name: activity.name,
    completed: activity.completed,
    notes: activity.notes ?? null,
    sets: activity.sets ?? null,
    recurring: activity.recurring ?? null,
    superset_id: activity.supersetId ?? null,
    superset_position: activity.supersetPosition ?? null,
    order: activity.order ?? null,
    tracking_fields: activity.trackingFields ?? null,
    updated_at: activity.updated_at,
    deleted_at: null,
    ...overrides,
  };
}

// AppState stand-in that remembers live listeners, like the real module.
const appStateListeners = new Set<(state: AppStateStatus) => void>();
// The React Native mock defines currentState as a jest.fn, so it is
// replaced by hand (jest.replaceProperty refuses functions).
const mockCurrentState = AppState.currentState;
function setCurrentState(state: unknown) {
  Object.defineProperty(AppState, 'currentState', {
    value: state,
    configurable: true,
    writable: true,
  });
}
afterAll(() => setCurrentState(mockCurrentState));

function setAppState(state: AppStateStatus) {
  act(() => {
    appStateListeners.forEach(listener => listener(state));
  });
}

beforeEach(() => {
  jest.useFakeTimers();
  appStateListeners.clear();
  jest.mocked(AppState.addEventListener).mockImplementation(((
    _type: string,
    listener: (state: AppStateStatus) => void
  ) => {
    appStateListeners.add(listener);
    return { remove: () => appStateListeners.delete(listener) };
  }) as unknown as typeof AppState.addEventListener);
  setCurrentState('active');
  jest.mocked(isBackendConfigured).mockReset().mockReturnValue(true);
  sync.mockClear();
  addMany.mockClear();
  filterRows.mockClear();
  jest.mocked(flushPendingSync).mockClear();
  jest.mocked(fetchLibrary).mockClear();
  jest.mocked(fetchEquipment).mockClear();
  jest.mocked(refreshServerPreferences).mockClear();
  supabase.auth.getSession.mockResolvedValue({
    data: { session: makeSession() },
    error: null,
  });
});
afterEach(async () => {
  setSyncAuth(null, false);
  // Also forgets this session's local deletions.
  await clearSyncData();
  await AsyncStorage.clear();
  jest.useRealTimers();
});

function renderRealtime({
  loaded = true,
  activities = [benchPress()],
}: { loaded?: boolean; activities?: Activity[] } = {}) {
  const store: TestStore = createTestStore(activities);
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <Provider store={store}>
      <AuthProvider>{children}</AuthProvider>
    </Provider>
  );
  const view = renderHook(
    ({ activitiesLoaded }: { activitiesLoaded: boolean }) => {
      useRealtimeSync(activitiesLoaded);
      return useAuth();
    },
    { wrapper, initialProps: { activitiesLoaded: loaded } }
  );
  return { store, ...view };
}

/** Renders signed in and waits for the channel. */
async function subscribed(options?: Parameters<typeof renderRealtime>[0]) {
  const view = renderRealtime(options);
  await waitFor(() => expect(channels).toHaveLength(1));
  return { ...view, channel: channels[0] };
}

/** Lets queued promise callbacks (queue reads, dispatches) run. */
async function settle() {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });
}

async function advance(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

/** The join succeeds and postgres_changes reports it is delivering. */
async function confirmListening(channel: FakeChannel) {
  act(() => {
    channel.setStatus('SUBSCRIBED');
    channel.emitSystem(POSTGRES_OK);
  });
  await advance(CATCH_UP_DEBOUNCE_MS);
}

async function queued(): Promise<(Activity & { updated_at: string })[]> {
  return JSON.parse((await AsyncStorage.getItem(PENDING_KEY)) || '[]');
}

describe('gating', () => {
  it('opens no channel while signed out', async () => {
    supabase.auth.getSession.mockResolvedValue({
      data: { session: null },
      error: null,
    });
    renderRealtime();
    await settle();
    expect(supabase.channel).not.toHaveBeenCalled();
  });

  it('opens no channel until local activities have loaded', async () => {
    const { rerender } = renderRealtime({ loaded: false });
    await settle();
    expect(supabase.channel).not.toHaveBeenCalled();

    rerender({ activitiesLoaded: true });
    await waitFor(() => expect(supabase.channel).toHaveBeenCalledTimes(1));
  });

  it('opens no channel when the backend is not configured', async () => {
    jest.mocked(isBackendConfigured).mockReturnValue(false);
    renderRealtime();
    await settle();
    expect(supabase.channel).not.toHaveBeenCalled();
  });

  it('opens no channel when Supabase is not configured', async () => {
    isSupabaseConfigured.mockReturnValue(false);
    renderRealtime();
    await settle();
    expect(supabase.channel).not.toHaveBeenCalled();
  });

  it('waits for the foreground when started in the background', async () => {
    setCurrentState('background');
    renderRealtime();
    await settle();
    expect(supabase.channel).not.toHaveBeenCalled();

    setAppState('active');
    expect(supabase.channel).toHaveBeenCalledTimes(1);
  });
});

describe('subscription', () => {
  it('listens for INSERT and UPDATE on the user rows of each table', async () => {
    const { channel } = await subscribed();
    expect(
      channel.bindings
        .filter(b => b.type === 'postgres_changes')
        .map(b => b.filter)
    ).toEqual(
      [
        ['activities', USER_FILTER],
        ['activity_library', USER_FILTER],
        ['equipment', USER_FILTER],
        ['profiles', `id=eq.${testUser.id}`],
      ].flatMap(([table, filter]) =>
        ['INSERT', 'UPDATE'].map(event => ({
          event,
          schema: 'public',
          table,
          filter,
        }))
      )
    );
    expect(channel.bindings.filter(b => b.type === 'system')).toHaveLength(1);
    expect(channel.subscribe).toHaveBeenCalledTimes(1);
  });
});

describe('activity rows', () => {
  it('applies a newer row from another client without uploading it', async () => {
    const { store, channel } = await subscribed();
    const done = benchPress().sets!.map(set => ({ ...set, completed: true }));
    act(() => {
      channel.emit(
        'activities',
        'UPDATE',
        activityRow(benchPress(), { sets: done, updated_at: NEWER })
      );
    });
    await settle();

    expect(store.getState().activities.data[0]).toMatchObject({
      id: 'bench',
      sets: done,
      updated_at: NEWER,
    });
    await advance(5000);
    expect(addMany).not.toHaveBeenCalled();
    expect(flushPendingSync).not.toHaveBeenCalled();
  });

  it('inserts a new row from another client', async () => {
    const { store, channel } = await subscribed();
    act(() => {
      channel.emit(
        'activities',
        'INSERT',
        activityRow({ ...legDay(), updated_at: NEWER })
      );
    });
    await settle();
    expect(store.getState().activities.data.map(a => a.id)).toEqual([
      'bench',
      'legs',
    ]);
  });

  it('skips a row whose activity has a queued upload', async () => {
    const { store, channel } = await subscribed();
    await act(async () => {
      await addManyToPendingSync([
        { ...benchPress(), name: 'Local edit', updated_at: SEED_TIMESTAMP },
      ]);
    });
    addMany.mockClear();
    const before = store.getState().activities;

    act(() => {
      channel.emit(
        'activities',
        'UPDATE',
        activityRow(benchPress(), { name: 'Remote', updated_at: NEWER })
      );
    });
    await settle();
    expect(store.getState().activities).toBe(before);
  });

  it('catches up once the upload that caused a skip has finished', async () => {
    const { channel } = await subscribed();
    await act(async () => {
      await addManyToPendingSync([
        { ...benchPress(), name: 'Local edit', updated_at: SEED_TIMESTAMP },
      ]);
    });
    act(() => {
      channel.emit(
        'activities',
        'UPDATE',
        activityRow(benchPress(), { name: 'Remote', updated_at: NEWER })
      );
    });
    await settle();
    await advance(CATCH_UP_DEBOUNCE_MS);
    expect(sync).not.toHaveBeenCalled();

    installFetch(uploadsOk);
    await act(async () => {
      await realFlush(TOKEN);
    });
    await advance(CATCH_UP_DEBOUNCE_MS);
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('does not catch up after an upload when nothing was skipped', async () => {
    await subscribed();
    await act(async () => {
      await addManyToPendingSync([{ ...benchPress(), updated_at: NEWER }]);
    });
    installFetch(uploadsOk);
    await act(async () => {
      await realFlush(TOKEN);
    });
    await advance(CATCH_UP_DEBOUNCE_MS);
    expect(sync).not.toHaveBeenCalled();
  });

  it('ignores the echo of its own write (same updated_at)', async () => {
    const { store, channel } = await subscribed();
    const before = store.getState().activities;
    act(() => {
      channel.emit('activities', 'UPDATE', activityRow(benchPress()));
    });
    await settle();
    expect(store.getState().activities).toBe(before);
    expect(addMany).not.toHaveBeenCalled();
  });

  // The reducer and the sync middleware stamp updated_at with separate
  // clock reads, so the server copy is often a few ms later than local.
  it('ignores the echo of a real queued upload with a later timestamp', async () => {
    const { store, channel } = await subscribed();
    act(() => {
      store.dispatch(
        slice.updateActivity({ ...benchPress(), name: 'Renamed' })
      );
    });
    await settle();
    const [entry] = await queued();
    expect(entry).toMatchObject({ id: 'bench', name: 'Renamed' });
    // The upload was acknowledged, so the queue is empty when the echo comes.
    await AsyncStorage.setItem(PENDING_KEY, '[]');
    const before = store.getState().activities;
    const later = new Date(Date.parse(entry.updated_at) + 7).toISOString();

    act(() => {
      channel.emit(
        'activities',
        'UPDATE',
        activityRow({ ...entry, updated_at: later })
      );
    });
    await settle();
    // Coach Undo and previews compare activities by reference.
    expect(store.getState().activities).toBe(before);
  });

  it('does not bring back an activity deleted on this device', async () => {
    const { store, channel } = await subscribed();
    act(() => {
      store.dispatch(slice.deleteActivity('bench'));
    });
    await settle();
    const [tombstone] = await queued();
    await AsyncStorage.setItem(PENDING_KEY, '[]');

    // A late echo of an earlier edit, and one stamped at the deletion.
    act(() => {
      channel.emit(
        'activities',
        'UPDATE',
        activityRow(benchPress(), { updated_at: NEWER })
      );
      channel.emit(
        'activities',
        'UPDATE',
        activityRow(benchPress(), { updated_at: tombstone.updated_at })
      );
    });
    await settle();
    expect(store.getState().activities.data).toEqual([]);

    // A later edit on another device still wins.
    const after = new Date(Date.parse(tombstone.updated_at) + 1000);
    act(() => {
      channel.emit(
        'activities',
        'UPDATE',
        activityRow(benchPress(), { updated_at: after.toISOString() })
      );
    });
    await settle();
    expect(store.getState().activities.data.map(a => a.id)).toEqual(['bench']);
  });

  it('ignores a row for another user', async () => {
    const { store, channel } = await subscribed();
    const before = store.getState().activities;
    act(() => {
      channel.emit(
        'activities',
        'UPDATE',
        activityRow(benchPress(), {
          user_id: 'someone-else',
          updated_at: NEWER,
        })
      );
    });
    await settle();
    expect(store.getState().activities).toBe(before);
  });

  it('does not apply an invalid row and runs a catch-up sync instead', async () => {
    const { store, channel } = await subscribed();
    const before = store.getState().activities;
    const { sets: _, ...partial } = activityRow(benchPress(), {
      updated_at: NEWER,
    });
    act(() => {
      channel.emit('activities', 'UPDATE', partial);
    });
    await settle();
    expect(store.getState().activities).toBe(before);

    await advance(CATCH_UP_DEBOUNCE_MS);
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('applies a burst of rows with one queue read and one store update', async () => {
    const { store, channel } = await subscribed({
      activities: [benchPress(), morningRun()],
    });
    const listener = jest.fn();
    store.subscribe(listener);
    act(() => {
      channel.emit(
        'activities',
        'UPDATE',
        activityRow(benchPress(), { name: 'A', updated_at: NEWER })
      );
      channel.emit(
        'activities',
        'UPDATE',
        activityRow(morningRun(), { name: 'B', updated_at: NEWER })
      );
      channel.emit(
        'activities',
        'INSERT',
        activityRow({ ...legDay(), updated_at: NEWER })
      );
    });
    await settle();
    expect(filterRows).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getState().activities.data.map(a => a.name)).toEqual([
      'A',
      'B',
      'Back Squat',
    ]);
  });
});

describe('sign-out', () => {
  // SettingsScreen clears the queue and local data, then signs out. The
  // channel is still open until `user` turns null.
  it('applies no row that arrives after sign-out started', async () => {
    const { store, channel } = await subscribed();
    await act(async () => {
      await clearSyncData();
    });
    act(() => {
      store.dispatch(slice.clearAllActivities());
    });
    act(() => {
      channel.emit(
        'activities',
        'UPDATE',
        activityRow(benchPress(), { updated_at: NEWER })
      );
    });
    await settle();
    await advance(1000);
    expect(store.getState().activities.data).toEqual([]);
  });

  it('drops a row whose queue check was still running when sign-out started', async () => {
    const { store, channel } = await subscribed();
    const actualFilter: typeof filterRemoteActivities = jest.requireActual(
      '../../services/syncService'
    ).filterRemoteActivities;
    let release: () => void = () => {};
    const gate = new Promise<void>(resolve => {
      release = resolve;
    });
    filterRows.mockImplementationOnce(async rows => {
      await gate;
      return actualFilter(rows);
    });
    act(() => {
      channel.emit(
        'activities',
        'INSERT',
        activityRow({ ...legDay(), updated_at: NEWER })
      );
    });
    await settle();
    expect(filterRows).toHaveBeenCalledTimes(1);

    await act(async () => {
      await clearSyncData();
    });
    act(() => {
      store.dispatch(slice.clearAllActivities());
    });
    release();
    await settle();
    expect(store.getState().activities.data).toEqual([]);
  });

  // SettingsScreen clears local data, then calls signOut(). If that fails
  // (offline), supabase-js keeps the session and the user stays signed in.
  it('resumes when sign-out fails and the user stays signed in', async () => {
    const { store, channel, result } = await subscribed();
    supabase.auth.signOut.mockResolvedValue({
      error: makeAuthError('Network request failed'),
    });
    await act(async () => {
      await clearSyncData();
    });
    act(() => {
      store.dispatch(slice.clearAllActivities());
    });
    // While sign-out runs, realtime must not own the foreground sync.
    expect(realtimeOwnsForegroundSync()).toBe(false);

    await act(async () => {
      await result.current.signOut();
    });
    await waitFor(() => expect(channels).toHaveLength(2));
    expect(supabase.removeChannel).toHaveBeenCalledWith(channel);
    expect(realtimeOwnsForegroundSync()).toBe(true);

    await confirmListening(channels[1]);
    expect(sync).toHaveBeenCalledTimes(1);
    act(() => {
      channels[1].emit(
        'activities',
        'INSERT',
        activityRow({ ...legDay(), updated_at: NEWER })
      );
    });
    await settle();
    expect(store.getState().activities.data.map(a => a.id)).toEqual(['legs']);
  });

  it('runs no catch-up sync after sign-out started', async () => {
    const { channel } = await subscribed();
    await act(async () => {
      await clearSyncData();
    });
    await confirmListening(channel);
    await advance(LISTEN_TIMEOUT_MS);
    expect(sync).not.toHaveBeenCalled();
  });

  it.each([
    ['activity_library', fetchLibrary],
    ['equipment', fetchEquipment],
    ['profiles', refreshServerPreferences],
  ] as const)(
    'a %s refresh in flight does not write after sign-out started',
    async (table, refresher) => {
      const { channel } = await subscribed();
      act(() => channel.emit(table, 'UPDATE', { id: 'x' }));
      await advance(REFRESH_DEBOUNCE_MS);
      expect(refresher).toHaveBeenCalledTimes(1);
      const shouldApply = jest.mocked(refresher).mock.calls[0][1]!;
      expect(shouldApply()).toBe(true);

      await act(async () => {
        await clearSyncData();
      });
      expect(shouldApply()).toBe(false);
    }
  );
});

describe('catch-up', () => {
  it('runs once postgres_changes reports it is delivering', async () => {
    const { channel } = await subscribed();
    act(() => channel.setStatus('SUBSCRIBED'));
    await advance(CATCH_UP_DEBOUNCE_MS);
    // SUBSCRIBED alone can come before changes are delivered.
    expect(sync).not.toHaveBeenCalled();

    act(() => channel.emitSystem(POSTGRES_OK));
    await advance(CATCH_UP_DEBOUNCE_MS);
    expect(sync).toHaveBeenCalledTimes(1);
    expect(sync.mock.calls[0][0]).toBe(TOKEN);
    expect(sync.mock.calls[0][3]).toMatchObject({ userId: testUser.id });
  });

  it('ignores other system messages', async () => {
    const { channel } = await subscribed();
    act(() => {
      channel.setStatus('SUBSCRIBED');
      channel.emitSystem({ extension: 'presence', status: 'ok' });
      channel.emitSystem({ extension: 'postgres_changes', status: 'other' });
    });
    await advance(CATCH_UP_DEBOUNCE_MS);
    expect(sync).not.toHaveBeenCalled();
  });

  it('runs after a timeout when the system message never comes', async () => {
    const { channel } = await subscribed();
    act(() => channel.setStatus('SUBSCRIBED'));
    await advance(LISTEN_TIMEOUT_MS - 1);
    expect(sync).not.toHaveBeenCalled();
    await advance(1);
    await settle();
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('runs again after Realtime rejoins on its own, at most once per 30 s', async () => {
    const { channel } = await subscribed();
    await confirmListening(channel);
    expect(sync).toHaveBeenCalledTimes(1);
    await confirmListening(channel);
    expect(sync).toHaveBeenCalledTimes(1);
    // Due 30 s after the first one started.
    await advance(MIN_CATCH_UP_INTERVAL_MS - CATCH_UP_DEBOUNCE_MS - 1);
    expect(sync).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(sync).toHaveBeenCalledTimes(2);
  });

  it('bounds catch-ups while the channel keeps rejoining', async () => {
    const { channel } = await subscribed();
    // A rejoin every 6 s for two minutes, each confirmed by the server.
    for (let elapsed = 0; elapsed < 120_000; elapsed += 6000) {
      act(() => {
        channel.setStatus('SUBSCRIBED');
        channel.emitSystem(POSTGRES_OK);
      });
      await advance(6000);
    }
    await advance(MIN_CATCH_UP_INTERVAL_MS);
    expect(sync.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(sync.mock.calls.length).toBeLessThanOrEqual(
      1 + 150_000 / MIN_CATCH_UP_INTERVAL_MS
    );
  });

  it('bounds catch-ups while the join keeps failing and rejoining', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { channel } = await subscribed();
    // The join is refused, Realtime rejoins, the join succeeds, and the
    // channel errors again, without postgres_changes ever listening.
    for (let i = 0; i < 5; i++) {
      act(() => channel.setStatus('SUBSCRIBED'));
      await advance(2000);
      act(() => channel.setStatus('CHANNEL_ERROR'));
      await advance(2000);
    }
    expect(supabase.removeChannel).toHaveBeenCalledWith(channel);
    await advance(LISTEN_TIMEOUT_MS);
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('collapses a flapping connection into one sync', async () => {
    const { channel } = await subscribed();
    act(() => {
      for (let i = 0; i < 3; i++) {
        channel.setStatus('SUBSCRIBED');
        channel.emitSystem(POSTGRES_OK);
      }
    });
    await advance(CATCH_UP_DEBOUNCE_MS);
    await advance(LISTEN_TIMEOUT_MS);
    expect(sync).toHaveBeenCalledTimes(1);
  });

  describe('when postgres_changes cannot start', () => {
    let warn: jest.SpyInstance;
    beforeEach(() => {
      warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    });

    it('catches up at once instead of waiting for the listen timeout', async () => {
      const { channel } = await subscribed();
      act(() => {
        channel.setStatus('SUBSCRIBED');
        channel.emitSystem(POSTGRES_ERROR);
      });
      await settle();
      expect(sync).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith('Realtime postgres_changes failed');
      await advance(LISTEN_TIMEOUT_MS * 2);
      expect(sync).toHaveBeenCalledTimes(1);
    });

    it('drops the channel and retries with the slow capped backoff', async () => {
      const { channel } = await subscribed();
      act(() => {
        channel.setStatus('SUBSCRIBED');
        channel.emitSystem(POSTGRES_ERROR);
      });
      expect(supabase.removeChannel).toHaveBeenCalledWith(channel);

      for (const [attempt, delay] of RETRY_DELAYS_MS.entries()) {
        await advance(delay - 1);
        expect(channels).toHaveLength(attempt + 1);
        await advance(1);
        expect(channels).toHaveLength(attempt + 2);
        act(() => {
          channels[attempt + 1].setStatus('SUBSCRIBED');
          channels[attempt + 1].emitSystem(POSTGRES_ERROR);
        });
      }
      await settle();
      // One catch-up per channel, never a burst.
      expect(sync).toHaveBeenCalledTimes(channels.length);
    });

    it('ignores reports from the dropped channel', async () => {
      const { channel } = await subscribed();
      act(() => {
        channel.setStatus('SUBSCRIBED');
        channel.emitSystem(POSTGRES_ERROR);
        channel.setStatus('SUBSCRIBED');
        channel.emitSystem(POSTGRES_ERROR);
        channel.setStatus('CLOSED');
      });
      await advance(RETRY_DELAYS_MS[0] - 1);
      expect(sync).toHaveBeenCalledTimes(1);
      expect(channels).toHaveLength(1);
      expect(supabase.removeChannel).toHaveBeenCalledTimes(1);
    });
  });

  it('passes the latest store state to the sync', async () => {
    const { store, channel } = await subscribed();
    await confirmListening(channel);
    const { getLatestActivities } = sync.mock.calls[0][3];
    expect(getLatestActivities?.()).toBe(store.getState().activities.data);
  });
});

describe('app state', () => {
  it('removes the channel in the background and resubscribes in the foreground', async () => {
    const { channel } = await subscribed();
    setAppState('background');
    expect(supabase.removeChannel).toHaveBeenCalledWith(channel);

    setAppState('active');
    expect(channels).toHaveLength(2);
    const next = channels[1];
    expect(next.topic).not.toBe(channel.topic);
    expect(sync).not.toHaveBeenCalled();

    await confirmListening(next);
    expect(sync).toHaveBeenCalledTimes(1);
  });

  // Face ID, system alerts and Control Center make the app inactive.
  it('keeps the channel while the app is only inactive', async () => {
    await subscribed();
    setAppState('inactive');
    setAppState('active');
    expect(supabase.removeChannel).not.toHaveBeenCalled();
    expect(channels).toHaveLength(1);
  });

  // useAppInitialization skips its own foreground sync while this runs.
  it('owns the foreground sync while running', async () => {
    const { unmount } = await subscribed();
    expect(realtimeOwnsForegroundSync()).toBe(true);
    unmount();
    expect(realtimeOwnsForegroundSync()).toBe(false);
  });

  it('runs exactly one sync per foreground', async () => {
    const { channel } = await subscribed();
    await confirmListening(channel);
    sync.mockClear();

    setAppState('background');
    setAppState('active');
    await confirmListening(channels[1]);
    await advance(LISTEN_TIMEOUT_MS * 2);
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('never defers the first catch-up of a new channel', async () => {
    const { channel } = await subscribed();
    await confirmListening(channel);
    // A rejoin within 30 s defers its catch-up.
    await confirmListening(channel);
    act(() => channel.setStatus('CLOSED'));
    setAppState('inactive');
    setAppState('active');
    expect(channels).toHaveLength(2);
    sync.mockClear();

    await confirmListening(channels[1]);
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('still syncs on foreground when Realtime cannot connect', async () => {
    await subscribed();
    setAppState('background');
    setAppState('active');
    await advance(LISTEN_TIMEOUT_MS);
    await settle();
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('ignores status and system reports from a removed channel', async () => {
    const { channel } = await subscribed();
    setAppState('background');
    act(() => {
      channel.setStatus('SUBSCRIBED');
      channel.emitSystem(POSTGRES_OK);
      channel.setStatus('CLOSED');
    });
    await advance(LISTEN_TIMEOUT_MS * 2);
    expect(sync).not.toHaveBeenCalled();
    expect(supabase.removeChannel).toHaveBeenCalledTimes(1);
  });
});

describe('teardown', () => {
  it('removes the channel on sign-out', async () => {
    const { channel } = await subscribed();
    act(() => emitAuthChange('SIGNED_OUT', null));
    await waitFor(() =>
      expect(supabase.removeChannel).toHaveBeenCalledWith(channel)
    );
    expect(channels).toHaveLength(1);
  });

  it('opens a new channel for a different user', async () => {
    const { channel } = await subscribed();
    const other = { ...testUser, id: 'user-2' };
    act(() =>
      emitAuthChange(
        'SIGNED_IN',
        makeSession({ access_token: 'access-token-2', user: other })
      )
    );
    await waitFor(() => expect(channels).toHaveLength(2));
    expect(supabase.removeChannel).toHaveBeenCalledWith(channel);
    expect(channels[1].bindings[0].filter.filter).toBe('user_id=eq.user-2');
  });

  it('keeps the channel when the session token refreshes', async () => {
    await subscribed();
    act(() =>
      emitAuthChange(
        'TOKEN_REFRESHED',
        makeSession({ access_token: 'access-token-2' })
      )
    );
    await settle();
    expect(supabase.removeChannel).not.toHaveBeenCalled();
    expect(channels).toHaveLength(1);
  });

  it('removes the channel on unmount and stops reacting', async () => {
    const { channel, unmount } = await subscribed();
    unmount();
    expect(supabase.removeChannel).toHaveBeenCalledWith(channel);
    setAppState('active');
    expect(channels).toHaveLength(1);
    await advance(LISTEN_TIMEOUT_MS * 2);
    expect(sync).not.toHaveBeenCalled();
  });
});

describe('errors', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('logs only the status, never row contents or tokens', async () => {
    const { channel } = await subscribed();
    act(() => channel.setStatus('TIMED_OUT'));
    expect(warn.mock.calls).toEqual([['Realtime channel TIMED_OUT']]);
  });

  // realtime-js reports CHANNEL_ERROR on every channel when the socket
  // drops, and reconnects and rejoins on its own.
  it('keeps the channel through a network gap and catches up after it', async () => {
    const { channel } = await subscribed();
    await confirmListening(channel);
    sync.mockClear();

    supabase.realtime.isConnected.mockReturnValue(false);
    act(() => {
      for (let i = 0; i < 6; i++) channel.setStatus('CHANNEL_ERROR');
      channel.setStatus('TIMED_OUT');
    });
    expect(supabase.removeChannel).not.toHaveBeenCalled();

    supabase.realtime.isConnected.mockReturnValue(true);
    await confirmListening(channel);
    // Within 30 s of the last catch-up, so it waits out the interval.
    expect(sync).not.toHaveBeenCalled();
    await advance(MIN_CATCH_UP_INTERVAL_MS);
    expect(sync).toHaveBeenCalledTimes(1);
  });

  const rejectJoin = (channel: FakeChannel) =>
    act(() => {
      channel.setStatus('CHANNEL_ERROR');
      channel.setStatus('TIMED_OUT');
      channel.setStatus('CHANNEL_ERROR');
    });

  it('gives up after repeated join rejections, then retries with a slow capped backoff', async () => {
    const { channel } = await subscribed();
    act(() => channel.setStatus('CHANNEL_ERROR'));
    act(() => channel.setStatus('TIMED_OUT'));
    expect(supabase.removeChannel).not.toHaveBeenCalled();
    act(() => channel.setStatus('CHANNEL_ERROR'));
    expect(supabase.removeChannel).toHaveBeenCalledWith(channel);

    for (const [attempt, delay] of RETRY_DELAYS_MS.entries()) {
      await advance(delay - 1);
      expect(channels).toHaveLength(attempt + 1);
      await advance(1);
      expect(channels).toHaveLength(attempt + 2);
      rejectJoin(channels[attempt + 1]);
    }
  });

  it('a successful retry resets the backoff', async () => {
    const { channel } = await subscribed();
    rejectJoin(channel);
    await advance(RETRY_DELAYS_MS[0]);
    await confirmListening(channels[1]);
    rejectJoin(channels[1]);
    await advance(RETRY_DELAYS_MS[0]);
    expect(channels).toHaveLength(3);
  });

  it('a channel closed by the server is retried after 30 s', async () => {
    const { channel } = await subscribed();
    act(() => channel.setStatus('CLOSED'));
    expect(supabase.removeChannel).toHaveBeenCalledWith(channel);
    await advance(RETRY_DELAYS_MS[0] - 1);
    expect(channels).toHaveLength(1);
    await advance(1);
    expect(channels).toHaveLength(2);
  });

  it('the foreground retries at once and resets the backoff', async () => {
    const { channel } = await subscribed();
    rejectJoin(channel);
    setAppState('background');
    await advance(RETRY_DELAYS_MS[3] * 2);
    expect(channels).toHaveLength(1);

    setAppState('active');
    expect(channels).toHaveLength(2);
    rejectJoin(channels[1]);
    await advance(RETRY_DELAYS_MS[0]);
    expect(channels).toHaveLength(3);
  });

  it.each([
    ['unmount', 'unmount'],
    ['sign-out', 'signOut'],
  ])('a pending retry is dropped on %s', async (_name, how) => {
    const { channel, unmount } = await subscribed();
    act(() => channel.setStatus('CLOSED'));
    if (how === 'unmount') {
      unmount();
    } else {
      await act(async () => {
        await clearSyncData();
      });
      act(() => emitAuthChange('SIGNED_OUT', null));
    }
    await advance(RETRY_DELAYS_MS[3] * 2);
    expect(channels).toHaveLength(1);
  });

  it('a rejoin that starts listening resets the failure count', async () => {
    const { channel } = await subscribed();
    act(() => channel.setStatus('CHANNEL_ERROR'));
    act(() => channel.setStatus('CHANNEL_ERROR'));
    await confirmListening(channel);
    act(() => channel.setStatus('CHANNEL_ERROR'));
    act(() => channel.setStatus('CHANNEL_ERROR'));
    expect(supabase.removeChannel).not.toHaveBeenCalled();
  });

  it('a rejoin that stays listening past the timeout resets the failure count', async () => {
    const { channel } = await subscribed();
    act(() => channel.setStatus('CHANNEL_ERROR'));
    act(() => channel.setStatus('CHANNEL_ERROR'));
    act(() => channel.setStatus('SUBSCRIBED'));
    await advance(LISTEN_TIMEOUT_MS);
    act(() => channel.setStatus('CHANNEL_ERROR'));
    act(() => channel.setStatus('CHANNEL_ERROR'));
    expect(supabase.removeChannel).not.toHaveBeenCalled();
  });

  it('a join that succeeds and errors again counts as a failure', async () => {
    const { channel } = await subscribed();
    act(() => channel.setStatus('CHANNEL_ERROR'));
    act(() => channel.setStatus('SUBSCRIBED'));
    act(() => channel.setStatus('CHANNEL_ERROR'));
    act(() => channel.setStatus('SUBSCRIBED'));
    act(() => channel.setStatus('CHANNEL_ERROR'));
    expect(supabase.removeChannel).toHaveBeenCalledWith(channel);
  });
});

describe('library, equipment, and profile rows', () => {
  const emitOthers = (channel: FakeChannel) =>
    act(() => {
      channel.emit('activity_library', 'INSERT', { id: 'lib-1' });
      channel.emit('activity_library', 'UPDATE', { id: 'lib-1' });
      channel.emit('equipment', 'UPDATE', { id: 'eq-1' });
      channel.emit('profiles', 'UPDATE', { id: testUser.id });
    });

  it('refresh each changed table once through the existing fetchers', async () => {
    const { channel } = await subscribed();
    emitOthers(channel);
    await advance(REFRESH_DEBOUNCE_MS - 1);
    expect(fetchLibrary).not.toHaveBeenCalled();

    await advance(1);
    for (const refresher of [
      fetchLibrary,
      fetchEquipment,
      refreshServerPreferences,
    ]) {
      expect(refresher).toHaveBeenCalledTimes(1);
      expect(refresher).toHaveBeenCalledWith(TOKEN, expect.any(Function));
    }
    expect(sync).not.toHaveBeenCalled();
  });

  it('refreshes only the table that changed', async () => {
    const { channel } = await subscribed();
    act(() => channel.emit('equipment', 'INSERT', { id: 'eq-1' }));
    await advance(2000);
    expect(fetchEquipment).toHaveBeenCalledTimes(1);
    expect(fetchLibrary).not.toHaveBeenCalled();
    expect(refreshServerPreferences).not.toHaveBeenCalled();
  });

  it('does not refresh them on SUBSCRIBED', async () => {
    const { channel } = await subscribed();
    await confirmListening(channel);
    await advance(2000);
    expect(fetchLibrary).not.toHaveBeenCalled();
    expect(fetchEquipment).not.toHaveBeenCalled();
    expect(refreshServerPreferences).not.toHaveBeenCalled();
  });

  it('drops the result of an older refresh once a newer one started', async () => {
    const { channel } = await subscribed();
    act(() => channel.emit('activity_library', 'UPDATE', { id: 'lib-1' }));
    await advance(REFRESH_DEBOUNCE_MS);
    act(() => channel.emit('activity_library', 'UPDATE', { id: 'lib-1' }));
    await advance(REFRESH_DEBOUNCE_MS);

    const [first, second] = jest
      .mocked(fetchLibrary)
      .mock.calls.map(([, shouldApply]) => shouldApply!);
    expect(first()).toBe(false);
    expect(second()).toBe(true);
  });

  it('drops a pending refresh on unmount', async () => {
    const { channel, unmount } = await subscribed();
    emitOthers(channel);
    unmount();
    await advance(2000);
    expect(fetchLibrary).not.toHaveBeenCalled();
  });
});
