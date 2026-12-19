import { act, renderHook, waitFor } from '@testing-library/react-native';
import React from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { Provider } from 'react-redux';
import { AuthProvider } from '../../context/AuthContext';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';
import { setSyncAuth } from '../../redux/syncMiddleware';
import { clearSyncData } from '../../services/syncService';
import { Activity } from '../../shared/activity';
import { benchPress, legDay } from '../fixtures/activities';
import { makeSession } from '../fixtures/users';
import { installFetch, RecordedRequest } from '../test-utils/fetch';
import { createTestStore } from '../test-utils/store';
import { channels, supabase } from '../test-utils/supabaseMock';

// The catch-up with the real sync service; only the network is faked.
jest.mock('../../config/api', () => ({
  API_URL: 'https://api.rhythm.test',
  getApiEndpoint: (path: string) => `https://api.rhythm.test${path}`,
  isBackendConfigured: () => true,
}));

const NEWER = '2026-03-04T00:00:00.000Z';
const mockCurrentState = AppState.currentState;
afterAll(() =>
  Object.defineProperty(AppState, 'currentState', {
    value: mockCurrentState,
    configurable: true,
    writable: true,
  })
);

beforeEach(() => {
  Object.defineProperty(AppState, 'currentState', {
    value: 'active' as AppStateStatus,
    configurable: true,
    writable: true,
  });
  jest
    .mocked(AppState.addEventListener)
    .mockImplementation((() => ({ remove: () => {} })) as never);
  supabase.auth.getSession.mockResolvedValue({
    data: { session: makeSession() },
    error: null,
  });
});
afterEach(async () => {
  setSyncAuth(null, false);
  await clearSyncData();
});

it('downloads a change missed before the channel was listening', async () => {
  const missed = { ...legDay(), updated_at: NEWER };
  const { requests } = installFetch((request: RecordedRequest) => {
    if (request.method === 'GET') {
      return {
        body: {
          activities: [missed],
          syncTime: NEWER,
          historyComplete: true,
        },
      };
    }
    const { activities } = request.body as { activities: Activity[] };
    return {
      body: {
        synced: activities.length,
        conflicts: [],
        serverActivities: [],
        syncTime: NEWER,
      },
    };
  });
  const store = createTestStore([benchPress()]);
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <Provider store={store}>
      <AuthProvider>{children}</AuthProvider>
    </Provider>
  );
  renderHook(() => useRealtimeSync(true), { wrapper });
  await waitFor(() => expect(channels).toHaveLength(1));

  act(() => {
    channels[0].setStatus('SUBSCRIBED');
    channels[0].emitSystem({ extension: 'postgres_changes', status: 'ok' });
  });

  await waitFor(() =>
    expect(store.getState().activities.data.map(a => a.id)).toEqual([
      'bench',
      'legs',
    ])
  );
  expect(store.getState().activities.data[1]).toMatchObject(missed);
  expect(
    requests.some(r => r.method === 'GET' && r.url.endsWith('/api/activities'))
  ).toBe(true);
});
