import { API_URL } from '../config/api';
import { CoachProfile } from '../types/coachProfile';
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  NotificationSettings,
} from '../types/preferences';
import { WeekStartDay } from '../shared/dateUtils';

interface PreferencesResponse {
  first_day_of_week: number;
  notification_settings?: Partial<NotificationSettings> | null;
  coach_profile?: CoachProfile | null;
  has_completed_onboarding?: boolean;
}

export interface ServerPreferences {
  firstDayOfWeek: WeekStartDay;
  notificationSettings: NotificationSettings;
  coachProfile: CoachProfile | null;
  hasCompletedOnboarding: boolean;
}

export async function fetchPreferences(
  accessToken: string
): Promise<ServerPreferences | null> {
  if (!API_URL) {
    return null;
  }

  try {
    const response = await fetch(`${API_URL}/api/preferences`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });

    if (response.ok) {
      const data: PreferencesResponse = await response.json();
      const firstDayOfWeek = data.first_day_of_week === 0 ? 0 : 1;
      const notificationSettings: NotificationSettings = {
        ...DEFAULT_NOTIFICATION_SETTINGS,
        ...(data.notification_settings ?? {}),
      };
      return {
        firstDayOfWeek: firstDayOfWeek as WeekStartDay,
        notificationSettings,
        coachProfile: data.coach_profile ?? null,
        hasCompletedOnboarding: data.has_completed_onboarding ?? false,
      };
    }

    return null;
  } catch (err) {
    console.error('Failed to fetch preferences:', err);
    return null;
  }
}

export interface ServerPreferencesRefresh {
  /** Date.now() when the request was sent. */
  requestedAt: number;
  /** False once the caller no longer wants the result (re-check after any
   * await, before writing). */
  isCurrent: () => boolean;
}
type ServerPreferencesListener = (
  preferences: ServerPreferences,
  refresh: ServerPreferencesRefresh
) => void;
const serverPreferencesListeners = new Set<ServerPreferencesListener>();

/**
 * Registers a listener for preferences refreshed from the server outside the
 * launch load (for example after a Realtime change to the profile row).
 * Returns the unsubscribe function.
 */
export function subscribeToServerPreferences(
  listener: ServerPreferencesListener
): () => void {
  serverPreferencesListeners.add(listener);
  return () => {
    serverPreferencesListeners.delete(listener);
  };
}

/**
 * Fetches preferences and hands them to every subscriber, unless
 * `shouldApply` says the result is no longer wanted.
 */
export async function refreshServerPreferences(
  accessToken: string,
  shouldApply: () => boolean = () => true
): Promise<void> {
  const requestedAt = Date.now();
  const preferences = await fetchPreferences(accessToken);
  if (!preferences || !shouldApply()) return;
  const refresh = { requestedAt, isCurrent: shouldApply };
  for (const listener of serverPreferencesListeners) {
    listener(preferences, refresh);
  }
}

/**
 * Tracks this device's preference saves per field, so a refresh does not
 * overwrite a field whose save is still in flight, whose save landed after
 * the refresh's request was sent (that response may predate the save), or
 * whose last save failed. A failed field stays protected until a later save
 * of it succeeds; it is not uploaded again on its own.
 */
export function createPreferenceSaveTracker<Field extends string>() {
  const inFlight = new Map<Field, number>();
  const settledAt = new Map<Field, number>();
  const started = new Map<Field, number>();
  const lastSettled = new Map<Field, number>();
  const failed = new Set<Field>();
  return {
    /** `save` resolves to whether the server accepted the change. */
    async track(field: Field, save: () => Promise<boolean>): Promise<void> {
      const seq = (started.get(field) ?? 0) + 1;
      started.set(field, seq);
      inFlight.set(field, (inFlight.get(field) ?? 0) + 1);
      let saved = false;
      try {
        saved = await save();
      } finally {
        inFlight.set(field, (inFlight.get(field) ?? 1) - 1);
        settledAt.set(field, Date.now());
        // A save that finishes after a newer one does not decide the state.
        if (seq > (lastSettled.get(field) ?? 0)) {
          lastSettled.set(field, seq);
          if (saved) failed.delete(field);
          else failed.add(field);
        }
      }
    },
    isBusy(field: Field, requestedAt: number): boolean {
      return (
        failed.has(field) ||
        (inFlight.get(field) ?? 0) > 0 ||
        (settledAt.get(field) ?? -Infinity) >= requestedAt
      );
    },
  };
}

export async function updatePreferences(
  accessToken: string,
  updates: {
    firstDayOfWeek?: WeekStartDay;
    notificationSettings?: NotificationSettings;
    coachProfile?: CoachProfile | null;
    hasCompletedOnboarding?: boolean;
  }
): Promise<boolean> {
  if (!API_URL) {
    return false;
  }

  try {
    const body: Record<string, unknown> = {};
    if (updates.firstDayOfWeek !== undefined) {
      body.first_day_of_week = updates.firstDayOfWeek;
    }
    if (updates.notificationSettings !== undefined) {
      body.notification_settings = updates.notificationSettings;
    }
    if (updates.coachProfile !== undefined) {
      body.coach_profile = updates.coachProfile;
    }
    if (updates.hasCompletedOnboarding !== undefined) {
      body.has_completed_onboarding = updates.hasCompletedOnboarding;
    }

    const response = await fetch(`${API_URL}/api/preferences`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(body),
    });

    return response.ok;
  } catch (err) {
    console.error('Failed to update preferences:', err);
    return false;
  }
}
