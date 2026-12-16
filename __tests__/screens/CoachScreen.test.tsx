import AsyncStorage from '@react-native-async-storage/async-storage';
import { NavigationContainer } from '@react-navigation/native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import React from 'react';
import { isBackendConfigured } from '../../config/api';
import { setActivities } from '../../redux/activitySlice';
import { store } from '../../redux/store';
import CoachScreen from '../../screens/CoachScreen';
import {
  getChatSession,
  getChatSessions,
  streamChatMessage,
} from '../../services/chatApi';
import { Activity } from '../../shared/activity';
import { makeActivity, makeSet } from '../fixtures/activities';
import { renderWithStore } from '../test-utils/render';
import { TestStore } from '../test-utils/store';

// Pins the message and command shaping CoachScreen does inline (chat titles,
// conversation window, move candidates, week-boundary context, reply text for
// moves and errors, saved and listed history) before it moves to a shared
// module (#66). The chat API is replaced, so no request leaves the test.

jest.mock('../../redux/store', () => ({
  store: jest.requireActual('../test-utils/store').createTestStore(),
}));
// A stable auth value, as the real provider memoizes its user.
const mockAuth = { user: { id: 'user-1' }, getAccessToken: () => 'token' };
jest.mock('../../context/AuthContext', () => ({
  useAuth: () => mockAuth,
}));
jest.mock('../../context/EntitlementContext', () => ({
  useEntitlements: () => ({
    hasCoachAccess: true,
    refreshEntitlements: jest.fn(),
  }),
}));
jest.mock('../../context/CoachProfileContext', () => ({
  useCoachProfile: () => ({
    coachProfile: null,
    hasCompletedOnboarding: true,
    deferOnboarding: jest.fn(),
  }),
}));
jest.mock('../../config/api', () => ({
  ...jest.requireActual('../../config/api'),
  isBackendConfigured: jest.fn(() => true),
}));
jest.mock('../../services/aiConsentService', () => ({
  hasAIDataConsent: jest.fn(() => Promise.resolve(true)),
}));
jest.mock('../../services/equipmentService', () => ({
  getSavedCoachEquipment: jest.fn(() => Promise.resolve(null)),
}));
jest.mock('../../services/chatApi', () => ({
  ...jest.requireActual('../../services/chatApi'),
  streamChatMessage: jest.fn(() => ({ abort: jest.fn() })),
  getChatSessions: jest.fn(() => Promise.resolve([])),
  getChatSession: jest.fn(() => Promise.resolve({ messages: [] })),
  deleteChatSession: jest.fn(() => Promise.resolve()),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'session-uuid' }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn() }));
// Child surfaces with their own data needs are reduced to what this test uses.
jest.mock('../../screens/coach/CoachDashboard', () => {
  const { Text: T, TouchableOpacity: Button } =
    jest.requireActual('react-native');
  return function MockCoachDashboard(props: { onOpenChat: () => void }) {
    return (
      <Button accessibilityRole="button" onPress={() => props.onOpenChat()}>
        <T>Open chat</T>
      </Button>
    );
  };
});
jest.mock('../../components/coach/RescheduleSheet', () => () => null);
jest.mock('../../components/ChatSuggestions', () => ({
  ChatSuggestions: () => null,
}));
jest.mock('../../components/WorkoutContentWithLinks', () => {
  const { Text: T } = jest.requireActual('react-native');
  return {
    WorkoutContentWithLinks: ({ text }: { text: string }) => <T>{text}</T>,
  };
});

const testStore = store as unknown as TestStore;
const stream = streamChatMessage as jest.Mock;
const sessions = getChatSessions as jest.Mock;
const sessionMessages = getChatSession as jest.Mock;
const backendConfigured = isBackendConfigured as jest.Mock;
// Wednesday; with the default Monday start the week is Dec 28 - Jan 3.
const TODAY = '2026-12-30';

