import AsyncStorage from '@react-native-async-storage/async-storage';
import dayjs from 'dayjs';
import { Activity } from '../shared/activity';
import { CoachProfile } from '../types/coachProfile';
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  NotificationSettings,
} from '../types/preferences';
import { getMondayOfWeekByOffset } from '../shared/dateUtils';
import { clearLibraryCache } from '../services/libraryService';
import { clearExerciseCache, getExercises } from '../services/exerciseService';
import {
  getActivityTypes,
  clearActivityTypesCache,
} from '../services/activityTypeService';
import { clearEquipmentCache } from '../services/equipmentService';

// Serialize complete-history writes so a slower earlier write cannot overwrite
// a newer edit. Identical snapshots need no extra native write.
let lastSavedActivities: string | null = null;
let activityWrite: Promise<void> = Promise.resolve();
export const saveActivities = (activities: Activity[]): Promise<void> => {
  const serialized = JSON.stringify(activities);
  const next = activityWrite
    .catch(() => {})
    .then(async () => {
      if (lastSavedActivities === serialized) return;
      await AsyncStorage.setItem('activities', serialized);
      lastSavedActivities = serialized;
    });
  activityWrite = next;
  return next;
};

export const loadActivities = async (): Promise<Activity[]> => {
  try {
    const data = await AsyncStorage.getItem('activities');
    return data ? JSON.parse(data) : [];
  } catch (error) {
    console.error('Error loading activities:', error);
    return [];
  }
};

// Theme storage functions
export const saveThemeMode = async (themeMode: string) => {
  try {
    await AsyncStorage.setItem('themeMode', themeMode);
  } catch (error) {
    console.error('Error saving theme mode:', error);
  }
};

export const loadThemeMode = async (): Promise<string> => {
  try {
    const data = await AsyncStorage.getItem('themeMode');
    return data || 'system';
  } catch (error) {
    console.error('Error loading theme mode:', error);
    return 'system';
  }
};

// First day of week preference storage
export const saveFirstDayOfWeek = async (day: 0 | 1) => {
  try {
    await AsyncStorage.setItem('firstDayOfWeek', String(day));
  } catch (error) {
    console.error('Error saving first day of week:', error);
  }
};

export const loadFirstDayOfWeek = async (): Promise<0 | 1> => {
  try {
    const data = await AsyncStorage.getItem('firstDayOfWeek');
    if (data === '0') return 0;
    return 1; // Default to Monday
  } catch (error) {
    console.error('Error loading first day of week:', error);
    return 1;
  }
};

export function toTitleCase(str: string): string {
  return str.replace(
    /\w\S*/g,
    txt => txt.charAt(0).toUpperCase() + txt.substr(1).toLowerCase()
  );
}

// Clear all data functions
export const clearAllActivities = async (): Promise<void> => {
  try {
    await activityWrite.catch(() => {});
    lastSavedActivities = null;
    await AsyncStorage.removeItem('activities');
  } catch (error) {
    console.error('Error clearing activities:', error);
  }
};

export const clearChatHistory = async (): Promise<void> => {
  try {
    await AsyncStorage.removeItem('chat_history');
  } catch (error) {
    console.error('Error clearing chat history:', error);
  }
};

export const clearThemeMode = async (): Promise<void> => {
  try {
    await AsyncStorage.removeItem('themeMode');
  } catch (error) {
    console.error('Error clearing theme mode:', error);
  }
};

export const clearAllAppData = async (): Promise<void> => {
  await activityWrite.catch(() => {});
  lastSavedActivities = null;
  try {
    await Promise.all([
      clearAllActivities(),
      clearChatHistory(),
      clearLibraryCache(),
      clearExerciseCache(),
      clearActivityTypesCache(),
      clearThemeMode(),
    ]);
  } catch (error) {
    console.error('Error clearing all app data:', error);
  }
};

// Auto rest timer preference storage
export const saveAutoRestTimer = async (enabled: boolean) => {
  try {
    await AsyncStorage.setItem('autoRestTimer', JSON.stringify(enabled));
  } catch (error) {
    console.error('Error saving auto rest timer:', error);
  }
};

export const loadAutoRestTimer = async (): Promise<boolean> => {
  try {
    const data = await AsyncStorage.getItem('autoRestTimer');
    return data ? JSON.parse(data) : false;
  } catch (error) {
    console.error('Error loading auto rest timer:', error);
    return false;
  }
};

// Auto-advance timed sets preference storage
export const saveAutoAdvanceSets = async (enabled: boolean) => {
  try {
    await AsyncStorage.setItem('autoAdvanceSets', JSON.stringify(enabled));
  } catch (error) {
    console.error('Error saving auto-advance sets:', error);
  }
};

