const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const exportsObject = {};
vm.runInNewContext(
  ts.transpileModule(
    fs.readFileSync(path.join(__dirname, '../utils/timerClock.ts'), 'utf8'),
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
