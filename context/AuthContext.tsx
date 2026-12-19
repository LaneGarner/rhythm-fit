import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
} from 'react';
import { Session, User, AuthError } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { setSyncAuth } from '../redux/syncMiddleware';
import { isBackendConfigured } from '../config/api';

interface AuthState {
  user: User | null;
  session: Session | null;
  isLoading: boolean;
  isConfigured: boolean;
}

interface AuthContextType extends AuthState {
  signUp: (
    email: string,
    password: string
  ) => Promise<{ error: AuthError | null }>;
  signIn: (
    email: string,
    password: string
  ) => Promise<{ error: AuthError | null }>;
  signOut: () => Promise<{ error: AuthError | null }>;
  resetPassword: (email: string) => Promise<{ error: AuthError | null }>;
  getAccessToken: () => string | null;
  /**
   * Sign-out attempts that failed and left the user signed in. Sign-out
   * clears local sync state first, so sync restarts when this changes.
   */
  failedSignOuts: number;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>({
    user: null,
    session: null,
    isLoading: true,
    isConfigured: isSupabaseConfigured(),
  });

  useEffect(() => {
    if (!state.isConfigured) {
      setState(prev => ({ ...prev, isLoading: false }));
      return;
    }

    // Get initial session
    supabase.auth
      .getSession()
      .then(({ data: { session } }) => {
        setState(prev => ({
          ...prev,
          session,
          user: session?.user ?? null,
          isLoading: false,
        }));
      })
      .catch(error => {
        console.error('Failed to load initial session:', error);
        setState(prev => ({
          ...prev,
          isLoading: false,
        }));
      });

    // Listen for auth changes
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setState(prev => ({
        ...prev,
        session,
        user: session?.user ?? null,
      }));
    });

    return () => subscription.unsubscribe();
  }, [state.isConfigured]);

  // Update sync middleware auth when session changes
  useEffect(() => {
    const token = state.session?.access_token ?? null;
    const configured = state.isConfigured && isBackendConfigured();
    setSyncAuth(token, configured);
  }, [state.session, state.isConfigured]);

  const signUp = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signUp({
      email,
      password,
    });
    return { error };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    return { error };
  }, []);

  const [failedSignOuts, setFailedSignOuts] = useState(0);
  const signOut = useCallback(async () => {
    try {
      // supabase-js keeps the session when it returns most errors.
      const { error } = await supabase.auth.signOut();
      if (error) setFailedSignOuts(count => count + 1);
      return { error };
    } catch (err) {
      setFailedSignOuts(count => count + 1);
      throw err;
    }
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email);
    return { error };
  }, []);

  const getAccessToken = useCallback(() => {
    return state.session?.access_token ?? null;
  }, [state.session]);

  const value: AuthContextType = {
    ...state,
    signUp,
    signIn,
    signOut,
    resetPassword,
    getAccessToken,
    failedSignOuts,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