type StreamCall = [
  string,
  { role: string; content: string }[],
  {
    onDone: (
      content: string,
      activities: unknown[],
      resetsAt?: string,
      move?: unknown,
      calendarOperations?: unknown
    ) => void;
    onError: (message: string, code?: string, resetsAt?: string) => void;
    onToken: (text: string) => void;
  },
  {
    activityContext: string;
    moveCandidates: unknown[];
    sessionId: string;
    sessionTitle: string;
    aiDataConsent: boolean;
  },
];
const lastStream = () => stream.mock.calls.slice(-1)[0] as StreamCall;

async function flush() {
  await act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  });
}
async function openChat() {
  renderWithStore(
    <NavigationContainer>
      <CoachScreen
        navigation={{
          navigate: jest.fn(),
          addListener: jest.fn(),
          setParams: jest.fn(),
        }}
        route={{ params: {} }}
      />
    </NavigationContainer>,
    testStore
  );
  await flush();
  fireEvent.press(screen.getByRole('button', { name: 'Open chat' }));
}
async function send(text: string) {
  // Message ids come from Date.now(); keep them distinct.
  act(() => {
    jest.advanceTimersByTime(1000);
  });
  fireEvent.changeText(
    screen.getByPlaceholderText('Ask your AI coach anything...'),
    text
  );
  fireEvent.press(screen.getByRole('button', { name: 'Send message' }));
  await flush();
  return lastStream();
}
async function finish(
  call: StreamCall,
  ...args: Parameters<StreamCall[2]['onDone']>
) {
  act(() => call[2].onDone(...args));
  // The session is saved and history refreshed 100 ms later.
  act(() => {
    jest.advanceTimersByTime(150);
  });
  await flush();
}

beforeEach(async () => {
  jest.useFakeTimers({ now: new Date(`${TODAY}T12:00:00`) });
  backendConfigured.mockReturnValue(true);
  stream.mockClear();
  sessions.mockResolvedValue([]);
  await AsyncStorage.clear();
  testStore.dispatch(setActivities([]));
});
afterEach(() => {
  jest.useRealTimers();
});

