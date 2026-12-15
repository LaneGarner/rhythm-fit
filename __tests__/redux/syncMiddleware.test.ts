import AsyncStorage from '@react-native-async-storage/async-storage';
import * as slice from '../../redux/activitySlice';
import { setSyncAuth } from '../../redux/syncMiddleware';
import {
  addManyToPendingSync,
  flushPendingSync,
} from '../../services/syncService';
import { Activity } from '../../types/activity';
import {
  benchPress,
  legDay,
  makeActivity,
  morningRun,
  OTHER_DATE,
  SEED_DATE,
  SUPERSET_ID,
  supersetPair,
  triset,
  TRISET_ID,
} from '../fixtures/activities';
import { makeSession } from '../fixtures/users';
import { createTestStore } from '../test-utils/store';

// The real queue (AsyncStorage-backed) is used; only the network flush is
// stubbed so retries can be observed.
jest.mock('../../services/syncService', () => ({
  ...jest.requireActual('../../services/syncService'),
  flushPendingSync: jest.fn(),
}));
const flush = jest.mocked(flushPendingSync);
const TOKEN = makeSession().access_token;
const NOW = '2026-03-05T09:30:00.000Z';

type Queued = Activity & { updated_at: string; deleted_at?: string };
async function queue(): Promise<Queued[]> {
  return JSON.parse(
    (await AsyncStorage.getItem('rhythm_pending_sync')) || '[]'
  );
}
const ids = (items: { id: string }[]) => items.map(item => item.id).sort();

function signedInStore(activities: Activity[] = [benchPress()]) {
  setSyncAuth(TOKEN, true);
  return createTestStore(activities);
}

beforeEach(async () => {
  await AsyncStorage.clear();
  flush.mockReset().mockResolvedValue(true);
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
    expect(await queue()).toEqual([
      expect.objectContaining({ id: 'bench', supersetPosition: 3 }),
    ]);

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
    // Move the clock past the earlier edits. breakSuperset queues every
    // activity edited in the last second (a heuristic), so members are only
    // queued if the reducer stamps them with the new time.
    const breakTime = new Date(Date.parse(NOW) + 5000).toISOString();
    jest.setSystemTime(Date.parse(breakTime));
    store.dispatch(slice.breakSuperset(SUPERSET_ID));
    await jest.advanceTimersByTimeAsync(0);
    const broken = await queue();
    const state = store.getState().activities.data;
    for (const id of ['bench', 'curl', 'row']) {
      expect(state.find(a => a.id === id)?.updated_at).toBe(breakTime);
      const member = broken.find(a => a.id === id);
      expect(member).toMatchObject({ id, updated_at: breakTime });
      expect(member?.supersetId).toBeUndefined();
      expect(member?.supersetPosition).toBeUndefined();
    }
  });

  it('removeFromSuperset queues the removed activity without its grouping', async () => {
    const store = signedInStore(triset());
    store.dispatch(slice.removeFromSuperset('raise'));
    await jest.advanceTimersByTimeAsync(0);
    expect(
      (await queue()).find(a => a.id === 'raise')?.supersetId
    ).toBeUndefined();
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
    const queued = await queue();
    expect(ids(queued)).toEqual(['curl', 'row']);
    const curl = queued.find(a => a.id === 'curl');
    expect(curl).toMatchObject({ id: 'curl', updated_at: NOW });
    expect(curl).not.toHaveProperty('supersetId');
    expect(curl).not.toHaveProperty('supersetPosition');
    expect(curl?.deleted_at).toBeUndefined();
  });

  it('removeFromSuperset of a triset member queues each renumbered survivor once', async () => {
    const store = signedInStore([...triset(), benchPress()]);
    store.dispatch(slice.removeFromSuperset('press'));
    await jest.advanceTimersByTimeAsync(0);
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
    expect(queued.find(a => a.id === 'press')?.supersetId).toBeUndefined();
  });

  it('deleteActivity of a triset member tombstones it and queues each renumbered survivor once', async () => {
    const store = signedInStore([...triset(), benchPress()]);
    // A survivor already pending must be replaced, not duplicated.
    await addManyToPendingSync([
      { ...triset()[2], updated_at: '2026-03-01T00:00:00.000Z' },
    ]);
    store.dispatch(slice.deleteActivity('press'));
    await jest.advanceTimersByTimeAsync(0);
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
    expect(curl).not.toHaveProperty('supersetId');
    expect(curl).not.toHaveProperty('supersetPosition');
    expect(store.getState().activities.data.map(a => a.id)).toEqual(['curl']);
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
