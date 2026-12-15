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
// own fetch mock; anything else fails immediately.
const unexpectedFetch = jest.fn((input: unknown) =>
  Promise.reject(new Error(`Unexpected network request in test: ${input}`))
);

beforeEach(() => {
  resetSupabaseMock();
  globalThis.fetch = unexpectedFetch as unknown as typeof fetch;
});
