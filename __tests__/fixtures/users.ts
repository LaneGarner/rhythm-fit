import type { AuthError, Session, User } from '@supabase/supabase-js';

export const TEST_EMAIL = 'athlete@example.test';
export const TEST_PASSWORD = 'correct-horse-battery';

export const testUser: User = {
  id: 'user-1',
  email: TEST_EMAIL,
  app_metadata: {},
  user_metadata: {},
  aud: 'authenticated',
  created_at: '2026-01-01T00:00:00.000Z',
};

export function makeSession(overrides: Partial<Session> = {}): Session {
  return {
    access_token: 'access-token-1',
    refresh_token: 'refresh-token-1',
    expires_in: 3600,
    token_type: 'bearer',
    user: testUser,
    ...overrides,
  };
}

export function makeAuthError(message: string): AuthError {
  // Only the shape the app reads (message/name/status) matters here.
  return Object.assign(new Error(message), {
    name: 'AuthApiError',
    status: 400,
    code: 'invalid_credentials',
    __isAuthError: true,
  }) as unknown as AuthError;
}
