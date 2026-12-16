const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const exportsObject = {};
vm.runInNewContext(
  ts.transpileModule(
    fs.readFileSync(path.join(__dirname, '../shared/timerClock.ts'), 'utf8'),
    {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    }
  ).outputText,
  { exports: exportsObject }
);
const { projectTimer } = exportsObject;
const running = (extra = {}) => ({
  activityId: 'squat',
  seconds: 120,
  isRunning: true,
  startedAt: 1000,
  mode: 'countDown',
  targetSeconds: 120,
  emomIntervalSeconds: 60,
  emomTotalRounds: 5,
  emomCurrentRound: 1,
  ...extra,
});
test('countdown catches up after delayed ticks or background navigation', () => {
  const timer = running();
  assert.equal(projectTimer(timer, 46250).seconds, 75);
  assert.equal(projectTimer(timer, 121000).isRunning, false);
});
test('activity duration takes precedence over the rest setting', () => {
  assert.equal(
    projectTimer(running({ activityCountdown: { seconds: 30 } }), 11000)
      .seconds,
    20
  );
});
test('count up advances from its origin and preserves a resumed offset', () => {
  assert.equal(
    projectTimer(running({ mode: 'countUp', seconds: 0 }), 46000).seconds,
    45
  );
  assert.equal(
    projectTimer(running({ mode: 'countUp', startedAt: -19000 }), 11000)
      .seconds,
    30
  );
});
test('paused and completed timers remain unchanged', () => {
  const paused = running({ isRunning: false, startedAt: null, seconds: 42 });
  assert.equal(projectTimer(paused, 999000), paused);
  const finished = projectTimer(running(), 121000);
  assert.equal(finished.seconds, 0);
  assert.equal(projectTimer(finished, 999000), finished);
});
test('EMOM catches up multiple rounds without shifting the second boundary', () => {
  const timer = running({ mode: 'emom', seconds: 60 });
  const caughtUp = projectTimer(timer, 146700);
  assert.equal(caughtUp.emomCurrentRound, 3);
  assert.equal(caughtUp.seconds, 35);
  assert.equal(caughtUp.startedAt, 121000);
  const next = projectTimer(caughtUp, 181000);
  assert.equal(next.emomCurrentRound, 4);
  assert.equal(next.seconds, 60);
  assert.equal(projectTimer(next, 301000).isRunning, false);
});
test('subsecond ticks do not broadcast duplicate state', () => {
  const timer = running();
  assert.equal(projectTimer(timer, 1500), timer);
});

