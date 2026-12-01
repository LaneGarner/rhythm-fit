const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const load = require('./helpers/loadTs.cjs')();
const { parseWatchTimerAction, watchTimerElapsed } = load(
  path.join(__dirname, '../utils/watchActivityTimer.ts')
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
