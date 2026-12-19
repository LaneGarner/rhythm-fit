import AsyncStorage from '@react-native-async-storage/async-storage';
import * as slice from '../../redux/activitySlice';
import { setSyncAuth } from '../../redux/syncMiddleware';
import {
  addManyToPendingSync,
  flushPendingSync,
} from '../../services/syncService';
import { Activity } from '../../shared/activity';
import {
  benchPress,
  legDay,
  makeActivity,
  makeSet,
  morningRun,
  OTHER_DATE,
  SEED_DATE,
  SUPERSET_ID,
  supersetPair,
  triset,
  TRISET_ID,
} from '../fixtures/activities';
import { makeSession } from '../fixtures/users';
import { installFetch } from '../test-utils/fetch';
import { createTestStore } from '../test-utils/store';

// The real queue (AsyncStorage-backed) is used; only the network flush is
// stubbed so retries can be observed. addManyToPendingSync is wrapped so the
// batch each action hands to the queue can be inspected.
jest.mock('../../services/syncService', () => {
  const actual = jest.requireActual('../../services/syncService');
  return {
    ...actual,
    addManyToPendingSync: jest.fn(actual.addManyToPendingSync),
    flushPendingSync: jest.fn(),
  };
});
jest.mock('../../config/api', () => ({
  API_URL: 'https://api.rhythm.test',
  getApiEndpoint: (path: string) => `https://api.rhythm.test${path}`,
}));
const flush = jest.mocked(flushPendingSync);
const realFlush: typeof flushPendingSync = jest.requireActual(
  '../../services/syncService'
).flushPendingSync;
const addMany = jest.mocked(addManyToPendingSync);
/** The batch handed to the queue by the most recent call. */
const lastBatch = () => addMany.mock.calls.at(-1)?.[0] ?? [];
const batchIds = () => lastBatch().map(item => item.id);
const TOKEN = makeSession().access_token;
const NOW = '2026-03-05T09:30:00.000Z';

type Queued = Activity & { updated_at: string; deleted_at?: string };
async function queue(): Promise<Queued[]> {
  return JSON.parse(
    (await AsyncStorage.getItem('rhythm_pending_sync')) || '[]'
  );
}
const ids = (items: { id: string }[]) => items.map(item => item.id).sort();

type Uploaded = Omit<Queued, 'supersetId' | 'supersetPosition'> & {
  supersetId?: string | null;
  supersetPosition?: number | null;
};
/** What clears both superset columns on the server. */
const NO_SUPERSET = { supersetId: null, supersetPosition: null };
/**
 * Uploads the queue with the real uploader (fake fetch) and returns the
 * POSTed entry for each id, in the order given.
 */
async function uploaded(...activityIds: string[]) {
  const { requests } = installFetch(request => {
    const { activities } = request.body as { activities: unknown[] };
    return {
      body: {
        synced: activities.length,
        conflicts: [],
        serverActivities: [],
        syncTime: NOW,
      },
    };
  });
  expect(await realFlush(TOKEN)).toBe(true);
  const sent = requests.flatMap(
    request => (request.body as { activities: Uploaded[] }).activities
  );
  return activityIds.map(id => sent.find(entry => entry.id === id));
}

function signedInStore(activities: Activity[] = [benchPress()]) {
  setSyncAuth(TOKEN, true);
  return createTestStore(activities);
}

beforeEach(async () => {
  await AsyncStorage.clear();
  flush.mockReset().mockResolvedValue(true);
  addMany.mockClear();
  jest.useFakeTimers({ now: new Date(NOW) });
});
afterEach(async () => {
  setSyncAuth(null, false);
  await jest.runOnlyPendingTimersAsync();
  jest.useRealTimers();
});

describe('gating', () => {
  it('does nothing while signed out', async () => {
    setSyncAuth(null, true);
    const store = createTestStore([benchPress()]);
    store.dispatch(slice.addActivity(morningRun()));
    await jest.advanceTimersByTimeAsync(5000);
    expect(await queue()).toEqual([]);
    expect(flush).not.toHaveBeenCalled();
  });

  it('does nothing when the backend is not configured', async () => {
    setSyncAuth(TOKEN, false);
    const store = createTestStore([benchPress()]);
    store.dispatch(slice.addActivity(morningRun()));
    await jest.advanceTimersByTimeAsync(5000);
    expect(await queue()).toEqual([]);
  });

  it.each([
    ['setActivities', slice.setActivities([legDay()])],
    ['clearAllActivities', slice.clearAllActivities()],
    ['unrelated', { type: 'other/action' }],
  ])('does not sync %s', async (_name, action) => {
    const store = signedInStore();
    store.dispatch(action);
    await jest.advanceTimersByTimeAsync(5000);
    expect(await queue()).toEqual([]);
    expect(flush).not.toHaveBeenCalled();
  });
});

