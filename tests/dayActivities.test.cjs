const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const load = require('./helpers/loadTs.cjs')();
const d = load(path.resolve(__dirname, '../shared/dayActivities.ts'));

const NOW = 1_700_000_000_000;
const row = (id, extra = {}) => ({
  id,
  name: id,
  date: '2026-11-07',
  type: 'weight-training',
  completed: false,
  sets: [
    { id: id + '-1', completed: true },
    { id: id + '-2', completed: false },
  ],
  ...extra,
});
const ids = list => list.map(a => a.id);

// Fixed Date.now and a predictable Math.random sequence (0.1, 0.2, ...).
function withStubs(fn) {
  const realNow = Date.now;
  const realRandom = Math.random;
  let n = 0;
  Date.now = () => NOW;
  Math.random = () => ++n / 10;
  try {
    return fn();
  } finally {
    Date.now = realNow;
    Math.random = realRandom;
  }
}

test('activities for a date sort by order, then id', () => {
  const list = [
    row('c', { order: 1 }),
    row('b'),
    row('a'),
    row('z', { order: 0 }),
    row('other', { date: '2026-11-08', order: 0 }),
  ];
  assert.deepEqual(ids(d.getActivitiesForDate(list, '2026-11-07')), [
    'z',
    'c',
    'a',
    'b',
  ]);
  assert.deepEqual(d.getActivitiesForDate(list, '2026-01-01'), []);
});

test('completion summary and split count set-complete activities', () => {
  const done = row('done', { completed: true });
  const allSets = row('sets', {
    sets: [{ id: 's', completed: true }],
  });
  const open = row('open');
  const noSets = row('none', { sets: [] });
  assert.deepEqual(d.getCompletionSummary([done, allSets, open, noSets]), {
    completed: 2,
    total: 4,
    allCompleted: false,
  });
  assert.deepEqual(d.getCompletionSummary([done, allSets]), {
    completed: 2,
    total: 2,
    allCompleted: true,
  });
  assert.deepEqual(d.getCompletionSummary([]), {
    completed: 0,
    total: 0,
    allCompleted: false,
  });
  const split = d.splitByCompletion([done, open, allSets, noSets]);
  assert.deepEqual(ids(split.incomplete), ['open', 'none']);
  assert.deepEqual(ids(split.complete), ['done', 'sets']);
});

test('applyPendingOrder renumbers and drops missing ids', () => {
  const saved = [row('a', { order: 0 }), row('b', { order: 1 })];
  assert.equal(d.applyPendingOrder(saved, null), saved);
  const applied = d.applyPendingOrder(saved, ['b', 'gone', 'a']);
  assert.deepEqual(ids(applied), ['b', 'a']);
  assert.deepEqual(
    applied.map(a => a.order),
    [0, 2]
  );
  assert.equal(saved[0].order, 0, 'saved list is not mutated');
});

test('syncPendingOrder', () => {
  const saved = [row('a'), row('b'), row('c')];
  const same = ['c', 'a', 'b'];
  assert.equal(d.syncPendingOrder(same, saved), same, 'same reference');
  assert.deepEqual(d.syncPendingOrder(['c', 'x', 'a', 'b'], saved), [
    'c',
    'a',
    'b',
  ]);
  assert.deepEqual(d.syncPendingOrder(['b', 'a'], saved), ['b', 'a', 'c']);
  assert.deepEqual(d.syncPendingOrder(['b', 'x'], saved), ['b', 'a', 'c']);
  assert.equal(d.syncPendingOrder(['x', 'y'], []), null);
  assert.deepEqual(d.syncPendingOrder(['x', 'y'], [row('n')]), ['n']);
  assert.equal(d.syncPendingOrder([], []).length, 0);
});

