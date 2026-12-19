import { applyCoachCalendarPatch } from '../redux/activitySlice';
import type { Activity } from '../shared/activity';
import {
  buildCalendarUndo,
  calendarPatchPayload,
  type CalendarPatch,
} from './coachCalendar';

// Kept apart from coachCalendar.ts so that module stays free of Redux and
// storage imports (tests/coachCalendarCopy.test.cjs loads it in plain Node).

/** The part of the Redux store a Coach calendar change uses. */
export interface CalendarStore {
  getState(): { activities: { data: Activity[] } };
  dispatch(action: ReturnType<typeof applyCoachCalendarPatch>): unknown;
}

export type CalendarChangeResult =
  | { applied: false }
  | { applied: true; undo: CalendarPatch };

/**
 * Applies a Coach calendar patch (a preview or an Undo). Nothing is
 * dispatched, and `applied` is false, when the calendar changed since the
 * patch was built: an activity in `before` is no longer the stored version,
 * or an activity it would add already exists. Otherwise returns the patch
 * that undoes every stored change, including superset members on other dates
 * that the reducer renumbered or dissolved.
 */
export function applyCoachCalendarChange(
  store: CalendarStore,
  patch: CalendarPatch
): CalendarChangeResult {
  const previous = store.getState().activities.data;
  const live = new Map(previous.map(activity => [activity.id, activity]));
  const previousIds = new Set(patch.before.map(activity => activity.id));
  if (
    patch.before.some(activity => live.get(activity.id) !== activity) ||
    patch.after.some(
      activity => !previousIds.has(activity.id) && live.has(activity.id)
    )
  ) {
    return { applied: false };
  }

  store.dispatch(applyCoachCalendarPatch(calendarPatchPayload(patch)));
  return {
    applied: true,
    undo: buildCalendarUndo(previous, store.getState().activities.data),
  };
}
