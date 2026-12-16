import {
  applyExecutionChanges,
  buildExecutionUnits,
  ExecutionSetChange,
  getExecutionOutcome,
} from '../../shared/workoutExecution';
import { Activity } from '../../shared/activity';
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

// Characterization of edge cases, pinned before the shared-helpers move (#66).
describe('edge cases', () => {
  it('uses only the first activity when not grouped', () => {
    const units = buildExecutionUnits([benchPress(), ...supersetPair()], false);
    expect(units.map(u => u.id)).toEqual(['bench-1', 'bench-2', 'bench-3']);
    expect(units.every(u => u.entries[0].activity.id === 'bench')).toBe(true);
    expect(units.map(u => u.entries[0].setIndex)).toEqual([0, 1, 2]);
  });

  it('keeps original order within the incomplete and completed groups', () => {
    const units = buildExecutionUnits(
      [withSetsDone(benchPress(), ['bench-1', 'bench-3'])],
      false
    );
    expect(units.map(u => u.id)).toEqual(['bench-2', 'bench-1', 'bench-3']);
  });

  it('skips a superset member that has no sets', () => {
    const [row] = supersetPair();
    const units = buildExecutionUnits(
      [row, makeActivity('empty', { sets: undefined })],
      true
    );
    expect(units.map(u => u.entries.map(e => e.activity.id))).toEqual([
      ['row'],
      ['row'],
      ['row'],
    ]);
  });

  it('applies the first matching change when a set is listed twice', () => {
    const [updated] = applyExecutionChanges(
      [benchPress()],
      [
        { activityId: 'bench', setId: 'bench-1', updates: { reps: 3 } },
        { activityId: 'bench', setId: 'bench-1', updates: { reps: 9 } },
      ]
    );
    expect(updated.sets?.[0].reps).toBe(3);
  });

  it('keeps unrelated activity fields and other sets untouched', () => {
    const original = { ...benchPress(), notes: 'keep', order: 7 };
    const [updated] = applyExecutionChanges(
      [original],
      [complete('bench', 'bench-2')]
    );
    expect(updated).toMatchObject({
      notes: 'keep',
      order: 7,
      name: 'Bench Press',
    });
    expect(updated.sets?.[0]).toBe(original.sets?.[0]);
    expect(updated.sets?.[1]).not.toBe(original.sets?.[1]);
    expect(original.sets?.[1].completed).toBe(false);
  });

  it('re-derives completion from sets when any change touches completion', () => {
    // A flagged-complete activity with open sets becomes incomplete once a
    // completion change is applied to any of its sets.
    const flagged = { ...benchPress(), completed: true };
    const [updated] = applyExecutionChanges(
      [flagged],
      [complete('bench', 'bench-1')]
    );
    expect(updated.completed).toBe(false);
  });

  it('neither rests nor finishes for an empty workout', () => {
    expect(getExecutionOutcome([], [])).toEqual({
      updated: [],
      finished: false,
      startRest: false,
    });
  });

  it('starts rest when completing a set of one activity while another remains', () => {
    const [row, curl] = supersetPair();
    const outcome = getExecutionOutcome(
      [{ ...row, sets: [makeSet('row-1')] }, curl],
      [complete('row', 'row-1')]
    );
    expect(outcome.updated.map(a => [a.id, a.completed])).toEqual([
      ['row', true],
    ]);
    expect(outcome).toMatchObject({ finished: false, startRest: true });
  });
});
