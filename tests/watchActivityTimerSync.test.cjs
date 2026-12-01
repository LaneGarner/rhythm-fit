const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const load = require('./helpers/loadTs.cjs')();
const { ActivityTimerSync } = load(
  path.resolve(__dirname, '../services/watchActivityTimerSync.ts')
);
function observation(extra = {}) {
  return {
    timer: {
      activityId: 'run',
      setId: 'set',
      title: 'Run',
      duration: 120,
      elapsed: 0,
      isRunning: false,
      startedAt: null,
    },
    setFingerprint: 'planned-120',
    controlFingerprint: 'idle',
    expired: false,
    hasPhoneTimer: false,
    ...extra,
  };
}
function harness(saved = null) {
  let count = 0;
  const applied = [];
  const sync = new ActivityTimerSync(
    saved,
    () => `revision-${++count}`,
    (timer, stop) => applied.push({ timer, stop })
  );
  return { sync, applied };
}
function action(
  sync,
  id,
  command,
  at,
  elapsed,
  baseRevision = sync.state.timer.revision
) {
  return JSON.stringify({
    version: 1,
    id,
    baseRevision,
    activityId: 'run',
    setId: 'set',
    command,
    at,
    elapsed,
  });
}
test('offline start, pause, resume and stop preserve command-time elapsed and complete only once', () => {
  const { sync, applied } = harness();
  sync.observe(observation());
  assert.equal(
    sync.accept(action(sync, 'start', 'start', 1000, 0), 70000),
    true
  );
  assert.equal(
    sync.accept(action(sync, 'pause', 'pause', 21000, 20), 70000),
    true
  );
  assert.equal(
    sync.accept(action(sync, 'resume', 'resume', 31000, 20), 70000),
    true
  );
  assert.equal(sync.state.timer.startedAt, 11000);
  const stop = action(sync, 'stop', 'stop', 51000, 40);
  assert.equal(sync.accept(stop, 70000), true);
  assert.equal(applied.at(-1).timer.elapsed, 40);
  assert.equal(applied.at(-1).stop, true);
  assert.equal(sync.accept(stop, 70000), false);
  assert.equal(applied.length, 4);
});
test('a phone edit rejects and acknowledges every stale offline action', () => {
  const { sync, applied } = harness();
  sync.observe(observation());
  const start = action(sync, 'start', 'start', 1000, 0);
  sync.observe(observation({ setFingerprint: 'phone-edited-180' }));
  assert.equal(sync.accept(start, 10000), false);
  assert.equal(applied.length, 0);
  assert.ok(sync.state.acknowledgedActionIds.includes('start'));
});
test('deleted or completed targets cannot be overwritten by delayed Watch stops', () => {
  const { sync, applied } = harness();
  sync.observe(observation());
  const stop = action(sync, 'stop', 'stop', 11000, 10);
  sync.observe(
    observation({ timer: null, setFingerprint: '', controlFingerprint: '' })
  );
  assert.equal(sync.accept(stop, 15000), false);
  assert.equal(applied.length, 0);
});
test('automatic phone expiry preserves the revision needed by offline Stop', () => {
  const { sync, applied } = harness();
  sync.observe(observation());
  const revision = sync.state.timer.revision;
  sync.observe(
    observation({
      timer: { ...sync.state.timer, elapsed: 120 },
      expired: true,
      hasPhoneTimer: true,
      controlFingerprint: 'expired',
    })
  );
  assert.equal(sync.state.timer.revision, revision);
  assert.equal(
    sync.accept(action(sync, 'stop', 'stop', 121000, 120, revision), 125000),
    true
  );
  assert.equal(applied.at(-1).timer.elapsed, 120);
});
test('persisted running state restores before accepting a later offline revision chain', () => {
  const { sync } = harness();
  sync.observe(observation());
  sync.accept(action(sync, 'start', 'start', 1000, 0), 1000);
  const saved = JSON.parse(JSON.stringify(sync.state));
  const restored = harness(saved);
  assert.equal(restored.sync.observe(observation()), true);
  assert.equal(restored.applied[0].timer.revision, 'start');
  assert.equal(
    restored.sync.accept(
      action(restored.sync, 'stop', 'stop', 21000, 20),
      22000
    ),
    true
  );
  assert.equal(restored.applied.at(-1).timer.elapsed, 20);
});
test('phone control observations retain a Watch revision after its expected state is adopted', () => {
  const { sync } = harness();
  sync.observe(observation());
  sync.accept(action(sync, 'start', 'start', 1000, 0), 1000);
  sync.state.controlFingerprint = 'watch-start';
  sync.observe(
    observation({
      timer: { ...sync.state.timer },
      controlFingerprint: 'watch-start',
      hasPhoneTimer: true,
    })
  );
  assert.equal(sync.state.timer.revision, 'start');
  assert.equal(
    sync.accept(action(sync, 'pause', 'pause', 11000, 10), 12000),
    true
  );
});
test('snapshot ordering is monotonic and acknowledgement history is bounded', () => {
  const { sync } = harness();
  sync.observe(observation());
  const first = sync.snapshot(1000).sentAt;
  assert.ok(sync.snapshot(1000).sentAt > first);
  for (let i = 0; i < 300; i++)
    sync.accept(action(sync, `reject-${i}`, 'stop', 1000, 0, 'stale'), 2000);
  assert.equal(sync.state.acknowledgedActionIds.length, 256);
});

test('a newer timer on another phone activity blocks stale Watch Start and cached restoration', () => {
  const { observeWatchActivityTimer } = load(
    path.resolve(__dirname, '../services/watchActivityTimerObservation.ts')
  );
  const records = [
    {
      id: 'run',
      name: 'Run',
      date: '2026-11-30',
      type: 'cardio',
      completed: false,
      sets: [{ id: 'set', time: 120, completed: false }],
    },
  ];
  const current = {
    id: 'run',
    activityIds: ['run'],
    route: 'ActivityExecution',
  };
  const idle = {
    activityId: null,
    seconds: 0,
    isRunning: false,
    startedAt: null,
    mode: 'countUp',
    targetSeconds: 90,
    emomIntervalSeconds: 60,
    emomTotalRounds: 5,
    emomCurrentRound: 0,
  };
  const { sync, applied } = harness();
  sync.observe(observeWatchActivityTimer(records, idle, current, null));
  const offlineStart = action(sync, 'start', 'start', 1000, 0);
  const otherTimer = {
    ...idle,
    activityId: 'squat',
    isRunning: true,
    startedAt: 5000,
    seconds: 10,
  };
  const observed = observeWatchActivityTimer(
    records,
    otherTimer,
    current,
    null
  );
  assert.equal(observed.hasPhoneTimer, true);
  sync.observe(observed);
  assert.equal(sync.accept(offlineStart, 15000), false);
  assert.equal(applied.length, 0);
  const restored = harness(JSON.parse(JSON.stringify(sync.state)));
  assert.equal(restored.sync.observe(observed), false);
  assert.equal(restored.applied.length, 0);
});
