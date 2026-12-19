import { updateActivity } from '../../redux/activitySlice';
import {
  calendarPatchPayload,
  previewCoachCalendar,
  type CalendarPatch,
} from '../../services/coachCalendar';
import { applyCoachCalendarChange } from '../../services/coachCalendarChange';
import { Activity } from '../../shared/activity';
import {
  benchPress,
  OTHER_DATE,
  SUPERSET_ID,
  supersetPair,
  triset,
  TRISET_ID,
} from '../fixtures/activities';
import { createTestStore, TestStore } from '../test-utils/store';

let mockUuid = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `uuid-${++mockUuid}` }));

/** Applies a patch the way CoachScreen does; it must not be refused. */
function apply(store: TestStore, patch: CalendarPatch) {
  const result = applyCoachCalendarChange(store, patch);
  if (!result.applied) throw new Error('patch refused as stale');
  return {
    next: { data: store.getState().activities.data },
    undo: result.undo,
  };
}

/** Stored activities by id, ignoring the timestamp the reducer stamps. */
const comparable = (data: Activity[]) =>
  data
    .map(({ updated_at: _, ...rest }) => rest)
    .sort((a, b) => a.id.localeCompare(b.id));

function previewFor(proposal: unknown[], calendar: Activity[]) {
  const patch = previewCoachCalendar(
    proposal,
    calendar,
    new Set(calendar.map(activity => activity.id))
  );
  if (!patch) throw new Error('proposal rejected');
  return patch;
}

/** Forward patch, then its undo; returns every intermediate step. */
function forwardThenUndo(calendar: Activity[], proposal: unknown[]) {
  const store = createTestStore(calendar);
  const original = { data: store.getState().activities.data };
  const forward = apply(store, previewFor(proposal, calendar));
  const undone = apply(store, forward.undo);
  return { original, forward, undone };
}

beforeEach(() => {
  mockUuid = 0;
});

// Regression: a superset can span dates, but Coach groups members by date.
// Removing one member repairs (renumbers or dissolves) members on other dates,
// and Undo only restored the patch's own activities, leaving a broken group.
describe('Coach undo restores every activity the patch changed', () => {
  it('removing a triset member on another date, then undoing, restores the triset', () => {
    const [press, raise, dip] = triset();
    const calendar = [press, { ...raise, date: OTHER_DATE }, dip, benchPress()];
    const { original, forward, undone } = forwardThenUndo(calendar, [
      { action: 'remove', ids: ['raise'] },
    ]);

    // The forward patch renumbered the survivors on the other date.
    expect(
      forward.next.data
        .filter(a => a.supersetId === TRISET_ID)
        .map(a => [a.id, a.supersetPosition])
    ).toEqual([
      ['press', 1],
      ['dip', 2],
    ]);
    // Undo covers the removed member and both renumbered survivors, as
    // stored (CoachScreen checks identity before applying it), and nothing else.
    const stored = new Map(forward.next.data.map(a => [a.id, a]));
    expect(forward.undo.before.map(a => a.id).sort()).toEqual(['dip', 'press']);
    for (const activity of forward.undo.before) {
      expect(stored.get(activity.id)).toBe(activity);
    }
    expect(forward.undo.after.map(a => a.id).sort()).toEqual([
      'dip',
      'press',
      'raise',
    ]);

    expect(comparable(undone.next.data)).toEqual(comparable(original.data));
  });

  it('removing a pair member on another date, then undoing, restores the pair', () => {
    const [row, curl] = supersetPair();
    const calendar = [row, { ...curl, date: OTHER_DATE }];
    const { original, forward, undone } = forwardThenUndo(calendar, [
      { action: 'remove', ids: ['curl'] },
    ]);

    // The forward patch dissolved the survivor on the other date.
    expect(forward.next.data).toHaveLength(1);
    expect(forward.next.data[0]).not.toHaveProperty('supersetId');

    expect(comparable(undone.next.data)).toEqual(comparable(original.data));
    expect(
      undone.next.data.map(a => [a.id, a.supersetId, a.supersetPosition]).sort()
    ).toEqual([
      ['curl', SUPERSET_ID, 2],
      ['row', SUPERSET_ID, 1],
    ]);
  });

  it('moving a pair, then undoing, restores the original dates and grouping', () => {
    const calendar = [...supersetPair(), benchPress()];
    const { original, forward, undone } = forwardThenUndo(calendar, [
      { action: 'move', ids: ['row'], date: OTHER_DATE },
    ]);
    expect(forward.undo.after.map(a => a.id).sort()).toEqual(['curl', 'row']);
    expect(comparable(undone.next.data)).toEqual(comparable(original.data));
  });

  it('copying a pair, then undoing, removes only the copies', () => {
    const calendar = [...supersetPair(), benchPress()];
    const { original, forward, undone } = forwardThenUndo(calendar, [
      { action: 'copy', ids: ['row'], date: OTHER_DATE },
    ]);
    expect(forward.next.data).toHaveLength(calendar.length + 2);
    expect(forward.undo.after).toEqual([]);
    expect(calendarPatchPayload(forward.undo).remove).toHaveLength(2);
    expect(comparable(undone.next.data)).toEqual(comparable(original.data));
  });
});