test('getSelectedSupersetId only for one whole superset', () => {
  const day = [
    row('a', { supersetId: 'ss1' }),
    row('b', { supersetId: 'ss1' }),
    row('c', { supersetId: 'ss2' }),
    row('d', { supersetId: 'ss2' }),
    row('e'),
  ];
  assert.equal(d.getSelectedSupersetId(day, new Set(['a', 'b'])), 'ss1');
  assert.equal(d.getSelectedSupersetId(day, new Set(['a'])), null);
  assert.equal(d.getSelectedSupersetId(day, new Set(['a', 'e'])), null);
  assert.equal(d.getSelectedSupersetId(day, new Set(['a', 'c'])), null);
  assert.equal(
    d.getSelectedSupersetId(
      [...day, row('f', { supersetId: 'ss1' })],
      new Set(['a', 'b'])
    ),
    null
  );
});

test('toggleActivitySelection toggles singles and whole supersets', () => {
  const day = [
    row('a', { supersetId: 'ss' }),
    row('b', { supersetId: 'ss' }),
    row('c'),
  ];
  const empty = new Set();
  const withSs = d.toggleActivitySelection(day, empty, 'a');
  assert.deepEqual([...withSs].sort(), ['a', 'b']);
  assert.equal(empty.size, 0, 'input set is not mutated');
  assert.deepEqual([...d.toggleActivitySelection(day, withSs, 'b')], []);
  // A partly selected superset becomes fully selected.
  assert.deepEqual(
    [...d.toggleActivitySelection(day, new Set(['a']), 'a')].sort(),
    ['a', 'b']
  );
  const single = d.toggleActivitySelection(day, empty, 'c');
  assert.deepEqual([...single], ['c']);
  assert.deepEqual([...d.toggleActivitySelection(day, single, 'c')], []);
});

test('moveActivityInDay: singles swap, edges and unknown ids return null', () => {
  const day = [row('a'), row('b'), row('c')];
  assert.deepEqual(d.moveActivityInDay(day, 'b', 'up'), ['b', 'a', 'c']);
  assert.deepEqual(d.moveActivityInDay(day, 'b', 'down'), ['a', 'c', 'b']);
  assert.equal(d.moveActivityInDay(day, 'a', 'up'), null);
  assert.equal(d.moveActivityInDay(day, 'c', 'down'), null);
  assert.equal(d.moveActivityInDay(day, 'nope', 'up'), null);
});

test('moveActivityInDay: a superset moves as a block', () => {
  const day = [
    row('a'),
    row('s1', { supersetId: 'ss' }),
    row('s2', { supersetId: 'ss' }),
    row('b'),
  ];
  assert.deepEqual(d.moveActivityInDay(day, 's2', 'up'), [
    's1',
    's2',
    'a',
    'b',
  ]);
  assert.deepEqual(d.moveActivityInDay(day, 's1', 'down'), [
    'a',
    'b',
    's1',
    's2',
  ]);
  const top = [
    row('s1', { supersetId: 'ss' }),
    row('s2', { supersetId: 'ss' }),
    row('b'),
  ];
  assert.equal(d.moveActivityInDay(top, 's2', 'up'), null);
  const bottom = [
    row('a'),
    row('s1', { supersetId: 'ss' }),
    row('s2', { supersetId: 'ss' }),
  ];
  assert.equal(d.moveActivityInDay(bottom, 's1', 'down'), null);
});

test('moveActivityInDay: a single steps over a whole superset', () => {
  const day = [
    row('a'),
    row('s1', { supersetId: 'ss' }),
    row('s2', { supersetId: 'ss' }),
    row('s3', { supersetId: 'ss' }),
    row('b'),
  ];
  assert.deepEqual(d.moveActivityInDay(day, 'a', 'down'), [
    's1',
    's2',
    's3',
    'a',
    'b',
  ]);
  assert.deepEqual(d.moveActivityInDay(day, 'b', 'up'), [
    'a',
    'b',
    's1',
    's2',
    's3',
  ]);
});

