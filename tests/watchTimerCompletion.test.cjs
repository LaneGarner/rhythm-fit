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
