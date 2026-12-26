const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
function load(file) {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    }).outputText,
    {
      exports,
      require: name => load(path.resolve(path.dirname(file), `${name}.ts`)),
    }
  );
  return exports;
}
const {
  buildExecutionUnits,
  describeAutoAdvance,
  getAutoCompleteChange,
  getExecutionOutcome,
  getFinishedSetCountdown,
  getNextUnit,
  getTimerActivities,
} = load(path.resolve(__dirname, '../shared/workoutExecution.ts'));
const set = (id, completed = false) => ({
  id,
  completed,
  weight: 185,
  reps: 5,
});
const activity = (id, sets) => ({
  id,
  name: id,
  date: '2026-11-07',
  type: 'weight-training',
  completed: false,
  sets,
  notes: 'retain me',
});

test('single sets reorder for display without changing set identity or original numbering', () => {
  const a = activity('a', [set('one', true), set('two')]);
  const units = buildExecutionUnits([a], false);
  assert.equal(units[0].entries[0].set.id, 'two');
  assert.equal(units[0].number, 2);
  assert.equal(a.sets[0].id, 'one');
});
test('single set completion starts rest, final completion finishes without another rest', () => {
  let a = activity('a', [set('one'), set('two')]);
  const first = getExecutionOutcome(
    [a],
    [{ activityId: 'a', setId: 'one', updates: { completed: true } }]
  );
  assert.equal(first.startRest, true);
  assert.equal(first.finished, false);
  a = first.updated[0];
  const last = getExecutionOutcome(
    [a],
    [{ activityId: 'a', setId: 'two', updates: { completed: true } }]
  );
  assert.equal(last.finished, true);
  assert.equal(last.startRest, false);
  assert.equal(last.updated[0].notes, 'retain me');
});
test('uneven supersets complete one round at a time and finish only after the last remaining set', () => {
  const a = activity('a', [set('a1'), set('a2')]);
  const b = activity('b', [set('b1')]);
  const units = buildExecutionUnits([a, b], true);
  assert.equal(units.length, 2);
  assert.equal(units[1].entries.length, 1);
  const round = getExecutionOutcome(
    [a, b],
    units[0].entries.map(({ activity, set }) => ({
      activityId: activity.id,
      setId: set.id,
      updates: { completed: true },
    }))
  );
  assert.equal(round.updated.find(a => a.id === 'b').completed, true);
  assert.equal(round.startRest, true);
  assert.equal(round.finished, false);
  const last = getExecutionOutcome(round.updated, [
    { activityId: 'a', setId: 'a2', updates: { completed: true } },
  ]);
  assert.equal(last.finished, true);
  assert.equal(last.startRest, false);
});
test('undoing completion clears activity completion and never starts rest', () => {
  const a = { ...activity('a', [set('one', true)]), completed: true };
  const outcome = getExecutionOutcome(
    [a],
    [{ activityId: 'a', setId: 'one', updates: { completed: false } }]
  );
  assert.equal(outcome.updated[0].completed, false);
  assert.equal(outcome.startRest, false);
  assert.equal(outcome.finished, false);
});
test('plate calculator changes do not trigger completion or timers, and missing sets are ignored', () => {
  const a = activity('a', [set('one')]);
  const outcome = getExecutionOutcome(
    [a],
    [{ activityId: 'a', setId: 'one', updates: { weight: 200 } }]
  );
  assert.equal(outcome.updated[0].sets[0].weight, 200);
  assert.equal(a.sets[0].weight, 185);
  assert.equal(outcome.startRest, false);
  assert.equal(outcome.finished, false);
  assert.equal(
    getExecutionOutcome(
      [a],
      [{ activityId: 'a', setId: 'missing', updates: { completed: true } }]
    ).updated.length,
    0
  );
});

const timed = (id, completed = false) => ({ id, completed, time: 60 });
const plain = value => JSON.parse(JSON.stringify(value));

test('getNextUnit returns the first open set of a single activity', () => {
  const a = activity('plank', [
    timed('one', true),
    timed('two'),
    timed('three'),
  ]);
  const next = getNextUnit([a], false);
  assert.equal(next.unit.id, 'two');
  assert.equal(next.unit.number, 2);
  assert.equal(next.entry.set.id, 'two');
  assert.equal(next.entry.setIndex, 1);
});