describe('what each action queues', () => {
  it('addActivity / updateActivity queue the payload with a fresh timestamp', async () => {
    const store = signedInStore();
    store.dispatch(slice.addActivity(morningRun()));
    store.dispatch(slice.updateActivity({ ...benchPress(), name: 'Renamed' }));
    await jest.advanceTimersByTimeAsync(0);
    const queued = await queue();
    expect(ids(queued)).toEqual(['bench', 'run']);
    expect(queued.find(a => a.id === 'bench')).toMatchObject({
      name: 'Renamed',
      updated_at: NOW,
    });
    expect(queued.every(a => a.deleted_at === undefined)).toBe(true);
  });

  it('batchUpdateActivities queues every payload item', async () => {
    const store = signedInStore([benchPress(), morningRun()]);
    store.dispatch(slice.batchUpdateActivities([benchPress(), morningRun()]));
    await jest.advanceTimersByTimeAsync(0);
    expect(ids(await queue())).toEqual(['bench', 'run']);
  });

  it('deleteActivity queues a tombstone carrying the deleted record', async () => {
    const store = signedInStore([benchPress(), morningRun()]);
    store.dispatch(slice.deleteActivity('run'));
    await jest.advanceTimersByTimeAsync(0);
    expect(await queue()).toEqual([
      { ...morningRun(), updated_at: NOW, deleted_at: NOW },
    ]);
  });

  it('deleteActivity of an unknown id still queues a minimal tombstone', async () => {
    const store = signedInStore();
    store.dispatch(slice.deleteActivity('ghost'));
    await jest.advanceTimersByTimeAsync(0);
    expect(await queue()).toEqual([
      expect.objectContaining({ id: 'ghost', deleted_at: NOW }),
    ]);
  });

  it('deleteActivitiesForDate tombstones every activity on that date', async () => {
    const store = signedInStore([benchPress(), morningRun(), legDay()]);
    store.dispatch(slice.deleteActivitiesForDate(SEED_DATE));
    await jest.advanceTimersByTimeAsync(0);
    const queued = await queue();
    expect(ids(queued)).toEqual(['bench', 'run']);
    expect(queued.every(a => a.deleted_at === NOW)).toBe(true);
  });

  it('applyCoachCalendarPatch tombstones removals and queues upserts', async () => {
    const store = signedInStore([benchPress(), morningRun()]);
    store.dispatch(
      slice.applyCoachCalendarPatch({
        remove: ['run'],
        upsert: [makeActivity('plan')],
      })
    );
    await jest.advanceTimersByTimeAsync(0);
    const queued = await queue();
    expect(ids(queued)).toEqual(['plan', 'run']);
    expect(queued.find(a => a.id === 'run')?.deleted_at).toBe(NOW);
    const plan = queued.find(a => a.id === 'plan');
    expect(plan).toMatchObject({ id: 'plan' });
    expect(plan?.deleted_at).toBeUndefined();
  });

  // Regression: the reducer keeps an id that is both removed and upserted,
  // but the tombstone was queued first and the live copy was then dropped as
  // a repeat, so the server deleted an activity the app kept.
  it('applyCoachCalendarPatch queues the live copy of an id both removed and upserted', async () => {
    const store = signedInStore([benchPress(), morningRun()]);
    store.dispatch(
      slice.applyCoachCalendarPatch({
        remove: ['bench', 'run'],
        upsert: [{ ...benchPress(), name: 'Kept' }],
      })
    );
    expect(store.getState().activities.data.map(a => a.id)).toEqual(['bench']);
    expect(batchIds().sort()).toEqual(['bench', 'run']);
    const bench = lastBatch().find(a => a.id === 'bench');
    expect(bench).toMatchObject({ name: 'Kept', updated_at: NOW });
    expect(bench?.deleted_at).toBeUndefined();
    await jest.advanceTimersByTimeAsync(0);
    const queued = await queue();
    expect(queued.find(a => a.id === 'bench')?.deleted_at).toBeUndefined();
    expect(queued.find(a => a.id === 'run')?.deleted_at).toBe(NOW);
  });

  // Guard: a coach copy adds activities with new ids. Only the copies are
  // queued, still grouped; the originals are untouched.
  it('applyCoachCalendarPatch copying a pair queues only the grouped copies', async () => {
    const store = signedInStore([...supersetPair(), benchPress()]);
    const originals = store.getState().activities.data;
    const COPY_ID = 'superset-copy';
    const copies = supersetPair().map(a => ({
      ...a,
      id: `${a.id}-copy`,
      date: OTHER_DATE,
      supersetId: COPY_ID,
    }));
    store.dispatch(
      slice.applyCoachCalendarPatch({ remove: [], upsert: copies })
    );
    expect(
      lastBatch().map(a => [
        a.id,
        a.date,
        a.supersetId,
        a.supersetPosition,
        a.deleted_at,
      ])
    ).toEqual([
      ['row-copy', OTHER_DATE, COPY_ID, 1, undefined],
      ['curl-copy', OTHER_DATE, COPY_ID, 2, undefined],
    ]);
    const state = store.getState().activities.data;
    for (const original of originals) {
      expect(state.find(a => a.id === original.id)).toBe(original);
    }
    await jest.advanceTimersByTimeAsync(0);
    expect(ids(await queue())).toEqual(['curl-copy', 'row-copy']);
  });

  it('week completion queues only that week, with the new completion state', async () => {
    const store = signedInStore([benchPress(), legDay()]);
    store.dispatch(slice.markAllActivitiesCompleteForWeek([OTHER_DATE]));
    await jest.advanceTimersByTimeAsync(0);
    expect(await queue()).toEqual([
      expect.objectContaining({ id: 'legs', completed: true }),
    ]);

    store.dispatch(slice.markAllActivitiesIncompleteForWeek([OTHER_DATE]));
    await jest.advanceTimersByTimeAsync(0);
    expect((await queue())[0].completed).toBe(false);
  });

  it('reorderActivities queues each known reordered activity with its new order', async () => {
    const store = signedInStore([benchPress(), morningRun()]);
    store.dispatch(
      slice.reorderActivities({
        date: SEED_DATE,
        orderedIds: ['run', 'ghost', 'bench'],
      })
    );
    await jest.advanceTimersByTimeAsync(0);
    const queued = await queue();
    expect(ids(queued)).toEqual(['bench', 'run']);
    expect(queued.find(a => a.id === 'bench')?.order).toBe(2);
  });

  it('superset actions queue the activities whose grouping changed', async () => {
    const store = signedInStore([
      benchPress(),
      morningRun(),
      ...supersetPair(),
    ]);
    store.dispatch(slice.createSuperset({ activityIds: ['bench', 'run'] }));
    await jest.advanceTimersByTimeAsync(0);
    const created = await queue();
    expect(ids(created)).toEqual(['bench', 'run']);
    expect(created[0].supersetId).toBeDefined();

    await AsyncStorage.clear();
    store.dispatch(
      slice.addToSuperset({ supersetId: SUPERSET_ID, activityId: 'bench' })
    );
    await jest.advanceTimersByTimeAsync(0);
    // 'bench' leaves the bench/run pair, so 'run' dissolves and is queued too.
    const added = await queue();
    expect(added).toHaveLength(2);
    expect(ids(added)).toEqual(['bench', 'run']);
    expect(added.find(a => a.id === 'bench')).toMatchObject({
      id: 'bench',
      supersetPosition: 3,
    });
    const [dissolved] = await uploaded('run');
    expect(dissolved).toMatchObject(NO_SUPERSET);

    await AsyncStorage.clear();
    store.dispatch(
      slice.swapSupersetOrder({
        supersetId: SUPERSET_ID,
        id1: 'row',
        id2: 'curl',
      })
    );
    await jest.advanceTimersByTimeAsync(0);
    expect(ids(await queue())).toEqual(['curl', 'row']);

    await AsyncStorage.clear();
    // Move the clock past the earlier edits, so the reducer's and the
    // middleware's timestamps show that each old member was stamped and
    // queued by breakSuperset itself.
    const breakTime = new Date(Date.parse(NOW) + 5000).toISOString();
    jest.setSystemTime(Date.parse(breakTime));
    store.dispatch(slice.breakSuperset(SUPERSET_ID));
    await jest.advanceTimersByTimeAsync(0);
    const broken = await queue();
    expect(ids(broken)).toEqual(['bench', 'curl', 'row']);
    const state = store.getState().activities.data;
    const sent = await uploaded('bench', 'curl', 'row');
    ['bench', 'curl', 'row'].forEach((id, index) => {
      expect(state.find(a => a.id === id)?.updated_at).toBe(breakTime);
      const member = broken.find(a => a.id === id);
      expect(member).toMatchObject({ id, updated_at: breakTime });
      expect(sent[index]).toMatchObject({ id, ...NO_SUPERSET });
    });
  });

  it('removeFromSuperset queues the removed activity without its grouping', async () => {
    const store = signedInStore(triset());
    store.dispatch(slice.removeFromSuperset('raise'));
    await jest.advanceTimersByTimeAsync(0);
    const [raise] = await uploaded('raise');
    expect(raise).toMatchObject({ id: 'raise', ...NO_SUPERSET });
  });

  // Regression: a dissolved activity is stored without superset keys, and
  // JSON drops absent keys. The backend leaves the columns unchanged when the
  // keys are missing, so the server kept the old grouping.
  it('a dissolved pair uploads explicit nulls while local state keeps no keys', async () => {
    const store = signedInStore(supersetPair());
    store.dispatch(slice.removeFromSuperset('row'));
    await jest.advanceTimersByTimeAsync(0);

    for (const activity of store.getState().activities.data) {
      expect(activity).not.toHaveProperty('supersetId');
      expect(activity).not.toHaveProperty('supersetPosition');
    }
    for (const entry of await queue()) {
      expect(entry).not.toHaveProperty('supersetId');
      expect(entry).not.toHaveProperty('supersetPosition');
    }
    const sent = await uploaded('row', 'curl');
    expect(sent).toEqual([
      expect.objectContaining({ id: 'row', ...NO_SUPERSET }),
      expect.objectContaining({ id: 'curl', ...NO_SUPERSET }),
    ]);
    expect(await queue()).toEqual([]);
  });

  // Regression: a superset action the reducer ignores used to queue the
  // untouched activity with a fresh updated_at, which could overwrite a newer
  // edit made on another device.
  it.each([
    [
      'createSuperset with one known id',
      slice.createSuperset({ activityIds: ['bench', 'ghost'] }),
    ],
    [
      'removeFromSuperset outside a superset',
      slice.removeFromSuperset('bench'),
    ],
    [
      'swapSupersetOrder with one unknown id',
      slice.swapSupersetOrder({
        supersetId: SUPERSET_ID,
        id1: 'row',
        id2: 'ghost',
      }),
    ],
    [
      'addToSuperset of an unknown id',
      slice.addToSuperset({ supersetId: SUPERSET_ID, activityId: 'ghost' }),
    ],
  ])(
    '%s queues nothing when the reducer changes nothing',
    async (_name, action) => {
      const store = signedInStore([benchPress(), ...supersetPair()]);
      const before = store.getState().activities.data;
      store.dispatch(action);
      expect(store.getState().activities.data).toBe(before);
      await jest.advanceTimersByTimeAsync(5000);
      expect(addMany).not.toHaveBeenCalled();
      expect(await queue()).toEqual([]);
      expect(flush).not.toHaveBeenCalled();
    }
  );

  it('createSuperset queues a repeated id once', async () => {
    const store = signedInStore([benchPress(), morningRun()]);
    store.dispatch(
      slice.createSuperset({ activityIds: ['run', 'run', 'bench'] })
    );
    expect(batchIds()).toEqual(['run', 'bench']);
    await jest.advanceTimersByTimeAsync(0);
    expect(ids(await queue())).toEqual(['bench', 'run']);
  });

  // reorderActivities enqueues once per orderedIds entry, so a repeated id
  // reaches the enqueueForSync guard (first entry wins).
  it('reorderActivities queues a repeated id once', async () => {
    const store = signedInStore([benchPress(), morningRun()]);
    store.dispatch(
      slice.reorderActivities({
        date: SEED_DATE,
        orderedIds: ['run', 'bench', 'run'],
      })
    );
    expect(batchIds()).toEqual(['run', 'bench']);
    const run = store.getState().activities.data.find(a => a.id === 'run');
    expect(lastBatch()[0]).toMatchObject({ id: 'run', order: run?.order });
  });

  it('an action that resolves no activity writes and flushes nothing', async () => {
    const store = signedInStore([benchPress()]);
    store.dispatch(
      slice.reorderActivities({ date: SEED_DATE, orderedIds: ['ghost'] })
    );
    await jest.advanceTimersByTimeAsync(5000);
    expect(addMany).not.toHaveBeenCalled();
    expect(await queue()).toEqual([]);
    expect(flush).not.toHaveBeenCalled();
  });

  // Regression (#70): removing a member renumbers (or, for a pair, dissolves)
  // the remaining members locally, but only the removed activity was queued.
  // The server and other devices kept the stale supersetId/supersetPosition.
  describe('removeFromSuperset of a pair member', () => {
    let queuedIds: string[];
    beforeEach(async () => {
      const store = signedInStore(supersetPair());
      store.dispatch(slice.removeFromSuperset('row'));
      await jest.advanceTimersByTimeAsync(0);
      // The pair dissolved locally, and the removed member was queued.
      const curl = store.getState().activities.data.find(a => a.id === 'curl');
      expect(curl).toMatchObject({ id: 'curl' });
      expect(curl?.supersetId).toBeUndefined();
      queuedIds = ids(await queue());
      expect(queuedIds).toContain('row');
    });

    it('also queues the remaining members', () => {
      expect(queuedIds).toEqual(['curl', 'row']);
    });
  });

  // Regression (#70): same gap when a superset member is deleted. The
  // surviving member was dissolved/renumbered locally but never queued.
  describe('deleteActivity of a pair member', () => {
    let queuedIds: string[];
    beforeEach(async () => {
      const store = signedInStore(supersetPair());
      store.dispatch(slice.deleteActivity('row'));
      await jest.advanceTimersByTimeAsync(0);
      // The survivor's pair dissolved locally, and the tombstone was queued.
      const curl = store.getState().activities.data.find(a => a.id === 'curl');
      expect(curl).toMatchObject({ id: 'curl' });
      expect(curl?.supersetId).toBeUndefined();
      queuedIds = ids(await queue());
      expect(queuedIds).toContain('row');
    });

    it('queues the survivors', () => {
      expect(queuedIds).toEqual(['curl', 'row']);
    });
  });

  it('removeFromSuperset of a pair member queues the dissolved survivor once, as stored after the change', async () => {
    const store = signedInStore(supersetPair());
    // The survivor already has an older pending upload.
    await addManyToPendingSync([
      { ...supersetPair()[1], updated_at: '2026-03-01T00:00:00.000Z' },
    ]);
    store.dispatch(slice.removeFromSuperset('row'));
    await jest.advanceTimersByTimeAsync(0);
    // The stored queue is keyed by id, so check the batch itself for repeats.
    expect(batchIds()).toEqual(['row', 'curl']);
    const queued = await queue();
    expect(ids(queued)).toEqual(['curl', 'row']);
    const curl = queued.find(a => a.id === 'curl');
    expect(curl).toMatchObject({ id: 'curl', updated_at: NOW });
    expect(curl?.deleted_at).toBeUndefined();
    const [sentCurl] = await uploaded('curl');
    expect(sentCurl).toMatchObject({ updated_at: NOW, ...NO_SUPERSET });
    expect(sentCurl?.deleted_at).toBeUndefined();
  });

  it('removeFromSuperset of a triset member queues each renumbered survivor once', async () => {
    const store = signedInStore([...triset(), benchPress()]);
    store.dispatch(slice.removeFromSuperset('press'));
    await jest.advanceTimersByTimeAsync(0);
    expect(batchIds()).toEqual(['press', 'raise', 'dip']);
    const queued = await queue();
    expect(ids(queued)).toEqual(['dip', 'press', 'raise']);
    expect(queued.find(a => a.id === 'raise')).toMatchObject({
      supersetId: TRISET_ID,
      supersetPosition: 1,
    });
    expect(queued.find(a => a.id === 'dip')).toMatchObject({
      supersetId: TRISET_ID,
      supersetPosition: 2,
    });
    const [press] = await uploaded('press');
    expect(press).toMatchObject(NO_SUPERSET);
  });

  it('deleteActivity of a triset member tombstones it and queues each renumbered survivor once', async () => {
    const store = signedInStore([...triset(), benchPress()]);
    // A survivor already pending must be replaced, not duplicated.
    await addManyToPendingSync([
      { ...triset()[2], updated_at: '2026-03-01T00:00:00.000Z' },
    ]);
    store.dispatch(slice.deleteActivity('press'));
    await jest.advanceTimersByTimeAsync(0);
    expect(batchIds()).toEqual(['press', 'raise', 'dip']);
    const queued = await queue();
    expect(ids(queued)).toEqual(['dip', 'press', 'raise']);
    expect(queued.find(a => a.id === 'press')?.deleted_at).toBe(NOW);
    expect(queued.find(a => a.id === 'raise')).toMatchObject({
      supersetId: TRISET_ID,
      supersetPosition: 1,
      updated_at: NOW,
    });
    expect(queued.find(a => a.id === 'dip')).toMatchObject({
      supersetId: TRISET_ID,
      supersetPosition: 2,
      updated_at: NOW,
    });
    for (const id of ['raise', 'dip']) {
      expect(queued.find(a => a.id === id)?.deleted_at).toBeUndefined();
    }
  });

  it('deleteActivity of a pair member queues the dissolved survivor and keeps the deleted one a tombstone', async () => {
    const store = signedInStore(supersetPair());
    store.dispatch(slice.deleteActivity('row'));
    await jest.advanceTimersByTimeAsync(0);
    const queued = await queue();
    expect(ids(queued)).toEqual(['curl', 'row']);
    expect(queued.find(a => a.id === 'row')?.deleted_at).toBe(NOW);
    const curl = queued.find(a => a.id === 'curl');
    expect(curl?.deleted_at).toBeUndefined();
    expect(store.getState().activities.data.map(a => a.id)).toEqual(['curl']);
    const [sentCurl, sentRow] = await uploaded('curl', 'row');
    expect(sentCurl).toMatchObject(NO_SUPERSET);
    expect(sentCurl?.deleted_at).toBeUndefined();
    // The tombstone is sent as stored, with its old grouping.
    expect(sentRow).toMatchObject({
      deleted_at: NOW,
      supersetId: SUPERSET_ID,
      supersetPosition: 1,
    });
  });

  it('deleteActivity of an activity outside a superset queues only that activity', async () => {
    const store = signedInStore([benchPress(), ...supersetPair()]);
    store.dispatch(slice.deleteActivity('bench'));
    await jest.advanceTimersByTimeAsync(0);
    const queued = await queue();
    expect(ids(queued)).toEqual(['bench']);
    expect(queued[0].deleted_at).toBe(NOW);
  });
});

