// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', 'coverage/*', '.expo/*', 'ios/*', 'android/*'],
  },
  {
    // Node scripts and node:test suites run outside React Native.
    files: ['**/*.cjs'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: {
        __dirname: 'readonly',
        __filename: 'readonly',
        Buffer: 'readonly',
        module: 'writable',
        require: 'readonly',
      },
    },
  },
  {
    rules: {
      // Pre-existing: 13 hits across 7 screens/components (quotes and
      // apostrophes in JSX text). Harmless in React Native <Text>. Warn
      // until those strings are escaped.
      'react/no-unescaped-entities': 'warn',
    },
  },
]);