test('flattenGroupIds and superset position info', () => {
  assert.deepEqual(
    d.flattenGroupIds([
      { type: 'single', activities: [row('a')] },
      { type: 'superset', supersetId: 'ss', activities: [row('b'), row('c')] },
    ]),
    ['a', 'b', 'c']
  );
  const day = [
    row('a'),
    row('b', { supersetId: 'ss' }),
    row('c', { supersetId: 'ss' }),
    row('d', { supersetId: 'ss' }),
  ];
  assert.deepEqual(d.getSupersetPositionInfo(day, day[0]), {
    isInSuperset: false,
  });
  assert.deepEqual(d.getSupersetPositionInfo(day, day[1]), {
    isInSuperset: true,
    supersetId: 'ss',
    isFirstInSuperset: true,
    isLastInSuperset: false,
    supersetSize: 3,
  });
  assert.equal(d.getSupersetPositionInfo(day, day[3]).isLastInSuperset, true);
  assert.equal(d.getSupersetPositionInfo(day, day[2]).isFirstInSuperset, false);
});

test('getAdjacentSupersetMember follows superset position, not list order', () => {
  const day = [
    row('x', { supersetId: 'ss', supersetPosition: 3 }),
    row('y', { supersetId: 'ss', supersetPosition: 1 }),
    row('z', { supersetId: 'ss', supersetPosition: 2 }),
    row('other', { supersetId: 'other' }),
  ];
  assert.equal(d.getAdjacentSupersetMember(day, day[2], 'up').id, 'y');
  assert.equal(d.getAdjacentSupersetMember(day, day[2], 'down').id, 'x');
  assert.equal(d.getAdjacentSupersetMember(day, day[1], 'up'), undefined);
  assert.equal(d.getAdjacentSupersetMember(day, day[0], 'down'), undefined);
});

test('planSupersetFromSelection creates or adds in list order', () => {
  const day = [row('a'), row('b'), row('c')];
  assert.deepEqual(d.planSupersetFromSelection(day, new Set(['c', 'a'])), {
    kind: 'create',
    activityIds: ['a', 'c'],
  });
  const withSs = [
    row('a'),
    row('s1', { supersetId: 'ss' }),
    row('s2', { supersetId: 'ss' }),
    row('c'),
  ];
  assert.deepEqual(
    d.planSupersetFromSelection(withSs, new Set(['c', 's2', 'a'])),
    { kind: 'add', supersetId: 'ss', activityIds: ['a', 'c'] }
  );
});

test('moveActivitiesToDate keeps selection order and skips unknown ids', () => {
  const list = [row('a'), row('b')];
  const moved = d.moveActivitiesToDate(list, ['b', 'x', 'a'], '2026-11-09');
  assert.deepEqual(ids(moved), ['b', 'a']);
  assert.ok(moved.every(a => a.date === '2026-11-09'));
  assert.equal(list[0].date, '2026-11-07');
});

test('completion toggles clear sets only when marking incomplete', () => {
  const open = row('a');
  const done = d.toggleActivityCompletion(open);
  assert.equal(done.completed, true);
  assert.equal(done.sets, open.sets, 'sets are kept when completing');
  const undone = d.toggleActivityCompletion(done);
  assert.equal(undone.completed, false);
  assert.ok(undone.sets.every(s => s.completed === false));
  assert.equal(
    d.toggleActivityCompletion(row('n', { completed: true, sets: undefined }))
      .sets,
    undefined
  );

  const members = [row('a'), row('b', { sets: undefined })];
  const complete = d.setSupersetCompletion(members, true);
  assert.ok(complete.every(a => a.completed));
  assert.equal(complete[0].sets, members[0].sets);
  const incomplete = d.setSupersetCompletion(complete, false);
  assert.ok(incomplete.every(a => !a.completed));
  assert.ok(incomplete[0].sets.every(s => !s.completed));
  assert.equal(incomplete[1].sets, undefined);
});