// Regression: each action used to build its batch through a different number
// of awaits before taking the queue lock, so a later action could reach the
// lock first and an earlier action's stale snapshot would overwrite it
// (a deleted survivor came back live, or stale positions were uploaded).
describe('back-to-back dispatches queue in dispatch order', () => {
  function expectQueueMatchesStore(
    queued: Queued[],
    store: ReturnType<typeof signedInStore>,
    deletedIds: string[]
  ) {
    const live = store.getState().activities.data;
    for (const id of deletedIds) {
      expect(live.find(a => a.id === id)).toBeUndefined();
      expect(queued.find(a => a.id === id)?.deleted_at).toBe(NOW);
    }
    for (const activity of live) {
      const entry = queued.find(a => a.id === activity.id);
      if (!entry) continue;
      expect(entry.deleted_at).toBeUndefined();
      expect(entry.supersetId).toBe(activity.supersetId);
      expect(entry.supersetPosition).toBe(activity.supersetPosition);
    }
  }

  it('deleting every member of a pair tombstones both', async () => {
    const store = signedInStore(supersetPair());
    store.dispatch(slice.deleteActivity('row'));
    store.dispatch(slice.deleteActivity('curl'));
    await jest.advanceTimersByTimeAsync(0);
    const queued = await queue();
    expect(ids(queued)).toEqual(['curl', 'row']);
    expectQueueMatchesStore(queued, store, ['curl', 'row']);
  });

  it('deleting every member of a triset tombstones all three', async () => {
    const store = signedInStore([...triset(), benchPress()]);
    for (const id of ['press', 'raise', 'dip']) {
      store.dispatch(slice.deleteActivity(id));
    }
    await jest.advanceTimersByTimeAsync(0);
    const queued = await queue();
    expect(ids(queued)).toEqual(['dip', 'press', 'raise']);
    expectQueueMatchesStore(queued, store, ['press', 'raise', 'dip']);
  });

  it('two removeFromSuperset calls on a triset leave final grouping queued', async () => {
    const store = signedInStore(triset());
    store.dispatch(slice.removeFromSuperset('press'));
    store.dispatch(slice.removeFromSuperset('raise'));
    await jest.advanceTimersByTimeAsync(0);
    const queued = await queue();
    expect(ids(queued)).toEqual(['dip', 'press', 'raise']);
    expectQueueMatchesStore(queued, store, []);
    for (const entry of await uploaded('dip', 'press', 'raise')) {
      expect(entry).toMatchObject(NO_SUPERSET);
    }
  });
});

