import {
  act,
  render,
  renderHook,
  waitFor,
} from '@testing-library/react-native';
import React from 'react';
import { Text } from 'react-native';
import { isBackendConfigured } from '../../config/api';
import { AuthProvider, useAuth } from '../../context/AuthContext';
import * as syncMiddleware from '../../redux/syncMiddleware';
import {
  makeAuthError,
  makeSession,
  TEST_EMAIL,
  TEST_PASSWORD,
  testUser,
} from '../fixtures/users';
import {
  emitAuthChange,
  isSupabaseConfigured,
  supabase,
  unsubscribe,
} from '../test-utils/supabaseMock';

// Treat the sync backend as configured (unless a test says otherwise) so the
// token handoff is observable.
jest.mock('../../config/api', () => ({
  ...jest.requireActual('../../config/api'),
  isBackendConfigured: jest.fn(() => true),
}));

const auth = supabase.auth;
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <AuthProvider>{children}</AuthProvider>
);
const renderAuth = () => renderHook(() => useAuth(), { wrapper });

let setSyncAuth: jest.SpyInstance;
beforeEach(() => {
  jest.mocked(isBackendConfigured).mockReset().mockReturnValue(true);
  setSyncAuth = jest.spyOn(syncMiddleware, 'setSyncAuth');
});
afterEach(() => {
  setSyncAuth.mockRestore();
  syncMiddleware.setSyncAuth(null, false);
});

describe('session restore', () => {
  it('starts loading, then restores a saved session', async () => {
    const session = makeSession();
    auth.getSession.mockResolvedValue({ data: { session }, error: null });

    const { result } = renderAuth();
    expect(result.current.isLoading).toBe(true);

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.session).toBe(session);
    expect(result.current.user).toEqual(testUser);
    expect(result.current.getAccessToken()).toBe(session.access_token);
    expect(setSyncAuth).toHaveBeenLastCalledWith(session.access_token, true);
  });

  it('finishes loading signed out when no session is saved', async () => {
    const { result } = renderAuth();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.user).toBeNull();
    expect(result.current.getAccessToken()).toBeNull();
    expect(setSyncAuth).toHaveBeenLastCalledWith(null, true);
  });

  it('stops loading and stays signed out when restore fails', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    auth.getSession.mockRejectedValue(new Error('storage corrupted'));

    const { result } = renderAuth();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.session).toBeNull();
    expect(error).toHaveBeenCalledWith(
      'Failed to load initial session:',
      expect.any(Error)
    );
    error.mockRestore();
  });

  it('skips Supabase entirely when it is not configured', async () => {
    isSupabaseConfigured.mockReturnValue(false);
    const { result } = renderAuth();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isConfigured).toBe(false);
    expect(auth.getSession).not.toHaveBeenCalled();
    expect(auth.onAuthStateChange).not.toHaveBeenCalled();
    expect(setSyncAuth).toHaveBeenLastCalledWith(null, false);
  });

  it('hands over the token with sync disabled when the backend is not configured', async () => {
    jest.mocked(isBackendConfigured).mockReturnValue(false);
    const session = makeSession();
    auth.getSession.mockResolvedValue({ data: { session }, error: null });

    const { result } = renderAuth();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isConfigured).toBe(true);
    expect(result.current.getAccessToken()).toBe(session.access_token);
    expect(setSyncAuth).toHaveBeenLastCalledWith(session.access_token, false);
  });

  it('unsubscribes from auth changes on unmount', async () => {
    const { result, unmount } = renderAuth();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});

describe('sign in', () => {
  it('passes credentials to Supabase and adopts the session it emits', async () => {
    const session = makeSession({ access_token: 'fresh-token' });
    auth.signInWithPassword.mockImplementation(async () => {
      emitAuthChange('SIGNED_IN', session);
      return { data: { session, user: session.user }, error: null };
    });

    const { result } = renderAuth();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    let response: Awaited<ReturnType<typeof result.current.signIn>>;
    await act(async () => {
      response = await result.current.signIn(TEST_EMAIL, TEST_PASSWORD);
    });
    expect(auth.signInWithPassword).toHaveBeenCalledWith({
      email: TEST_EMAIL,
      password: TEST_PASSWORD,
    });
    expect(response!.error).toBeNull();
    expect(result.current.user).toEqual(testUser);
    expect(setSyncAuth).toHaveBeenLastCalledWith('fresh-token', true);
  });

  it('returns the error and stays signed out on bad credentials', async () => {
    const failure = makeAuthError('Invalid login credentials');
    auth.signInWithPassword.mockResolvedValue({
      data: { session: null, user: null },
      error: failure,
    });

    const { result } = renderAuth();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    let response: Awaited<ReturnType<typeof result.current.signIn>>;
    await act(async () => {
      response = await result.current.signIn(TEST_EMAIL, 'wrong');
    });
    expect(response!.error).toBe(failure);
    expect(result.current.user).toBeNull();
  });
});

