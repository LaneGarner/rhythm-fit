import type { AuthChangeEvent, Session } from '@supabase/supabase-js';

// Stand-in for lib/supabase.ts. jest.setup.ts maps the real module to this one
// so no test can create a real client or reach the network.
type AuthListener = (event: AuthChangeEvent, session: Session | null) => void;

const listeners = new Set<AuthListener>();
export const unsubscribe = jest.fn();

export const supabase = {
  auth: {
    getSession: jest.fn(),
    onAuthStateChange: jest.fn(),
    signUp: jest.fn(),
    signInWithPassword: jest.fn(),
    signOut: jest.fn(),
    resetPasswordForEmail: jest.fn(),
  },
};

export const isSupabaseConfigured = jest.fn(() => true);

/** Simulates Supabase notifying subscribers of a sign-in/out/refresh. */
export function emitAuthChange(
  event: AuthChangeEvent,
  session: Session | null
) {
  listeners.forEach(listener => listener(event, session));
}

export function resetSupabaseMock() {
  listeners.clear();
  unsubscribe.mockReset();
  isSupabaseConfigured.mockReset().mockReturnValue(true);
  const { auth } = supabase;
  auth.getSession
    .mockReset()
    .mockResolvedValue({ data: { session: null }, error: null });
  auth.onAuthStateChange.mockReset().mockImplementation(callback => {
    listeners.add(callback);
    return {
      data: {
        subscription: {
          unsubscribe: () => {
            listeners.delete(callback);
            unsubscribe();
          },
        },
      },
    };
  });
  auth.signUp.mockReset().mockResolvedValue({ data: {}, error: null });
  auth.signInWithPassword
    .mockReset()
    .mockResolvedValue({ data: {}, error: null });
  auth.signOut.mockReset().mockResolvedValue({ error: null });
  auth.resetPasswordForEmail
    .mockReset()
    .mockResolvedValue({ data: {}, error: null });
}

resetSupabaseMock();
