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
