// Pure Coach chat helpers used by screens/CoachScreen.tsx: titles, history
// entries, the conversation window and the calendar context sent to the
// backend.

import type { Dayjs } from 'dayjs';
import { Activity } from './activity';

export const CHAT_TITLE_LIMIT = 50;

/** Messages sent with each request: the last few user and bot turns. */
export const CONVERSATION_WINDOW = 6;

export interface ChatMessage {
  id: string;
  type: string;
  text: string;
  timestamp: Date;
}

export interface ChatSession {
  id: string;
  title: string;
  messages: ChatMessage[];
  timestamp: Date;
}

export function chatHistoryStorageKey(userId?: string | null): string {
  return `chat_history_${userId || 'anonymous'}`;
}

/** Titles longer than the limit are cut and end with "…". */
export function makeChatTitle(text: string): string {
  return text.length > CHAT_TITLE_LIMIT
    ? `${text.slice(0, CHAT_TITLE_LIMIT - 1).trimEnd()}…`
    : text;
}

/**
 * Older sessions saved a bare 50-character preview as the title. Show those
 * with "…" when the first user message (if known) continues past it.
 */
export function formatHistoryTitle(session: {
  title: string;
  messages: { type: string; text: string }[];
}): string {
  const title = session.title;
  if (title.length !== CHAT_TITLE_LIMIT || title.endsWith('…')) return title;

  const firstMessage = session.messages.find(
    message => message.type === 'user'
  );
  const isLegacyPreview = firstMessage
    ? firstMessage.text.startsWith(title) &&
      firstMessage.text.length > title.length
    : true;
  return isLegacyPreview ? `${title.trimEnd()}…` : title;
}

/** A server session summary as a history entry; messages load on demand. */
export function toHistoryEntry(session: {
  id: string;
  title: string;
  updated_at: string;
}): ChatSession {
  return {
    id: session.id,
    title: session.title,
    messages: [],
    timestamp: new Date(session.updated_at),
  };
}

/** Put `session` first, replacing any entry with the same id. */
export function upsertChatSession(
  history: ChatSession[],
  session: ChatSession
): ChatSession[] {
  return [session, ...history.filter(s => s.id !== session.id)];
}

/** Title for a saved session: its first user message, if any. */
export function savedSessionTitle(messages: { type: string; text: string }[]) {
  const firstUserMessage = messages.find(m => m.type === 'user');
  return firstUserMessage
    ? makeChatTitle(firstUserMessage.text)
    : 'Chat Session';
}

/**
 * Title sent with a request. The first exchange uses the new input; later
 * ones use `messages[1]`, which in a reloaded server session is the first
 * assistant reply.
 */
export function requestSessionTitle(
  messages: { text: string }[],
  input: string
): string {
  return messages.length === 1
    ? makeChatTitle(input)
    : makeChatTitle(messages[1]?.text || 'Chat Session');
}

/** Server messages as chat bubbles; ids are `<sessionId>-<index>`. */
export function fromServerMessages(
  sessionId: string,
  messages: { role: string; content: string }[]
): ChatMessage[] {
  return messages.map((m, idx) => ({
    id: `${sessionId}-${idx}`,
    type: m.role === 'user' ? ('user' as const) : ('bot' as const),
    text: m.content,
    timestamp: new Date(),
  }));
}

/** The latest user and bot turns as chat-completion roles. */
export function toConversationHistory(
  messages: { type: string; text: string }[]
) {
  return messages
    .filter(m => m.type === 'user' || m.type === 'bot')
    .slice(-CONVERSATION_WINDOW)
    .map(m => {
      if (m.type === 'user') {
        return { role: 'user' as const, content: m.text };
      } else {
        return { role: 'assistant' as const, content: m.text };
      }
    });
}

/**
 * Workouts the coach may move: from two weeks before `weekStart` to five
 * weeks after, at most 200, with only the fields the backend needs.
 */
export function buildMoveCandidates(activities: Activity[], weekStart: Dayjs) {
  return activities
    .filter(
      activity =>
        activity.date >= weekStart.subtract(2, 'week').format('YYYY-MM-DD') &&
        activity.date <= weekStart.add(5, 'week').format('YYYY-MM-DD')
    )
    .slice(0, 200)
    .map(({ id, date, name, completed, sets }) => ({
      id,
      date,
      name,
      completed,
      sets: sets?.map(({ reps, weight, time, distance, completed }) => ({
        reps,
        weight,
        time,
        distance,
        completed,
      })),
    }));
}

/**
 * Ids of live activities that still match the snapshot the coach saw, and
 * the move candidates among them.
 */
export function getUnchangedCalendarIds(
  live: Activity[],
  snapshot: { id: string }[],
  candidateIds: Iterable<string>
) {
  const original = new Map(snapshot.map(activity => [activity.id, activity]));
  const unchangedIds = new Set(
    live
      .filter(
        activity =>
          activity === original.get(activity.id) ||
          JSON.stringify(activity) ===
            JSON.stringify(original.get(activity.id))
      )
      .map(activity => activity.id)
  );
  const currentIds = new Set(
    [...candidateIds].filter(id => unchangedIds.has(id))
  );
  return { unchangedIds, currentIds };
}

/** Context line that tells the coach which dates "this/next week" mean. */
export function formatWeekBoundaries(weekStart: Dayjs): string {
  return `\nCalendar week boundaries (inclusive): this week ${weekStart.format('YYYY-MM-DD')} through ${weekStart.add(6, 'day').format('YYYY-MM-DD')}; next week ${weekStart.add(7, 'day').format('YYYY-MM-DD')} through ${weekStart.add(13, 'day').format('YYYY-MM-DD')}.\n`;
}

/**
 * History left after a partial clear: local entries whose delete failed, then
 * any other failed server sessions not already listed.
 */
export function keepFailedSessions(
  history: ChatSession[],
  serverSessions: { id: string; title: string; updated_at: string }[],
  failedIds: Set<string>
): ChatSession[] {
  const remaining = history.filter(session => failedIds.has(session.id));
  const remainingIds = new Set(remaining.map(session => session.id));
  for (const session of serverSessions) {
    if (failedIds.has(session.id) && !remainingIds.has(session.id)) {
      remaining.push(toHistoryEntry(session));
    }
  }
  return remaining;
}
