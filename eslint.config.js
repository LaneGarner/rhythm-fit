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
    // Pre-existing: 13 hits across these 7 files (quotes and apostrophes in
    // JSX text). Harmless in React Native <Text>. Warn here until those
    // strings are escaped; every other file keeps the default (error).
    // Remove a file from this list once its strings are fixed.
    files: [
      'components/ActivityForm.tsx',
      'components/ActivityNameInput.tsx',
      'components/WorkoutExecutionSets.tsx',
      'components/coach/Paywall.tsx',
      'screens/SettingsScreen.tsx',
      'screens/coach/CoachDashboard.tsx',
      'screens/onboarding/OnboardingFlowScreen.tsx',
    ],
    rules: {
      'react/no-unescaped-entities': 'warn',
    },
  },
]);
