import {
  buildSupersetRounds,
  generateSupersetId,
  getMaxSetCount,
  getNextSupersetPosition,
  getSupersetActivities,
  getSupersetCompletedCount,
  getSupersetLabel,
  getSupersetNames,
  groupActivitiesWithSupersets,
  isActivityComplete,
  isSupersetComplete,
} from '../../utils/supersetUtils';
import {
  benchPress,
  makeActivity,
  makeSet,
  morningRun,
  seedWeek,
  SUPERSET_ID,
  supersetPair,
  triset,
  TRISET_ID,
} from '../fixtures/activities';

describe('labels', () => {
  it.each([
    [2, 'Superset'],
    [3, 'Triset'],
    [4, '4x Giant Set'],
    [6, '6x Giant Set'],
  ])('labels %i activities as %s', (count, label) => {
    expect(getSupersetLabel(count)).toBe(label);
  });

  it('joins names with arrows and falls back to the type', () => {
    expect(getSupersetNames(supersetPair())).toBe('Band Row → Curl');
    expect(getSupersetNames([makeActivity('x', { name: '' })])).toBe(
      'weight-training'
    );
    expect(getSupersetNames([])).toBe('');
  });
});

describe('completion helpers', () => {
  it('treats an activity as complete when flagged or when every set is done', () => {
    expect(isActivityComplete({ ...benchPress(), completed: true })).toBe(true);
    const allSets = {
      ...benchPress(),
      sets: benchPress().sets?.map(s => ({ ...s, completed: true })),
    };
    expect(isActivityComplete(allSets)).toBe(true);
    expect(isActivityComplete(benchPress())).toBe(false);
  });

  it('does not treat a set-less, unflagged activity as complete', () => {
    expect(isActivityComplete(morningRun())).toBe(false);
  });

  it('requires every member for superset completion, and a non-empty group', () => {
    const [row, curl] = supersetPair();
    expect(isSupersetComplete([{ ...row, completed: true }, curl])).toBe(false);
    expect(
      isSupersetComplete([
        { ...row, completed: true },
        { ...curl, completed: true },
      ])
    ).toBe(true);
    expect(isSupersetComplete([])).toBe(false);
  });

  it('counts completed members', () => {
    const members = triset();
    members[0].completed = true;
    members[2].sets = [makeSet('dip-1', { completed: true })];
    expect(getSupersetCompletedCount(members)).toBe(2);
    expect(getSupersetCompletedCount([])).toBe(0);
  });
});

describe('grouping', () => {
  it('selects one superset sorted by position', () => {
    const shuffled = [...triset()].reverse();
    expect(getSupersetActivities(shuffled, TRISET_ID).map(a => a.id)).toEqual([
      'press',
      'raise',
      'dip',
    ]);
    expect(getSupersetActivities(seedWeek(), 'missing')).toEqual([]);
  });

  it('groups activities into singles and supersets in display order', () => {
    const groups = groupActivitiesWithSupersets([...seedWeek(), ...triset()]);
    expect(
      groups.map(g => [g.type, g.supersetId, g.activities.map(a => a.id)])
    ).toEqual([
      ['single', undefined, ['bench']],
      ['single', undefined, ['legs']],
      ['single', undefined, ['run']],
      ['superset', SUPERSET_ID, ['row', 'curl']],
      ['superset', TRISET_ID, ['press', 'raise', 'dip']],
    ]);
  });

  it('places unordered activities last, sorted by id', () => {
    const groups = groupActivitiesWithSupersets([
      makeActivity('b'),
      makeActivity('a'),
      makeActivity('z', { order: 0 }),
    ]);
    expect(groups.map(g => g.activities[0].id)).toEqual(['z', 'a', 'b']);
    expect(groupActivitiesWithSupersets([])).toEqual([]);
  });
});

describe('rounds and positions', () => {
  it('counts the most sets in a group', () => {
    expect(getMaxSetCount(supersetPair())).toBe(3);
    expect(getMaxSetCount([morningRun()])).toBe(0);
    expect(getMaxSetCount([])).toBe(0);
  });

  it('builds one round per set index with null for missing sets', () => {
    const rounds = buildSupersetRounds(supersetPair());
    expect(rounds).toHaveLength(3);
    expect(rounds[2].roundNumber).toBe(3);
    expect(rounds[2].sets.map(s => s.set?.id ?? null)).toEqual(['row-3', null]);
    expect(buildSupersetRounds([])).toEqual([]);
  });

  it('computes the next position after the highest one', () => {
    expect(getNextSupersetPosition(supersetPair())).toBe(3);
    expect(getNextSupersetPosition([])).toBe(1);
    expect(getNextSupersetPosition([makeActivity('x')])).toBe(1);
  });

  it('generates distinct, prefixed superset ids', () => {
    const a = generateSupersetId();
    const b = generateSupersetId();
    expect(a).toMatch(/^superset-\d+-[a-z0-9]+$/);
    expect(a).not.toBe(b);
  });
});
