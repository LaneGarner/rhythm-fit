const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const dayjs = require('dayjs');
const load = require('./helpers/loadTs.cjs')();
const c = load(path.resolve(__dirname, '../shared/coachChat.ts'));

const msg = (type, text) => ({ type, text });
const entry = (id, title = id) => ({
  id,
  title,
  messages: [],
  timestamp: new Date(0),
});

test('storage key falls back to anonymous', () => {
  assert.equal(c.chatHistoryStorageKey('u1'), 'chat_history_u1');
  assert.equal(c.chatHistoryStorageKey(null), 'chat_history_anonymous');
  assert.equal(c.chatHistoryStorageKey(), 'chat_history_anonymous');
  assert.equal(c.chatHistoryStorageKey(''), 'chat_history_anonymous');
});

test('makeChatTitle cuts past 50 characters and ends with "…"', () => {
  const fifty = 'x'.repeat(50);
  assert.equal(c.makeChatTitle(fifty), fifty);
  assert.equal(c.makeChatTitle(''), '');
  const cut = c.makeChatTitle('y'.repeat(51));
  assert.equal(cut, 'y'.repeat(49) + '…');
  assert.equal(cut.length, 50);
  // Trailing spaces before the cut are trimmed.
  assert.equal(
    c.makeChatTitle('a'.repeat(46) + '   ' + 'b'.repeat(10)),
    'a'.repeat(46) + '…'
  );
});

test('formatHistoryTitle marks legacy 50-character previews', () => {
  const preview = 'p'.repeat(49) + ' ';
  assert.equal(c.formatHistoryTitle({ title: 'Short', messages: [] }), 'Short');
  const marked = 'q'.repeat(49) + '…';
  assert.equal(c.formatHistoryTitle({ title: marked, messages: [] }), marked);
  // Messages not loaded yet: assume a legacy preview.
  assert.equal(
    c.formatHistoryTitle({ title: preview, messages: [] }),
    'p'.repeat(49) + '…'
  );
  assert.equal(
    c.formatHistoryTitle({
      title: preview,
      messages: [msg('bot', 'hi'), msg('user', preview + 'more')],
    }),
    'p'.repeat(49) + '…'
  );
  // The first user message is exactly the title: not a preview.
  assert.equal(
    c.formatHistoryTitle({ title: preview, messages: [msg('user', preview)] }),
    preview
  );
  // A different first message: keep the title.
  assert.equal(
    c.formatHistoryTitle({
      title: preview,
      messages: [msg('user', 'something else entirely')],
    }),
    preview
  );
});

test('history entries and upsert', () => {
  const e = c.toHistoryEntry({
    id: 's1',
    title: 'Plan',
    updated_at: '2026-11-07T10:00:00.000Z',
  });
  assert.deepEqual(e, {
    id: 's1',
    title: 'Plan',
    messages: [],
    timestamp: new Date('2026-11-07T10:00:00.000Z'),
  });
  const history = [entry('a'), entry('b'), entry('c')];
  const updated = entry('b', 'new');
  const next = c.upsertChatSession(history, updated);
  assert.deepEqual(
    next.map(s => s.id),
    ['b', 'a', 'c']
  );
  assert.equal(next[0], updated);
  assert.equal(history.length, 3, 'history is not mutated');
  assert.deepEqual(
    c.upsertChatSession(history, entry('d')).map(s => s.id),
    ['d', 'a', 'b', 'c']
  );
});

test('savedSessionTitle uses the first user message', () => {
  assert.equal(
    c.savedSessionTitle([msg('bot', 'Hello'), msg('user', 'Leg day?')]),
    'Leg day?'
  );
  assert.equal(
    c.savedSessionTitle([msg('user', 'z'.repeat(60))]),
    'z'.repeat(49) + '…'
  );
  assert.equal(c.savedSessionTitle([msg('bot', 'Hello')]), 'Chat Session');
  assert.equal(c.savedSessionTitle([]), 'Chat Session');
});

test('requestSessionTitle: input first, then messages[1]', () => {
  assert.equal(
    c.requestSessionTitle([{ text: 'Welcome' }], 'Plan my week'),
    'Plan my week'
  );
  assert.equal(
    c.requestSessionTitle([{ text: 'Welcome' }], 'w'.repeat(70)),
    'w'.repeat(49) + '…'
  );
  assert.equal(
    c.requestSessionTitle(
      [{ text: 'Welcome' }, { text: 'Plan my week' }, { text: 'Sure' }],
      'And next week?'
    ),
    'Plan my week'
  );
  assert.equal(
    c.requestSessionTitle([{ text: 'a' }, { text: '' }], 'later'),
    'Chat Session'
  );
  // An empty conversation has no messages[1].
  assert.equal(c.requestSessionTitle([], 'first'), 'Chat Session');
});

test('fromServerMessages maps roles and ids', () => {
  const out = c.fromServerMessages('s1', [
    { role: 'user', content: 'hi' },
    { role: 'assistant', content: 'hello' },
    { role: 'system', content: 'note' },
  ]);
  assert.deepEqual(
    out.map(m => [m.id, m.type, m.text]),
    [
      ['s1-0', 'user', 'hi'],
      ['s1-1', 'bot', 'hello'],
      ['s1-2', 'bot', 'note'],
    ]
  );
  assert.ok(out.every(m => m.timestamp instanceof Date));
});

