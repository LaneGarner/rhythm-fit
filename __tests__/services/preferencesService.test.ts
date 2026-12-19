import {
  createPreferenceSaveTracker,
  refreshServerPreferences,
  subscribeToServerPreferences,
} from '../../services/preferencesService';
import { DEFAULT_NOTIFICATION_SETTINGS } from '../../types/preferences';
import { makeSession } from '../fixtures/users';
import { installFetch } from '../test-utils/fetch';

jest.mock('../../config/api', () => ({ API_URL: 'https://api.rhythm.test' }));

const TOKEN = makeSession().access_token;
const serverRow = {
  first_day_of_week: 0,
  notification_settings: null,
  coach_profile: null,
  has_completed_onboarding: true,
};

describe('refreshServerPreferences', () => {
  it('fetches preferences and hands them to every subscriber', async () => {
    const { requests } = installFetch(() => ({ body: serverRow }));
    const first = jest.fn();
    const second = jest.fn();
    const stopFirst = subscribeToServerPreferences(first);
    const stopSecond = subscribeToServerPreferences(second);

    await refreshServerPreferences(TOKEN);

    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      url: 'https://api.rhythm.test/api/preferences',
      method: 'GET',
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
    const expected = {
      firstDayOfWeek: 0,
      notificationSettings: DEFAULT_NOTIFICATION_SETTINGS,
      coachProfile: null,
      hasCompletedOnboarding: true,
    };
    expect(first).toHaveBeenCalledWith(expected, {
      requestedAt: expect.any(Number),
      isCurrent: expect.any(Function),
    });
    expect(second).toHaveBeenCalledWith(expected, expect.any(Object));
    stopFirst();
    stopSecond();
  });

  it('stops notifying a listener after it unsubscribes', async () => {
    installFetch(() => ({ body: serverRow }));
    const listener = jest.fn();
    subscribeToServerPreferences(listener)();
    await refreshServerPreferences(TOKEN);
    expect(listener).not.toHaveBeenCalled();
  });

  it('notifies nobody when the fetch fails', async () => {
    installFetch(() => ({ status: 500, body: {} }));
    const listener = jest.fn();
    const stop = subscribeToServerPreferences(listener);
    await refreshServerPreferences(TOKEN);
    expect(listener).not.toHaveBeenCalled();
    stop();
  });

  it('notifies nobody when the caller no longer wants the result', async () => {
    installFetch(() => ({ body: serverRow }));
    const listener = jest.fn();
    const stop = subscribeToServerPreferences(listener);
    await refreshServerPreferences(TOKEN, () => false);
    expect(listener).not.toHaveBeenCalled();
    stop();
  });

  it('passes the request time and a currency check to listeners', async () => {
    installFetch(() => ({ body: serverRow }));
    let current = true;
    const listener = jest.fn();
    const stop = subscribeToServerPreferences(listener);
    const before = Date.now();
    await refreshServerPreferences(TOKEN, () => current);
    const [, { requestedAt, isCurrent }] = listener.mock.calls[0];
    expect(requestedAt).toBeGreaterThanOrEqual(before);
    expect(isCurrent()).toBe(true);
    current = false;
    expect(isCurrent()).toBe(false);
    stop();
  });
});

describe('createPreferenceSaveTracker', () => {
  const deferred = () => {
    let resolve!: (saved: boolean) => void;
    const promise = new Promise<boolean>(r => (resolve = r));
    return { promise, resolve };
  };

  it('protects a field whose save failed until a later save succeeds', async () => {
    const saves = createPreferenceSaveTracker<'day'>();
    await saves.track('day', async () => false);
    expect(saves.isBusy('day', Date.now() + 1000)).toBe(true);
    await saves.track('day', async () => true);
    expect(saves.isBusy('day', Date.now() + 1000)).toBe(false);
  });

  it('counts a save that throws as failed', async () => {
    const saves = createPreferenceSaveTracker<'day'>();
    await expect(
      saves.track('day', () => Promise.reject(new Error('offline')))
    ).rejects.toThrow('offline');
    expect(saves.isBusy('day', Date.now() + 1000)).toBe(true);
  });

  it('lets the newest save decide when saves finish out of order', async () => {
    const saves = createPreferenceSaveTracker<'day'>();
    const older = deferred();
    const newer = deferred();
    const first = saves.track('day', () => older.promise);
    const second = saves.track('day', () => newer.promise);
    newer.resolve(true);
    await second;
    older.resolve(false);
    await first;
    expect(saves.isBusy('day', Date.now() + 1000)).toBe(false);
  });

  it('keeps other fields unaffected by a failure', async () => {
    const saves = createPreferenceSaveTracker<'day' | 'alerts'>();
    await saves.track('day', async () => false);
    expect(saves.isBusy('alerts', Date.now() + 1000)).toBe(false);
  });
});