export const loadAutoAdvanceSets = async (): Promise<boolean> => {
  try {
    // Only a choice the user made is stored; a missing key means the default.
    const data = await AsyncStorage.getItem('autoAdvanceSets');
    return data !== null ? JSON.parse(data) !== false : true;
  } catch (error) {
    console.error('Error loading auto-advance sets:', error);
    return true;
  }
};

// Timer vibration preference storage
export const saveTimerVibration = async (enabled: boolean) => {
  try {
    await AsyncStorage.setItem('timerVibration', JSON.stringify(enabled));
  } catch (error) {
    console.error('Error saving timer vibration:', error);
  }
};

export const loadTimerVibration = async (): Promise<boolean> => {
  try {
    const data = await AsyncStorage.getItem('timerVibration');
    return data !== null ? JSON.parse(data) : true; // Default: enabled
  } catch (error) {
    console.error('Error loading timer vibration:', error);
    return true;
  }
};

// Timer sound preference storage
export const saveTimerSound = async (enabled: boolean) => {
  try {
    await AsyncStorage.setItem('timerSound', JSON.stringify(enabled));
  } catch (error) {
    console.error('Error saving timer sound:', error);
  }
};

export const loadTimerSound = async (): Promise<boolean> => {
  try {
    const data = await AsyncStorage.getItem('timerSound');
    return data !== null ? JSON.parse(data) : true; // Default: enabled
  } catch (error) {
    console.error('Error loading timer sound:', error);
    return true;
  }
};

// Live Activity preference storage (iOS Dynamic Island / Lock Screen)
export const saveLiveActivity = async (enabled: boolean) => {
  try {
    await AsyncStorage.setItem('liveActivity', JSON.stringify(enabled));
  } catch (error) {
    console.error('Error saving live activity preference:', error);
  }
};

export const loadLiveActivity = async (): Promise<boolean> => {
  try {
    const data = await AsyncStorage.getItem('liveActivity');
    return data !== null ? JSON.parse(data) : true; // Default: enabled
  } catch (error) {
    console.error('Error loading live activity preference:', error);
    return true;
  }
};

// Notification settings preference storage
export const saveNotificationSettings = async (
  settings: NotificationSettings
) => {
  try {
    await AsyncStorage.setItem(
      'notificationSettings',
      JSON.stringify(settings)
    );
  } catch (error) {
    console.error('Error saving notification settings:', error);
  }
};

export const loadNotificationSettings =
  async (): Promise<NotificationSettings> => {
    try {
      const data = await AsyncStorage.getItem('notificationSettings');
      if (!data) return DEFAULT_NOTIFICATION_SETTINGS;
      const parsed = JSON.parse(data);
      // Merge with defaults so newly added fields get sensible values
      return { ...DEFAULT_NOTIFICATION_SETTINGS, ...parsed };
    } catch (error) {
      console.error('Error loading notification settings:', error);
      return DEFAULT_NOTIFICATION_SETTINGS;
    }
  };

// Tutorial completion storage
export const saveTutorialCompleted = async (completed: boolean) => {
  try {
    await AsyncStorage.setItem('tutorial_completed', JSON.stringify(completed));
  } catch (error) {
    console.error('Error saving tutorial completed:', error);
  }
};

export const loadTutorialCompleted = async (): Promise<boolean> => {
  try {
    const data = await AsyncStorage.getItem('tutorial_completed');
    return data ? JSON.parse(data) : false;
  } catch (error) {
    console.error('Error loading tutorial completed:', error);
    return false;
  }
};

export const clearTutorialCompleted = async (): Promise<void> => {
  try {
    await AsyncStorage.removeItem('tutorial_completed');
  } catch (error) {
    console.error('Error clearing tutorial completed:', error);
  }
};

// --- Coach onboarding (mirrors the tutorial-completed pattern) ---

export const saveCoachProfile = async (
  profile: CoachProfile | null
): Promise<void> => {
  try {
    if (profile === null) {
      await AsyncStorage.removeItem('coach_profile');
    } else {
      await AsyncStorage.setItem('coach_profile', JSON.stringify(profile));
    }
  } catch (error) {
    console.error('Error saving coach profile:', error);
  }
};

export const loadCoachProfile = async (): Promise<CoachProfile | null> => {
  try {
    const data = await AsyncStorage.getItem('coach_profile');
    return data ? (JSON.parse(data) as CoachProfile) : null;
  } catch (error) {
    console.error('Error loading coach profile:', error);
    return null;
  }
};

export const saveOnboardingCompleted = async (
  completed: boolean
): Promise<void> => {
  try {
    await AsyncStorage.setItem(
      'onboarding_completed',
      JSON.stringify(completed)
    );
  } catch (error) {
    console.error('Error saving onboarding completed:', error);
  }
};

