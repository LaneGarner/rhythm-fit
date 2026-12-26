const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

test(
  'Watch timer completion chooses exactly one timely delivery path',
  { skip: process.platform !== 'darwin' },
  () => {
    const watch = fs.readFileSync(
      path.join(__dirname, '../targets/watch/RhythmWatchApp.swift'),
      'utf8'
    );
    const models = watch.slice(
      watch.indexOf('struct ActivityTimerState:'),
      watch.indexOf('@MainActor\nfinal class WorkoutController')
    );
    const source = `import Foundation\n${models}\n
let deadline: TimeInterval = 100
func decide(_ state: TimerCompletionPolicy.AppState, now: TimeInterval = 100,
  workout: Bool = false, delivered: Bool = false) -> TimerCompletionPolicy.Decision {
  TimerCompletionPolicy.decision(deadline: deadline, now: now, appState: state,
    workoutSessionIsRunningOrPaused: workout, alreadyDelivered: delivered)
}
precondition(decide(.active) == .playInAppHaptic)
precondition(decide(.inactive) == .deferToSystemNotification)
precondition(decide(.inactive, workout: true) == .playInAppHaptic)
precondition(decide(.background) == .deferToSystemNotification)
precondition(decide(.background, workout: true) == .playInAppHaptic)
precondition(decide(.active, delivered: true) == .doNothing)
precondition(decide(.active, now: deadline - 0.001) == .deferToSystemNotification)
precondition(decide(.active, now: deadline + TimerCompletionPolicy.graceInterval) == .playInAppHaptic)
precondition(decide(.active, now: deadline + TimerCompletionPolicy.graceInterval + 0.001) == .doNothing)

func replace(_ reachedEnd: Bool?, now: TimeInterval, state: TimerCompletionPolicy.AppState = .inactive,
  workout: Bool = false, delivered: Bool = false) -> TimerCompletionPolicy.Replacement {
  TimerCompletionPolicy.replacement(deadline: deadline, now: now, reachedEnd: reachedEnd,
    appState: state, workoutSessionIsRunningOrPaused: workout, alreadyDelivered: delivered)
}
let tolerance = TimerCompletionPolicy.clockTolerance
// An expired or stopped-at-end snapshot after the deadline is a completion.
precondition(replace(true, now: deadline + 0.4) == .keepSystemNotification)
precondition(replace(true, now: deadline + 0.4, state: .active) == .playInAppHaptic)
precondition(replace(true, now: deadline + 0.4, workout: true) == .playInAppHaptic)
// An expiry that arrives before the Watch deadline still buzzes at the deadline.
precondition(replace(true, now: deadline - 0.2, state: .active) == .awaitDeadline)
precondition(replace(true, now: deadline - 3) == .awaitDeadline)
// Pause, reset, or stop before the deadline cancels, even close to it.
precondition(replace(false, now: deadline - 5, state: .active) == .cancel)
precondition(replace(false, now: deadline - 0.2, workout: true) == .cancel)
// Cleared or replaced timers (set completed, rest ended) fall back to the clock.
precondition(replace(nil, now: deadline + 0.3, workout: true) == .playInAppHaptic)
precondition(replace(nil, now: deadline - tolerance / 2) == .awaitDeadline)
precondition(replace(nil, now: deadline - tolerance - 0.001, workout: true) == .cancel)
precondition(replace(nil, now: deadline - 20, state: .active) == .cancel)
// Feedback already given (or a late Stop & save after it) never buzzes again.
precondition(replace(true, now: deadline + 0.4, state: .active, delivered: true) == .doNothing)
precondition(replace(nil, now: deadline + 0.4, workout: true, delivered: true) == .doNothing)
precondition(replace(false, now: deadline - 5, delivered: true) == .doNothing)
// Long after the deadline the system notification has already fired.
precondition(replace(true, now: deadline + TimerCompletionPolicy.graceInterval + 1, state: .active) == .doNothing)
print("Watch timer completion checks passed")
`;
    const directory = fs.mkdtempSync(
      path.join(os.tmpdir(), 'rhythm-watch-timer-completion-')
    );
    try {
      const input = path.join(directory, 'main.swift');
      const binary = path.join(directory, 'timer-completion-tests');
      fs.writeFileSync(input, source);
      const compile = spawnSync(
        'xcrun',
        [
          'swiftc',
          '-module-cache-path',
          path.join(directory, 'cache'),
          input,
          '-o',
          binary,
        ],
        { encoding: 'utf8', timeout: 60000 }
      );
      assert.equal(compile.status, 0, compile.stderr);
      const run = spawnSync(binary, [], { encoding: 'utf8', timeout: 5000 });
      assert.equal(run.status, 0, run.stderr);
      assert.match(run.stdout, /Watch timer completion checks passed/);
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  }
);
