const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const load = require('./helpers/loadTs.cjs')();
const utility = load(path.resolve(__dirname, '../utils/weightIncrement.ts'));
const { buildWheelValues, normalizeWeightIncrement } = utility;

test('weight increments default to 5 and accept only the approved choices', () => {
  for (const value of [null, undefined, '', 'bad', 0, -1, 3, 100])
    assert.equal(normalizeWeightIncrement(value), 5);
  for (const value of [0.5, 1, 2.5, 5, 10]) {
    assert.equal(normalizeWeightIncrement(value), value);
    assert.equal(normalizeWeightIncrement(String(value)), value);
  }
});
test('half-pound and ten-pound wheels step relative to an off-grid current weight', () => {
  for (const step of [0.5, 10]) {
    const values = buildWheelValues(0, 1000, step, 47.25);
    const index = values.indexOf(47.25);
    assert.equal(values[index - 1], 47.25 - step);
    assert.equal(values[index + 1], 47.25 + step);
    assert.equal(values[0], 0);
    assert.equal(values[values.length - 1], 1000);
    assert.ok(values.every((value, i) => !i || value > values[i - 1]));
  }
});
test('opening a wheel retains fractional and above-limit logged weights', () => {
  assert.ok(buildWheelValues(0, 1000, 5, 47.125).includes(47.125));
  assert.equal(buildWheelValues(0, 1000, 10, 1250).at(-1), 1250);
});

function hooks() {
  const slots = [];
  let cursor = 0,
    dirty = true,
    pending = [];
  const same = (a, b) =>
    a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const react = {
    createContext() {
      const context = {};
      context.Provider = context;
      return context;
    },
    useContext: context => context.value,
    createElement(type, props, ...children) {
      if (typeof type === 'object') type.value = props.value;
      return { type, props: props || {}, children: children.flat() };
    },
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = initial;
      return [
        slots[i],
        value => {
          const next = typeof value === 'function' ? value(slots[i]) : value;
          if (!Object.is(next, slots[i])) {
            slots[i] = next;
            dirty = true;
          }
        },
      ];
    },
    useMemo(fn, deps) {
      const i = cursor++;
      if (!slots[i] || !same(slots[i].deps, deps))
        slots[i] = { deps, value: fn() };
      return slots[i].value;
    },
    useRef(value) {
      return react.useMemo(() => ({ current: value }), []);
    },
    useCallback(fn, deps) {
      return react.useMemo(() => fn, deps);
    },
    useEffect(fn, deps) {
      const i = cursor++;
      if (!slots[i] || !same(slots[i].deps, deps)) {
        slots[i] = { deps };
        pending.push(fn);
      }
    },
  };
  return {
    react,
    render(fn) {
      let result;
      dirty = true;
      for (let n = 0; dirty; n++) {
        assert.ok(n < 20);
        dirty = false;
        cursor = 0;
        result = fn();
        const effects = pending;
        pending = [];
        effects.forEach(effect => effect());
      }
      return result;
    },
  };
}
function loadComponent(file, mocks) {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(path.resolve(__dirname, file), 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.React,
        esModuleInterop: true,
      },
    }).outputText,
    {
      exports,
      console,
      require: name => {
        assert.ok(name in mocks, `Unexpected import ${name}`);
        return mocks[name];
      },
    }
  );
  return exports;
}
function allNodes(node) {
  return [
    node,
    ...node.children.flatMap(child =>
      child && typeof child === 'object' ? allNodes(child) : []
    ),
  ];
}

test('opening and confirming a weight never snaps or changes its stored value', () => {
  for (const value of [47.5, 47.125, 1250, 0, undefined]) {
    const h = hooks();
    let confirmed;
    const Picker = 'Picker';
    Picker.Item = 'Item';
    const { default: Wheel } = loadComponent(
      '../components/NumericWheelModal.tsx',
      {
        react: h.react,
        'react-native': {
          Modal: 'Modal',
          Text: 'Text',
          TouchableOpacity: 'Button',
          View: 'View',
        },
        '@react-native-picker/picker': { Picker },
        '../utils/weightIncrement': utility,
        '../theme/ThemeContext': {
          useTheme: () => ({ colorScheme: 'dark', colors: { primary: {} } }),
        },
      }
    );
    const props = {
      visible: true,
      title: 'Weight',
      value,
      max: 1000,
      step: 0.5,
      unit: 'lbs',
      preserveValue: true,
      onConfirm: result => {
        confirmed = result;
      },
      onCancel() {},
    };
    h.render(() => Wheel(props));
    const tree = h.render(() => Wheel({ ...props, step: 10 }));
    const nodes = allNodes(tree);
    assert.equal(
      nodes.find(node => node.type === 'Picker').props.selectedValue,
      value ?? 0
    );
    const done = nodes.find(
      node =>
        node.type === 'Button' &&
        node.children.some(child => child?.children?.includes('Done'))
    );
    done.props.onPress();
    assert.equal(confirmed, value);
  }
});

test('the increment persists and hydrates on the next app launch', async () => {
  const saved = new Map();
  const create = () => {
    const h = hooks();
    const { PreferencesProvider, PreferencesContext } = loadComponent(
      '../context/PreferencesContext.tsx',
      {
        react: h.react,
        '@react-native-async-storage/async-storage': {
          getItem: async key => saved.get(key) ?? null,
          setItem: async (key, value) => {
            saved.set(key, value);
          },
        },
        '../types/preferences': {
          DEFAULT_PREFERENCES: { firstDayOfWeek: 0 },
          DEFAULT_NOTIFICATION_SETTINGS: {},
        },
        '../utils/storage': {},
        '../utils/weightIncrement': utility,
        './AuthContext': { useAuth: () => ({ user: null, isLoading: true }) },
        '../config/api': { isBackendConfigured: () => false },
        '../services/preferencesService': {
          subscribeToServerPreferences: () => () => {},
          createPreferenceSaveTracker: () => ({
            track: (_field, save) => save(),
            isBusy: () => false,
          }),
        },
      }
    );
    const render = () =>
      h.render(() => PreferencesProvider({ children: null }));
    render();
    return {
      render,
      get value() {
        return PreferencesContext.value;
      },
    };
  };
  const first = create();
  assert.equal(first.value.weightIncrement, 5);
  first.value.setWeightIncrement(0.5);
  first.render();
  assert.equal(first.value.weightIncrement, 0.5);
  first.value.setWeightIncrement(10);
  first.render();
  for (let i = 0; i < 12; i++) await Promise.resolve();
  assert.equal(saved.get('rhythm.weightIncrement'), '10');
  const next = create();
  for (let i = 0; i < 8; i++) {
    await Promise.resolve();
    next.render();
  }
  assert.equal(next.value.weightIncrement, 10);
});
