import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  addManyToPendingSync,
  addToPendingSync,
  clearSyncData,
  filterRemoteActivities,
  flushPendingSync,
  getSyncGeneration,
  onPendingPushSettled,
  pushActivityChange,
  syncActivities,
  waitForActiveHistorySync,
} from '../../services/syncService';
import { Activity } from '../../shared/activity';
import {
  benchPress,
  legDay,
  makeActivity,
  morningRun,
  SUPERSET_ID,
  supersetPair,
  triset,
} from '../fixtures/activities';
import { makeSession, testUser } from '../fixtures/users';
import { installFetch, RecordedRequest } from '../test-utils/fetch';

const API = 'https://api.rhythm.test';
jest.mock('../../config/api', () => ({
  API_URL: 'https://api.rhythm.test',
  getApiEndpoint: (path: string) => `https://api.rhythm.test${path}`,
}));

const TOKEN = makeSession().access_token;
const OLD = '2026-01-01T00:00:00.000Z';
const MID = '2026-02-01T00:00:00.000Z';
const NEW = '2026-03-01T00:00:00.000Z';
const SYNC_TIME = '2026-03-05T00:00:00.000Z';
const at = (activity: Activity, updated_at: string) => ({
  ...activity,
  updated_at,
});

type Synced = Activity & { updated_at: string; deleted_at?: string };
const pending = async (): Promise<Synced[]> =>
  JSON.parse((await AsyncStorage.getItem('rhythm_pending_sync')) || '[]');
const storedActivities = async (): Promise<Activity[]> =>
  JSON.parse((await AsyncStorage.getItem('activities')) || '[]');
const ids = (items: { id: string }[]) => items.map(i => i.id).sort();

const uploadsOk = (request: RecordedRequest) => {
  const { activities } = request.body as { activities: Synced[] };
  return {
    body: {
      synced: activities.length,
      conflicts: [],
      serverActivities: [],
      syncTime: SYNC_TIME,
    },
  };
};
const download = (activities: Synced[], extra: object = {}) => ({
  body: { activities, syncTime: SYNC_TIME, historyComplete: true, ...extra },
  headers: { ETag: '"v1"' },
});

// Each test uses its own user id so per-user markers never leak between tests.
let userCounter = 0;
let userId: string;
beforeEach(async () => {
  await AsyncStorage.clear();
  userId = `${testUser.id}-${++userCounter}`;
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  jest.mocked(console.error).mockRestore();
  jest.useRealTimers();
});

async function sync(local: Activity[], options: object = {}) {
  const onUpdated = jest.fn();
  const run = syncActivities(TOKEN, local, onUpdated, { userId, ...options });
  return { run, onUpdated };
}

// Mark the one-time recovery steps done so a test sees only the queue it builds.
async function skipRecovery() {
  await AsyncStorage.setItem(
    `rhythm_pending_sync_backfill_v2:${userId}`,
    'complete'
  );
  await AsyncStorage.setItem(`rhythm_recovery_backup_v2:${userId}`, '{}');
}

