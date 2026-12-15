import {
  applyExecutionChanges,
  buildExecutionUnits,
  ExecutionSetChange,
  getExecutionOutcome,
} from '../../utils/workoutExecution';
import { Activity } from '../../types/activity';
import {
  benchPress,
  makeActivity,
  makeSet,
  supersetPair,
} from '../fixtures/activities';

const complete = (activityId: string, setId: string): ExecutionSetChange => ({
  activityId,
  setId,
  updates: { completed: true },
});
const undo = (activityId: string, setId: string): ExecutionSetChange => ({
  activityId,
  setId,
  updates: { completed: false },
});
const withSetsDone = (activity: Activity, done: string[]): Activity => ({
  ...activity,
  sets: activity.sets?.map(set =>
    done.includes(set.id) ? { ...set, completed: true } : set
  ),
});

describe('applyExecutionChanges (set marking)', () => {
  it('marks one set complete and leaves the activity open while sets remain', () => {
    const [updated] = applyExecutionChanges(
      [benchPress()],
      [complete('bench', 'bench-1')]
    );
    expect(updated.sets?.map(set => set.completed)).toEqual([
      true,
      false,
      false,
    ]);
    expect(updated.completed).toBe(false);
  });

  it('completes the activity when its last open set is marked', () => {
    const almost = withSetsDone(benchPress(), ['bench-1', 'bench-2']);
    const [updated] = applyExecutionChanges(
      [almost],
      [complete('bench', 'bench-3')]
    );
    expect(updated.completed).toBe(true);
  });

  it('undoing a set reopens a completed activity', () => {
    const done = {
      ...withSetsDone(benchPress(), ['bench-1', 'bench-2', 'bench-3']),
      completed: true,
    };
    const [updated] = applyExecutionChanges([done], [undo('bench', 'bench-2')]);
    expect(updated.sets?.[1].completed).toBe(false);
    expect(updated.completed).toBe(false);
  });

  it('edits other fields without touching completion', () => {
    const done = { ...benchPress(), completed: true };
    const [updated] = applyExecutionChanges(
      [done],
      [{ activityId: 'bench', setId: 'bench-1', updates: { weight: 155 } }]
    );
    expect(updated.sets?.[0]).toMatchObject({ weight: 155, reps: 8 });
    expect(updated.completed).toBe(true);
  });

  it('returns only the activities that changed', () => {
    const updated = applyExecutionChanges(
      [benchPress(), ...supersetPair()],
      [complete('curl', 'curl-1')]
    );
    expect(updated.map(a => a.id)).toEqual(['curl']);
  });

  it('ignores unknown activities and unknown sets', () => {
    expect(
      applyExecutionChanges(
        [benchPress()],
        [complete('ghost', 'bench-1'), complete('bench', 'ghost-set')]
      )
    ).toEqual([]);
    expect(applyExecutionChanges([], [complete('bench', 'bench-1')])).toEqual(
      []
    );
  });

  it('does not mark an activity without sets complete', () => {
    const noSets = makeActivity('empty', { sets: [] });
    expect(applyExecutionChanges([noSets], [complete('empty', 'x')])).toEqual(
      []
    );
  });
});

describe('getExecutionOutcome (completion)', () => {
  it('starts rest after a set when work remains', () => {
    expect(
      getExecutionOutcome([benchPress()], [complete('bench', 'bench-1')])
    ).toMatchObject({ finished: false, startRest: true });
  });

  it('finishes when the final set completes the workout', () => {
    const almost = withSetsDone(benchPress(), ['bench-1', 'bench-2']);
    expect(
      getExecutionOutcome([almost], [complete('bench', 'bench-3')])
    ).toMatchObject({ finished: true, startRest: false });
  });

  it('does not re-finish an already finished workout', () => {
    const done = {
      ...withSetsDone(benchPress(), ['bench-1', 'bench-2', 'bench-3']),
      completed: true,
    };
    expect(
      getExecutionOutcome([done], [complete('bench', 'bench-1')])
    ).toMatchObject({ finished: false, startRest: false });
  });

  it('neither rests nor finishes on undo or a field edit', () => {
    const one = withSetsDone(benchPress(), ['bench-1']);
    expect(
      getExecutionOutcome([one], [undo('bench', 'bench-1')])
    ).toMatchObject({ finished: false, startRest: false });
    expect(
      getExecutionOutcome(
        [one],
        [{ activityId: 'bench', setId: 'bench-2', updates: { reps: 10 } }]
      )
    ).toMatchObject({ finished: false, startRest: false });
  });

  it('ignores a change that matches nothing', () => {
    expect(
      getExecutionOutcome([benchPress()], [complete('ghost', 'x')])
    ).toEqual({ updated: [], finished: false, startRest: false });
  });

  it('finishes a superset only when every member is complete', () => {
    const [row, curl] = supersetPair();
    const curlDone = {
      ...withSetsDone(curl, ['curl-1', 'curl-2']),
      completed: true,
    };
    const rowAlmost = withSetsDone(row, ['row-1', 'row-2']);

    expect(
      getExecutionOutcome([row, curlDone], [complete('row', 'row-1')])
    ).toMatchObject({ finished: false, startRest: true });
    expect(
      getExecutionOutcome([rowAlmost, curlDone], [complete('row', 'row-3')])
    ).toMatchObject({ finished: true, startRest: false });
  });
});

describe('buildExecutionUnits', () => {
  it('makes one unit per set for a single activity, completed units last', () => {
    const units = buildExecutionUnits(
      [withSetsDone(benchPress(), ['bench-1'])],
      false
    );
    expect(units.map(u => [u.id, u.number, u.completed])).toEqual([
      ['bench-2', 2, false],
      ['bench-3', 3, false],
      ['bench-1', 1, true],
    ]);
  });

  it('makes superset rounds and skips members that ran out of sets', () => {
    const units = buildExecutionUnits(supersetPair(), true);
    expect(units.map(u => u.id)).toEqual(['round-1', 'round-2', 'round-3']);
    expect(units[0].entries.map(e => e.set.id)).toEqual(['row-1', 'curl-1']);
    expect(units[2].entries.map(e => e.set.id)).toEqual(['row-3']);
  });

  it('marks a round complete only when every entry is done', () => {
    const [row, curl] = supersetPair();
    const units = buildExecutionUnits(
      [withSetsDone(row, ['row-1']), withSetsDone(curl, ['curl-1', 'curl-2'])],
      true
    );
    const byId = Object.fromEntries(units.map(u => [u.id, u.completed]));
    expect(byId).toEqual({
      'round-1': true,
      'round-2': false,
      'round-3': false,
    });
  });

  it('is empty for no activities or no sets', () => {
    expect(buildExecutionUnits([], false)).toEqual([]);
    expect(buildExecutionUnits([], true)).toEqual([]);
    expect(
      buildExecutionUnits([makeActivity('x', { sets: [] })], false)
    ).toEqual([]);
  });

  it('marks a single-activity unit complete when its set is done', () => {
    const units = buildExecutionUnits(
      [makeActivity('x', { sets: [makeSet('s', { completed: true })] })],
      false
    );
    expect(units[0].completed).toBe(true);
  });
});