// The stale check CoachScreen relies on before it applies a preview or Undo.
describe('applyCoachCalendarChange refuses a stale patch', () => {
  // Remove the triset member on OTHER_DATE. The reducer renumbers the two
  // survivors, which are on another date than the removed member.
  function removeRaise() {
    const [press, raise, dip] = triset();
    const calendar = [press, { ...raise, date: OTHER_DATE }, dip, benchPress()];
    const store = createTestStore(calendar);
    const patch = previewFor([{ action: 'remove', ids: ['raise'] }], calendar);
    expect(patch.before.map(a => a.id)).toEqual(['raise']);
    const result = applyCoachCalendarChange(store, patch);
    if (!result.applied) throw new Error('patch refused as stale');
    return { store, calendar, undo: result.undo };
  }

  it('refuses Undo after a survivor on another date changes', () => {
    const { store, undo } = removeRaise();
    const dip = store.getState().activities.data.find(a => a.id === 'dip');
    if (!dip) throw new Error('dip missing');
    expect(dip.date).not.toBe(OTHER_DATE);
    expect(dip.supersetPosition).toBe(2);
    expect(undo.before.map(a => a.id)).toContain('dip');

    store.dispatch(updateActivity({ ...dip, name: 'Edited elsewhere' }));
    const before = store.getState().activities.data;
    expect(applyCoachCalendarChange(store, undo)).toEqual({ applied: false });
    // Nothing was dispatched: the edit stays and the removal is not undone.
    expect(store.getState().activities.data).toBe(before);
    expect(before.find(a => a.id === 'raise')).toBeUndefined();
  });

  it('refuses a patch that would add an id already stored', () => {
    const store = createTestStore([benchPress()]);
    const patch: CalendarPatch = {
      before: [],
      after: [{ ...benchPress(), name: 'Copy' }],
      preview: [],
    };
    const before = store.getState().activities.data;
    expect(applyCoachCalendarChange(store, patch)).toEqual({ applied: false });
    expect(store.getState().activities.data).toBe(before);
  });

  it('applies, then undoes, back to the original calendar', () => {
    const { store, calendar, undo } = removeRaise();
    const redo = applyCoachCalendarChange(store, undo);
    expect(redo.applied).toBe(true);
    const restored = store.getState().activities.data;
    expect(comparable(restored)).toEqual(comparable(calendar));
    expect(
      restored
        .filter(a => a.supersetId === TRISET_ID)
        .map(a => [a.id, a.date, a.supersetPosition])
        .sort()
    ).toEqual([
      ['dip', calendar[2].date, 3],
      ['press', calendar[0].date, 1],
      ['raise', OTHER_DATE, 2],
    ]);
  });
});
