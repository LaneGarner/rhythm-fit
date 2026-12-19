import AsyncStorage from '@react-native-async-storage/async-storage';
import reducer, {
  addActivity,
  addToSuperset,
  applyCoachCalendarPatch,
  applyRemoteActivities,
  applyRemoteActivity,
  batchUpdateActivities,
  breakSuperset,
  clearAllActivities,
  createSuperset,
  deleteActivitiesForDate,
  deleteActivity,
  loadActivitiesFromStorage,
  markAllActivitiesCompleteForWeek,
  markAllActivitiesIncompleteForWeek,
  removeFromSuperset,
  reorderActivities,
  setActivities,
  swapSupersetOrder,
  updateActivity,
} from '../../redux/activitySlice';
import { Activity } from '../../shared/activity';
import {
  benchPress,
  legDay,
  makeActivity,
  morningRun,
  OTHER_DATE,
  SEED_DATE,
  SEED_TIMESTAMP,
  seedWeek,
  SUPERSET_ID,
  supersetPair,
  triset,
  TRISET_ID,
} from '../fixtures/activities';
import { createTestStore } from '../test-utils/store';

const NOW = '2026-03-05T09:30:00.000Z';
type State = ReturnType<typeof reducer>;
const stateWith = (data: Activity[]): State => ({
  data,
  loading: false,
  error: null,
});
const emptyState = stateWith([]);
const byId = (state: State, id: string) =>
  state.data.find(activity => activity.id === id);

beforeEach(() => {
  jest.useFakeTimers({ now: new Date(NOW) });
});
afterEach(() => {
  jest.useRealTimers();
});

describe('initial state', () => {
  it('starts empty, idle, and without an error', () => {
    expect(reducer(undefined, { type: '@@INIT' })).toEqual(emptyState);
  });
});

describe('addActivity', () => {
  it('appends the activity and stamps updated_at with the current time', () => {
    const next = reducer(stateWith([benchPress()]), addActivity(morningRun()));
    expect(next.data.map(a => a.id)).toEqual(['bench', 'run']);
    expect(byId(next, 'run')).toEqual({ ...morningRun(), updated_at: NOW });
  });

  it('works from an empty state', () => {
    expect(reducer(emptyState, addActivity(benchPress())).data).toHaveLength(1);
  });
});

describe('updateActivity', () => {
  it('replaces the matching activity and refreshes updated_at', () => {
    const next = reducer(
      stateWith(seedWeek()),
      updateActivity({ ...benchPress(), name: 'Incline Bench' })
    );
    expect(byId(next, 'bench')).toMatchObject({
      name: 'Incline Bench',
      updated_at: NOW,
    });
    expect(byId(next, 'run')?.updated_at).toBe(SEED_TIMESTAMP);
  });

  it('ignores an unknown id', () => {
    const state = stateWith(seedWeek());
    expect(reducer(state, updateActivity(makeActivity('missing')))).toBe(state);
  });

  it('is a no-op on an empty state', () => {
    expect(reducer(emptyState, updateActivity(benchPress()))).toBe(emptyState);
  });
});

describe('batchUpdateActivities', () => {
  it('updates every known activity with one shared timestamp and skips unknown ids', () => {
    const next = reducer(
      stateWith(seedWeek()),
      batchUpdateActivities([
        { ...benchPress(), completed: true },
        { ...legDay(), notes: 'Belt on' },
        makeActivity('missing'),
      ])
    );
    expect(byId(next, 'bench')).toMatchObject({
      completed: true,
      updated_at: NOW,
    });
    expect(byId(next, 'legs')).toMatchObject({
      notes: 'Belt on',
      updated_at: NOW,
    });
    expect(byId(next, 'missing')).toBeUndefined();
    expect(next.data).toHaveLength(seedWeek().length);
  });

  it('leaves state untouched for an empty batch', () => {
    const state = stateWith(seedWeek());
    expect(reducer(state, batchUpdateActivities([]))).toBe(state);
  });
});

