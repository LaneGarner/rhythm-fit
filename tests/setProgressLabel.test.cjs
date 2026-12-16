const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const load = require('./helpers/loadTs.cjs')();

const { getSetProgressLabel } = load(
  path.resolve(__dirname, '../utils/setLabel.ts')
);
const { buildExecutionUnits } = load(
  path.resolve(__dirname, '../shared/workoutExecution.ts')
);

function units(completed) {
  return buildExecutionUnits(
    [
      {
        id: 'activity',
        sets: completed.map((done, index) => ({
          id: `set-${index + 1}`,
          completed: done,
        })),
      },
    ],
    false
  );
}

test('set progress follows the first incomplete set in original order', () => {
  assert.equal(getSetProgressLabel(units([false, false, false])), 'Set 1 of 3');
  assert.equal(getSetProgressLabel(units([true, false, false])), 'Set 2 of 3');
  assert.equal(getSetProgressLabel(units([false, true, false])), 'Set 1 of 3');
});

test('set progress handles totals, all-done, and empty states', () => {
  assert.equal(
    getSetProgressLabel(units([true, true, true])),
    'All 3 sets done'
  );
  assert.equal(getSetProgressLabel(units([true])), 'Set done');
  assert.equal(getSetProgressLabel(units([false])), 'Set 1 of 1');
  assert.equal(getSetProgressLabel(units([])), 'Sets · 0');
  assert.equal(getSetProgressLabel(units([false, false, false])), 'Set 1 of 3');
  assert.equal(
    getSetProgressLabel(units([false, false, false, false])),
    'Set 1 of 4'
  );
});

test('summary accessibility label exactly matches its visible text', () => {
  const react = {
    createElement(type, props, ...children) {
      return { type, props: props || {}, children: children.flat() };
    },
  };
  const mocks = {
    react: { __esModule: true, default: react },
    'react-native': { Text: 'Text', View: 'View' },
    '../theme/ThemeContext': { useTheme: () => ({ colors: {} }) },
    '../utils/setLabel': { getSetProgressLabel },
  };
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(
      fs.readFileSync(
        path.resolve(__dirname, '../components/WorkoutSetSummary.tsx'),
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

  const tree = exports.default({ units: units([true, false, false]) });
  assert.equal(tree.props.accessibilityLabel, 'Set 2 of 3');
  assert.equal(
    tree.children[0].children.join(''),
    tree.props.accessibilityLabel
  );
});