describe('fetch (download)', () => {
  it('downloads with the bearer token, merges, saves, and records the cursor', async () => {
    await skipRecovery();
    const { requests } = installFetch(req =>
      req.method === 'GET' ? download([at(legDay(), NEW)]) : uploadsOk(req)
    );
    const { run, onUpdated } = await sync([benchPress()]);
    await run;

    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      url: `${API}/api/activities`,
      method: 'GET',
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
    expect(ids(onUpdated.mock.calls[0][0])).toEqual(['bench', 'legs']);
    expect(ids(await storedActivities())).toEqual(['bench', 'legs']);
    expect(await AsyncStorage.getItem('rhythm_last_sync_time')).toBe(SYNC_TIME);
    expect(await AsyncStorage.getItem(`rhythm_history_etag_v1:${userId}`)).toBe(
      '"v1"'
    );
  });

  it('does not record the cursor until the server confirms full history', async () => {
    await skipRecovery();
    installFetch(() => download([], { historyComplete: false }));
    const { run } = await sync([]);
    await run;
    expect(await AsyncStorage.getItem('rhythm_last_sync_time')).toBeNull();
    expect(
      await AsyncStorage.getItem(`rhythm_history_etag_v1:${userId}`)
    ).toBeNull();
  });

  it('sends the stored ETag and skips the write on 304 Not Modified', async () => {
    // Freeze "now" at local noon so both syncs fall on the same local day in
    // any time zone. Only Date is faked; real timers and microtasks keep the
    // request-timeout and async storage code running normally.
    jest.useFakeTimers({
      now: new Date(2026, 2, 5, 12, 0, 0),
      doNotFake: [
        'hrtime',
        'nextTick',
        'performance',
        'queueMicrotask',
        'requestAnimationFrame',
        'cancelAnimationFrame',
        'requestIdleCallback',
        'cancelIdleCallback',
        'setImmediate',
        'clearImmediate',
        'setInterval',
        'clearInterval',
        'setTimeout',
        'clearTimeout',
      ],
    });
    await skipRecovery();
    await AsyncStorage.setItem(`rhythm_history_etag_v1:${userId}`, '"v1"');
    const setItem = jest.mocked(AsyncStorage.setItem);
    setItem.mockClear();
    const { requests } = installFetch(() => ({ status: 304 }));

    const latest = [benchPress()];
    const first = await sync([], { getLatestActivities: () => latest });
    await first.run;
    expect(requests[0].headers['If-None-Match']).toBe('"v1"');
    // Refreshes date-sensitive views once per day using the latest local list.
    expect(first.onUpdated).toHaveBeenCalledWith(latest);
    expect(setItem).not.toHaveBeenCalledWith('activities', expect.anything());

    const second = await sync([]);
    await second.run;
    expect(second.onUpdated).not.toHaveBeenCalled();
  });

  it('rejects a server error but still uploads queued edits', async () => {
    await skipRecovery();
    await addToPendingSync(at(benchPress(), NEW));
    const { requests } = installFetch(req =>
      req.method === 'GET' ? { status: 500 } : uploadsOk(req)
    );
    const { run } = await sync([]);
    await expect(run).rejects.toThrow('Workout download failed (500)');
    expect(requests.map(r => r.method)).toEqual(['GET', 'POST']);
    expect(await pending()).toEqual([]);
  });

  it('rejects a malformed response without touching local data', async () => {
    await skipRecovery();
    installFetch(req =>
      req.method === 'GET' ? { body: { activities: 'nope' } } : uploadsOk(req)
    );
    const { run, onUpdated } = await sync([benchPress()]);
    await expect(run).rejects.toThrow('Invalid workout sync response');
    expect(onUpdated).not.toHaveBeenCalled();
  });

  it('rejects a network failure', async () => {
    await skipRecovery();
    globalThis.fetch = jest.fn(() =>
      Promise.reject(new TypeError('Network request failed'))
    ) as unknown as typeof fetch;
    const { run } = await sync([]);
    await expect(run).rejects.toThrow('Network request failed');
  });

  it('shares one in-flight sync between concurrent callers', async () => {
    await skipRecovery();
    const { requests } = installFetch(() => download([]));
    const a = await sync([]);
    const b = await sync([]);
    expect(b.run).toBe(a.run);
    await Promise.all([a.run, b.run]);
    expect(requests.filter(r => r.method === 'GET')).toHaveLength(1);
  });
});

describe('conflict handling (last write wins)', () => {
  async function mergeWith(local: Activity[], server: Synced[]) {
    await skipRecovery();
    installFetch(() => download(server));
    const { run, onUpdated } = await sync(local);
    await run;
    const merged: Activity[] = onUpdated.mock.calls[0][0];
    return (id: string) => merged.find(a => a.id === id);
  }

  it('takes the server copy when it is newer', async () => {
    const find = await mergeWith(
      [at(benchPress(), OLD)],
      [at({ ...benchPress(), name: 'Server' }, NEW)]
    );
    expect(find('bench')?.name).toBe('Server');
  });

  it('keeps the local copy when it is newer', async () => {
    const find = await mergeWith(
      [at({ ...benchPress(), name: 'Local' }, NEW)],
      [at({ ...benchPress(), name: 'Server' }, OLD)]
    );
    expect(find('bench')?.name).toBe('Local');
  });

  it('lets any server copy beat a legacy local record without a timestamp', async () => {
    const { updated_at: _omit, ...legacy } = benchPress();
    const find = await mergeWith(
      [{ ...legacy, name: 'Legacy' }],
      [at({ ...benchPress(), name: 'Server' }, OLD)]
    );
    expect(find('bench')?.name).toBe('Server');
  });

  it('honors a newer server tombstone', async () => {
    const find = await mergeWith(
      [at(benchPress(), OLD)],
      [{ ...at(benchPress(), NEW), deleted_at: NEW }]
    );
    expect(find('bench')).toBeUndefined();
  });

  it('ignores a stale server tombstone so newer local edits survive', async () => {
    const find = await mergeWith(
      [at(benchPress(), NEW)],
      [{ ...at(benchPress(), OLD), deleted_at: OLD }]
    );
    expect(find('bench')).toBeDefined();
  });

  it('adds activities that only exist on the server, but not tombstones', async () => {
    const find = await mergeWith(
      [],
      [at(legDay(), NEW), { ...at(morningRun(), NEW), deleted_at: NEW }]
    );
    expect(find('legs')).toBeDefined();
    expect(find('run')).toBeUndefined();
  });

  // The server sends null for empty superset columns; the merge takes the
  // newer server copy as is, like any other field.
  it('takes a newer server copy whose superset fields are null', async () => {
    const [row] = supersetPair();
    const find = await mergeWith(
      [at(row, OLD)],
      [
        {
          ...at({ ...row, name: 'Server' }, NEW),
          supersetId: null,
          supersetPosition: null,
        } as unknown as Synced,
      ]
    );
    expect(find('row')).toMatchObject({
      name: 'Server',
      supersetId: null,
      supersetPosition: null,
    });
  });
});