describe('sending a message', () => {
  it('sends the welcome and new message as the conversation, titled by the message', async () => {
    await openChat();
    const [token, messages, , options] = await send('  Plan my week  ');
    expect(token).toBe('token');
    expect(messages.map(m => m.role)).toEqual(['assistant', 'user']);
    expect(messages[0].content).toMatch(/^## Welcome to Your AI Fitness Coach/);
    expect(messages[1].content).toBe('Plan my week');
    expect(options).toMatchObject({
      aiDataConsent: true,
      sessionId: 'session-uuid',
      sessionTitle: 'Plan my week',
    });
    expect(screen.getByText('Plan my week')).toBeOnTheScreen();
    expect(screen.getByText('Thinking...')).toBeOnTheScreen();
  });

  it('shortens long titles to 50 characters with an ellipsis', async () => {
    await openChat();
    const text = `${'a'.repeat(47)} bc and then some more words`;
    const [, , , options] = await send(text);
    // 49 characters, trailing space trimmed, then "…".
    expect(options.sessionTitle).toBe(`${'a'.repeat(47)} b…`);
    await finish(lastStream(), 'ok', []);
    const [, , , next] = await send('x'.repeat(50));
    // Later messages keep the first message's title.
    expect(next.sessionTitle).toBe(`${text.slice(0, 49).trimEnd()}…`);
  });

  it('keeps only the last six earlier messages', async () => {
    await openChat();
    for (const n of [1, 2, 3, 4]) {
      await finish(await send(`question ${n}`), `answer ${n}`, []);
    }
    const [, messages] = await send('question 5');
    expect(messages.map(m => `${m.role}:${m.content}`)).toEqual([
      'user:question 2',
      'assistant:answer 2',
      'user:question 3',
      'assistant:answer 3',
      'user:question 4',
      'assistant:answer 4',
      'user:question 5',
    ]);
  });

  it('describes this and next week in the activity context', async () => {
    await openChat();
    const [, , , options] = await send('hello');
    expect(options.activityContext).toContain(
      '\nCalendar week boundaries (inclusive): this week 2026-12-28 through 2027-01-03; next week 2027-01-04 through 2027-01-10.\n'
    );
    expect(options.activityContext).toContain('\nAll-history overview:\n');
    expect(options.activityContext).toContain(
      '\nSaved profile, equipment and schedule access:\n'
    );
  });

  it('offers workouts from two weeks before to five weeks after this week as move candidates', async () => {
    testStore.dispatch(
      setActivities([
        makeActivity('too-early', { date: '2026-12-13' }),
        makeActivity('first-day', {
          name: 'Squat',
          date: '2026-12-14',
          notes: 'not sent',
          sets: [
            makeSet('s1', {
              reps: 5,
              weight: 225,
              completed: true,
              notes: 'x',
            } as never),
          ],
        }),
        makeActivity('last-day', {
          name: 'Ride',
          date: '2027-02-01',
          completed: true,
        }),
        makeActivity('too-late', { date: '2027-02-02' }),
      ])
    );
    await openChat();
    const [, , , options] = await send('move my squat');
    expect(options.moveCandidates).toEqual([
      {
        id: 'first-day',
        date: '2026-12-14',
        name: 'Squat',
        completed: false,
        sets: [
          {
            reps: 5,
            weight: 225,
            time: undefined,
            distance: undefined,
            completed: true,
          },
        ],
      },
      {
        id: 'last-day',
        date: '2027-02-01',
        name: 'Ride',
        completed: true,
        sets: undefined,
      },
    ]);
  });

  it('sends at most 200 move candidates', async () => {
    testStore.dispatch(
      setActivities(
        Array.from({ length: 205 }, (_, i) =>
          makeActivity(`w${i}`, { date: TODAY })
        )
      )
    );
    await openChat();
    const [, , , options] = await send('hello');
    expect(options.moveCandidates).toHaveLength(200);
    expect((options.moveCandidates[199] as Activity).id).toBe('w199');
  });
});

describe('replies', () => {
  it('shows the streamed reply text', async () => {
    await openChat();
    const call = await send('hi');
    act(() => call[2].onToken('Hel'));
    act(() => call[2].onToken('lo'));
    act(() => {
      jest.advanceTimersByTime(100);
    });
    expect(screen.getByText('Hello')).toBeOnTheScreen();
    await finish(call, 'Hello there', []);
    expect(screen.getByText('Hello there')).toBeOnTheScreen();
    expect(screen.queryByText('Thinking...')).toBeNull();
  });

  it('moves a candidate workout and confirms the date', async () => {
    testStore.dispatch(
      setActivities([makeActivity('squat', { name: 'Squat', date: TODAY })])
    );
    await openChat();
    const call = await send('move squat');
    await finish(call, 'ignored', [], undefined, {
      ids: ['squat'],
      date: '2027-01-05',
    });
    expect(
      screen.getByText('Moved your workout to 2027-01-05.')
    ).toBeOnTheScreen();
    expect(testStore.getState().activities.data[0].date).toBe('2027-01-05');
  });

  it('refuses to move a workout that was not offered', async () => {
    testStore.dispatch(
      setActivities([makeActivity('old', { date: '2026-01-01' })])
    );
    await openChat();
    const call = await send('move old');
    await finish(call, 'ignored', [], undefined, {
      ids: ['old'],
      date: '2027-01-05',
    });
    expect(
      screen.getByText(
        "I couldn't move that workout. Check which workout you want to move and try again."
      )
    ).toBeOnTheScreen();
    expect(testStore.getState().activities.data[0].date).toBe('2026-01-01');
  });

  it('explains when calendar changes cannot be prepared', async () => {
    await openChat();
    const call = await send('rearrange');
    await finish(call, 'ignored', [], undefined, undefined, []);
    expect(
      screen.getByText(
        "I couldn't prepare those calendar changes. Check the workouts and dates, then try again."
      )
    ).toBeOnTheScreen();
  });

  it('shows the error message, or a default when there is none', async () => {
    await openChat();
    const first = await send('one');
    act(() => first[2].onError('Server is busy'));
    expect(screen.getByText('Server is busy')).toBeOnTheScreen();
    const second = await send('two');
    act(() => second[2].onError(''));
    expect(
      screen.getByText(
        "Sorry, I'm having trouble connecting right now. Please try again in a moment."
      )
    ).toBeOnTheScreen();
  });

  it('replaces the composer until the monthly limit resets', async () => {
    await openChat();
    const call = await send('one');
    act(() =>
      call[2].onError('Limit reached', 'monthly_limit', '2026-12-31T12:00:00')
    );
    expect(screen.getByText('Monthly Coach limit reached')).toBeOnTheScreen();
    expect(
      screen.queryByPlaceholderText('Ask your AI coach anything...')
    ).toBeNull();
    act(() => {
      jest.advanceTimersByTime(24 * 60 * 60 * 1000);
    });
    expect(screen.queryByText('Monthly Coach limit reached')).toBeNull();
    expect(
      screen.getByPlaceholderText('Ask your AI coach anything...')
    ).toBeOnTheScreen();
  });
});

describe('history', () => {
  const serverSession = (id: string, title: string, updated_at: string) => ({
    id,
    title,
    updated_at,
  });

  it('lists five server sessions with legacy titles completed by an ellipsis', async () => {
    const fifty = 'y'.repeat(50);
    sessions.mockResolvedValue([
      serverSession('s1', 'Short title', '2026-12-29T15:04:00'),
      serverSession('s2', fifty, '2026-12-28T09:00:00'),
      serverSession('s3', `${'z'.repeat(49)}…`, '2026-12-27T09:00:00'),
      serverSession('s4', 'Four', '2026-12-26T09:00:00'),
      serverSession('s5', 'Five', '2026-12-25T09:00:00'),
      serverSession('s6', 'Six', '2026-12-24T09:00:00'),
      serverSession('s7', 'Seven', '2026-12-23T09:00:00'),
    ]);
    await openChat();
    fireEvent.press(screen.getByRole('tab', { name: 'History' }));
    expect(screen.getByText('Short title')).toBeOnTheScreen();
    expect(screen.getByText('Dec 29, 2026 3:04 PM')).toBeOnTheScreen();
    // A server title of exactly 50 characters is a truncated legacy preview.
    expect(screen.getByText(`${fifty}…`)).toBeOnTheScreen();
    expect(screen.getByText(`${'z'.repeat(49)}…`)).toBeOnTheScreen();
    expect(screen.getAllByText('0 messages')).toHaveLength(5);
    expect(screen.queryByText('Six')).toBeNull();
    fireEvent.press(
      screen.getByRole('button', { name: 'Show 2 more sessions' })
    );
    expect(screen.getByText('Seven')).toBeOnTheScreen();
    expect(
      screen.getByRole('button', { name: 'Show fewer sessions' })
    ).toBeOnTheScreen();
  });

  it('saves the session locally under the first message title', async () => {
    await openChat();
    await finish(await send('question 1'), 'answer 1', []);
    // The save runs with the messages from when Send was pressed, so the
    // first exchange (only the welcome at that point) saves nothing.
    expect(await AsyncStorage.getItem('chat_history_user-1')).toBeNull();
    await finish(await send('question 2'), 'answer 2', []);
    const saved = JSON.parse(
      (await AsyncStorage.getItem('chat_history_user-1')) as string
    );
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ id: 'session-uuid', title: 'question 1' });
    expect(
      saved[0].messages.map((m: { type: string; text: string }) =>
        m.type === 'bot' && m.text.startsWith('## Welcome')
          ? 'bot:welcome'
          : `${m.type}:${m.text}`
      )
    ).toEqual(['bot:welcome', 'user:question 1', 'bot:answer 1']);
  });

  it('opens a server session with its messages mapped to chat bubbles', async () => {
    sessions.mockResolvedValue([
      { id: 's1', title: 'Old chat', updated_at: '2026-12-29T15:04:00' },
      { id: 's2', title: 'Empty chat', updated_at: '2026-12-28T15:04:00' },
    ]);
    sessionMessages.mockResolvedValueOnce({
      messages: [
        { role: 'user', content: 'Earlier question' },
        { role: 'assistant', content: 'Earlier answer' },
      ],
    });
    await openChat();
    fireEvent.press(screen.getByRole('tab', { name: 'History' }));
    fireEvent.press(screen.getByText('Old chat'));
    await flush();
    expect(sessionMessages).toHaveBeenLastCalledWith('token', 's1');
    expect(
      screen.getByRole('tab', { name: 'Chat', selected: true })
    ).toBeOnTheScreen();
    expect(screen.getByText('Earlier question')).toBeOnTheScreen();
    expect(screen.getByText('Earlier answer')).toBeOnTheScreen();
    // Later messages continue that session.
    const [, messages, , options] = await send('Follow up');
    expect(options.sessionId).toBe('s1');
    // The title comes from the second message. In a fresh chat that is the
    // first user message (after the welcome); in a reloaded server session
    // it is the first reply.
    expect(options.sessionTitle).toBe('Earlier answer');
    expect(messages.map(m => `${m.role}:${m.content}`)).toEqual([
      'user:Earlier question',
      'assistant:Earlier answer',
      'user:Follow up',
    ]);
  });

  it('shows a short welcome for a server session with no messages', async () => {
    sessions.mockResolvedValue([
      { id: 's2', title: 'Empty chat', updated_at: '2026-12-28T15:04:00' },
    ]);
    sessionMessages.mockResolvedValueOnce({ messages: [] });
    await openChat();
    fireEvent.press(screen.getByRole('tab', { name: 'History' }));
    fireEvent.press(screen.getByText('Empty chat'));
    await flush();
    expect(
      screen.getByText(
        "## Welcome to Your AI Fitness Coach\n\nI'm here to help you **crush your fitness goals** and build the best version of yourself."
      )
    ).toBeOnTheScreen();
  });

  it('shows the empty state', async () => {
    await openChat();
    fireEvent.press(screen.getByRole('tab', { name: 'History' }));
    expect(screen.getByText('No chat history')).toBeOnTheScreen();
  });

  describe('without a configured backend', () => {
    beforeEach(() => backendConfigured.mockReturnValue(false));

    it('answers with the configuration message instead of calling the coach', async () => {
      await openChat();
      act(() => {
        jest.advanceTimersByTime(1000);
      });
      fireEvent.changeText(
        screen.getByPlaceholderText('Ask your AI coach anything...'),
        'first question'
      );
      fireEvent.press(screen.getByRole('button', { name: 'Send message' }));
      await flush();
      expect(
        screen.getByText(
          'The coach and sync server is not configured for this build.'
        )
      ).toBeOnTheScreen();
      expect(stream).not.toHaveBeenCalled();
    });

    it('titles saved local sessions, adding an ellipsis only to legacy previews', async () => {
      const fifty = 'q'.repeat(50);
      const local = [
        {
          id: 'legacy',
          title: fifty,
          messages: [{ type: 'user', text: `${fifty} and more` }],
          timestamp: '2026-12-29T15:04:00',
        },
        {
          id: 'exact',
          title: 'r'.repeat(50),
          messages: [{ type: 'user', text: 'r'.repeat(50) }],
          timestamp: '2026-12-28T15:04:00',
        },
      ];
      await AsyncStorage.setItem('chat_history_user-1', JSON.stringify(local));
      await openChat();
      fireEvent.press(screen.getByRole('tab', { name: 'History' }));
      expect(screen.getByText(`${fifty}…`)).toBeOnTheScreen();
      expect(screen.getByText('r'.repeat(50))).toBeOnTheScreen();
      expect(screen.getAllByText('1 messages')).toHaveLength(2);
    });
  });
});
