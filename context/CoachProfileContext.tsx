import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { isBackendConfigured } from '../config/api';
import {
  createPreferenceSaveTracker,
  fetchPreferences,
  subscribeToServerPreferences,
  updatePreferences,
} from '../services/preferencesService';
import { CoachProfile } from '../types/coachProfile';
import {
  loadCoachProfile,
  loadOnboardingCompleted,
  loadOnboardingDeferred,
  saveCoachProfile,
  saveOnboardingCompleted,
  saveOnboardingDeferred,
} from '../utils/storage';
import { useAuth } from './AuthContext';

interface CoachProfileContextProps {
  coachProfile: CoachProfile | null;
  hasCompletedOnboarding: boolean;
  onboardingDeferred: boolean;
  isLoading: boolean;
  setCoachProfile: (profile: CoachProfile | null) => Promise<void>;
  markOnboardingComplete: () => Promise<void>;
  deferOnboarding: () => Promise<void>;
}

export const CoachProfileContext = createContext<CoachProfileContextProps>({
  coachProfile: null,
  hasCompletedOnboarding: false,
  onboardingDeferred: false,
  isLoading: true,
  setCoachProfile: async () => {},
  markOnboardingComplete: async () => {},
  deferOnboarding: async () => {},
});

export const CoachProfileProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [coachProfile, setCoachProfileState] = useState<CoachProfile | null>(
    null
  );
  const [hasCompletedOnboarding, setHasCompletedOnboarding] = useState(false);
  const [onboardingDeferred, setOnboardingDeferred] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const { user, getAccessToken, isLoading: authLoading } = useAuth();

  const isAuthenticated = Boolean(user) && isBackendConfigured();

  // Load on mount and when auth state changes: local-first, then let the server
  // override if authed, else push local up if the server has nothing.
  useEffect(() => {
    const load = async () => {
      if (authLoading) {
        return;
      }

      setIsLoading(true);

      const localProfile = await loadCoachProfile();
      const localCompleted = await loadOnboardingCompleted();
      const localDeferred = await loadOnboardingDeferred();
      setCoachProfileState(localProfile);
      setHasCompletedOnboarding(localCompleted);
      setOnboardingDeferred(localDeferred);

      if (isAuthenticated) {
        const token = getAccessToken();
        if (token) {
          const serverPrefs = await fetchPreferences(token);
          if (serverPrefs) {
            setCoachProfileState(serverPrefs.coachProfile);
            setHasCompletedOnboarding(serverPrefs.hasCompletedOnboarding);
            await saveCoachProfile(serverPrefs.coachProfile);
            await saveOnboardingCompleted(serverPrefs.hasCompletedOnboarding);

            // Server is empty but we have local onboarding data → push it up.
            if (
              !serverPrefs.hasCompletedOnboarding &&
              (localCompleted || localProfile)
            ) {
              await updatePreferences(token, {
                coachProfile: localProfile,
                hasCompletedOnboarding: localCompleted,
              });
              setCoachProfileState(localProfile);
              setHasCompletedOnboarding(localCompleted);
            }
          }
        }
      }

      setIsLoading(false);
    };

    load();
  }, [isAuthenticated, authLoading, getAccessToken]);

  // Apply a profile refreshed after launch (a Realtime profile change).
  // Like the launch load, a server without onboarding never replaces
  // onboarding data on this device. Unlike it, never upload anything here,
  // and keep a field whose local save is in flight or landed after the
  // refresh was requested.
  const saves = useRef(
    createPreferenceSaveTracker<'coachProfile' | 'hasCompletedOnboarding'>()
  ).current;
  useEffect(
    () =>
      subscribeToServerPreferences(
        (serverPrefs, { requestedAt, isCurrent }) => {
          (async () => {
            if (!serverPrefs.hasCompletedOnboarding) {
              const [localProfile, localCompleted] = await Promise.all([
                loadCoachProfile(),
                loadOnboardingCompleted(),
              ]);
              if (localCompleted || localProfile) return;
              // Sign-out may have started while local storage was read.
              if (!isCurrent()) return;
            }
            if (!saves.isBusy('coachProfile', requestedAt)) {
              setCoachProfileState(serverPrefs.coachProfile);
              saveCoachProfile(serverPrefs.coachProfile).catch(console.warn);
            }
            if (!saves.isBusy('hasCompletedOnboarding', requestedAt)) {
              setHasCompletedOnboarding(serverPrefs.hasCompletedOnboarding);
              saveOnboardingCompleted(serverPrefs.hasCompletedOnboarding).catch(
                console.warn
              );
            }
          })().catch(console.warn);
        }
      ),
    [saves]
  );

  const handleSetCoachProfile = useCallback(
    (profile: CoachProfile | null) =>
      saves.track('coachProfile', async () => {
        setCoachProfileState(profile);
        await saveCoachProfile(profile);

        // Signed out there is nothing to upload; signed in without a
        // token the server copy was not updated.
        if (!isAuthenticated) return true;
        const token = getAccessToken();
        if (!token) return false;
        return updatePreferences(token, { coachProfile: profile });
      }),
    [isAuthenticated, getAccessToken, saves]
  );

  const markOnboardingComplete = useCallback(
    () =>
      saves.track('hasCompletedOnboarding', async () => {
        setHasCompletedOnboarding(true);
        await saveOnboardingCompleted(true);

        if (!isAuthenticated) return true;
        const token = getAccessToken();
        if (!token) return false;
        return updatePreferences(token, { hasCompletedOnboarding: true });
      }),
    [isAuthenticated, getAccessToken, saves]
  );

  const deferOnboarding = useCallback(async () => {
    setOnboardingDeferred(true);
    await saveOnboardingDeferred(true);
  }, []);

  return (
    <CoachProfileContext.Provider
      value={{
        coachProfile,
        hasCompletedOnboarding,
        onboardingDeferred,
        isLoading,
        setCoachProfile: handleSetCoachProfile,
        markOnboardingComplete,
        deferOnboarding,
      }}
    >
      {children}
    </CoachProfileContext.Provider>
  );
};

export const useCoachProfile = () => useContext(CoachProfileContext);