// F1: breakSuperset picked what to queue by "updated_at within the last
// second", which missed members and swept in unrelated activities.
describe('breakSuperset queues exactly the old members', () => {
  it('does not queue an unrelated activity edited in the same second', async () => {
    const store = signedInStore([benchPress(), ...supersetPair(), ...triset()]);
    store.dispatch(slice.updateActivity({ ...benchPress(), name: 'Renamed' }));
    addMany.mockClear();
    store.dispatch(slice.breakSuperset(SUPERSET_ID));
    expect(batchIds().sort()).toEqual(['curl', 'row']);
    for (const member of lastBatch()) {
      expect(member.deleted_at).toBeUndefined();
    }
    for (const member of await uploaded('curl', 'row')) {
      expect(member).toMatchObject(NO_SUPERSET);
      expect(member?.deleted_at).toBeUndefined();
    }
  });

  it('queues every member even when over a second passes between the reducer and the middleware', async () => {
    const store = signedInStore([...supersetPair(), benchPress()]);
    // A slow subscriber (e.g. a heavy re-render) runs after the reducer and
    // before the middleware reads the clock.
    const unsubscribe = store.subscribe(() => {
      jest.setSystemTime(Date.parse(NOW) + 2000);
    });
    store.dispatch(slice.breakSuperset(SUPERSET_ID));
    unsubscribe();
    expect(batchIds().sort()).toEqual(['curl', 'row']);
  });

  it('queues nothing for an unknown superset', async () => {
    const store = signedInStore([benchPress(), ...supersetPair()]);
    store.dispatch(slice.updateActivity({ ...benchPress(), name: 'Renamed' }));
    addMany.mockClear();
    store.dispatch(slice.breakSuperset('missing'));
    await jest.advanceTimersByTimeAsync(0);
    expect(addMany).not.toHaveBeenCalled();
  });
});

