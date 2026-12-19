// NODE_ENV=production (for example from an EAS environment) loads React's
// production build, which has no act() and breaks React Native Testing
// Library. Force the test environment whatever the caller set.
process.env.NODE_ENV = 'test';

/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  // Only Jest suites live in __tests__/. tests/*.test.cjs run under node:test.
  roots: ['<rootDir>/__tests__'],
  testMatch: ['<rootDir>/__tests__/**/*.test.ts?(x)'],
  restoreMocks: true,
  setupFiles: ['<rootDir>/__tests__/setup/env.ts'],
  setupFilesAfterEnv: ['<rootDir>/__tests__/setup/jest.setup.ts'],
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|@react-native-async-storage|@react-native-picker|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|@bottom-tabs/.*|nativewind|react-native-svg|react-redux))',
  ],
  collectCoverageFrom: [
    'redux/**/*.ts',
    'context/AuthContext.tsx',
    'services/syncService.ts',
    'shared/workoutExecution.ts',
    'shared/supersetUtils.ts',
    'screens/WorkoutExecutionScreen.tsx',
  ],
};
