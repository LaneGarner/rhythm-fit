const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const load = require('./helpers/loadTs.cjs')();
const { parseWatchTimerAction, watchTimerElapsed } = load(
  path.join(__dirname, '../shared/watchActivityTimer.ts')
);
const action = (extra = {}) => ({
  version: 1,
  id: 'watch-action-1',
  baseRevision: 'phone-1',
  activityId: 'run',
  setId: 'run-set',
  command: 'stop',
  at: 65000,
  elapsed: 64,
  ...extra,
});

test('Watch commands retain their offline timestamp, identity, and revision chain', () => {
  for (const command of ['start', 'pause', 'resume', 'stop']) {
    const original = action({ command });
    assert.deepEqual(parseWatchTimerAction(JSON.stringify(original)), original);
  }
});
test('malformed or unsupported Watch commands cannot update a set', () => {
  for (const value of [
    null,
    {},
    action({ version: 2 }),
    action({ command: 'complete' }),
    action({ elapsed: -1 }),
    action({ at: '65000' }),
    action({ setId: '' }),
    action({ baseRevision: null }),
  ]) {
    assert.equal(parseWatchTimerAction(JSON.stringify(value)), null);
  }
  assert.equal(parseWatchTimerAction('not JSON'), null);
});
test('Watch elapsed derives from the command time and preserves paused duration', () => {
  const timer = {
    duration: 120,
    elapsed: 10,
    isRunning: true,
    startedAt: 1000,
  };
  assert.equal(watchTimerElapsed(timer, 45000), 44);
  assert.equal(watchTimerElapsed({ ...timer, isRunning: false }, 99000), 10);
  assert.equal(watchTimerElapsed(timer, 999000), 120);
  assert.equal(watchTimerElapsed(timer, 0), 0);
});

// Characterization of edge cases, pinned before the shared-helpers move (#66).
test('Watch command identity fields accept 1 to 1024 characters', () => {
  for (const key of ['id', 'baseRevision', 'activityId', 'setId']) {
    const longest = action({ [key]: 'x'.repeat(1024) });
    assert.deepEqual(parseWatchTimerAction(JSON.stringify(longest)), longest);
    assert.equal(
      parseWatchTimerAction(
        JSON.stringify(action({ [key]: 'x'.repeat(1025) }))
      ),
      null
    );
    assert.equal(
      parseWatchTimerAction(JSON.stringify(action({ [key]: 42 }))),
      null
    );
    const missing = action();
    delete missing[key];
    assert.equal(parseWatchTimerAction(JSON.stringify(missing)), null);
  }
});
test('Watch command times accept zero and fractions but not negatives or non-numbers', () => {
  const zero = action({ at: 0, elapsed: 0 });
  assert.deepEqual(parseWatchTimerAction(JSON.stringify(zero)), zero);
  const fraction = action({ at: 65000.5, elapsed: 64.25 });
  assert.deepEqual(parseWatchTimerAction(JSON.stringify(fraction)), fraction);
  for (const extra of [
    { at: -1 },
    { at: null },
    { elapsed: '64' },
    { elapsed: null },
  ]) {
    assert.equal(parseWatchTimerAction(JSON.stringify(action(extra))), null);
  }
  // JSON has no Infinity or NaN; they serialize as null and are rejected.
  assert.equal(
    parseWatchTimerAction(JSON.stringify(action({ at: Infinity }))),
    null
  );
  assert.equal(
    parseWatchTimerAction(JSON.stringify(action({ elapsed: NaN }))),
    null
  );
});
test('Watch command parsing rejects non-object JSON and keeps unknown fields', () => {
  for (const json of [
    '',
    '1',
    '"stop"',
    '[]',
    'null',
    'true',
    '{"version":"1"}',
  ])
    assert.equal(parseWatchTimerAction(json), null);
  const extra = { ...action(), source: 'watch' };
  assert.deepEqual(parseWatchTimerAction(JSON.stringify(extra)), extra);
  assert.equal(
    parseWatchTimerAction(JSON.stringify(action({ command: 'START' }))),
    null
  );
});
test('Watch elapsed clamps to the duration and to zero, and floors partial seconds', () => {
  const base = {
    duration: 60,
    elapsed: 0,
    isRunning: true,
    startedAt: 10000,
  };
  assert.equal(watchTimerElapsed(base, 10999), 0);
  assert.equal(watchTimerElapsed(base, 11000), 1);
  assert.equal(watchTimerElapsed(base, 70000), 60);
  assert.equal(watchTimerElapsed(base, 70001), 60);
  // A start time after "now" (clock skew) never goes negative.
  assert.equal(watchTimerElapsed(base, 5000), 0);
  const paused = { ...base, isRunning: false };
  assert.equal(watchTimerElapsed({ ...paused, elapsed: 12.9 }, 0), 12);
  assert.equal(watchTimerElapsed({ ...paused, elapsed: 99 }, 0), 60);
  assert.equal(watchTimerElapsed({ ...paused, elapsed: -3 }, 0), 0);
  assert.equal(watchTimerElapsed({ ...base, duration: 0 }, 99000), 0);
});
test('a running Watch timer without a start time reports its stored elapsed', () => {
  const timer = {
    duration: 120,
    elapsed: 30,
    isRunning: true,
    startedAt: null,
  };
  assert.equal(watchTimerElapsed(timer, 999000), 30);
});