// F2: a coach patch or createSuperset can pull an activity out of its old
// superset. The old superset's remaining members must be renumbered (or the
// pair dissolved) and queued once with their stored state.
describe('superset survivors of coach patches and createSuperset', () => {
  it('a coach patch removing a pair member queues the dissolved survivor', async () => {
    const store = signedInStore(supersetPair());
    store.dispatch(
      slice.applyCoachCalendarPatch({ remove: ['row'], upsert: [] })
    );
    expect(batchIds().sort()).toEqual(['curl', 'row']);
    await jest.advanceTimersByTimeAsync(0);
    const queued = await queue();
    expect(queued.find(a => a.id === 'row')?.deleted_at).toBe(NOW);
    const curl = queued.find(a => a.id === 'curl');
    expect(curl).toMatchObject({ id: 'curl', updated_at: NOW });
    expect(curl?.deleted_at).toBeUndefined();
    const [sentCurl] = await uploaded('curl');
    expect(sentCurl).toMatchObject({ updated_at: NOW, ...NO_SUPERSET });
    expect(sentCurl?.deleted_at).toBeUndefined();
  });

  it('a coach patch moving a pair member out of the pair queues the dissolved survivor', async () => {
    const [row] = supersetPair();
    const store = signedInStore(supersetPair());
    store.dispatch(
      slice.applyCoachCalendarPatch({
        remove: [],
        upsert: [
          {
            ...row,
            date: OTHER_DATE,
            supersetId: undefined,
            supersetPosition: undefined,
          },
        ],
      })
    );
    expect(batchIds().sort()).toEqual(['curl', 'row']);
    for (const member of await uploaded('curl', 'row')) {
      expect(member).toMatchObject(NO_SUPERSET);
    }
  });

  it('a coach patch removing a triset member queues each renumbered survivor once', async () => {
    const store = signedInStore([...triset(), benchPress()]);
    store.dispatch(
      slice.applyCoachCalendarPatch({ remove: ['press'], upsert: [] })
    );
    expect(batchIds().sort()).toEqual(['dip', 'press', 'raise']);
    const batch = lastBatch();
    expect(batch.find(a => a.id === 'raise')).toMatchObject({
      supersetId: TRISET_ID,
      supersetPosition: 1,
    });
    expect(batch.find(a => a.id === 'dip')).toMatchObject({
      supersetId: TRISET_ID,
      supersetPosition: 2,
    });
  });

  // Guard (passes today): the shape CoachScreen really sends for a move.
  it('a coach patch moving a whole pair queues each member once, still grouped', async () => {
    const store = signedInStore(supersetPair());
    store.dispatch(
      slice.applyCoachCalendarPatch({
        remove: [],
        upsert: supersetPair().map(a => ({ ...a, date: OTHER_DATE })),
      })
    );
    expect(batchIds().sort()).toEqual(['curl', 'row']);
    expect(
      lastBatch().map(a => [a.id, a.supersetId, a.supersetPosition])
    ).toEqual([
      ['row', SUPERSET_ID, 1],
      ['curl', SUPERSET_ID, 2],
    ]);
  });

  it('createSuperset taking a pair member queues the dissolved survivor', async () => {
    const store = signedInStore([...supersetPair(), benchPress()]);
    store.dispatch(slice.createSuperset({ activityIds: ['row', 'bench'] }));
    expect(batchIds().sort()).toEqual(['bench', 'curl', 'row']);
    const [curl] = await uploaded('curl');
    expect(curl).toMatchObject(NO_SUPERSET);
  });

  it('createSuperset taking a triset member queues each renumbered survivor once', async () => {
    const store = signedInStore([...triset(), benchPress()]);
    store.dispatch(slice.createSuperset({ activityIds: ['press', 'bench'] }));
    expect(batchIds().sort()).toEqual(['bench', 'dip', 'press', 'raise']);
    const batch = lastBatch();
    expect(batch.find(a => a.id === 'raise')).toMatchObject({
      supersetId: TRISET_ID,
      supersetPosition: 1,
    });
    expect(batch.find(a => a.id === 'dip')).toMatchObject({
      supersetId: TRISET_ID,
      supersetPosition: 2,
    });
  });

  // Guard: an edit that keeps the member in its superset leaves the others
  // untouched, so nothing is repaired and nothing else is queued.
  it('a coach patch editing a triset member in place queues only that member', async () => {
    const [press] = triset();
    const store = signedInStore(triset());
    const [, raiseBefore, dipBefore] = store.getState().activities.data;
    store.dispatch(
      slice.applyCoachCalendarPatch({
        remove: [],
        upsert: [{ ...press, sets: [makeSet('press-1'), makeSet('press-2')] }],
      })
    );
    expect(batchIds()).toEqual(['press']);
    expect(lastBatch()[0]).toMatchObject({
      supersetId: TRISET_ID,
      supersetPosition: 1,
    });
    expect(lastBatch()[0].sets).toHaveLength(2);
    const [, raiseAfter, dipAfter] = store.getState().activities.data;
    expect(raiseAfter).toBe(raiseBefore);
    expect(dipAfter).toBe(dipBefore);
  });

  it('createSuperset of two triset members dissolves the third and queues each once', async () => {
    const store = signedInStore(triset());
    store.dispatch(slice.createSuperset({ activityIds: ['press', 'raise'] }));
    expect(batchIds()).toEqual(['press', 'raise', 'dip']);
    const [press, raise] = lastBatch();
    expect(press.supersetId).toEqual(expect.any(String));
    expect(press.supersetId).not.toBe(TRISET_ID);
    expect(press).toMatchObject({ supersetPosition: 1 });
    expect(raise).toMatchObject({
      supersetId: press.supersetId,
      supersetPosition: 2,
    });
    const dip = store.getState().activities.data.find(a => a.id === 'dip');
    expect(dip).not.toHaveProperty('supersetId');
    expect(dip).not.toHaveProperty('supersetPosition');
    const [sentDip] = await uploaded('dip');
    expect(sentDip).toMatchObject(NO_SUPERSET);
  });

  it('createSuperset across a pair and a triset repairs both and queues each once', async () => {
    const store = signedInStore([...supersetPair(), ...triset()]);
    store.dispatch(slice.createSuperset({ activityIds: ['row', 'press'] }));
    expect(batchIds()).toEqual(['row', 'press', 'curl', 'raise', 'dip']);
    const batch = lastBatch();
    const row = batch.find(a => a.id === 'row');
    expect(row?.supersetId).not.toBe(SUPERSET_ID);
    expect(row?.supersetId).not.toBe(TRISET_ID);
    expect(batch.find(a => a.id === 'press')).toMatchObject({
      supersetId: row?.supersetId,
      supersetPosition: 2,
    });
    expect(batch.find(a => a.id === 'raise')).toMatchObject({
      supersetId: TRISET_ID,
      supersetPosition: 1,
    });
    expect(batch.find(a => a.id === 'dip')).toMatchObject({
      supersetId: TRISET_ID,
      supersetPosition: 2,
    });
    const [curl] = await uploaded('curl');
    expect(curl).toMatchObject(NO_SUPERSET);
  });
});

