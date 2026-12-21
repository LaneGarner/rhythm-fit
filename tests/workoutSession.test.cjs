const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const load = require('./helpers/loadTs.cjs')();
const {
  DEFAULT_REST_SECONDS,
  buildSessionItems,
  createWorkoutSession,
  getUpcomingActivities,
  nextSessionIndex,
  parseWorkoutSession,
  reconcileSession,
  restFromTimer,
  restRemaining,
  shouldAdoptRestDuration,
  skipCurrentItem,
  summarizeUpcomingSets,
  withRest,
  workoutSessionStorageKey,
} = load(path.resolve(__dirname, '../shared/workoutSession.ts'));
const row = (id, extra = {}) => ({
  id,
  name: id,
  date: '2026-11-07',
  type: 'weight-training',
  completed: false,
  sets: [{ id: id + '-set', completed: false }],
  ...extra,
});
const records = [
  row('squat', { order: 1 }),
  row('press', { order: 2 }),
  row('pull', { order: 3, supersetId: 'pair', supersetPosition: 1 }),
  row('raise', { order: 4, supersetId: 'pair', supersetPosition: 2 }),
  row('running', { order: 5, type: 'cardio' }),
  row('old', { date: '2026-11-06' }),
  row('finished', { completed: true }),
];
function session(items = buildSessionItems(records, '2026-11-07')) {
  return { version: 1, date: '2026-11-07', items, index: 0, restDuration: 120 };
}

test('a session keeps day order, groups supersets once, and excludes completed or other-day workouts', () => {
  const items = buildSessionItems(records, '2026-11-07');
  assert.equal(items.length, 4);
  assert.equal(items[0].id, 'squat');
  assert.equal(items[2].route, 'SupersetExecution');
  assert.equal(items[2].activityIds.length, 2);
  assert.equal(items[3].id, 'running');
});
test('advancing skips already completed and deleted workouts', () => {
  const s = session();
  const changed = records
    .filter(a => a.id !== 'press')
    .map(a => (a.supersetId === 'pair' ? { ...a, completed: true } : a));
  assert.equal(nextSessionIndex(s, changed), 3);
  assert.equal(nextSessionIndex({ ...s, index: 3 }, changed), -1);
});
test('a session selected without running finishes without completing or removing running', () => {
  const s = session(
    buildSessionItems(records, '2026-11-07').filter(
      item => item.id !== 'running'
    )
  );
  const saved = JSON.stringify(records);
  assert.equal(
    nextSessionIndex({ ...s, index: s.items.length - 1 }, records),
    -1
  );
  assert.equal(JSON.stringify(records), saved);
  assert.equal(records.find(a => a.id === 'running').completed, false);
});
test('session position and running or paused rest survive serialization', () => {
  const running = {
    ...session(),
    index: 2,
    rest: { remaining: 90, endsAt: 123456789 },
  };
  const restored = parseWorkoutSession(JSON.stringify(running));
  assert.equal(restored.index, 2);
  assert.equal(restored.rest.endsAt, 123456789);
  const paused = { ...running, rest: { remaining: 90 } };
  assert.equal(parseWorkoutSession(JSON.stringify(paused)).rest.remaining, 90);
});
test('corrupt and incompatible stored sessions cannot become active', () => {
  for (const value of [
    'bad json',
    JSON.stringify({ ...session(), index: 99 }),
    JSON.stringify({ ...session(), restDuration: 0 }),
    JSON.stringify({ ...session(), rest: { remaining: -5 } }),
    JSON.stringify({ ...session(), version: 2 }),
  ])
    assert.equal(parseWorkoutSession(value), null);
});

test('preview includes separately listed repeats, skips completed entries, and keeps superset order', () => {
  const day = [
    row('squat', { order: 0 }),
    row('squat-again', { name: ' Squat ', order: 1 }),
    row('done', { order: 2 }),
    ...records.slice(2, 4),
  ];
  const s = session(buildSessionItems(day, day[0].date));
  day[2].completed = true;
  assert.equal(getUpcomingActivities(s.items, 0, day)[0].id, 'squat-again');
  const preview = getUpcomingActivities(s.items, 1, day);
  assert.deepEqual(
    Array.from(preview, activity => activity.id),
    ['pull', 'raise']
  );
  assert.equal(getUpcomingActivities(s.items, 3, day).length, 0);
});