describe('pending edits', () => {
  it('backfills local history into the queue once and uploads it', async () => {
    const { requests } = installFetch(req =>
      req.method === 'GET' ? download([]) : uploadsOk(req)
    );
    const { run } = await sync([at(benchPress(), MID), legDay()]);
    await run;

    const post = requests.find(r => r.method === 'POST');
    expect(post?.headers).toMatchObject({
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
    });
    expect(ids((post?.body as { activities: Synced[] }).activities)).toEqual([
      'bench',
      'legs',
    ]);
    expect(await pending()).toEqual([]);
    expect(
      await AsyncStorage.getItem(`rhythm_recovery_backup_v2:${userId}`)
    ).toContain('bench');

    // Second sync: backfill already done, nothing to upload.
    requests.length = 0;
    const again = await sync([benchPress()]);
    await again.run;
    expect(requests.map(r => r.method)).toEqual(['GET']);
  });

  it('applies queued edits over an older server copy', async () => {
    await skipRecovery();
    await addToPendingSync(at({ ...benchPress(), name: 'Queued' }, NEW));
    // Upload fails so the edit stays queued while the download is merged.
    installFetch(req =>
      req.method === 'GET'
        ? download([at({ ...benchPress(), name: 'Server' }, MID)])
        : { status: 503 }
    );
    const { run, onUpdated } = await sync([at(benchPress(), OLD)]);
    await expect(run).rejects.toThrow('Some workouts have not uploaded');
    expect(onUpdated.mock.calls[0][0][0].name).toBe('Queued');
    expect(ids(await pending())).toEqual(['bench']);
  });

  it('uploads in batches of 50', async () => {
    await skipRecovery();
    await addManyToPendingSync(
      Array.from({ length: 120 }, (_, i) => at(makeActivity(`a${i}`), NEW))
    );
    const { requests } = installFetch(uploadsOk);
    await expect(flushPendingSync(TOKEN)).resolves.toBe(true);
    expect(
      requests.map(r => (r.body as { activities: unknown[] }).activities.length)
    ).toEqual([50, 50, 20]);
  });

  it('keeps conflicted records queued, stops, and applies the server versions', async () => {
    await skipRecovery();
    await addManyToPendingSync([at(benchPress(), NEW), at(morningRun(), NEW)]);
    installFetch(req =>
      req.method === 'GET'
        ? download([])
        : {
            body: {
              synced: 1,
              conflicts: ['run'],
              serverActivities: [
                at(
                  { ...morningRun(), name: 'Server run' },
                  '2027-01-01T00:00:00.000Z'
                ),
              ],
              syncTime: SYNC_TIME,
            },
          }
    );
    const { run, onUpdated } = await sync([]);
    await expect(run).rejects.toThrow('Some workouts have not uploaded');
    expect(ids(await pending())).toEqual(['run']);
    const last = onUpdated.mock.calls[onUpdated.mock.calls.length - 1][0];
    expect(last.find((a: Activity) => a.id === 'run').name).toBe('Server run');
  });

  it('keeps the queue when the upload fails', async () => {
    await addToPendingSync(at(benchPress(), NEW));
    installFetch(() => ({ status: 500 }));
    await expect(flushPendingSync(TOKEN)).resolves.toBe(false);
    expect(ids(await pending())).toEqual(['bench']);
  });

  it('keeps an edit made while its older version was uploading', async () => {
    await addToPendingSync(at(benchPress(), MID));
    installFetch(async req => {
      await addToPendingSync(at({ ...benchPress(), name: 'Newer' }, NEW));
      return uploadsOk(req);
    });
    // The sent version is acknowledged; the newer one remains to upload.
    await expect(flushPendingSync(TOKEN)).resolves.toBe(false);
    expect(await pending()).toEqual([
      at({ ...benchPress(), name: 'Newer' }, NEW),
    ]);
  });

  it('reports an empty queue as drained without a request', async () => {
    const { requests } = installFetch(uploadsOk);
    await expect(flushPendingSync(TOKEN)).resolves.toBe(true);
    expect(requests).toHaveLength(0);
  });

  // Regression: the backend leaves superset_id/superset_position unchanged
  // when the keys are absent, so a dissolved member stayed grouped on the
  // server. Live entries must send explicit nulls.
  describe('superset fields in the upload body', () => {
    const posted = (request: RecordedRequest | undefined) =>
      (request?.body as { activities: Record<string, unknown>[] }).activities;
    const [row] = supersetPair();

    it('sends null for a live entry without a superset, and keeps the queue shape', async () => {
      await skipRecovery();
      await addManyToPendingSync([
        at(benchPress(), NEW),
        at(row, NEW),
        { ...at(triset()[0], NEW), deleted_at: NEW },
        { ...at(morningRun(), NEW), deleted_at: NEW },
      ]);
      // The queue keeps the local Activity shape: no keys, no nulls.
      const queued = await pending();
      expect(queued.find(a => a.id === 'bench')).not.toHaveProperty(
        'supersetId'
      );
      const { requests } = installFetch(uploadsOk);
      await expect(flushPendingSync(TOKEN)).resolves.toBe(true);

      const sent = posted(requests[0]);
      const byId = new Map(sent.map(a => [a.id, a]));
      expect(byId.get('bench')).toEqual({
        ...at(benchPress(), NEW),
        supersetId: null,
        supersetPosition: null,
      });
      // A grouped entry keeps its values.
      expect(byId.get('row')).toMatchObject({
        supersetId: SUPERSET_ID,
        supersetPosition: 1,
      });
      // Tombstones are sent as stored.
      expect(byId.get('press')).toEqual({
        ...at(triset()[0], NEW),
        deleted_at: NEW,
      });
      expect(byId.get('run')).toEqual({
        ...at(morningRun(), NEW),
        deleted_at: NEW,
      });
      expect(byId.get('run')).not.toHaveProperty('supersetId');
      // The sent versions are acknowledged even though the body differs.
      expect(await pending()).toEqual([]);
    });

    it('sends null for backfilled local history too', async () => {
      const { requests } = installFetch(req =>
        req.method === 'GET' ? download([]) : uploadsOk(req)
      );
      const { run } = await sync([at(benchPress(), MID)]);
      await run;
      const sent = posted(requests.find(r => r.method === 'POST'));
      expect(sent).toEqual([
        { ...at(benchPress(), MID), supersetId: null, supersetPosition: null },
      ]);
    });
  });

  it('pushActivityChange queues an edit or a tombstone', async () => {
    await pushActivityChange(TOKEN, benchPress());
    await pushActivityChange(TOKEN, morningRun(), true);
    const queued = await pending();
    expect(queued.map(a => a.id).sort()).toEqual(['bench', 'run']);
    const bench = queued.find(a => a.id === 'bench');
    expect(bench).toMatchObject({ id: 'bench', name: benchPress().name });
    expect(bench?.deleted_at).toBeUndefined();
    expect(queued.find(a => a.id === 'run')?.deleted_at).toEqual(
      expect.any(String)
    );
  });
});