// F3: addToSuperset of an activity that is already in another superset.
describe('addToSuperset from another superset', () => {
  it('queues the dissolved survivor of the old pair', async () => {
    const store = signedInStore([...supersetPair(), ...triset()]);
    store.dispatch(
      slice.addToSuperset({ supersetId: TRISET_ID, activityId: 'row' })
    );
    expect(batchIds().sort()).toEqual(['curl', 'row']);
    const batch = lastBatch();
    expect(batch.find(a => a.id === 'row')).toMatchObject({
      supersetId: TRISET_ID,
      supersetPosition: 4,
    });
    const [curl] = await uploaded('curl');
    expect(curl).toMatchObject(NO_SUPERSET);
  });

  it('queues each renumbered survivor of the old triset once', async () => {
    const store = signedInStore([...triset(), ...supersetPair()]);
    store.dispatch(
      slice.addToSuperset({ supersetId: SUPERSET_ID, activityId: 'press' })
    );
    expect(batchIds().sort()).toEqual(['dip', 'press', 'raise']);
    const batch = lastBatch();
    expect(batch.find(a => a.id === 'raise')).toMatchObject({
      supersetId: TRISET_ID,
      supersetPosition: 1,
    });
    expect(batch.find(a => a.id === 'dip')).toMatchObject({
      supersetId: TRISET_ID,
      supersetPosition: 2,
    });
  });
});