test('preview summarizes remaining sets with matching and varied targets', () => {
  const activity = row('intervals', {
    trackingFields: ['reps', 'time'],
    sets: [
      { reps: 12, completed: true },
      { reps: 8, time: 90 },
      { reps: 8, time: 90 },
      { reps: 6, time: 45 },
    ],
  });
  assert.equal(
    summarizeUpcomingSets(activity),
    '2 sets · 8 reps · 1:30 / 1 set · 6 reps · 0:45'
  );
});

test('normal execution can preview from a completed activity in day order', () => {
  const day = [
    row('squat', { completed: true, order: 0 }),
    row('press', { order: 1 }),
  ];
  const items = buildSessionItems(day, day[0].date, true);
  const preview = getUpcomingActivities(items, 0, day);
  assert.deepEqual(
    Array.from(preview, activity => activity.id),
    ['press']
  );
});

test('session preview only looks at the selected entries', () => {
  const day = [
    row('squat', { order: 0 }),
    row('press', { order: 1 }),
    row('pull', { order: 2 }),
  ];
  const selected = buildSessionItems([day[0], day[2]], day[0].date);
  assert.equal(getUpcomingActivities(selected, 0, day)[0].id, 'pull');
  assert.equal(getUpcomingActivities(selected, 1, day).length, 0);
});

const NOW = 1_700_000_000_000;

test('storage key is per user with a local fallback', () => {
  assert.equal(workoutSessionStorageKey('u1'), 'rhythm_workout_session_v1:u1');
  assert.equal(
    workoutSessionStorageKey(null),
    'rhythm_workout_session_v1:local'
  );
  assert.equal(workoutSessionStorageKey(), 'rhythm_workout_session_v1:local');
  assert.equal(workoutSessionStorageKey(''), 'rhythm_workout_session_v1:local');
});

test('a new session starts at the first item with the target or 120 s rest', () => {
  const items = buildSessionItems(records, '2026-11-07');
  assert.equal(DEFAULT_REST_SECONDS, 120);
  const fresh = createWorkoutSession('2026-11-07', items, 0);
  assert.deepEqual(fresh, {
    version: 1,
    date: '2026-11-07',
    items,
    index: 0,
    restDuration: 120,
  });
  assert.equal(createWorkoutSession('2026-11-07', items, -5).restDuration, 120);
  assert.equal(createWorkoutSession('2026-11-07', items, 45).restDuration, 45);
  assert.ok(parseWorkoutSession(JSON.stringify(fresh)));
});

test('rest: start, remaining while running, paused and past the deadline', () => {
  const s = withRest(session(), 90, NOW);
  assert.deepEqual(s.rest, { remaining: 90, endsAt: NOW + 90_000 });
  assert.equal(restRemaining(s.rest, NOW), 90);
  assert.equal(restRemaining(s.rest, NOW + 30_500), 60, 'rounds up');
  assert.equal(restRemaining(s.rest, NOW + 90_000), 0);
  assert.equal(restRemaining(s.rest, NOW + 200_000), 0);
  assert.equal(restRemaining({ remaining: 42 }, NOW + 999_999), 42);
});

test('restFromTimer saves a deadline, a paused remainder, or nothing', () => {
  assert.deepEqual(restFromTimer({ isRest: true, isRunning: true }, 30, NOW), {
    remaining: 30,
    endsAt: NOW + 30_000,
  });
  assert.deepEqual(restFromTimer({ isRest: true, isRunning: false }, 30, NOW), {
    remaining: 30,
  });
  assert.equal(
    restFromTimer({ isRest: true, isRunning: true }, 0, NOW),
    undefined
  );
  assert.equal(
    restFromTimer({ isRest: false, isRunning: true }, 30, NOW),
    undefined
  );
  assert.equal(restFromTimer({ isRunning: true }, 30, NOW), undefined);
});

