import AsyncStorage from '@react-native-async-storage/async-storage';
import { resetSupabaseMock } from '../test-utils/supabaseMock';

// Official AsyncStorage in-memory mock.
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual(
    '@react-native-async-storage/async-storage/jest/async-storage-mock'
  )
);

// The app's Supabase client is replaced by a controllable fake.
jest.mock('../../lib/supabase', () =>
  jest.requireActual('../test-utils/supabaseMock')
);

// Fail loudly if anything tries to build a real Supabase client.
jest.mock('@supabase/supabase-js', () => ({
  createClient: () => {
    throw new Error('Tests must not create a real Supabase client');
  },
}));

// Reanimated 4 / Worklets ship official Jest mocks for their native parts.
jest.mock('react-native-worklets', () =>
  jest.requireActual('react-native-worklets/lib/module/mock')
);
jest.mock('react-native-reanimated', () => {
  const mock = jest.requireActual('react-native-reanimated/mock');
  // The official mock leaves out this OS-preference hook.
  return { ...mock, useReducedMotion: () => false };
});

// Official safe-area mock (fixed insets and frame).
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default
);

// Native-only Expo modules used by screens and contexts.
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  selectionAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: {
    Success: 'success',
    Warning: 'warning',
    Error: 'error',
  },
}));
jest.mock('expo-notifications', () => ({
  getPermissionsAsync: jest.fn(() => Promise.resolve({ status: 'denied' })),
  requestPermissionsAsync: jest.fn(() => Promise.resolve({ status: 'denied' })),
  scheduleNotificationAsync: jest.fn(() => Promise.resolve('notification-id')),
  cancelScheduledNotificationAsync: jest.fn(() => Promise.resolve()),
  getAllScheduledNotificationsAsync: jest.fn(() => Promise.resolve([])),
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(() => Promise.resolve(null)),
  AndroidImportance: { HIGH: 4, DEFAULT: 3 },
  AndroidNotificationPriority: { HIGH: 'high', DEFAULT: 'default' },
  PermissionStatus: {
    GRANTED: 'granted',
    DENIED: 'denied',
    UNDETERMINED: 'undetermined',
  },
  SchedulableTriggerInputTypes: { DATE: 'date', TIME_INTERVAL: 'timeInterval' },
}));

// No test may reach a real backend. Suites that exercise HTTP install their
// own fetch mock (test-utils/fetch.ts); anything else rejects immediately,
// and the afterEach below fails the test even if the code under test
// swallowed that rejection. Late calls (after afterEach) fail the file in
// afterAll. Only fetch is guarded; XMLHttpRequest is not.
let unexpectedFetch: jest.Mock | undefined;
const lateUnexpectedFetchUrls: string[] = [];

// Returns the URLs the current guard has seen since the last call, then
// forgets them so each call is reported once.
function takeUnexpectedFetchUrls(): string[] {
  if (!unexpectedFetch) return [];
  const urls = unexpectedFetch.mock.calls.map(([input]) => String(input));
  unexpectedFetch.mockClear();
  return urls;
}

// restoreMocks (jest.config.js) only restores jest.spyOn spies. The
// AsyncStorage mock's methods are plain jest.fn()s, so a leftover
// mockRejectedValueOnce or mockImplementation would leak into the next test.
// Reset each one to its original in-memory implementation before every test.
const asyncStorageMocks = Object.values(AsyncStorage)
  .filter(jest.isMockFunction)
  .map(mock => ({ mock, original: mock.getMockImplementation() }));

beforeEach(() => {
  resetSupabaseMock();
  asyncStorageMocks.forEach(({ mock, original }) => {
    mock.mockReset();
    if (original) mock.mockImplementation(original);
  });
  // Calls the previous test's guard saw after its afterEach ran.
  lateUnexpectedFetchUrls.push(...takeUnexpectedFetchUrls());
  unexpectedFetch = jest.fn((input: unknown) =>
    Promise.reject(new Error(`Unexpected network request in test: ${input}`))
  );
  globalThis.fetch = unexpectedFetch as unknown as typeof fetch;
});

afterEach(() => {
  const urls = takeUnexpectedFetchUrls();
  if (urls.length > 0) {
    throw new Error(
      `Test made ${urls.length} unexpected network request(s): ${urls.join(', ')}`
    );
  }
});

// A timer or promise can still call fetch after its test's afterEach ran.
// Those late calls land on the same guard (it stays installed until the next
// beforeEach replaces it), so collect them there and fail the file here.
afterAll(() => {
  const urls = [...lateUnexpectedFetchUrls, ...takeUnexpectedFetchUrls()];
  if (urls.length > 0) {
    throw new Error(
      `Test file made ${urls.length} unexpected network request(s) after a test finished: ${urls.join(', ')}`
    );
  }
});
