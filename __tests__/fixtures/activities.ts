import { Activity, SetData } from '../../shared/activity';

export const SEED_DATE = '2026-03-02';
export const OTHER_DATE = '2026-03-03';
export const SEED_TIMESTAMP = '2026-03-01T12:00:00.000Z';

export function makeSet(id: string, overrides: Partial<SetData> = {}): SetData {
  return { id, reps: 8, weight: 135, completed: false, ...overrides };
}

export function makeActivity(
  id: string,
  overrides: Partial<Activity> = {}
): Activity {
  return {
    id,
    date: SEED_DATE,
    type: 'weight-training',
    name: `Workout ${id}`,
    completed: false,
    updated_at: SEED_TIMESTAMP,
    ...overrides,
  };
}

/** A single strength exercise with three open sets. */
export const benchPress = (): Activity =>
  makeActivity('bench', {
    name: 'Bench Press',
    order: 0,
    sets: [makeSet('bench-1'), makeSet('bench-2'), makeSet('bench-3')],
  });

/** A cardio session without sets. */
export const morningRun = (): Activity =>
  makeActivity('run', {
    name: 'Morning Run',
    type: 'cardio',
    order: 1,
    sets: [],
  });

/** Scheduled for another day of the seed week. */
export const legDay = (): Activity =>
  makeActivity('legs', {
    name: 'Back Squat',
    date: OTHER_DATE,
    order: 0,
    sets: [makeSet('legs-1', { weight: 225, reps: 5 })],
  });

export const SUPERSET_ID = 'superset-fixture';

/** Two-exercise superset. Row has one more set than curl. */
export const supersetPair = (): Activity[] => [
  makeActivity('row', {
    name: 'Band Row',
    order: 2,
    supersetId: SUPERSET_ID,
    supersetPosition: 1,
    sets: [makeSet('row-1'), makeSet('row-2'), makeSet('row-3')],
  }),
  makeActivity('curl', {
    name: 'Curl',
    order: 3,
    supersetId: SUPERSET_ID,
    supersetPosition: 2,
    sets: [makeSet('curl-1'), makeSet('curl-2')],
  }),
];

export const TRISET_ID = 'triset-fixture';

/** Three-exercise superset (a "triset"). */
export const triset = (): Activity[] =>
  ['press', 'raise', 'dip'].map((id, index) =>
    makeActivity(id, {
      name: id,
      order: 4 + index,
      supersetId: TRISET_ID,
      supersetPosition: index + 1,
      sets: [makeSet(`${id}-1`)],
    })
  );

/** A realistic day: single exercise, cardio, a superset, and another day. */
export const seedWeek = (): Activity[] => [
  benchPress(),
  morningRun(),
  ...supersetPair(),
  legDay(),
];