test('shouldAdoptRestDuration only for an edited idle countdown target', () => {
  const s = session();
  const idle = {
    isRunning: false,
    mode: 'countDown',
    targetSeconds: 60,
  };
  assert.equal(shouldAdoptRestDuration(s, idle, 60), true);
  for (const [why, sess, timer, seconds] of [
    ['rest saved', { ...s, rest: { remaining: 10 } }, idle, 60],
    ['running', s, { ...idle, isRunning: true }, 60],
    ['set countdown', s, { ...idle, activityCountdown: { setId: 'x' } }, 60],
    ['count up', s, { ...idle, mode: 'countUp' }, 60],
    ['emom', s, { ...idle, mode: 'emom' }, 60],
    ['no target', s, { ...idle, targetSeconds: 0 }, 0],
    ['restored remainder', s, idle, 45],
    ['finished countdown', s, idle, 0],
    ['already the duration', s, { ...idle, targetSeconds: 120 }, 120],
  ])
    assert.equal(shouldAdoptRestDuration(sess, timer, seconds), false, why);
});

test('skipCurrentItem moves the current item to the end', () => {
  const s = { ...session(), index: 1 };
  const ids = s.items.map(item => item.id);
  const skipped = skipCurrentItem(s, 2);
  assert.deepEqual(
    skipped.items.map(item => item.id),
    [ids[0], ids[2], ids[3], ids[1]]
  );
  assert.equal(skipped.index, 1);
  assert.deepEqual(
    s.items.map(item => item.id),
    ids,
    'original session is not mutated'
  );
  const last = skipCurrentItem({ ...s, index: 3 }, 3);
  assert.deepEqual(
    last.items.map(item => item.id),
    ids
  );
  assert.equal(last.index, 2);
});

// Session items: squat, press, pair (pull → raise), running.
const unpaired = (list, ...ids) =>
  list.map(a => {
    if (!ids.includes(a.id)) return a;
    const { supersetId: _s, supersetPosition: _p, ...rest } = a;
    return rest;
  });
const itemIds = s => s.items.map(item => item.id);

test('reconcileSession returns the same session when nothing changed', () => {
  const s = { ...session(), index: 2, rest: { remaining: 30 } };
  assert.equal(reconcileSession(s, records), s);
  assert.equal(
    reconcileSession(
      s,
      records.map(a => ({ ...a, notes: 'edited' }))
    ),
    s
  );
});

test('reconcileSession replaces a split current superset in place', () => {
  const s = { ...session(), index: 2, rest: { remaining: 30, endsAt: 5 } };
  const next = reconcileSession(s, unpaired(records, 'pull', 'raise'));
  assert.deepEqual(itemIds(next), [
    'squat',
    'press',
    'pull',
    'raise',
    'running',
  ]);
  assert.equal(next.index, 2);
  assert.deepEqual(next.items[2], {
    id: 'pull',
    activityIds: ['pull'],
    label: 'pull',
    route: 'ActivityExecution',
    params: { activityId: 'pull' },
  });
  assert.deepEqual(next.rest, s.rest, 'a replaced item keeps its rest');
  assert.equal(
    reconcileSession(next, unpaired(records, 'pull', 'raise')),
    next
  );
});

test('reconcileSession points at the first open replacement', () => {
  const s = { ...session(), index: 2 };
  const changed = unpaired(records, 'pull', 'raise').map(a =>
    a.id === 'pull' ? { ...a, completed: true } : a
  );
  const next = reconcileSession(s, changed);
  assert.equal(next.items[next.index].id, 'raise');
  const allDone = changed.map(a =>
    a.id === 'raise' ? { ...a, completed: true } : a
  );
  const done = reconcileSession(s, allDone);
  assert.equal(done.items[done.index].id, 'raise');
  assert.equal(nextSessionIndex(done, allDone), 4, 'advance continues after');
});