describe('applyCoachCalendarPatch', () => {
  it('replaces in place, removes, and appends new activities', () => {
    const next = reducer(
      stateWith([benchPress(), morningRun(), legDay()]),
      applyCoachCalendarPatch({
        remove: ['run'],
        upsert: [
          { ...legDay(), name: 'Front Squat' },
          makeActivity('new', { name: 'Coach Plan' }),
        ],
      })
    );
    expect(next.data.map(a => a.id)).toEqual(['bench', 'legs', 'new']);
    expect(byId(next, 'legs')).toMatchObject({
      name: 'Front Squat',
      updated_at: NOW,
    });
    expect(byId(next, 'new')?.updated_at).toBe(NOW);
    expect(byId(next, 'bench')?.updated_at).toBe(SEED_TIMESTAMP);
  });

  it('keeps an activity that is both removed and upserted', () => {
    const next = reducer(
      stateWith([benchPress()]),
      applyCoachCalendarPatch({
        remove: ['bench'],
        upsert: [{ ...benchPress(), name: 'Kept' }],
      })
    );
    expect(next.data).toEqual([
      { ...benchPress(), name: 'Kept', updated_at: NOW },
    ]);
  });

  it('ignores unknown removals and appends upserts to an empty state', () => {
    const next = reducer(
      emptyState,
      applyCoachCalendarPatch({ remove: ['missing'], upsert: [benchPress()] })
    );
    expect(next.data.map(a => a.id)).toEqual(['bench']);
  });

  // F2: a patch that pulls one member out of a superset must leave the old
  // superset valid, by the same rule as removeFromSuperset/deleteActivity.
  it('removing a pair member dissolves the survivor', () => {
    const next = reducer(
      stateWith(supersetPair()),
      applyCoachCalendarPatch({ remove: ['row'], upsert: [] })
    );
    const curl = byId(next, 'curl');
    expect(curl).toMatchObject({ id: 'curl', updated_at: NOW });
    expect(curl).not.toHaveProperty('supersetId');
    expect(curl).not.toHaveProperty('supersetPosition');
  });

  it('removing a triset member renumbers the survivors', () => {
    const next = reducer(
      stateWith(triset()),
      applyCoachCalendarPatch({ remove: ['press'], upsert: [] })
    );
    expect(
      next.data.map(a => [a.id, a.supersetId, a.supersetPosition, a.updated_at])
    ).toEqual([
      ['raise', TRISET_ID, 1, NOW],
      ['dip', TRISET_ID, 2, NOW],
    ]);
  });

  it('an upsert that clears a pair member’s grouping dissolves the survivor', () => {
    const [row] = supersetPair();
    const next = reducer(
      stateWith(supersetPair()),
      applyCoachCalendarPatch({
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
    expect(byId(next, 'row')?.supersetId).toBeUndefined();
    expect(byId(next, 'curl')?.supersetId).toBeUndefined();
    expect(byId(next, 'curl')?.supersetPosition).toBeUndefined();
  });

  it('an upsert that moves a triset member to another superset renumbers the old one', () => {
    const [press] = triset();
    const next = reducer(
      stateWith([...triset(), ...supersetPair()]),
      applyCoachCalendarPatch({
        remove: [],
        upsert: [{ ...press, supersetId: SUPERSET_ID, supersetPosition: 3 }],
      })
    );
    expect(byId(next, 'raise')).toMatchObject({
      supersetId: TRISET_ID,
      supersetPosition: 1,
    });
    expect(byId(next, 'dip')).toMatchObject({
      supersetId: TRISET_ID,
      supersetPosition: 2,
    });
  });

  // Guard (passes today): CoachScreen moves whole groups, which must stay
  // intact and keep their positions.
  it('moving every member of a pair keeps the pair intact', () => {
    const next = reducer(
      stateWith(supersetPair()),
      applyCoachCalendarPatch({
        remove: [],
        upsert: supersetPair().map(a => ({ ...a, date: OTHER_DATE })),
      })
    );
    expect(
      next.data.map(a => [a.id, a.date, a.supersetId, a.supersetPosition])
    ).toEqual([
      ['row', OTHER_DATE, SUPERSET_ID, 1],
      ['curl', OTHER_DATE, SUPERSET_ID, 2],
    ]);
  });
});

describe('deleteActivity', () => {
  it('removes a standalone activity', () => {
    const next = reducer(stateWith(seedWeek()), deleteActivity('run'));
    expect(byId(next, 'run')).toBeUndefined();
    expect(next.data).toHaveLength(seedWeek().length - 1);
  });

  it('dissolves a two-activity superset when one member is deleted', () => {
    const next = reducer(stateWith(supersetPair()), deleteActivity('row'));
    const curl = byId(next, 'curl');
    expect(curl).not.toHaveProperty('supersetId');
    expect(curl).not.toHaveProperty('supersetPosition');
    expect(curl?.updated_at).toBe(NOW);
  });

  it('renumbers the remaining members of a larger superset', () => {
    const next = reducer(stateWith(triset()), deleteActivity('press'));
    expect(
      next.data.map(a => [a.id, a.supersetId, a.supersetPosition])
    ).toEqual([
      ['raise', TRISET_ID, 1],
      ['dip', TRISET_ID, 2],
    ]);
  });

  it('ignores an unknown id and an empty state', () => {
    const state = stateWith(seedWeek());
    expect(reducer(state, deleteActivity('missing')).data).toEqual(state.data);
    expect(reducer(emptyState, deleteActivity('bench')).data).toEqual([]);
  });
});

describe('deleteActivitiesForDate', () => {
  it('removes only the activities on that date', () => {
    const next = reducer(
      stateWith(seedWeek()),
      deleteActivitiesForDate(SEED_DATE)
    );
    expect(next.data.map(a => a.id)).toEqual(['legs']);
  });

  it('keeps everything when no activity matches', () => {
    const next = reducer(
      stateWith(seedWeek()),
      deleteActivitiesForDate('1999-01-01')
    );
    expect(next.data).toHaveLength(seedWeek().length);
  });
});

describe('setActivities and clearAllActivities', () => {
  it('replaces the whole list as given, without touching timestamps', () => {
    const next = reducer(stateWith([benchPress()]), setActivities([legDay()]));
    expect(next.data).toEqual([legDay()]);
  });

  it('clears all activities', () => {
    expect(reducer(stateWith(seedWeek()), clearAllActivities()).data).toEqual(
      []
    );
  });
});

describe('mark week complete / incomplete', () => {
  it('marks only activities on the given dates complete', () => {
    const next = reducer(
      stateWith(seedWeek()),
      markAllActivitiesCompleteForWeek([SEED_DATE])
    );
    expect(
      next.data.filter(a => a.date === SEED_DATE).every(a => a.completed)
    ).toBe(true);
    expect(byId(next, 'legs')).toEqual(legDay());
    expect(byId(next, 'bench')?.updated_at).toBe(NOW);
  });

  it('marks only activities on the given dates incomplete', () => {
    const done = seedWeek().map(a => ({ ...a, completed: true }));
    const next = reducer(
      stateWith(done),
      markAllActivitiesIncompleteForWeek([OTHER_DATE])
    );
    expect(byId(next, 'legs')?.completed).toBe(false);
    expect(byId(next, 'bench')?.completed).toBe(true);
  });

  it('changes nothing for an empty week', () => {
    const next = reducer(
      stateWith(seedWeek()),
      markAllActivitiesCompleteForWeek([])
    );
    expect(next.data).toEqual(seedWeek());
  });
});

describe('reorderActivities', () => {
  it('assigns order by position and skips unknown ids', () => {
    const next = reducer(
      stateWith(seedWeek()),
      reorderActivities({
        date: SEED_DATE,
        orderedIds: ['run', 'missing', 'bench'],
      })
    );
    expect(byId(next, 'run')?.order).toBe(0);
    expect(byId(next, 'bench')?.order).toBe(2);
    expect(byId(next, 'row')?.order).toBe(2); // untouched fixture value
  });
});

describe('createSuperset', () => {
  it('groups the activities under one new id with 1-based positions', () => {
    const next = reducer(
      stateWith([benchPress(), morningRun()]),
      createSuperset({ activityIds: ['run', 'bench'] })
    );
    const run = byId(next, 'run');
    const bench = byId(next, 'bench');
    expect(run?.supersetId).toMatch(/^superset-/);
    expect(bench?.supersetId).toBe(run?.supersetId);
    expect(run?.supersetPosition).toBe(1);
    expect(bench?.supersetPosition).toBe(2);
  });

  it('requires at least two activities', () => {
    const state = stateWith([benchPress()]);
    expect(reducer(state, createSuperset({ activityIds: ['bench'] }))).toBe(
      state
    );
    expect(reducer(state, createSuperset({ activityIds: [] }))).toBe(state);
  });

  // Regression (#70): ids were counted before they were resolved, so one real
  // activity plus one stale/unknown id produced a one-member "superset".
  describe('with an unknown id', () => {
    let bench: Activity | undefined;
    beforeEach(() => {
      const next = reducer(
        stateWith([benchPress()]),
        createSuperset({ activityIds: ['bench', 'missing'] })
      );
      bench = byId(next, 'bench');
      expect(bench).toMatchObject({ id: 'bench' });
    });

    it('does not create a one-member superset', () => {
      expect(bench?.supersetId).toBeUndefined();
    });
  });

  it('ignores a repeated id when counting members', () => {
    const state = stateWith([benchPress(), morningRun()]);
    expect(
      reducer(state, createSuperset({ activityIds: ['bench', 'bench'] }))
    ).toBe(state);
  });

  it('ignores a request where only one id resolves', () => {
    const state = stateWith([benchPress()]);
    const next = reducer(
      state,
      createSuperset({ activityIds: ['bench', 'missing', 'gone'] })
    );
    expect(next).toBe(state);
    expect(byId(next, 'bench')?.supersetId).toBeUndefined();
  });

  it('numbers only resolved, distinct members, without gaps', () => {
    const next = reducer(
      stateWith([benchPress(), morningRun()]),
      createSuperset({ activityIds: ['missing', 'run', 'run', 'bench'] })
    );
    const run = byId(next, 'run');
    expect(run).toMatchObject({ supersetPosition: 1, updated_at: NOW });
    expect(run?.supersetId).toMatch(/^superset-/);
    expect(byId(next, 'bench')).toMatchObject({
      supersetId: run?.supersetId,
      supersetPosition: 2,
    });
    expect(next.data).toHaveLength(2);
  });

  // F2: taking a member from an existing superset must fix the old one.
  it('taking a member from a pair dissolves the pair’s survivor', () => {
    const next = reducer(
      stateWith([...supersetPair(), benchPress()]),
      createSuperset({ activityIds: ['row', 'bench'] })
    );
    expect(byId(next, 'row')?.supersetId).toBe(byId(next, 'bench')?.supersetId);
    expect(byId(next, 'row')?.supersetId).not.toBe(SUPERSET_ID);
    const curl = byId(next, 'curl');
    expect(curl).toMatchObject({ id: 'curl', updated_at: NOW });
    expect(curl).not.toHaveProperty('supersetId');
    expect(curl).not.toHaveProperty('supersetPosition');
  });

  it('taking a member from a triset renumbers the triset’s survivors', () => {
    const next = reducer(
      stateWith([...triset(), benchPress()]),
      createSuperset({ activityIds: ['press', 'bench'] })
    );
    expect(byId(next, 'raise')).toMatchObject({
      supersetId: TRISET_ID,
      supersetPosition: 1,
      updated_at: NOW,
    });
    expect(byId(next, 'dip')).toMatchObject({
      supersetId: TRISET_ID,
      supersetPosition: 2,
      updated_at: NOW,
    });
  });
});

describe('addToSuperset', () => {
  it('appends the activity at the next position', () => {
    const next = reducer(
      stateWith([...supersetPair(), benchPress()]),
      addToSuperset({ supersetId: SUPERSET_ID, activityId: 'bench' })
    );
    expect(byId(next, 'bench')).toMatchObject({
      supersetId: SUPERSET_ID,
      supersetPosition: 3,
      updated_at: NOW,
    });
  });

  it('ignores an unknown activity', () => {
    const state = stateWith(supersetPair());
    expect(
      reducer(
        state,
        addToSuperset({ supersetId: SUPERSET_ID, activityId: 'missing' })
      )
    ).toBe(state);
  });

  // F3: moving a member out of another superset must fix the old one.
  it('moving a pair member into a triset dissolves the pair’s survivor', () => {
    const next = reducer(
      stateWith([...supersetPair(), ...triset()]),
      addToSuperset({ supersetId: TRISET_ID, activityId: 'row' })
    );
    expect(byId(next, 'row')).toMatchObject({
      supersetId: TRISET_ID,
      supersetPosition: 4,
    });
    const curl = byId(next, 'curl');
    expect(curl).toMatchObject({ id: 'curl', updated_at: NOW });
    expect(curl).not.toHaveProperty('supersetId');
    expect(curl).not.toHaveProperty('supersetPosition');
  });

  it('moving a triset member into a pair renumbers the triset’s survivors', () => {
    const next = reducer(
      stateWith([...triset(), ...supersetPair()]),
      addToSuperset({ supersetId: SUPERSET_ID, activityId: 'press' })
    );
    expect(byId(next, 'press')).toMatchObject({
      supersetId: SUPERSET_ID,
      supersetPosition: 3,
    });
    expect(byId(next, 'raise')).toMatchObject({
      supersetId: TRISET_ID,
      supersetPosition: 1,
      updated_at: NOW,
    });
    expect(byId(next, 'dip')).toMatchObject({
      supersetId: TRISET_ID,
      supersetPosition: 2,
      updated_at: NOW,
    });
  });
});

describe('removeFromSuperset', () => {
  it('dissolves a pair when one member leaves', () => {
    const next = reducer(stateWith(supersetPair()), removeFromSuperset('row'));
    for (const activity of next.data) {
      expect(activity.supersetId).toBeUndefined();
      expect(activity.supersetPosition).toBeUndefined();
      expect(activity.updated_at).toBe(NOW);
    }
  });

  it('renumbers the remaining members of a triset', () => {
    const next = reducer(stateWith(triset()), removeFromSuperset('raise'));
    expect(byId(next, 'raise')?.supersetId).toBeUndefined();
    expect(byId(next, 'press')?.supersetPosition).toBe(1);
    expect(byId(next, 'dip')?.supersetPosition).toBe(2);
  });

  it('ignores activities that are unknown or not in a superset', () => {
    const state = stateWith([benchPress(), ...supersetPair()]);
    expect(reducer(state, removeFromSuperset('bench'))).toBe(state);
    expect(reducer(state, removeFromSuperset('missing'))).toBe(state);
  });
});

describe('breakSuperset', () => {
  it('clears grouping from every member and leaves others alone', () => {
    const next = reducer(
      stateWith([...supersetPair(), ...triset()]),
      breakSuperset(SUPERSET_ID)
    );
    const row = byId(next, 'row');
    const curl = byId(next, 'curl');
    expect(row).toMatchObject({ id: 'row', updated_at: NOW });
    expect(curl).toMatchObject({ id: 'curl', updated_at: NOW });
    expect(row?.supersetId).toBeUndefined();
    expect(row?.supersetPosition).toBeUndefined();
    expect(curl?.supersetId).toBeUndefined();
    expect(curl?.supersetPosition).toBeUndefined();
    expect(byId(next, 'press')?.supersetId).toBe(TRISET_ID);
  });

  it('changes nothing for an unknown superset', () => {
    const state = stateWith(supersetPair());
    expect(reducer(state, breakSuperset('missing'))).toBe(state);
  });
});

describe('swapSupersetOrder', () => {
  it('swaps the two positions', () => {
    const next = reducer(
      stateWith(supersetPair()),
      swapSupersetOrder({ supersetId: SUPERSET_ID, id1: 'row', id2: 'curl' })
    );
    expect(byId(next, 'row')?.supersetPosition).toBe(2);
    expect(byId(next, 'curl')?.supersetPosition).toBe(1);
  });

  it('ignores the swap when either id is unknown', () => {
    const state = stateWith(supersetPair());
    expect(
      reducer(
        state,
        swapSupersetOrder({
          supersetId: SUPERSET_ID,
          id1: 'row',
          id2: 'missing',
        })
      )
    ).toBe(state);
  });
});

describe('loadActivitiesFromStorage', () => {
  beforeEach(async () => {
    jest.useRealTimers();
    await AsyncStorage.clear();
  });

  it('sets loading while pending and clears a previous error', () => {
    const next = reducer(
      { ...emptyState, error: 'old' },
      { type: loadActivitiesFromStorage.pending.type }
    );
    expect(next).toMatchObject({ loading: true, error: null });
  });

  it('loads saved activities into the store', async () => {
    await AsyncStorage.setItem('activities', JSON.stringify(seedWeek()));
    const store = createTestStore();
    await store.dispatch(loadActivitiesFromStorage());
    expect(store.getState().activities).toEqual({
      data: seedWeek(),
      loading: false,
      error: null,
    });
  });

  it('resolves to an empty list when storage is empty', async () => {
    const store = createTestStore([benchPress()]);
    await store.dispatch(loadActivitiesFromStorage());
    expect(store.getState().activities.data).toEqual([]);
  });

  it('falls back to an empty list when storage fails', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.mocked(AsyncStorage.getItem).mockRejectedValueOnce(new Error('disk'));
    const store = createTestStore();
    await store.dispatch(loadActivitiesFromStorage());
    expect(store.getState().activities).toMatchObject({
      data: [],
      loading: false,
    });
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it('records the rejection message, with a default', () => {
    const loading = { ...emptyState, loading: true };
    expect(
      reducer(loading, {
        type: loadActivitiesFromStorage.rejected.type,
        error: { message: 'boom' },
      })
    ).toMatchObject({ loading: false, error: 'boom' });
    expect(
      reducer(loading, {
        type: loadActivitiesFromStorage.rejected.type,
        error: {},
      })
    ).toMatchObject({ error: 'Failed to load activities' });
  });
});

describe('applyRemoteActivity', () => {
  const OLDER = '2026-02-01T00:00:00.000Z';
  const NEWER = '2026-03-02T00:00:00.000Z';
  const remote = (
    activity: Activity,
    updated_at: string,
    deleted_at?: string
  ) => ({ ...activity, updated_at, ...(deleted_at ? { deleted_at } : {}) });

  it('replaces the local copy with a newer remote row', () => {
    const state = stateWith([benchPress(), morningRun()]);
    const row = remote({ ...benchPress(), completed: true }, NEWER);
    const next = reducer(state, applyRemoteActivity(row));
    expect(byId(next, 'bench')).toEqual({ ...benchPress(), ...row });
    expect(next.data.map(a => a.id)).toEqual(['bench', 'run']);
    expect(byId(next, 'run')).toBe(state.data[1]);
  });

  it('keeps the remote updated_at instead of stamping the current time', () => {
    const next = reducer(
      stateWith([benchPress()]),
      applyRemoteActivity(remote({ ...benchPress(), name: 'Remote' }, NEWER))
    );
    expect(byId(next, 'bench')?.updated_at).toBe(NEWER);
  });

  it('ignores a row with the same updated_at and keeps the same state', () => {
    const state = stateWith([benchPress()]);
    const echo = remote({ ...benchPress(), name: 'Echo' }, SEED_TIMESTAMP);
    expect(reducer(state, applyRemoteActivity(echo))).toBe(state);
  });

  it('ignores an older row and keeps the same state', () => {
    const state = stateWith([benchPress()]);
    const stale = remote({ ...benchPress(), name: 'Stale' }, OLDER);
    expect(reducer(state, applyRemoteActivity(stale))).toBe(state);
  });

  it('inserts an unknown live activity', () => {
    const next = reducer(
      stateWith([benchPress()]),
      applyRemoteActivity(remote(legDay(), NEWER))
    );
    expect(next.data.map(a => a.id)).toEqual(['bench', 'legs']);
    expect(byId(next, 'legs')).toEqual({ ...legDay(), updated_at: NEWER });
  });

  it('removes the local copy when a newer remote row is deleted', () => {
    const next = reducer(
      stateWith([benchPress(), morningRun()]),
      applyRemoteActivity(remote(benchPress(), NEWER, NEWER))
    );
    expect(next.data.map(a => a.id)).toEqual(['run']);
  });

  it('ignores an older tombstone and keeps the same state', () => {
    const state = stateWith([benchPress()]);
    expect(
      reducer(state, applyRemoteActivity(remote(benchPress(), OLDER, OLDER)))
    ).toBe(state);
  });

  it('does nothing for a tombstone of an unknown activity', () => {
    const state = stateWith([benchPress()]);
    expect(
      reducer(state, applyRemoteActivity(remote(legDay(), NEWER, NEWER)))
    ).toBe(state);
  });

  it('applies a remote row over a local copy without updated_at', () => {
    const { updated_at: _, ...unstamped } = benchPress();
    const next = reducer(
      stateWith([unstamped]),
      applyRemoteActivity(remote({ ...benchPress(), name: 'Remote' }, OLDER))
    );
    expect(byId(next, 'bench')).toMatchObject({
      name: 'Remote',
      updated_at: OLDER,
    });
  });

  it('does not store the deleted_at field of a live row', () => {
    const live = { ...benchPress(), updated_at: NEWER, deleted_at: undefined };
    const next = reducer(stateWith([]), applyRemoteActivity(live));
    expect(byId(next, 'bench')).not.toHaveProperty('deleted_at');
  });

  // The sync middleware stamps the uploaded copy with its own clock read,
  // so this device's echo is often a few ms newer than the local copy.
  it('ignores a newer row with the same content and keeps the same state', () => {
    const state = stateWith([benchPress()]);
    const echo = {
      ...benchPress(),
      updated_at: NEWER,
      notes: null,
      recurring: null,
      supersetId: null,
      supersetPosition: null,
      trackingFields: null,
    } as unknown as Activity & { updated_at: string };
    expect(reducer(state, applyRemoteActivity(echo))).toBe(state);
  });

  it('ignores fields the server does not store when comparing content', () => {
    const local = {
      ...benchPress(),
      restTimerEnabled: true,
      workoutLocation: 'indoor' as const,
    };
    const state = stateWith([local]);
    expect(
      reducer(state, applyRemoteActivity(remote(benchPress(), NEWER)))
    ).toBe(state);
  });

  it('keeps fields the server does not store when a remote row replaces the local copy', () => {
    const local = {
      ...benchPress(),
      notes: 'Local note',
      restTimerEnabled: false,
      workoutLocation: 'outdoor' as const,
    };
    const row = {
      ...remote({ ...benchPress(), name: 'Remote' }, NEWER),
      notes: null,
    } as unknown as Activity & { updated_at: string };
    const next = reducer(stateWith([local]), applyRemoteActivity(row));
    expect(byId(next, 'bench')).toEqual({
      ...row,
      restTimerEnabled: false,
      workoutLocation: 'outdoor',
    });
  });

  it('applies a newer row that differs only inside a set', () => {
    const sets = benchPress().sets!.map((set, index) =>
      index === 1 ? { ...set, completed: true } : set
    );
    const next = reducer(
      stateWith([benchPress()]),
      applyRemoteActivity(remote({ ...benchPress(), sets }, NEWER))
    );
    expect(byId(next, 'bench')?.sets).toEqual(sets);
  });

  it('does not repair supersets the remote row left', () => {
    const [row, curl] = supersetPair();
    const moved = remote(
      { ...row, supersetId: 'other', supersetPosition: 1 },
      NEWER
    );
    const next = reducer(stateWith([row, curl]), applyRemoteActivity(moved));
    // The other client's edit to curl arrives as its own row.
    expect(byId(next, 'curl')).toBe(curl);
  });
});

describe('applyRemoteActivities', () => {
  const NEWER = '2026-03-02T00:00:00.000Z';

  it('applies each row with the applyRemoteActivity rules', () => {
    const state = stateWith([benchPress(), morningRun()]);
    const next = reducer(
      state,
      applyRemoteActivities([
        { ...benchPress(), name: 'Remote', updated_at: NEWER },
        {
          ...morningRun(),
          name: 'Stale',
          updated_at: '2026-01-01T00:00:00.000Z',
        },
        { ...legDay(), updated_at: NEWER },
        { ...morningRun(), updated_at: NEWER, deleted_at: NEWER },
      ])
    );
    expect(next.data.map(a => [a.id, a.name])).toEqual([
      ['bench', 'Remote'],
      ['legs', 'Back Squat'],
    ]);
  });

  it('keeps the same state when no row changes anything', () => {
    const state = stateWith([benchPress()]);
    expect(
      reducer(
        state,
        applyRemoteActivities([
          { ...benchPress(), updated_at: SEED_TIMESTAMP },
          { ...benchPress(), updated_at: NEWER },
          { ...legDay(), updated_at: NEWER, deleted_at: NEWER },
        ])
      )
    ).toBe(state);
  });
});
