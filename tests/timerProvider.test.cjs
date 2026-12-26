const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function harness(kind, initialAppState = 'active') {
  const slots = [];
  let cursor = 0,
    dirty = true,
    effects = [],
    now = 1000;
  const contexts = [],
    intervals = new Set(),
    listeners = new Set(),
    rests = [];
  const equal = (a, b) =>
    a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const memo = (fn, deps) => {
    const i = cursor++;
    if (!slots[i] || !equal(slots[i].deps, deps))
      slots[i] = { value: fn(), deps };
    return slots[i].value;
  };
  const react = {
    createContext() {
      const context = {};
      context.Provider = context;
      contexts.push(context);
      return context;
    },
    createElement(type, props, ...children) {
      if (contexts.includes(type)) type.value = props.value;
      return { type, props, children };
    },
    useContext: context => context.value,
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = initial;
      return [
        slots[i],
        next => {
          const value = typeof next === 'function' ? next(slots[i]) : next;
          if (!Object.is(value, slots[i])) {
            slots[i] = value;
            dirty = true;
          }
        },
      ];
    },
    useRef: initial => memo(() => ({ current: initial }), []),
    useCallback: (fn, deps) => memo(() => fn, deps),
    useMemo: memo,
    useEffect(fn, deps) {
      const i = cursor++;
      if (!slots[i] || !equal(slots[i].deps, deps)) {
        slots[i]?.cleanup?.();
        slots[i] = { deps };
        effects.push(() => {
          slots[i].cleanup = fn();
        });
      }
    },
  };
  const metadata = {
    activityId: null,
    mode: 'countDown',
    targetSeconds: 90,
    seconds: 90,
    isRunning: false,
  };
  const items = ['a', 'b', 'c'].map(id => ({
    id,
    label: id,
    activityIds: [id],
    route: 'ActivityExecution',
    params: { activityId: id },
  }));
  const records = items.map(({ id }) => ({
    id,
    name: id,
    date: '2026-11-30',
    completed: false,
    sets: [{ id: id + '-set', completed: false }],
  }));
  const modules = {
    react,
    'react-native': {
      Alert: { alert() {} },
      AppState: {
        currentState: initialAppState,
        addEventListener(_, fn) {
          listeners.add(fn);
          return { remove: () => listeners.delete(fn) };
        },
      },
      Vibration: {},
    },
    'expo-haptics': {},
    '../modules/rogue-timer': { rogueTimer: null },
    './PreferencesContext': {
      usePreferences: () => ({
        timerSound: false,
        timerVibration: false,
        notificationSettings: { enabled: false },
      }),
    },
    '../services/notifications': {
      cancelTimerCompletion: async () => {},
      scheduleTimerCompletion: async () => {},
    },
    '@react-native-async-storage/async-storage': {
      getItem: async () => null,
      setItem: async () => {},
      removeItem: async () => {},
    },
    './AuthContext': { useAuth: () => ({ user: null, isLoading: false }) },
    './TimerContext': {
      useTimerMetadata: () => metadata,
      useTimerActions: () => ({
        getTimerState: () => metadata,
        startCountdown: (...args) => rests.push(args),
        pauseTimer() {},
        stopTimer() {},
      }),
    },
    '../modules/watch-workout': { watchWorkout: null },
    '../redux/store': {
      store: {
        getState: () => ({ activities: { data: records } }),
        subscribe: () => () => {},
      },
    },
  };
  function load(file) {
    const output = {};
    vm.runInNewContext(
      ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          jsx: ts.JsxEmit.React,
          esModuleInterop: true,
        },
      }).outputText,
      {
        exports: output,
        require: name =>
          name in modules
            ? modules[name]
            : load(path.resolve(path.dirname(file), name + '.ts')),
        Date: class extends Date {
          static now() {
            return now;
          }
        },
        console,
        setInterval: fn => {
          intervals.add(fn);
          return fn;
        },
        clearInterval: fn => intervals.delete(fn),
        setTimeout,
      }
    );
    return output;
  }
  const module = load(path.join(__dirname, '../context/' + kind + '.tsx'));
  const Provider =
    module[
      kind === 'TimerContext' ? 'TimerProvider' : 'WorkoutSessionProvider'
    ];
  const render = () => {
    let count = 0;
    while (dirty) {
      assert.ok(count++ < 20);
      dirty = false;
      cursor = 0;
      Provider({ children: null });
      const pending = effects;
      effects = [];
      pending.forEach(fn => fn());
    }
  };
  render();
  return {
    items,
    rests,
    render,
    get value() {
      return kind === 'TimerContext' ? contexts[2].value : contexts[0].value;
    },
    async settle() {
      for (let i = 0; i < 8; i++) {
        await Promise.resolve();
        render();
      }
    },
    tick(time) {
      now = time;
      intervals.forEach(fn => fn());
      render();
    },
    state(state, time) {
      now = time;
      listeners.forEach(fn => fn(state));
      render();
    },
  };
}