describe('sign up', () => {
  it('creates the account through Supabase and reports success', async () => {
    const { result } = renderAuth();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    let response: Awaited<ReturnType<typeof result.current.signUp>>;
    await act(async () => {
      response = await result.current.signUp(TEST_EMAIL, TEST_PASSWORD);
    });
    expect(auth.signUp).toHaveBeenCalledWith({
      email: TEST_EMAIL,
      password: TEST_PASSWORD,
    });
    expect(response!.error).toBeNull();
  });

  it('returns the Supabase error, for example an existing account', async () => {
    const failure = makeAuthError('User already registered');
    auth.signUp.mockResolvedValue({ data: {}, error: failure });
    const { result } = renderAuth();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    let response: Awaited<ReturnType<typeof result.current.signUp>>;
    await act(async () => {
      response = await result.current.signUp(TEST_EMAIL, TEST_PASSWORD);
    });
    expect(response!.error).toBe(failure);
  });
});

describe('sign out', () => {
  it('clears the user and revokes the sync token', async () => {
    const session = makeSession();
    auth.getSession.mockResolvedValue({ data: { session }, error: null });
    auth.signOut.mockImplementation(async () => {
      emitAuthChange('SIGNED_OUT', null);
      return { error: null };
    });

    const { result } = renderAuth();
    await waitFor(() => expect(result.current.user).not.toBeNull());
    await act(async () => {
      await result.current.signOut();
    });
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(result.current.user).toBeNull();
    expect(result.current.getAccessToken()).toBeNull();
    expect(setSyncAuth).toHaveBeenLastCalledWith(null, true);
  });

  it('propagates a sign-out failure to the caller', async () => {
    auth.signOut.mockRejectedValue(new Error('offline'));
    const { result } = renderAuth();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await expect(result.current.signOut()).rejects.toThrow('offline');
  });

  // supabase-js returns (does not throw) most sign-out errors and then keeps
  // the session. Sign-out has already cleared sync state by then, so sync
  // users need to know the user stayed signed in.
  it('returns a sign-out error, keeps the user, and counts the failure', async () => {
    const session = makeSession();
    auth.getSession.mockResolvedValue({ data: { session }, error: null });
    const error = makeAuthError('Network request failed');
    auth.signOut.mockResolvedValue({ error });

    const { result } = renderAuth();
    await waitFor(() => expect(result.current.user).not.toBeNull());
    expect(result.current.failedSignOuts).toBe(0);
    let returned: unknown;
    await act(async () => {
      returned = await result.current.signOut();
    });
    expect(returned).toEqual({ error });
    expect(result.current.user).toEqual(testUser);
    expect(result.current.failedSignOuts).toBe(1);
  });

  it('counts a thrown sign-out failure too', async () => {
    const session = makeSession();
    auth.getSession.mockResolvedValue({ data: { session }, error: null });
    auth.signOut.mockRejectedValue(new Error('offline'));
    const { result } = renderAuth();
    await waitFor(() => expect(result.current.user).not.toBeNull());
    await act(async () => {
      await expect(result.current.signOut()).rejects.toThrow('offline');
    });
    expect(result.current.failedSignOuts).toBe(1);
  });

  it('does not count a successful sign-out', async () => {
    auth.signOut.mockResolvedValue({ error: null });
    const { result } = renderAuth();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await act(async () => {
      await result.current.signOut();
    });
    expect(result.current.failedSignOuts).toBe(0);
  });
});

describe('password reset and token refresh', () => {
  it('requests a reset email and returns any error', async () => {
    const failure = makeAuthError('Rate limited');
    auth.resetPasswordForEmail.mockResolvedValueOnce({ data: {}, error: null });
    auth.resetPasswordForEmail.mockResolvedValueOnce({
      data: {},
      error: failure,
    });
    const { result } = renderAuth();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await expect(result.current.resetPassword(TEST_EMAIL)).resolves.toEqual({
      error: null,
    });
    await expect(result.current.resetPassword(TEST_EMAIL)).resolves.toEqual({
      error: failure,
    });
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith(TEST_EMAIL);
  });

  it('hands refreshed tokens to the sync middleware', async () => {
    auth.getSession.mockResolvedValue({
      data: { session: makeSession() },
      error: null,
    });
    const { result } = renderAuth();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    act(() =>
      emitAuthChange(
        'TOKEN_REFRESHED',
        makeSession({ access_token: 'rotated' })
      )
    );
    expect(result.current.getAccessToken()).toBe('rotated');
    expect(setSyncAuth).toHaveBeenLastCalledWith('rotated', true);
  });
});

it('useAuth throws outside an AuthProvider', () => {
  const error = jest.spyOn(console, 'error').mockImplementation(() => {});
  const Consumer = () => <Text>{useAuth().user?.email}</Text>;
  expect(() => render(<Consumer />)).toThrow(
    'useAuth must be used within an AuthProvider'
  );
  error.mockRestore();
});
