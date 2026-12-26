const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

test(
  'Watch ends only the workout a phone session end targets',
  { skip: process.platform !== 'darwin' },
  () => {
    const watch = fs.readFileSync(
      path.join(__dirname, '../targets/watch/RhythmWatchApp.swift'),
      'utf8'
    );
    const policy = watch.slice(
      watch.indexOf('struct SessionEndPolicy'),
      watch.indexOf('@MainActor\nfinal class WorkoutController')
    );
    const source = `import Foundation\n${policy}\n
func decide(_ requestedAt: Double, startRequested: Double?, busy: Bool = false) -> SessionEndPolicy.Decision {
  SessionEndPolicy.decision(requestedAt: requestedAt, workoutRequestedAt: startRequested, busy: busy)
}
precondition(decide(200, startRequested: 100) == .finish)
precondition(decide(100, startRequested: 100) == .finish)
precondition(decide(99, startRequested: 100) == .discard)
precondition(decide(200, startRequested: nil) == .discard)
precondition(decide(200, startRequested: 100, busy: true) == .wait)
precondition(decide(99, startRequested: nil, busy: true) == .wait)
// Start requested at 100, end requested at 200 while starting, workout began at 300.
precondition(decide(200, startRequested: 100, busy: true) == .wait)
precondition(decide(200, startRequested: 100) == .finish)
// A new workout whose start was requested after the old session ended is kept.
precondition(decide(200, startRequested: 250) == .discard)
print("Watch session end checks passed")
`;
    const directory = fs.mkdtempSync(
      path.join(os.tmpdir(), 'rhythm-watch-session-end-')
    );
    try {
      const input = path.join(directory, 'main.swift');
      const binary = path.join(directory, 'session-end-tests');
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
      assert.match(run.stdout, /Watch session end checks passed/);
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  }
);