test('makeActivityId shape', () => {
  withStubs(() => {
    assert.equal(
      d.makeActivityId(NOW, 0),
      `${NOW}-0-${(0.1).toString(36).slice(2, 11)}`
    );
    assert.match(d.makeActivityId(5, 'ss'), /^5-ss-[0-9a-z]+$/);
  });
});

test('duplicateActivity makes a fresh, unordered, incomplete copy', () => {
  const source = row('a', {
    completed: true,
    type: 'cardio',
    supersetId: 'ss',
    supersetPosition: 2,
    recurring: { frequency: 'weekly' },
    order: 4,
  });
  const copy = withStubs(() => d.duplicateActivity(source));
  assert.match(copy.id, new RegExp(`^${NOW}-0-`));
  assert.equal(copy.date, '2026-11-07');
  assert.equal(copy.completed, false);
  assert.ok(copy.sets.every(s => !s.completed));
  assert.deepEqual(copy.trackingFields, ['time', 'distance']);
  assert.equal(copy.supersetId, undefined);
  assert.equal(copy.supersetPosition, undefined);
  assert.equal(copy.recurring, undefined);
  assert.equal(copy.order, undefined);
  assert.ok(!Number.isNaN(Date.parse(copy.updated_at)));
  assert.equal(source.sets[0].completed, true, 'source is not mutated');

  const moved = withStubs(() =>
    d.duplicateActivity({ ...source, trackingFields: ['reps'] }, '2026-12-01')
  );
  assert.equal(moved.date, '2026-12-01');
  assert.deepEqual(moved.trackingFields, ['reps']);
});

test('duplicateSuperset shares one new superset id and keeps positions', () => {
  const members = [
    row('a', { supersetId: 'old', supersetPosition: 2, order: 1 }),
    row('b', { supersetId: 'old', order: 2 }),
  ];
  const copies = withStubs(() => d.duplicateSuperset(members));
  assert.equal(copies.length, 2);
  assert.match(copies[0].supersetId, new RegExp(`^${NOW}-ss-`));
  assert.equal(copies[0].supersetId, copies[1].supersetId);
  assert.notEqual(copies[0].supersetId, 'old');
  assert.match(copies[0].id, new RegExp(`^${NOW}-0-`));
  assert.match(copies[1].id, new RegExp(`^${NOW}-1-`));
  assert.notEqual(copies[0].id, copies[1].id);
  assert.deepEqual(
    copies.map(a => a.supersetPosition),
    [2, 1],
    'missing positions fall back to the list index'
  );
  assert.ok(copies.every(a => !a.completed && a.order === undefined));
  assert.ok(copies.every(a => a.sets.every(s => !s.completed)));
});

test('copyDayActivities maps each source superset to one new id', () => {
  const source = [
    row('a', { supersetId: 'ss1', supersetPosition: 1, order: 0 }),
    row('b', { supersetId: 'ss1', supersetPosition: 2, order: 1 }),
    row('c', { order: 2, completed: true }),
    row('d', { supersetId: 'ss2', order: 3 }),
  ];
  const copies = withStubs(() => d.copyDayActivities(source, '2026-11-14'));
  assert.equal(copies[0].supersetId, copies[1].supersetId);
  assert.match(copies[0].supersetId, new RegExp(`^superset-${NOW}-`));
  assert.notEqual(copies[0].supersetId, 'ss1');
  assert.notEqual(copies[3].supersetId, copies[0].supersetId);
  assert.equal(copies[2].supersetId, undefined);
  assert.equal(new Set(ids(copies)).size, 4);
  assert.ok(copies.every(a => a.date === '2026-11-14' && !a.completed));
  assert.ok(copies.every(a => a.sets.every(s => !s.completed)));
  assert.deepEqual(
    copies.map(a => [a.order, a.supersetPosition]),
    [
      [0, 1],
      [1, 2],
      [2, undefined],
      [3, undefined],
    ]
  );
});