export const loadOnboardingCompleted = async (): Promise<boolean> => {
  try {
    const data = await AsyncStorage.getItem('onboarding_completed');
    return data ? JSON.parse(data) : false;
  } catch (error) {
    console.error('Error loading onboarding completed:', error);
    return false;
  }
};

// Set when the user dismisses the first-login onboarding nudge ("Maybe later"),
// so we don't re-ambush them every launch. Distinct from onboarding_completed.
export const saveOnboardingDeferred = async (
  deferred: boolean
): Promise<void> => {
  try {
    await AsyncStorage.setItem('onboarding_deferred', JSON.stringify(deferred));
  } catch (error) {
    console.error('Error saving onboarding deferred:', error);
  }
};

export const loadOnboardingDeferred = async (): Promise<boolean> => {
  try {
    const data = await AsyncStorage.getItem('onboarding_deferred');
    return data ? JSON.parse(data) : false;
  } catch (error) {
    console.error('Error loading onboarding deferred:', error);
    return false;
  }
};

export const clearCoachOnboarding = async (): Promise<void> => {
  try {
    await AsyncStorage.multiRemove([
      'coach_profile',
      'onboarding_completed',
      'onboarding_deferred',
    ]);
  } catch (error) {
    console.error('Error clearing coach onboarding:', error);
  }
};

// Clear user-specific data on sign out
// Preserves: exercises cache, activity types cache, theme (not user-specific)
export const clearUserData = async (): Promise<void> => {
  await activityWrite.catch(() => {});
  lastSavedActivities = null;
  try {
    // Get all keys to find chat_history_* keys (user-specific chat histories)
    const allKeys = await AsyncStorage.getAllKeys();
    const chatHistoryKeys = allKeys.filter(key =>
      key.startsWith('chat_history')
    );

    await Promise.all([
      clearAllActivities(),
      clearLibraryCache(),
      clearEquipmentCache(),
      clearCoachOnboarding(),
      AsyncStorage.multiRemove(chatHistoryKeys),
    ]);
  } catch (error) {
    console.error('Error clearing user data:', error);
  }
};

// Generate random activities for a specific week (dev mode)
// Uses cached exercises and activity types from backend
export const generateRandomWeekActivities = (
  weekOffset: number = 0
): Activity[] => {
  const activities: Activity[] = [];

  // Get Monday of the target week
  const startOfWeek = getMondayOfWeekByOffset(weekOffset);

  // Get exercises and activity types from cache
  const allExercises = getExercises();
  const activityTypes = getActivityTypes();

  // Group exercises by type
  const exercisesByType = new Map<string, string[]>();
  for (const exercise of allExercises) {
    const existing = exercisesByType.get(exercise.type) || [];
    existing.push(exercise.name);
    exercisesByType.set(exercise.type, existing);
  }

  // Build categories from cached data
  const exerciseCategories = activityTypes
    .filter(at => exercisesByType.has(at.value)) // Only include types that have exercises
    .map(at => ({
      exercises: exercisesByType.get(at.value) || [],
      type: at.value as Activity['type'],
    }));

  // Fallback if no cached data available
  if (exerciseCategories.length === 0) {
    console.warn(
      'No cached exercises/types available for test data generation'
    );
    return [];
  }

  // Track used exercises to ensure uniqueness within the week
  const usedExercises = new Set<string>();

  // Generate 2-4 activities per day for the week (Monday to Sunday)
  for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
    const currentDate = startOfWeek.add(dayOffset, 'day');
    const dateString = currentDate.format('YYYY-MM-DD');

    // Random number of activities per day (2-4, with some days having fewer)
    const numActivities =
      Math.random() < 0.3 ? 1 : Math.floor(Math.random() * 3) + 2;

    for (let i = 0; i < numActivities; i++) {
      // Choose random category
      const category =
        exerciseCategories[
          Math.floor(Math.random() * exerciseCategories.length)
        ];

      // Find an unused exercise from this category
      let exercise: string;
      let attempts = 0;
      do {
        exercise =
          category.exercises[
            Math.floor(Math.random() * category.exercises.length)
          ];
        attempts++;
      } while (usedExercises.has(exercise) && attempts < 20);

      // If we couldn't find a unique exercise after 20 attempts, allow duplicates
      if (attempts < 20) {
        usedExercises.add(exercise);
      }

      const activity: Activity = {
        id: Date.now().toString() + Math.random().toString(36).substr(2, 9),
        date: dateString,
        type: category.type,
        name: exercise,
        completed: Math.random() < 0.3, // 30% chance already completed
        notes: `Sample activity generated for testing - Week ${weekOffset === 0 ? '(current)' : weekOffset > 0 ? `+${weekOffset}` : weekOffset}`,
      };

      activities.push(activity);
    }
  }

  return activities;
};