// Characterization of edge cases, pinned before the shared-helpers move (#66).
test('a start time in the future counts as zero elapsed', () => {
  const countDown = running({ startedAt: 5000 });
  assert.equal(projectTimer(countDown, 1000), countDown);
  const countUp = running({ mode: 'countUp', seconds: 0, startedAt: 5000 });
  assert.equal(projectTimer(countUp, 1000), countUp);
  const emom = running({ mode: 'emom', seconds: 60, startedAt: 5000 });
  assert.equal(projectTimer(emom, 1000), emom);
});
test('a running timer without a start time is left untouched', () => {
  const timer = running({ startedAt: null, seconds: 33 });
  assert.equal(projectTimer(timer, 999000), timer);
});
test('countdown expiry happens exactly at the target and resets running fields', () => {
  const timer = running({ emomCurrentRound: 4 });
  const oneLeft = projectTimer(timer, 120999);
  assert.equal(oneLeft.seconds, 1);
  assert.equal(oneLeft.isRunning, true);
  const done = projectTimer(timer, 121000);
  assert.deepEqual(
    {
      seconds: done.seconds,
      isRunning: done.isRunning,
      startedAt: done.startedAt,
      emomCurrentRound: done.emomCurrentRound,
    },
    { seconds: 0, isRunning: false, startedAt: null, emomCurrentRound: 0 }
  );
  // Other fields are carried through unchanged.
  assert.equal(done.activityId, 'squat');
  assert.equal(done.targetSeconds, 120);
  assert.equal(done.mode, 'countDown');
  assert.notEqual(done, timer);
});
test('a zero-length countdown finishes on the first projection', () => {
  const zeroTarget = projectTimer(running({ targetSeconds: 0 }), 1000);
  assert.equal(zeroTarget.isRunning, false);
  assert.equal(zeroTarget.seconds, 0);
  const zeroActivity = projectTimer(
    running({ activityCountdown: { seconds: 0 } }),
    1000
  );
  assert.equal(zeroActivity.isRunning, false);
});
test('an activity countdown ignores a longer rest target', () => {
  const timer = running({ activityCountdown: { seconds: 30 }, seconds: 30 });
  assert.equal(projectTimer(timer, 31000).isRunning, false);
  assert.equal(projectTimer(timer, 30999).seconds, 1);
});
test('a countdown resumed after a pause continues from the remaining time', () => {
  // Paused at 75s remaining of 120; TimerContext resumes with
  // startedAt = now - (target - remaining) * 1000.
  const paused = running({ isRunning: false, startedAt: null, seconds: 75 });
  assert.equal(projectTimer(paused, 500000), paused);
  const resumed = { ...paused, isRunning: true, startedAt: 500000 - 45000 };
  assert.equal(projectTimer(resumed, 500000), resumed);
  assert.equal(projectTimer(resumed, 510000).seconds, 65);
  assert.equal(projectTimer(resumed, 575000).isRunning, false);
});
test('count up never stops on its own and floors partial seconds', () => {
  const timer = running({ mode: 'countUp', seconds: 0 });
  assert.equal(projectTimer(timer, 1999).seconds, 0);
  assert.equal(projectTimer(timer, 2000).seconds, 1);
  const hours = projectTimer(timer, 1000 + 3 * 3600 * 1000 + 999);
  assert.equal(hours.seconds, 10800);
  assert.equal(hours.isRunning, true);
  assert.equal(hours.startedAt, 1000);
});
test('EMOM within the current round keeps its start and round', () => {
  const timer = running({ mode: 'emom', seconds: 60 });
  const later = projectTimer(timer, 21000);
  assert.equal(later.seconds, 40);
  assert.equal(later.emomCurrentRound, 1);
  assert.equal(later.startedAt, 1000);
  // Exactly on a boundary the next round starts with a full interval.
  const boundary = projectTimer(timer, 61000);
  assert.equal(boundary.emomCurrentRound, 2);
  assert.equal(boundary.seconds, 60);
  assert.equal(boundary.startedAt, 61000);
});
test('EMOM finishes when the last round ends', () => {
  const last = running({ mode: 'emom', seconds: 60, emomCurrentRound: 5 });
  assert.equal(projectTimer(last, 60999).seconds, 1);
  const done = projectTimer(last, 61000);
  assert.equal(done.isRunning, false);
  assert.equal(done.seconds, 0);
  assert.equal(done.startedAt, null);
  assert.equal(done.emomCurrentRound, 0);
  // Jumping far past the end also finishes rather than wrapping.
  assert.equal(
    projectTimer(running({ mode: 'emom', seconds: 60 }), 99999000).isRunning,
    false
  );
});
test('EMOM treats a zero or negative interval as one second', () => {
  const timer = running({
    mode: 'emom',
    seconds: 1,
    emomIntervalSeconds: 0,
    emomTotalRounds: 3,
  });
  const next = projectTimer(timer, 2000);
  assert.equal(next.emomCurrentRound, 2);
  assert.equal(next.seconds, 1);
  assert.equal(next.startedAt, 2000);
  assert.equal(
    projectTimer({ ...timer, emomIntervalSeconds: -5 }, 3000).emomCurrentRound,
    3
  );
  assert.equal(projectTimer(timer, 4000).isRunning, false);
});
test('EMOM with zero rounds finishes immediately', () => {
  const timer = running({ mode: 'emom', seconds: 60, emomTotalRounds: 0 });
  assert.equal(projectTimer(timer, 1000).isRunning, false);
});