test('a timer started while inactive keeps ticking after returning to the phone', () => {
  const h = harness('TimerContext', 'inactive');
  h.value.startCountdown('a', 'A', 90);
  h.render();
  h.state('active', 11000);
  assert.equal(h.value.timer.seconds, 80);
  h.tick(12000);
  assert.equal(h.value.timer.seconds, 79);
  h.state('background', 13000);
  h.state('active', 21000);
  h.tick(22000);
  assert.equal(h.value.timer.seconds, 69);
});
test('a replacement countdown uses the new deadline and completion happens once', () => {
  const h = harness('TimerContext');
  h.value.startCountdown('a', 'A', 90);
  h.render();
  h.tick(11000);
  h.value.startCountdown('b', 'B', 30);
  h.render();
  h.tick(21000);
  assert.equal(h.value.timer.seconds, 20);
  h.tick(42000);
  assert.equal(h.value.timer.isRunning, false);
  h.tick(45000);
  assert.equal(h.value.timer.seconds, 0);
});
test('Session rests start between activities, including skips, with none at either end', async () => {
  const h = harness('WorkoutSessionContext');
  await h.settle();
  h.value.start('2026-11-30', h.items);
  h.render();
  assert.equal(h.rests.length, 0);
  assert.equal(h.value.advance().id, 'b');
  h.render();
  assert.equal(h.rests.length, 1);
  assert.equal(h.rests[0][0], 'b');
  assert.equal(h.rests[0][2], 90);
  h.value.resume();
  h.render();
  assert.equal(h.rests.length, 1);
  h.value.advance();
  h.render();
  assert.equal(h.rests.length, 2);
  assert.equal(h.value.advance(), null);
  h.render();
  assert.equal(h.rests.length, 2);
  assert.equal(h.value.session, null);
});

test('viewing another activity cannot move the Session cursor or claim its rest', async () => {
  const h = harness('WorkoutSessionContext');
  await h.settle();
  h.value.start('2026-11-30', h.items);
  h.render();
  assert.equal(h.value.advance('c').id, 'a');
  h.value.startRest(h.items[2], 30);
  h.render();
  assert.equal(h.value.current.id, 'a');
  assert.equal(h.rests.length, 0);
  assert.equal(h.value.advance('a').id, 'b');
});

test('Skip rotates unfinished work to the end and never drops the last activity', async () => {
  const h = harness('WorkoutSessionContext');
  await h.settle();
  h.value.start('2026-11-30', h.items);
  h.render();
  assert.equal(h.value.skip().id, 'b');
  h.render();
  assert.equal(
    Array.from(h.value.session.items, item => item.id).join(','),
    'b,c,a'
  );
  assert.equal(h.value.advance('b').id, 'c');
  h.render();
  assert.equal(h.value.advance('c').id, 'a');
  h.render();
  const count = h.rests.length;
  assert.equal(h.value.skip().id, 'a');
  h.render();
  assert.equal(h.rests.length, count);
  assert.equal(h.value.session.index, 2);
  assert.equal(h.value.advance('a'), null);
});
