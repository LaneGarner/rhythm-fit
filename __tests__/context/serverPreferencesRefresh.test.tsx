import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import React from 'react';
import { AuthProvider } from '../../context/AuthContext';
import {
  CoachProfileProvider,
  useCoachProfile,
} from '../../context/CoachProfileContext';
import {
  PreferencesProvider,
  usePreferences,
} from '../../context/PreferencesContext';
import { refreshServerPreferences } from '../../services/preferencesService';
import { CoachProfile } from '../../types/coachProfile';
import { DEFAULT_NOTIFICATION_SETTINGS } from '../../types/preferences';
import {
  loadCoachProfile,
  loadFirstDayOfWeek,
  saveCoachProfile,
  saveOnboardingCompleted,
} from '../../utils/storage';
import { makeSession } from '../fixtures/users';
import { FakeResponse, installFetch } from '../test-utils/fetch';
import { supabase } from '../test-utils/supabaseMock';

jest.mock('../../config/api', () => ({
  API_URL: 'https://api.rhythm.test',
  getApiEndpoint: (path: string) => `https://api.rhythm.test${path}`,
  isBackendConfigured: () => true,
}));

// Signed out, so neither provider fetches on load; only the refresh does.
const TOKEN = makeSession().access_token;
const profile = { goals: ['strength'] } as unknown as CoachProfile;
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <AuthProvider>
    <PreferencesProvider>
      <CoachProfileProvider>{children}</CoachProfileProvider>
    </PreferencesProvider>
  </AuthProvider>
);

beforeEach(() => AsyncStorage.clear());

async function renderProviders() {
  const view = renderHook(
    () => ({ preferences: usePreferences(), coach: useCoachProfile() }),
    { wrapper }
  );
  await waitFor(() => {
    expect(view.result.current.preferences.isLoading).toBe(false);
    expect(view.result.current.coach.isLoading).toBe(false);
  });
  return view;
}

async function refreshWith(body: object) {
  installFetch(() => ({ body }));
  await act(async () => {
    await refreshServerPreferences(TOKEN);
  });
}

it('applies refreshed preferences and the coach profile', async () => {
  const { result } = await renderProviders();
  await refreshWith({
    first_day_of_week: 0,
    notification_settings: { enabled: false },
    coach_profile: profile,
    has_completed_onboarding: true,
  });

  expect(result.current.preferences.firstDayOfWeek).toBe(0);
  expect(result.current.preferences.notificationSettings).toEqual({
    ...DEFAULT_NOTIFICATION_SETTINGS,
    enabled: false,
  });
  expect(result.current.coach.coachProfile).toEqual(profile);
  expect(result.current.coach.hasCompletedOnboarding).toBe(true);
  expect(await loadFirstDayOfWeek()).toBe(0);
});

// Same rule as the launch load: a server without onboarding never replaces
// onboarding finished on this device (the launch load uploads it instead).
it('keeps local onboarding when the server has none', async () => {
  await saveCoachProfile(profile);
  await saveOnboardingCompleted(true);
  const { result } = await renderProviders();
  expect(result.current.coach.hasCompletedOnboarding).toBe(true);

  await refreshWith({
    first_day_of_week: 1,
    coach_profile: null,
    has_completed_onboarding: false,
  });

  expect(result.current.coach.hasCompletedOnboarding).toBe(true);
  expect(result.current.coach.coachProfile).toEqual(profile);
});

it('stops applying refreshes after unmount', async () => {
  const { result, unmount } = await renderProviders();
  const before = result.current.preferences.firstDayOfWeek;
  unmount();
  await refreshWith({ first_day_of_week: before === 0 ? 1 : 0 });
  expect(await loadFirstDayOfWeek()).toBe(before);
});

it('re-checks that the refresh is still wanted before writing the profile', async () => {
  const { result } = await renderProviders();
  // Without onboarding on the server, the context first reads local storage.
  installFetch(() => ({
    body: { coach_profile: profile, has_completed_onboarding: false },
  }));
  // Wanted when fetched, no longer wanted (sign-out started) by the time
  // the coach profile context has read local storage.
  let checks = 0;
  await act(async () => {
    await refreshServerPreferences(TOKEN, () => checks++ < 1);
  });
  expect(result.current.coach.coachProfile).toBeNull();
  expect(await loadCoachProfile()).toBeNull();
});

