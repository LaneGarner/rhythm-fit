const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const load = require('./helpers/loadTs.cjs')();

function renderSets(sets, reduceMotion) {
  const react = {
    createElement(type, props, ...children) {
      return { type, props: props || {}, children: children.flat() };
    },
  };
  const mocks = {
    react,
    'react-native': {
      Text: 'Text',
      View: 'View',
      TouchableOpacity: 'Button',
      useWindowDimensions: () => ({ width: 390, fontScale: 1 }),
    },
    'react-native-reanimated': {
      __esModule: true,
      default: { View: 'AnimatedSetRow' },
      LinearTransition: { duration: ms => ({ duration: ms }) },
      useReducedMotion: () => reduceMotion,
    },
    '../theme/ThemeContext': { useTheme: () => ({ colors: {} }) },
    '../shared/workoutExecution': load(
      path.resolve(__dirname, '../shared/workoutExecution.ts')
    ),
    '../shared/supersetUtils': { getSupersetLabel: () => 'Superset' },
    '../utils/timeFormat': { secondsToTimeString: () => '' },
    '../utils/activityControlLayout': {
      shouldStackTimerControls: () => false,
    },
    '../shared/activity': { DEFAULT_TRACKING_FIELDS: { 'weight-training': [] } },
  };
  for (const name of ['SetCard', 'SetCompletionButton', 'WorkoutSetSummary'])
    mocks[`./${name}`] = { __esModule: true, default: name };
  mocks['./CompletedDivider'] = { CompletedDivider: 'CompletedDivider' };
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(
      fs.readFileSync(
        path.resolve(__dirname, '../components/WorkoutExecutionSets.tsx'),
        'utf8'
      ),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          jsx: ts.JsxEmit.React,
          esModuleInterop: true,
        },
      }
    ).outputText,
    {
      exports,
      require: name => {
        assert.ok(name in mocks, `Unexpected import: ${name}`);
        return mocks[name];
      },
    }
  );
  return exports.default({
    activities: [{ id: 'squat', type: 'weight-training', sets }],
    onChange() {},
  });
}

for (const reduceMotion of [false, true]) {
  test(`progress stays outside moving set rows with Reduce Motion ${reduceMotion ? 'on' : 'off'}`, () => {
    for (const sets of [
      [],
      [{ id: 'a', completed: false }],
      [
        { id: 'a', completed: true },
        { id: 'b', completed: true },
      ],
    ]) {
      const tree = renderSets(sets, reduceMotion);
      const summaries = tree.children.filter(
        child => child?.type === 'WorkoutSetSummary'
      );
      assert.equal(summaries.length, 1);
      assert.equal(summaries[0].props.units.length, sets.length);
      const animated = tree.children.filter(
        child => child?.type === 'AnimatedSetRow'
      );
      assert.equal(animated.length, sets.length);
      for (const row of animated) {
        assert.equal(
          row.children.some(child => child?.type === 'WorkoutSetSummary'),
          false
        );
        assert.equal(Boolean(row.props.layout), !reduceMotion);
      }
    }
  });
}

function findDividers(node, found = []) {
  if (!node || typeof node !== 'object') return found;
  if (Array.isArray(node)) {
    node.forEach(child => findDividers(child, found));
    return found;
  }
  if (node.type === 'CompletedDivider') found.push(node);
  (node.children || []).forEach(child => findDividers(child, found));
  return found;
}

test('Completed divider shows only when some but not all sets are complete', () => {
  const cases = [
    { sets: [], dividers: 0 },
    { sets: [{ id: 'a', completed: false }], dividers: 0 },
    {
      sets: [
        { id: 'a', completed: false },
        { id: 'b', completed: false },
      ],
      dividers: 0,
    },
    {
      sets: [
        { id: 'a', completed: true },
        { id: 'b', completed: false },
      ],
      dividers: 1,
    },
    {
      sets: [
        { id: 'a', completed: true },
        { id: 'b', completed: false },
        { id: 'c', completed: true },
      ],
      dividers: 1,
    },
    {
      sets: [
        { id: 'a', completed: true },
        { id: 'b', completed: true },
      ],
      dividers: 0,
    },
    { sets: [{ id: 'a', completed: true }], dividers: 0 },
  ];
  for (const { sets, dividers } of cases) {
    assert.equal(findDividers(renderSets(sets, false)).length, dividers);
  }
});