// F4: updates queued the action payload. An update for an activity that is
// gone (or never existed) is ignored by the reducer, but a live copy was still
// queued and replaced the pending tombstone, resurrecting it on the server.
describe('updates queue the stored activity, never a missing one', () => {
  it('updateActivity after a delete keeps the pending tombstone', async () => {
    const store = signedInStore([benchPress(), morningRun()]);
    store.dispatch(slice.deleteActivity('run'));
    store.dispatch(
      slice.updateActivity({ ...morningRun(), name: 'Late edit' })
    );
    await jest.advanceTimersByTimeAsync(0);
    expect(addMany).toHaveBeenCalledTimes(1);
    const queued = await queue();
    expect(ids(queued)).toEqual(['run']);
    expect(queued[0].deleted_at).toBe(NOW);
    expect(queued[0].name).toBe('Morning Run');
  });

  it('updateActivity of an unknown id queues nothing', async () => {
    const store = signedInStore([benchPress()]);
    store.dispatch(slice.updateActivity(makeActivity('ghost')));
    await jest.advanceTimersByTimeAsync(5000);
    expect(addMany).not.toHaveBeenCalled();
    expect(await queue()).toEqual([]);
    expect(flush).not.toHaveBeenCalled();
  });

  // Guard (passes today, since the reducer stores the payload as is).
  it('updateActivity of a known id queues the stored version', async () => {
    const store = signedInStore([benchPress()]);
    store.dispatch(slice.updateActivity({ ...benchPress(), name: 'Renamed' }));
    const stored = store.getState().activities.data[0];
    expect(lastBatch()).toEqual([
      { ...stored, updated_at: NOW, deleted_at: undefined },
    ]);
  });

  it('batchUpdateActivities after a delete keeps the tombstone and queues only stored activities', async () => {
    const store = signedInStore([benchPress(), morningRun()]);
    store.dispatch(slice.deleteActivity('run'));
    store.dispatch(
      slice.batchUpdateActivities([
        { ...benchPress(), completed: true },
        { ...morningRun(), completed: true },
        makeActivity('ghost'),
      ])
    );
    expect(batchIds()).toEqual(['bench']);
    expect(lastBatch()[0]).toMatchObject({ id: 'bench', completed: true });
    await jest.advanceTimersByTimeAsync(0);
    const queued = await queue();
    expect(ids(queued)).toEqual(['bench', 'run']);
    expect(queued.find(a => a.id === 'run')?.deleted_at).toBe(NOW);
  });

  it('batchUpdateActivities of only unknown ids queues nothing', async () => {
    const store = signedInStore([benchPress()]);
    store.dispatch(slice.batchUpdateActivities([makeActivity('ghost')]));
    await jest.advanceTimersByTimeAsync(5000);
    expect(addMany).not.toHaveBeenCalled();
    expect(flush).not.toHaveBeenCalled();
  });

  it('batchUpdateActivities with a repeated id queues the stored version once', async () => {
    const store = signedInStore([benchPress()]);
    store.dispatch(
      slice.batchUpdateActivities([
        { ...benchPress(), name: 'First' },
        { ...benchPress(), name: 'Second' },
      ])
    );
    expect(batchIds()).toEqual(['bench']);
    expect(lastBatch()[0].name).toBe('Second');
  });
});