test('conversation history keeps the last 6 user and bot turns', () => {
  assert.equal(c.CONVERSATION_WINDOW, 6);
  const messages = [msg('system', 'sys')];
  for (let i = 1; i <= 8; i++)
    messages.push(msg(i % 2 ? 'user' : 'bot', `m${i}`));
  messages.push(msg('error', 'oops'));
  const history = c.toConversationHistory(messages);
  assert.deepEqual(history, [
    { role: 'user', content: 'm3' },
    { role: 'assistant', content: 'm4' },
    { role: 'user', content: 'm5' },
    { role: 'assistant', content: 'm6' },
    { role: 'user', content: 'm7' },
    { role: 'assistant', content: 'm8' },
  ]);
  assert.deepEqual(c.toConversationHistory([msg('user', 'only')]), [
    { role: 'user', content: 'only' },
  ]);
  assert.deepEqual(c.toConversationHistory([]), []);
});

test('move candidates: inclusive window, 200 cap, backend fields only', () => {
  const weekStart = dayjs('2026-11-02');
  const act = (id, date) => ({
    id,
    date,
    name: id,
    type: 'weight-training',
    completed: false,
    notes: 'private',
    order: 3,
    sets: [
      {
        id: 'set',
        reps: 5,
        weight: 100,
        time: 0,
        distance: 0,
        completed: true,
      },
    ],
  });
  const out = c.buildMoveCandidates(
    [
      act('before', '2026-10-18'),
      act('first', '2026-10-19'),
      act('last', '2026-12-07'),
      act('after', '2026-12-08'),
      { ...act('nosets', '2026-11-03'), sets: undefined },
    ],
    weekStart
  );
  assert.deepEqual(
    out.map(a => a.id),
    ['first', 'last', 'nosets']
  );
  assert.deepEqual(out[0], {
    id: 'first',
    date: '2026-10-19',
    name: 'first',
    completed: false,
    sets: [{ reps: 5, weight: 100, time: 0, distance: 0, completed: true }],
  });
  assert.equal(out[2].sets, undefined);

  const many = [];
  for (let i = 0; i < 250; i++) many.push(act(`a${i}`, '2026-11-04'));
  const capped = c.buildMoveCandidates(many, weekStart);
  assert.equal(capped.length, 200);
  assert.equal(capped[0].id, 'a0');
  assert.equal(capped[199].id, 'a199');
});

test('getUnchangedCalendarIds compares live activities with the snapshot', () => {
  const same = { id: 'same', date: '2026-11-03' };
  const equal = { id: 'equal', date: '2026-11-03' };
  const changed = { id: 'changed', date: '2026-11-03' };
  const added = { id: 'added', date: '2026-11-03' };
  const snapshot = [
    same,
    { id: 'equal', date: '2026-11-03' },
    { id: 'changed', date: '2026-11-04' },
    { id: 'deleted', date: '2026-11-05' },
  ];
  const { unchangedIds, currentIds } = c.getUnchangedCalendarIds(
    [same, equal, changed, added],
    snapshot,
    new Set(['same', 'changed', 'deleted', 'added'])
  );
  assert.deepEqual([...unchangedIds], ['same', 'equal']);
  assert.deepEqual([...currentIds], ['same']);
});

test('formatWeekBoundaries names this week and next week', () => {
  assert.equal(
    c.formatWeekBoundaries(dayjs('2026-12-28')),
    '\nCalendar week boundaries (inclusive): this week 2026-12-28 through 2027-01-03; next week 2027-01-04 through 2027-01-10.\n'
  );
});

test('keepFailedSessions keeps local order, then adds failed server sessions', () => {
  const history = [entry('a'), entry('b'), entry('c')];
  const server = [
    { id: 'x', title: 'X', updated_at: '2026-11-07T00:00:00.000Z' },
    { id: 'b', title: 'B server', updated_at: '2026-11-07T00:00:00.000Z' },
    { id: 'y', title: 'Y', updated_at: '2026-11-08T00:00:00.000Z' },
    { id: 'ok', title: 'OK', updated_at: '2026-11-08T00:00:00.000Z' },
  ];
  const out = c.keepFailedSessions(
    history,
    server,
    new Set(['c', 'b', 'x', 'y'])
  );
  assert.deepEqual(
    out.map(s => s.id),
    ['b', 'c', 'x', 'y']
  );
  assert.equal(out[0], history[1], 'local entry wins over server copy');
  assert.equal(out[2].title, 'X');
  assert.deepEqual(out[2].messages, []);
  assert.deepEqual(c.keepFailedSessions(history, server, new Set()), []);
  // Duplicates within the server list are not collapsed (current behavior).
  assert.deepEqual(
    c
      .keepFailedSessions([], [server[0], server[0]], new Set(['x']))
      .map(s => s.id),
    ['x', 'x']
  );
});
