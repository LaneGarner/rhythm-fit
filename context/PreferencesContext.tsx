import AsyncStorage from '@react-native-async-storage/async-storage';
import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useRef,
} from 'react';
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  DEFAULT_PREFERENCES,
  NotificationSettings,
} from '../types/preferences';
import { WeekStartDay } from '../shared/dateUtils';
import {
  loadFirstDayOfWeek,
  saveFirstDayOfWeek,
  loadAutoRestTimer,
  saveAutoRestTimer,
  loadAutoAdvanceSets,
  saveAutoAdvanceSets,
  loadTimerVibration,
  saveTimerVibration,
  loadTimerSound,
  saveTimerSound,
  loadLiveActivity,
  saveLiveActivity,
  loadNotificationSettings,
  saveNotificationSettings,
} from '../utils/storage';
import { useAuth } from './AuthContext';
import { isBackendConfigured } from '../config/api';
import {
  createPreferenceSaveTracker,
  fetchPreferences,
  subscribeToServerPreferences,
  updatePreferences,
} from '../services/preferencesService';

import {
  DEFAULT_WEIGHT_INCREMENT,
  normalizeWeightIncrement,
} from '../utils/weightIncrement';

const WEIGHT_INCREMENT_KEY = 'rhythm.weightIncrement';
const ROGUE_TIMER_KEY = 'rhythm.rogueTimerEnabled';

interface PreferencesContextProps {
  weightIncrement: number;
  setWeightIncrement: (increment: number) => void;
  firstDayOfWeek: WeekStartDay;
  setFirstDayOfWeek: (day: WeekStartDay) => void;
  autoRestTimer: boolean;
  setAutoRestTimer: (enabled: boolean) => void;
  autoAdvanceSets: boolean;
  setAutoAdvanceSets: (enabled: boolean) => void;
  timerVibration: boolean;
  setTimerVibration: (enabled: boolean) => void;
  autoRecordWatch: boolean;
  setAutoRecordWatch: (enabled: boolean) => void;
  rogueTimerEnabled: boolean;
  setRogueTimerEnabled: (enabled: boolean) => void;
  timerSound: boolean;
  setTimerSound: (enabled: boolean) => void;
  liveActivity: boolean;
  setLiveActivity: (enabled: boolean) => void;
  notificationSettings: NotificationSettings;
  setNotificationSettings: (settings: NotificationSettings) => void;
  isLoading: boolean;
}

export const PreferencesContext = createContext<PreferencesContextProps>({
  weightIncrement: DEFAULT_WEIGHT_INCREMENT,
  setWeightIncrement: () => {},
  firstDayOfWeek: DEFAULT_PREFERENCES.firstDayOfWeek,
  setFirstDayOfWeek: () => {},
  autoRestTimer: false,
  setAutoRestTimer: () => {},
  autoAdvanceSets: false,
  setAutoAdvanceSets: () => {},
  timerVibration: true,
  setTimerVibration: () => {},
  autoRecordWatch: false,
  setAutoRecordWatch: () => {},
  rogueTimerEnabled: false,
  setRogueTimerEnabled: () => {},
  timerSound: true,
  setTimerSound: () => {},
  liveActivity: true,
  setLiveActivity: () => {},
  notificationSettings: DEFAULT_NOTIFICATION_SETTINGS,
  setNotificationSettings: () => {},
  isLoading: true,
});