describe('upload scheduling', () => {
  it('debounces a burst into one flush 750 ms after the last change', async () => {
    const store = signedInStore();
    store.dispatch(slice.addActivity(morningRun()));
    await jest.advanceTimersByTimeAsync(500);
    store.dispatch(slice.addActivity(legDay()));
    await jest.advanceTimersByTimeAsync(749);
    expect(flush).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(flush).toHaveBeenCalledTimes(1);
    expect(flush).toHaveBeenCalledWith(TOKEN);
  });

  it('retries a failed flush with exponential backoff, at most 5 times', async () => {
    flush.mockResolvedValue(false);
    const store = signedInStore();
    store.dispatch(slice.addActivity(morningRun()));
    await jest.advanceTimersByTimeAsync(750);
    expect(flush).toHaveBeenCalledTimes(1);

    for (const [delay, calls] of [
      [1000, 2],
      [2000, 3],
      [4000, 4],
      [8000, 5],
      [16000, 6],
    ]) {
      await jest.advanceTimersByTimeAsync(delay - 1);
      expect(flush).toHaveBeenCalledTimes(calls - 1);
      await jest.advanceTimersByTimeAsync(1);
      expect(flush).toHaveBeenCalledTimes(calls);
    }
    await jest.advanceTimersByTimeAsync(120_000);
    expect(flush).toHaveBeenCalledTimes(6);
  });

  it('stops retrying once a flush drains the queue', async () => {
    flush.mockResolvedValueOnce(false).mockResolvedValue(true);
    const store = signedInStore();
    store.dispatch(slice.addActivity(morningRun()));
    await jest.advanceTimersByTimeAsync(750 + 1000);
    expect(flush).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(120_000);
    expect(flush).toHaveBeenCalledTimes(2);
  });

  it('cancels a scheduled flush on sign-out', async () => {
    const store = signedInStore();
    store.dispatch(slice.addActivity(morningRun()));
    setSyncAuth(null, true);
    await jest.advanceTimersByTimeAsync(5000);
    expect(flush).not.toHaveBeenCalled();
    // The change stays queued for the next session.
    expect(ids(await queue())).toEqual(['run']);
  });

  it('logs and skips the flush when queueing fails', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    // Fail only writes to the pending-sync queue, whatever the write order.
    // (jest.setup.ts restores the original implementation before each test.)
    const setItem = jest.mocked(AsyncStorage.setItem);
    const realSetItem = setItem.getMockImplementation()!;
    setItem.mockImplementation((key, ...rest) =>
      key === 'rhythm_pending_sync'
        ? Promise.reject(new Error('disk full'))
        : realSetItem(key, ...rest)
    );
    const store = signedInStore();
    store.dispatch(slice.addActivity(morningRun()));
    await jest.advanceTimersByTimeAsync(5000);
    expect(error).toHaveBeenCalledWith(
      'Background sync failed:',
      expect.any(Error)
    );
    expect(flush).not.toHaveBeenCalled();
    error.mockRestore();
  });
});

it('the real queue merges by id, keeping the latest version', async () => {
  await addManyToPendingSync([
    { ...benchPress(), updated_at: 'a' },
    { ...morningRun(), updated_at: 'a' },
  ]);
  await addManyToPendingSync([
    { ...benchPress(), name: 'New', updated_at: 'b' },
  ]);
  const queued = await queue();
  expect(ids(queued)).toEqual(['bench', 'run']);
  expect(queued.find(a => a.id === 'bench')?.name).toBe('New');
});

// Rows from Supabase Realtime are already on the server. Applying one must
// never upload it again, stamp a new time, or repair a superset.
describe('applyRemoteActivity', () => {
  const NEWER = '2026-03-04T00:00:00.000Z';
  async function expectNothingQueued() {
    await jest.advanceTimersByTimeAsync(5000);
    expect(addMany).not.toHaveBeenCalled();
    expect(await queue()).toEqual([]);
    expect(flush).not.toHaveBeenCalled();
  }

  it('queues nothing for a newer remote row', async () => {
    const store = signedInStore([benchPress()]);
    store.dispatch(
      slice.applyRemoteActivity({
        ...benchPress(),
        completed: true,
        updated_at: NEWER,
      })
    );
    expect(store.getState().activities.data[0]).toMatchObject({
      completed: true,
      updated_at: NEWER,
    });
    await expectNothingQueued();
  });

  it('queues nothing for an inserted or deleted remote row', async () => {
    const store = signedInStore([benchPress()]);
    store.dispatch(
      slice.applyRemoteActivity({ ...legDay(), updated_at: NEWER })
    );
    store.dispatch(
      slice.applyRemoteActivity({
        ...benchPress(),
        updated_at: NEWER,
        deleted_at: NEWER,
      })
    );
    expect(ids(store.getState().activities.data)).toEqual(['legs']);
    await expectNothingQueued();
  });

  it('queues nothing when a remote row moves a member out of a pair', async () => {
    const [row, curl] = supersetPair();
    const store = signedInStore([row, curl]);
    // Another client dissolved the pair; the server sends null superset
    // columns for the row that left.
    store.dispatch(
      slice.applyRemoteActivity({
        ...row,
        supersetId: null,
        supersetPosition: null,
        updated_at: NEWER,
      } as unknown as Queued)
    );
    expect(store.getState().activities.data[1]).toBe(curl);
    await expectNothingQueued();
  });

  it('queues nothing when a remote row joins a superset', async () => {
    const store = signedInStore([benchPress(), ...supersetPair()]);
    store.dispatch(
      slice.applyRemoteActivity({
        ...benchPress(),
        supersetId: SUPERSET_ID,
        supersetPosition: 3,
        updated_at: NEWER,
      })
    );
    await expectNothingQueued();
  });

  it('queues nothing for a batch of remote rows', async () => {
    const store = signedInStore([benchPress(), ...supersetPair()]);
    const [row] = supersetPair();
    store.dispatch(
      slice.applyRemoteActivities([
        { ...benchPress(), completed: true, updated_at: NEWER },
        { ...row, supersetId: 'other', supersetPosition: 1, updated_at: NEWER },
        { ...legDay(), updated_at: NEWER },
      ])
    );
    await expectNothingQueued();
  });

  it('a later local superset edit queues only what that edit changed', async () => {
    const store = signedInStore([benchPress(), ...supersetPair()]);
    store.dispatch(
      slice.applyRemoteActivity({
        ...benchPress(),
        name: 'Remote name',
        updated_at: NEWER,
      })
    );
    store.dispatch(
      slice.swapSupersetOrder({
        supersetId: SUPERSET_ID,
        id1: 'row',
        id2: 'curl',
      })
    );
    expect(addMany).toHaveBeenCalledTimes(1);
    expect(batchIds().sort()).toEqual(['curl', 'row']);
  });
});
