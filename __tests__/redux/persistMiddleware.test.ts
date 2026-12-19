import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import * as slice from '../../redux/activitySlice';
import { Activity } from '../../shared/activity';
import { saveActivities } from '../../utils/storage';
import {
  benchPress,
  legDay,
  makeActivity,
  morningRun,
  SEED_DATE,
  SEED_TIMESTAMP,
  SUPERSET_ID,
  supersetPair,
} from '../fixtures/activities';
import { createTestStore } from '../test-utils/store';

const setItem = jest.mocked(AsyncStorage.setItem);

async function load(seed: Activity[] = [benchPress()]) {
  const store = createTestStore(seed);
  const appStateCalls = jest.mocked(AppState.addEventListener).mock.calls;
  const onAppStateChange = appStateCalls[appStateCalls.length - 1][1];
  return { slice, store, saved, setItem, onAppStateChange };
}

const saved = () =>
  setItem.mock.calls
    .filter(([key]) => key === 'activities')
    .map(([, value]) => JSON.parse(value) as Activity[]);

async function settle() {
  // Let the chained async storage write resolve.
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

beforeEach(async () => {
  // utils/storage skips a write identical to the previous one. Prime it with a
  // sentinel so each test's first write is always observable.
  await saveActivities([makeActivity('sentinel')]);
  setItem.mockClear();
  jest.useFakeTimers();
});
afterEach(() => {
  // Drain the middleware's module-level debounce timer between tests.
  jest.runOnlyPendingTimers();
  jest.useRealTimers();
});

it('writes activities to storage 150 ms after a persisted action', async () => {
  const { slice, store, saved } = await load();
  store.dispatch(slice.addActivity(morningRun()));

  jest.advanceTimersByTime(149);
  await settle();
  expect(saved()).toHaveLength(0);

  jest.advanceTimersByTime(1);
  await settle();
  expect(saved()).toEqual([store.getState().activities.data]);
});

it('collapses a burst of changes into one write of the final state', async () => {
  const { slice, store, saved } = await load();
  store.dispatch(slice.addActivity(morningRun()));
  jest.advanceTimersByTime(100);
  store.dispatch(slice.addActivity(legDay()));
  jest.advanceTimersByTime(100);
  store.dispatch(slice.deleteActivity('bench'));
  jest.advanceTimersByTime(150);
  await settle();

  expect(saved()).toHaveLength(1);
  expect(saved()[0].map(a => a.id)).toEqual(['run', 'legs']);
});

// Each action below changes the seeded state, so each must produce a write.
it.each<[string, (s: typeof slice) => { type: string }]>([
  ['addActivity', s => s.addActivity(morningRun())],
  ['updateActivity', s => s.updateActivity({ ...benchPress(), name: 'x' })],
  [
    'batchUpdateActivities',
    s => s.batchUpdateActivities([{ ...benchPress(), completed: true }]),
  ],
  ['deleteActivity', s => s.deleteActivity('bench')],
  ['deleteActivitiesForDate', s => s.deleteActivitiesForDate(SEED_DATE)],
  ['setActivities', s => s.setActivities([legDay()])],
  [
    'markAllActivitiesCompleteForWeek',
    s => s.markAllActivitiesCompleteForWeek([SEED_DATE]),
  ],
  [
    'markAllActivitiesIncompleteForWeek',
    s => s.markAllActivitiesIncompleteForWeek([SEED_DATE]),
  ],
  ['clearAllActivities', s => s.clearAllActivities()],
  [
    'reorderActivities',
    s => s.reorderActivities({ date: SEED_DATE, orderedIds: ['curl', 'row'] }),
  ],
  ['createSuperset', s => s.createSuperset({ activityIds: ['bench', 'row'] })],
  [
    'addToSuperset',
    s => s.addToSuperset({ supersetId: SUPERSET_ID, activityId: 'bench' }),
  ],
  ['removeFromSuperset', s => s.removeFromSuperset('row')],
  ['breakSuperset', s => s.breakSuperset(SUPERSET_ID)],
  [
    'swapSupersetOrder',
    s =>
      s.swapSupersetOrder({ supersetId: SUPERSET_ID, id1: 'row', id2: 'curl' }),
  ],
])('persists after %s', async (_name, makeAction) => {
  const { slice, store, saved } = await load([benchPress(), ...supersetPair()]);
  const before = store.getState().activities.data;
  store.dispatch(makeAction(slice));
  expect(store.getState().activities.data).not.toBe(before);
  jest.advanceTimersByTime(150);
  await settle();
  expect(saved()).toEqual([store.getState().activities.data]);
});

it('persists a newer remote row', async () => {
  const { slice, store, saved } = await load([benchPress()]);
  store.dispatch(
    slice.applyRemoteActivity({
      ...benchPress(),
      completed: true,
      updated_at: '2026-03-04T00:00:00.000Z',
    })
  );
  jest.advanceTimersByTime(150);
  await settle();
  expect(saved()).toEqual([store.getState().activities.data]);
  expect(saved()[0][0]).toMatchObject({ id: 'bench', completed: true });
});

// This device's own uploads come back as echoes with an equal updated_at.
it('does not write for a remote row that changes nothing', async () => {
  const { slice, store, setItem } = await load([benchPress()]);
  store.dispatch(
    slice.applyRemoteActivity({
      ...benchPress(),
      name: 'Echo',
      updated_at: SEED_TIMESTAMP,
    })
  );
  expect(jest.getTimerCount()).toBe(0);
  jest.advanceTimersByTime(1000);
  await settle();
  expect(setItem).not.toHaveBeenCalled();
});

it('persists a batch of remote rows, but not one that changes nothing', async () => {
  const { slice, store, saved, setItem } = await load([benchPress()]);
  store.dispatch(
    slice.applyRemoteActivities([
      { ...benchPress(), name: 'Echo', updated_at: SEED_TIMESTAMP },
    ])
  );
  jest.advanceTimersByTime(1000);
  await settle();
  expect(setItem).not.toHaveBeenCalled();

  store.dispatch(
    slice.applyRemoteActivities([
      { ...legDay(), updated_at: '2026-03-04T00:00:00.000Z' },
    ])
  );
  jest.advanceTimersByTime(150);
  await settle();
  expect(saved()).toEqual([store.getState().activities.data]);
});

it('ignores actions that are not activity mutations', async () => {
  const { store, setItem } = await load();
  store.dispatch({ type: 'activities/loadFromStorage/fulfilled', payload: [] });
  store.dispatch({ type: 'unrelated/action' });
  expect(jest.getTimerCount()).toBe(0);
  jest.advanceTimersByTime(1000);
  await settle();
  expect(setItem).not.toHaveBeenCalled();
});

it('flushes a pending write immediately when the app leaves the foreground', async () => {
  const { slice, store, saved, onAppStateChange } = await load();
  store.dispatch(slice.addActivity(morningRun()));
  onAppStateChange('background');
  await settle();
  expect(saved()).toEqual([store.getState().activities.data]);

  // The debounced write was cancelled, so nothing is written twice.
  jest.advanceTimersByTime(500);
  await settle();
  expect(saved()).toHaveLength(1);
});

it('does not write on background with nothing pending, or on return to foreground', async () => {
  const { slice, store, saved, onAppStateChange } = await load();
  onAppStateChange('background');
  store.dispatch(slice.addActivity(morningRun()));
  onAppStateChange('active');
  await settle();
  expect(saved()).toHaveLength(0);
});

it('logs a storage failure and still saves the next change', async () => {
  const { slice, store, setItem } = await load();
  const error = jest.spyOn(console, 'error').mockImplementation(() => {});
  setItem.mockRejectedValueOnce(new Error('disk full'));

  store.dispatch(slice.addActivity(morningRun()));
  jest.advanceTimersByTime(150);
  await settle();
  expect(error).toHaveBeenCalledWith(
    'Error persisting activities to storage:',
    expect.any(Error)
  );

  store.dispatch(slice.addActivity(legDay()));
  jest.advanceTimersByTime(150);
  await settle();
  expect(setItem).toHaveBeenLastCalledWith(
    'activities',
    JSON.stringify(store.getState().activities.data)
  );
  error.mockRestore();
});

// Regression (#70): CoachScreen applies calendar changes with
// applyCoachCalendarPatch. It was missing from PERSIST_ACTIONS, so the change
// was queued for sync but never written to local storage and was lost on
// relaunch (offline or signed out) unless another edit triggered a save.
describe('applyCoachCalendarPatch', () => {
  let writes: Activity[][];
  let expected: Activity[];
  beforeEach(async () => {
    const { slice, store, saved } = await load();
    store.dispatch(
      slice.applyCoachCalendarPatch({
        remove: [],
        upsert: [makeActivity('coach-plan')],
      })
    );
    jest.advanceTimersByTime(150);
    await settle();
    expected = store.getState().activities.data;
    // The patch applied in memory.
    expect(expected.map(a => a.id)).toContain('coach-plan');
    writes = saved();
  });

  it('is persisted', () => {
    expect(writes).toEqual([expected]);
  });
});