export const PreferencesProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [weightIncrement, setWeightIncrementState] = useState(
    DEFAULT_WEIGHT_INCREMENT
  );
  const weightIncrementChanged = useRef(false);
  const weightIncrementWrites = useRef(Promise.resolve());
  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(WEIGHT_INCREMENT_KEY)
      .then(value => {
        if (active && !weightIncrementChanged.current)
          setWeightIncrementState(normalizeWeightIncrement(value));
      })
      .catch(console.warn);
    return () => {
      active = false;
    };
  }, []);
  const setWeightIncrement = useCallback((increment: number) => {
    const next = normalizeWeightIncrement(increment);
    weightIncrementChanged.current = true;
    setWeightIncrementState(next);
    weightIncrementWrites.current = weightIncrementWrites.current
      .catch(() => {})
      .then(() => AsyncStorage.setItem(WEIGHT_INCREMENT_KEY, String(next)))
      .catch(console.warn);
  }, []);
  const [firstDayOfWeek, setFirstDayOfWeekState] = useState<WeekStartDay>(
    DEFAULT_PREFERENCES.firstDayOfWeek
  );
  const [autoRestTimer, setAutoRestTimerState] = useState(false);
  const [autoAdvanceSets, setAutoAdvanceSetsState] = useState(false);
  const [timerVibration, setTimerVibrationState] = useState(true);
  const [autoRecordWatch, setAutoRecordWatchState] = useState(false);
  useEffect(() => {
    AsyncStorage.getItem('rhythm.autoRecordWatch')
      .then(value => setAutoRecordWatchState(value === 'true'))
      .catch(console.warn);
  }, []);
  const setAutoRecordWatch = (enabled: boolean) => {
    setAutoRecordWatchState(enabled);
    AsyncStorage.setItem('rhythm.autoRecordWatch', String(enabled)).catch(
      console.warn
    );
  };
  const [rogueTimerEnabled, setRogueTimerState] = useState(false);
  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(ROGUE_TIMER_KEY)
      .then(value => {
        if (active) setRogueTimerState(value === 'true');
      })
      .catch(console.warn);
    return () => {
      active = false;
    };
  }, []);

  const setRogueTimerEnabled = useCallback((enabled: boolean) => {
    setRogueTimerState(enabled);
    AsyncStorage.setItem(ROGUE_TIMER_KEY, String(enabled)).catch(console.warn);
  }, []);
  const [timerSound, setTimerSoundState] = useState(true);
  const [liveActivity, setLiveActivityState] = useState(true);
  const [notificationSettings, setNotificationSettingsState] =
    useState<NotificationSettings>(DEFAULT_NOTIFICATION_SETTINGS);
  const [isLoading, setIsLoading] = useState(true);
  const { user, getAccessToken, isLoading: authLoading } = useAuth();

  const isAuthenticated = Boolean(user) && isBackendConfigured();

  // Load preferences on mount and when auth state changes
  useEffect(() => {
    const loadPreferences = async () => {
      if (authLoading) {
        return;
      }

      setIsLoading(true);

      const localPref = await loadFirstDayOfWeek();
      setFirstDayOfWeekState(localPref);

      const localAutoRest = await loadAutoRestTimer();
      setAutoRestTimerState(localAutoRest);

      const localAutoAdvance = await loadAutoAdvanceSets();
      setAutoAdvanceSetsState(localAutoAdvance);

      const localTimerVibration = await loadTimerVibration();
      setTimerVibrationState(localTimerVibration);

      const localTimerSound = await loadTimerSound();
      setTimerSoundState(localTimerSound);

      const localLiveActivity = await loadLiveActivity();
      setLiveActivityState(localLiveActivity);

      const localNotifications = await loadNotificationSettings();
      setNotificationSettingsState(localNotifications);

      if (isAuthenticated) {
        const token = getAccessToken();
        if (token) {
          const serverPrefs = await fetchPreferences(token);
          if (serverPrefs) {
            setFirstDayOfWeekState(serverPrefs.firstDayOfWeek);
            setNotificationSettingsState(serverPrefs.notificationSettings);
            await saveFirstDayOfWeek(serverPrefs.firstDayOfWeek);
            await saveNotificationSettings(serverPrefs.notificationSettings);
          } else {
            await updatePreferences(token, {
              firstDayOfWeek: localPref,
              notificationSettings: localNotifications,
            });
          }
        }
      }

      setIsLoading(false);
    };

    loadPreferences();
  }, [isAuthenticated, authLoading, getAccessToken]);

  // Apply preferences refreshed after a launch (a Realtime profile change).
  // Unlike the launch load, never upload anything here, and keep a field
  // whose local save is in flight or landed after the refresh was requested.
  const saves = useRef(
    createPreferenceSaveTracker<'firstDayOfWeek' | 'notificationSettings'>()
  ).current;
  useEffect(
    () =>
      subscribeToServerPreferences((serverPrefs, { requestedAt }) => {
        if (!saves.isBusy('firstDayOfWeek', requestedAt)) {
          setFirstDayOfWeekState(serverPrefs.firstDayOfWeek);
          saveFirstDayOfWeek(serverPrefs.firstDayOfWeek).catch(console.warn);
        }
        if (!saves.isBusy('notificationSettings', requestedAt)) {
          setNotificationSettingsState(current =>
            JSON.stringify(current) ===
            JSON.stringify(serverPrefs.notificationSettings)
              ? current
              : serverPrefs.notificationSettings
          );
          saveNotificationSettings(serverPrefs.notificationSettings).catch(
            console.warn
          );
        }
      }),
    [saves]
  );

  const handleSetFirstDayOfWeek = useCallback(
    (day: WeekStartDay) =>
      saves.track('firstDayOfWeek', async () => {
        setFirstDayOfWeekState(day);
        await saveFirstDayOfWeek(day);

        // Signed out there is nothing to upload; signed in without a
        // token the server copy was not updated.
        if (!isAuthenticated) return true;
        const token = getAccessToken();
        if (!token) return false;
        return updatePreferences(token, { firstDayOfWeek: day });
      }),
    [isAuthenticated, getAccessToken, saves]
  );

  const handleSetAutoRestTimer = useCallback(async (enabled: boolean) => {
    setAutoRestTimerState(enabled);
    await saveAutoRestTimer(enabled);
  }, []);

  const handleSetAutoAdvanceSets = useCallback(async (enabled: boolean) => {
    setAutoAdvanceSetsState(enabled);
    await saveAutoAdvanceSets(enabled);
  }, []);

  const handleSetTimerVibration = useCallback(async (enabled: boolean) => {
    setTimerVibrationState(enabled);
    await saveTimerVibration(enabled);
  }, []);

  const handleSetTimerSound = useCallback(async (enabled: boolean) => {
    setTimerSoundState(enabled);
    await saveTimerSound(enabled);
  }, []);

  const handleSetLiveActivity = useCallback(async (enabled: boolean) => {
    setLiveActivityState(enabled);
    await saveLiveActivity(enabled);
  }, []);

  const handleSetNotificationSettings = useCallback(
    (settings: NotificationSettings) =>
      saves.track('notificationSettings', async () => {
        setNotificationSettingsState(settings);
        await saveNotificationSettings(settings);

        if (!isAuthenticated) return true;
        const token = getAccessToken();
        if (!token) return false;
        return updatePreferences(token, { notificationSettings: settings });
      }),
    [isAuthenticated, getAccessToken, saves]
  );

  return (
    <PreferencesContext.Provider
      value={{
        weightIncrement,
        setWeightIncrement,
        firstDayOfWeek,
        setFirstDayOfWeek: handleSetFirstDayOfWeek,
        autoRestTimer,
        setAutoRestTimer: handleSetAutoRestTimer,
        autoAdvanceSets,
        setAutoAdvanceSets: handleSetAutoAdvanceSets,
        timerVibration,
        setTimerVibration: handleSetTimerVibration,
        autoRecordWatch,
        setAutoRecordWatch,
        rogueTimerEnabled,
        setRogueTimerEnabled,
        timerSound,
        setTimerSound: handleSetTimerSound,
        liveActivity,
        setLiveActivity: handleSetLiveActivity,
        notificationSettings,
        setNotificationSettings: handleSetNotificationSettings,
        isLoading,
      }}
    >
      {children}
    </PreferencesContext.Provider>
  );
};

export const usePreferences = () => useContext(PreferencesContext);