describe('a local change whose save is in flight', () => {
  const serverRow = {
    first_day_of_week: 1,
    notification_settings: null,
    coach_profile: null,
    has_completed_onboarding: false,
  };
  let releasePatch: () => void = () => {};
  let holdGet: Promise<void> | null = null;
  let holdPatches = false;
  let patchArrived = false;

  beforeEach(() => {
    supabase.auth.getSession.mockResolvedValue({
      data: { session: makeSession() },
      error: null,
    });
    holdGet = null;
    holdPatches = false;
    patchArrived = false;
    installFetch(async (request): Promise<FakeResponse> => {
      if (request.method === 'PATCH' && holdPatches) {
        patchArrived = true;
        await new Promise<void>(resolve => {
          releasePatch = resolve;
        });
        return { body: {} };
      }
      if (holdGet) await holdGet;
      return { body: serverRow };
    });
  });

  it('is not overwritten by a refresh', async () => {
    const { result } = await renderProviders();
    expect(result.current.preferences.firstDayOfWeek).toBe(1);
    holdPatches = true;

    act(() => {
      void result.current.preferences.setFirstDayOfWeek(0);
    });
    await act(async () => {
      await refreshServerPreferences(TOKEN);
    });
    expect(result.current.preferences.firstDayOfWeek).toBe(0);

    await act(async () => releasePatch());
  });

  it('is not overwritten by a refresh requested before the save landed', async () => {
    const { result } = await renderProviders();
    holdPatches = true;
    let releaseGet: () => void = () => {};
    holdGet = new Promise(resolve => {
      releaseGet = resolve;
    });
    const refresh = refreshServerPreferences(TOKEN);

    let save: Promise<void> = Promise.resolve();
    act(() => {
      // Typed as void in the context; the provider returns the save.
      save = result.current.preferences.setFirstDayOfWeek(
        0
      ) as unknown as Promise<void>;
    });
    // The save fully lands before the refresh's (older) response arrives.
    await waitFor(() => expect(patchArrived).toBe(true));
    await act(async () => {
      releasePatch();
      await save;
    });
    await act(async () => {
      releaseGet();
      await refresh;
    });
    expect(result.current.preferences.firstDayOfWeek).toBe(0);
  });
});

describe('a local change whose save failed', () => {
  let server: Record<string, unknown>;
  let patchStatus: number;
  const otherProfile = { goals: ['endurance'] } as unknown as CoachProfile;
  // Lets Date.now() move past the last save, so a later refresh counts as
  // requested after it.
  const tick = () => new Promise(resolve => setTimeout(resolve, 5));

  beforeEach(() => {
    supabase.auth.getSession.mockResolvedValue({
      data: { session: makeSession() },
      error: null,
    });
    server = {
      first_day_of_week: 1,
      notification_settings: null,
      coach_profile: null,
      has_completed_onboarding: false,
    };
    patchStatus = 200;
    installFetch(request =>
      request.method === 'PATCH'
        ? { status: patchStatus, body: {} }
        : { body: server }
    );
  });

  // Typed as void in the contexts; the providers return the save.
  const run = async (save: () => unknown) => {
    await act(async () => {
      await (save() as Promise<void>);
    });
    await tick();
  };

  it('keeps a preference until a later save of it succeeds', async () => {
    const { result } = await renderProviders();
    patchStatus = 500;
    await run(() => result.current.preferences.setFirstDayOfWeek(0));

    await act(async () => {
      await refreshServerPreferences(TOKEN);
    });
    expect(result.current.preferences.firstDayOfWeek).toBe(0);
    expect(await loadFirstDayOfWeek()).toBe(0);

    patchStatus = 200;
    await run(() => result.current.preferences.setFirstDayOfWeek(0));
    // Another device then changes it.
    server = { ...server, first_day_of_week: 1 };
    await act(async () => {
      await refreshServerPreferences(TOKEN);
    });
    expect(result.current.preferences.firstDayOfWeek).toBe(1);
  });

  it('keeps a coach profile until a later save of it succeeds', async () => {
    const { result } = await renderProviders();
    patchStatus = 500;
    await run(() => result.current.coach.setCoachProfile(profile));

    server = {
      ...server,
      coach_profile: otherProfile,
      has_completed_onboarding: true,
    };
    await act(async () => {
      await refreshServerPreferences(TOKEN);
    });
    expect(result.current.coach.coachProfile).toEqual(profile);
    expect(await loadCoachProfile()).toEqual(profile);

    patchStatus = 200;
    await run(() => result.current.coach.setCoachProfile(profile));
    await act(async () => {
      await refreshServerPreferences(TOKEN);
    });
    expect(result.current.coach.coachProfile).toEqual(otherProfile);
  });
});