test('reconcileSession keeps the cursor when a non-current superset splits', () => {
  const s = { ...session(), index: 3 };
  const next = reconcileSession(s, unpaired(records, 'pull', 'raise'));
  assert.deepEqual(itemIds(next), [
    'squat',
    'press',
    'pull',
    'raise',
    'running',
  ]);
  assert.equal(next.items[next.index].id, 'running');
});

test('reconcileSession updates labels in place and never reorders or adds', () => {
  const skipped = skipCurrentItem(session(), 1); // press, pair, running, squat
  const changed = records.map(a => {
    if (a.id === 'squat') return { ...a, name: 'Front Squat', order: 0 };
    if (a.id === 'running') return { ...a, order: -1 };
    return a;
  });
  const next = reconcileSession(skipped, [
    ...changed,
    row('added', { order: 0 }),
  ]);
  assert.deepEqual(itemIds(next), ['press', 'pair', 'running', 'squat']);
  assert.equal(next.items[3].label, 'Front Squat');
  assert.equal(next.index, 0);
});

test('reconcileSession follows superset members that join, leave, or reorder', () => {
  const s = { ...session(), index: 2 };
  const triset = [
    ...records.map(a => {
      if (a.id === 'pull') return { ...a, supersetPosition: 2 };
      if (a.id === 'raise') return { ...a, supersetPosition: 1 };
      return a;
    }),
    row('curl', { order: 6, supersetId: 'pair', supersetPosition: 3 }),
  ];
  const grown = reconcileSession(s, triset);
  assert.deepEqual(grown.items[2].activityIds, ['raise', 'pull', 'curl']);
  assert.equal(grown.items[2].label, 'raise → pull → curl');
  assert.equal(grown.index, 2);

  // removeFromSuperset on a triset: the pair stays and curl follows it.
  const left = reconcileSession(grown, unpaired(triset, 'curl'));
  assert.deepEqual(itemIds(left), [
    'squat',
    'press',
    'pair',
    'curl',
    'running',
  ]);
  assert.equal(left.items[left.index].id, 'pair');

  // A single item that joins a superset in the session continues there.
  const joined = reconcileSession(
    s,
    records.map(a =>
      a.id === 'press' ? { ...a, supersetId: 'pair', supersetPosition: 3 } : a
    )
  );
  assert.deepEqual(itemIds(joined), ['squat', 'pair', 'running']);
  assert.deepEqual(joined.items[1].activityIds, ['pull', 'raise', 'press']);
  assert.equal(joined.items[joined.index].id, 'pair');
});

test('reconcileSession drops deleted activities and ones moved to another day', () => {
  const s = { ...session(), index: 1 };
  const next = reconcileSession(
    s,
    records
      .filter(a => a.id !== 'squat')
      .map(a => (a.id === 'raise' ? { ...a, date: '2026-11-08' } : a))
  );
  assert.deepEqual(itemIds(next), ['press', 'pair', 'running']);
  assert.deepEqual(next.items[1].activityIds, ['pull']);
  assert.equal(next.items[next.index].id, 'press');
});

test('reconcileSession moves a removed current item to the next open item', () => {
  const s = { ...session(), index: 1, rest: { remaining: 30 } };
  const next = reconcileSession(
    s,
    records.filter(a => a.id !== 'press')
  );
  assert.deepEqual(itemIds(next), ['squat', 'pair', 'running']);
  assert.equal(next.items[next.index].id, 'pair');
  assert.equal(next.rest, undefined, 'its rest goes with it');

  const pairDone = records
    .filter(a => a.id !== 'press')
    .map(a => (a.supersetId === 'pair' ? { ...a, completed: true } : a));
  const skipDone = reconcileSession(s, pairDone);
  assert.equal(skipDone.items[skipDone.index].id, 'running');

  const last = { ...session(), index: 3 };
  assert.equal(
    reconcileSession(
      last,
      records.filter(a => a.id !== 'running')
    ),
    null,
    'with no open item after it, the session ends'
  );
  assert.equal(reconcileSession(s, [row('other')]), null);
});
