const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

test(
  'Watch replica rejects stale snapshots and preserves durable offline action chains',
  { skip: process.platform !== 'darwin' },
  () => {
    const watch = fs.readFileSync(
      path.join(__dirname, '../targets/watch/RhythmWatchApp.swift'),
      'utf8'
    );
    // Compile the exact Foundation-only models used by the shipping Watch app.
    const models = watch.slice(
      watch.indexOf('struct ActivityTimerState:'),
      watch.indexOf('@MainActor\nfinal class WorkoutController')
    );
    const source = `import Foundation\n${models}\n
var planned = ActivityTimerState(activityId: "run", setId: "set-1", title: "Run", duration: 120,
  elapsed: 0, isRunning: false, revision: "phone-1")
var replica = ActivityTimerReplica(timer: planned)
let initial = ActivityTimerSnapshot(version: 1, sentAt: 100, timer: planned, acknowledgedActionIds: [])
precondition(replica.receive(initial))
let start = ActivityTimerAction(id: "watch-1", baseRevision: "phone-1", activityId: "run", setId: "set-1",
  command: "start", at: 1000, elapsed: 0)
let pause = ActivityTimerAction(id: "watch-2", baseRevision: "watch-1", activityId: "run", setId: "set-1",
  command: "pause", at: 31000, elapsed: 30)
replica.actions = [start, pause]
replica.timer!.revision = "watch-2"
replica.timer!.elapsed = 30
let persisted = try JSONEncoder().encode(replica)
replica = try JSONDecoder().decode(ActivityTimerReplica.self, from: persisted)
precondition(replica.actions.count == 2 && replica.lastSnapshotAt == 100)
precondition(replica.receive(ActivityTimerSnapshot(version: 1, sentAt: 101, timer: planned, acknowledgedActionIds: [])))
precondition(replica.timer!.revision == "watch-2") // Keep the optimistic chain.
precondition(!replica.receive(ActivityTimerSnapshot(version: 1, sentAt: 99, timer: nil, acknowledgedActionIds: ["watch-1"])))
precondition(!replica.receive(ActivityTimerSnapshot(version: 1, sentAt: 101, timer: nil, acknowledgedActionIds: ["watch-1"])))
precondition(replica.actions.count == 2 && replica.timer!.revision == "watch-2")
precondition(!replica.receive(ActivityTimerSnapshot(version: 1, timer: nil, acknowledgedActionIds: ["watch-1"])))
planned.revision = "watch-1"
precondition(replica.receive(ActivityTimerSnapshot(version: 1, sentAt: 102, timer: planned, acknowledgedActionIds: ["watch-1"])))
precondition(replica.actions.count == 1 && replica.timer!.revision == "watch-2") // Partial ACK keeps the remainder.
planned.revision = "phone-edit"
planned.duration = 180
precondition(replica.receive(ActivityTimerSnapshot(version: 1, sentAt: 103, timer: planned, acknowledgedActionIds: ["watch-2"])))
precondition(replica.actions.isEmpty && replica.timer!.revision == "phone-edit" && replica.timer!.duration == 180)
precondition(!replica.receive(initial)) // Cached context cannot resurrect the old timer.
precondition(replica.receive(ActivityTimerSnapshot(version: 1, sentAt: 104, timer: nil, acknowledgedActionIds: [])))
precondition(replica.timer == nil)
precondition(!replica.receive(ActivityTimerSnapshot(version: 1, sentAt: 103.5, timer: planned, acknowledgedActionIds: [])))
precondition(replica.timer == nil)
let running = ActivityTimerState(activityId: "run", setId: "set-1", title: "Run", duration: 120,
  elapsed: 0, isRunning: true, startedAt: 1000, revision: "timer")
precondition(running.elapsedSeconds(at: Date(timeIntervalSince1970: 31.9)) == 30)
precondition(running.elapsedSeconds(at: Date(timeIntervalSince1970: 900)) == 120)
print("Watch replica checks passed")
`;
    const directory = fs.mkdtempSync(
      path.join(os.tmpdir(), 'rhythm-watch-replica-')
    );
    try {
      const input = path.join(directory, 'main.swift');
      const binary = path.join(directory, 'replica-tests');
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
      assert.match(run.stdout, /Watch replica checks passed/);
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  }
);