describe('clearSyncData (sign-out)', () => {
  it('removes queue, cursor, and per-user markers but keeps workouts', async () => {
    await addToPendingSync(at(benchPress(), NEW));
    await AsyncStorage.multiSet([
      ['rhythm_last_sync_time', SYNC_TIME],
      [`rhythm_pending_sync_backfill_v2:${userId}`, 'complete'],
      [`rhythm_history_recovery_v2:${userId}`, 'complete'],
      [`rhythm_history_etag_v1:${userId}`, '"v1"'],
      ['activities', '[]'],
    ]);
    await clearSyncData();
    expect([...(await AsyncStorage.getAllKeys())]).toEqual(['activities']);
  });

  it('abandons an in-flight upload from the previous account', async () => {
    await addToPendingSync(at(benchPress(), NEW));
    let release: () => void = () => {};
    installFetch(
      req =>
        new Promise(resolve => {
          release = () => resolve(uploadsOk(req));
        })
    );
    const flush = flushPendingSync(TOKEN);
    await new Promise(resolve => setTimeout(resolve, 0));
    await clearSyncData();
    release();
    await expect(flush).resolves.toBe(false);
  });
});

describe('realtime helpers', () => {
  const remote = (activity: Activity, updated_at: string) => ({
    ...activity,
    updated_at,
  });

  it('filterRemoteActivities drops rows whose activity has a queued upload', async () => {
    await addToPendingSync(at(benchPress(), MID));
    const rows = [remote(benchPress(), NEW), remote(legDay(), NEW)];
    const { apply, pendingIds } = await filterRemoteActivities(rows);
    expect(ids(apply)).toEqual(['legs']);
    expect(pendingIds).toEqual(['bench']);
  });

  // The sync middleware starts the enqueue during dispatch and does not wait
  // for the storage write. A check that starts afterwards must still see it.
  it('filterRemoteActivities sees an enqueue that started before it', async () => {
    const enqueue = addManyToPendingSync([at(benchPress(), MID)]);
    expect(await filterRemoteActivities([remote(benchPress(), NEW)])).toEqual({
      apply: [],
      pendingIds: ['bench'],
    });
    await enqueue;
  });

  it('filterRemoteActivities drops rows not newer than a local deletion', async () => {
    await addManyToPendingSync([{ ...at(benchPress(), MID), deleted_at: MID }]);
    // The tombstone uploaded and left the queue.
    await AsyncStorage.setItem('rhythm_pending_sync', '[]');
    expect(
      await filterRemoteActivities([
        remote(benchPress(), OLD),
        remote(benchPress(), MID),
      ])
    ).toEqual({ apply: [], pendingIds: [] });
    expect(
      ids((await filterRemoteActivities([remote(benchPress(), NEW)])).apply)
    ).toEqual(['bench']);
  });

  it('a later live upload of the same id lifts its deletion', async () => {
    await addManyToPendingSync([{ ...at(benchPress(), OLD), deleted_at: OLD }]);
    await addManyToPendingSync([at(benchPress(), MID)]);
    await AsyncStorage.setItem('rhythm_pending_sync', '[]');
    expect(
      ids((await filterRemoteActivities([remote(benchPress(), MID)])).apply)
    ).toEqual(['bench']);
  });

  it('clearSyncData forgets deletions and moves to a new generation', async () => {
    await addManyToPendingSync([{ ...at(benchPress(), MID), deleted_at: MID }]);
    const generation = getSyncGeneration();
    await clearSyncData();
    expect(getSyncGeneration()).not.toBe(generation);
    expect(
      ids((await filterRemoteActivities([remote(benchPress(), OLD)])).apply)
    ).toEqual(['bench']);
  });

  it('waitForActiveHistorySync resolves at once when no sync is running', async () => {
    await expect(waitForActiveHistorySync()).resolves.toBeUndefined();
  });

  it('waitForActiveHistorySync waits for the running sync, even a failed one', async () => {
    let release: () => void = () => {};
    installFetch(req =>
      req.method === 'GET'
        ? new Promise(resolve => {
            release = () => resolve({ status: 500 });
          })
        : uploadsOk(req)
    );
    const { run } = await sync([]);
    const settled = jest.fn();
    const waiting = waitForActiveHistorySync().then(settled);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(settled).not.toHaveBeenCalled();

    release();
    await expect(run).rejects.toThrow('Workout download failed (500)');
    await waiting;
    expect(settled).toHaveBeenCalled();
  });
});

describe('onPendingPushSettled', () => {
  it('notifies after each upload of the queue, failed or not', async () => {
    const listener = jest.fn();
    const stop = onPendingPushSettled(listener);
    await addToPendingSync(at(benchPress(), NEW));
    installFetch(() => ({ status: 500 }));
    await flushPendingSync(TOKEN);
    expect(listener).toHaveBeenCalledTimes(1);
    installFetch(uploadsOk);
    await flushPendingSync(TOKEN);
    expect(listener).toHaveBeenCalledTimes(2);
    stop();
    await addToPendingSync(at(legDay(), NEW));
    await flushPendingSync(TOKEN);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
