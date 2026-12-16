import type { AuthChangeEvent, Session } from '@supabase/supabase-js';

// Stand-in for lib/supabase.ts. jest.setup.ts maps the real module to this one
// so no test can create a real client or reach the network.
type AuthListener = (event: AuthChangeEvent, session: Session | null) => void;

const listeners = new Set<AuthListener>();
export const unsubscribe = jest.fn();

export type ChannelStatus =
  | 'SUBSCRIBED'
  | 'CHANNEL_ERROR'
  | 'TIMED_OUT'
  | 'CLOSED';

export interface ChannelBinding {
  type: string;
  filter: { event: string; schema: string; table: string; filter?: string };
  callback: (payload: unknown) => void;
}

/** A Realtime channel that records its listeners and lets a test drive it. */
export interface FakeChannel {
  topic: string;
  bindings: ChannelBinding[];
  on: jest.Mock;
  subscribe: jest.Mock;
  /** Reports a subscribe status to the app, as the Realtime server would. */
  setStatus: (status: ChannelStatus) => void;
  /** Delivers a postgres change to every listener for that table and event. */
  emit: (
    table: string,
    eventType: 'INSERT' | 'UPDATE',
    record: Record<string, unknown>
  ) => void;
  /** Delivers a `system` message, as the server sends once postgres_changes
   * is set up for the join. */
  emitSystem: (payload: Record<string, unknown>) => void;
}

/** Every channel the app created, oldest first. */
export const channels: FakeChannel[] = [];

function createFakeChannel(topic: string): FakeChannel {
  let statusCallback: ((status: ChannelStatus) => void) | undefined;
  const channel: FakeChannel = {
    topic,
    bindings: [] as ChannelBinding[],
    on: jest.fn(
      (
        type: string,
        filter: ChannelBinding['filter'],
        callback: ChannelBinding['callback']
      ) => {
        channel.bindings.push({ type, filter, callback });
        return channel;
      }
    ),
    subscribe: jest.fn((callback?: (status: ChannelStatus) => void) => {
      statusCallback = callback;
      return channel;
    }),
    setStatus: (status: ChannelStatus) => statusCallback?.(status),
    emit: (
      table: string,
      eventType: 'INSERT' | 'UPDATE',
      record: Record<string, unknown>
    ) => {
      for (const binding of channel.bindings) {
        if (
          binding.type === 'postgres_changes' &&
          binding.filter.table === table &&
          binding.filter.event === eventType
        ) {
          binding.callback({
            schema: 'public',
            table,
            commit_timestamp: '2026-03-05T09:30:00Z',
            eventType,
            new: record,
            old: {},
            errors: null,
          });
        }
      }
    },
    emitSystem: (payload: Record<string, unknown>) => {
      for (const binding of channel.bindings) {
        if (binding.type === 'system') binding.callback(payload);
      }
    },
  };
  channels.push(channel);
  return channel;
}

export const supabase = {
  auth: {
    getSession: jest.fn(),
    onAuthStateChange: jest.fn(),
    signUp: jest.fn(),
    signInWithPassword: jest.fn(),
    signOut: jest.fn(),
    resetPasswordForEmail: jest.fn(),
  },
  channel: jest.fn(),
  removeChannel: jest.fn(),
  realtime: {
    /** Whether the Realtime socket is open. */
    isConnected: jest.fn(),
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
  channels.length = 0;
  supabase.channel.mockReset().mockImplementation(createFakeChannel);
  supabase.removeChannel.mockReset().mockResolvedValue('ok');
  supabase.realtime.isConnected.mockReset().mockReturnValue(true);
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
