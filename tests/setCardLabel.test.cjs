const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const load = require('./helpers/loadTs.cjs')();

const react = {
  createElement(type, props, ...children) {
    return { type, props: props || {}, children: children.flat() };
  },
};

function renderSetCard(index, totalSets, title) {
  const mocks = {
    react: {
      __esModule: true,
      default: react,
      useState: initial => [initial, () => {}],
    },
    'react-native': {
      Keyboard: { dismiss() {} },
      Pressable: 'Pressable',
      Text: 'Text',
      TextInput: 'TextInput',
      TouchableOpacity: 'TouchableOpacity',
      View: 'View',
    },
    '@expo/vector-icons': { Ionicons: 'Ionicons' },
    './DurationPickerModal': {
      __esModule: true,
      default: 'DurationPickerModal',
    },
    './NumericWheelModal': { __esModule: true, default: 'NumericWheelModal' },
    './PlateIcon': { __esModule: true, default: 'PlateIcon' },
    './SetCompletionButton': {
      __esModule: true,
      default: 'SetCompletionButton',
    },
    '../context/PreferencesContext': {
      usePreferences: () => ({ weightIncrement: 5 }),
    },
    '../theme/ThemeContext': {
      useTheme: () => ({ colorScheme: 'light', colors: {} }),
    },
    '../utils/setLabel': load(path.resolve(__dirname, '../utils/setLabel.ts')),
    '../utils/timeFormat': { secondsToTimeString: () => '' },
  };
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(
      fs.readFileSync(
        path.resolve(__dirname, '../components/SetCard.tsx'),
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
    set: { id: `set-${index}`, completed: false },
    index,
    totalSets,
    title,
    trackingFields: [],
    activityType: 'weight-training',
    onUpdateSet() {},
    onShowOptions() {},
    readOnly: true,
    showCompletionButton: false,
  });
}

function textContent(node) {
  if (typeof node === 'string') return node;
  if (!node || !Array.isArray(node.children)) return '';
  return node.children.map(textContent).join('');
}

test('set card renders each set number with the current total', () => {
  for (const index of [0, 1, 2]) {
    assert.ok(
      textContent(renderSetCard(index, 3)).includes(`Set ${index + 1} of 3`)
    );
  }
  assert.ok(textContent(renderSetCard(1, 2)).includes('Set 2 of 2'));
});

test('grouped set cards keep the activity title', () => {
  const content = textContent(renderSetCard(1, 3, 'Back Squat'));
  assert.ok(content.includes('Back Squat'));
  assert.equal(content.includes('Set 2 of 3'), false);
});
