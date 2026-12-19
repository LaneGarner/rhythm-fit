import { activityFromRow } from '../../utils/activityRow';
import { makeSet, SEED_DATE } from '../fixtures/activities';

const UPDATED = '2026-03-04T10:15:30.123Z';

/** A public.activities row as Supabase Realtime delivers it. */
const row = (overrides: Record<string, unknown> = {}) => ({
  id: 'bench',
  user_id: 'user-1',
  date: SEED_DATE,
  type: 'weight-training',
  name: 'Bench Press',
  completed: false,
  notes: 'Pause reps',
  sets: [makeSet('bench-1', { completed: true }), makeSet('bench-2')],
  recurring: { pattern: 'weekly', frequency: 'every', startDate: SEED_DATE },
  superset_id: 'superset-1',
  superset_position: 2,
  order: 3,
  tracking_fields: ['weight', 'reps'],
  updated_at: UPDATED,
  deleted_at: null,
  created_at: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

describe('activityFromRow', () => {
  it('maps snake_case columns to the Activity shape', () => {
    expect(activityFromRow(row())).toEqual({
      id: 'bench',
      date: SEED_DATE,
      type: 'weight-training',
      name: 'Bench Press',
      completed: false,
      notes: 'Pause reps',
      sets: [makeSet('bench-1', { completed: true }), makeSet('bench-2')],
      recurring: {
        pattern: 'weekly',
        frequency: 'every',
        startDate: SEED_DATE,
      },
      supersetId: 'superset-1',
      supersetPosition: 2,
      order: 3,
      trackingFields: ['weight', 'reps'],
      updated_at: UPDATED,
    });
  });

  // Same as the download path (the backend's transformActivity): empty
  // columns stay null.
  it('keeps null superset and optional columns as null', () => {
    const activity = activityFromRow(
      row({
        superset_id: null,
        superset_position: null,
        notes: null,
        recurring: null,
        order: null,
        tracking_fields: null,
      })
    );
    expect(activity).toMatchObject({
      supersetId: null,
      supersetPosition: null,
      notes: null,
      recurring: null,
      order: null,
      trackingFields: null,
    });
  });

  it('ignores the legacy camelCase superset columns', () => {
    const activity = activityFromRow(
      row({
        superset_id: null,
        superset_position: null,
        supersetId: 'legacy',
        supersetPosition: 9,
      })
    );
    expect(activity).toMatchObject({
      supersetId: null,
      supersetPosition: null,
    });
  });

  it('drops unknown columns', () => {
    const activity = activityFromRow(row({ surprise: 'column' }));
    expect(activity).not.toHaveProperty('surprise');
    expect(activity).not.toHaveProperty('user_id');
    expect(activity).not.toHaveProperty('created_at');
  });

  it('carries the tombstone time of a deleted row', () => {
    expect(activityFromRow(row({ deleted_at: UPDATED }))).toMatchObject({
      deleted_at: UPDATED,
    });
  });

  it('normalizes Postgres timestamp formats to ISO strings', () => {
    expect(
      activityFromRow(
        row({
          updated_at: '2026-03-04 10:15:30.123456+00',
          deleted_at: '2026-03-04T12:15:30.5+02:00',
        })
      )
    ).toMatchObject({
      updated_at: UPDATED,
      deleted_at: '2026-03-04T10:15:30.500Z',
    });
  });

  it.each([
    ['a missing id', { id: undefined }],
    ['an empty id', { id: '' }],
    ['a numeric id', { id: 7 }],
    ['a missing updated_at', { updated_at: undefined }],
    ['a null updated_at', { updated_at: null }],
    ['an invalid updated_at', { updated_at: 'yesterday' }],
    [
      'an updated_at without a time zone',
      { updated_at: '2026-03-04 10:15:30' },
    ],
    ['an invalid deleted_at', { deleted_at: 'soon' }],
  ])('rejects a row with %s', (_name, overrides) => {
    expect(activityFromRow(row(overrides))).toBeNull();
  });

  // Realtime can leave out an unchanged large (TOASTed) column from an
  // UPDATE. Applying that row would wipe the local value, so it is rejected
  // and the next full sync brings the change instead.
  it('rejects a row that leaves out a known column', () => {
    const { sets: _, ...partial } = row();
    expect(activityFromRow(partial)).toBeNull();
  });

  it.each([null, undefined, 'row', 42, []])('rejects %p', value => {
    expect(activityFromRow(value)).toBeNull();
  });
});