test('getNextUnit walks superset round entries in order', () => {
  const row = {
    ...activity('row', [timed('r1'), timed('r2')]),
    supersetPosition: 1,
  };
  const curl = {
    ...activity('curl', [timed('c1'), timed('c2')]),
    supersetPosition: 2,
  };
  let next = getNextUnit([row, curl], true);
  assert.deepEqual(plain([next.unit.number, next.entry.set.id]), [1, 'r1']);
  row.sets = [timed('r1', true), timed('r2')];
  next = getNextUnit([row, curl], true);
  assert.deepEqual(plain([next.unit.number, next.entry.set.id]), [1, 'c1']);
  curl.sets = [timed('c1', true), timed('c2')];
  next = getNextUnit([row, curl], true);
  assert.deepEqual(plain([next.unit.number, next.entry.set.id]), [2, 'r2']);
});

test('getNextUnit returns null after the last set', () => {
  assert.equal(getNextUnit([activity('a', [timed('one', true)])], false), null);
  assert.equal(getNextUnit([activity('a', [])], false), null);
});

const running = {
  activityId: 'plank',
  activityCountdown: { setId: 'one' },
  isRunning: true,
  hasTimeRemaining: true,
};

test('getFinishedSetCountdown reports only a set countdown that runs out', () => {
  const finished = { ...running, isRunning: false, hasTimeRemaining: false };
  assert.equal(getFinishedSetCountdown(running, finished, 'plank'), 'one');
  // Paused: time remains.
  assert.equal(
    getFinishedSetCountdown(running, { ...running, isRunning: false }, 'plank'),
    null
  );
  // Reset, stop, or skip: the set countdown is cleared.
  for (const cleared of [
    { ...finished, activityCountdown: undefined },
    { ...finished, activityId: null, activityCountdown: undefined },
  ])
    assert.equal(getFinishedSetCountdown(running, cleared, 'plank'), null);
  // A rest countdown has no set.
  assert.equal(
    getFinishedSetCountdown(
      { ...running, activityCountdown: undefined },
      { ...finished, activityCountdown: undefined },
      'plank'
    ),
    null
  );
  // Another screen's timer, or a timer that was not running.
  assert.equal(getFinishedSetCountdown(running, finished, 'other'), null);
  assert.equal(getFinishedSetCountdown(finished, finished, 'plank'), null);
});

test('describeAutoAdvance names the completed and next sets', () => {
  const a = activity('Plank', [timed('one', true), timed('two')]);
  const units = buildExecutionUnits([a], false);
  const done = units
    .flatMap(unit => unit.entries)
    .find(e => e.set.id === 'one');
  assert.deepEqual(
    plain(describeAutoAdvance(done, getNextUnit([a], false), false)),
    {
      set: 'Set 1',
      done: 'Set 1 complete.',
      next: 'Next: Plank set 2',
    }
  );
  assert.deepEqual(plain(describeAutoAdvance(done, null, true)), {
    set: 'Plank set 1',
    done: 'Plank set 1 complete.',
    next: null,
  });
});
test('getTimerActivities resolves a superset group or a single activity', () => {
  const a = { ...activity('a', []), supersetId: 'g', supersetPosition: 2 };
  const b = { ...activity('b', []), supersetId: 'g', supersetPosition: 1 };
  const c = activity('c', []);
  const group = getTimerActivities([a, b, c], 'g');
  assert.equal(group.grouped, true);
  assert.deepEqual(plain(group.activities.map(item => item.id)), ['b', 'a']);
  const single = getTimerActivities([a, b, c], 'c');
  assert.equal(single.grouped, false);
  assert.deepEqual(plain(single.activities.map(item => item.id)), ['c']);
});
test('getAutoCompleteChange follows the default, activity overrides, and completed sets', () => {
  const a = activity('a', [set('one'), set('two', true)]);
  assert.deepEqual(
    plain(getAutoCompleteChange([a], false, 'one', true).change),
    {
      activityId: 'a',
      setId: 'one',
      updates: { completed: true },
    }
  );
  assert.equal(getAutoCompleteChange([a], false, 'one', false), null);
  assert.equal(getAutoCompleteChange([a], false, 'two', true), null);
  const off = { ...a, autoAdvanceSets: false };
  assert.equal(getAutoCompleteChange([off], false, 'one', true), null);
  const on = { ...a, autoAdvanceSets: true };
  assert.notEqual(getAutoCompleteChange([on], false, 'one', false), null);
  const b = { ...activity('b', [set('b1')]), autoAdvanceSets: false };
  assert.equal(getAutoCompleteChange([a, b], true, 'one', true), null);
});
