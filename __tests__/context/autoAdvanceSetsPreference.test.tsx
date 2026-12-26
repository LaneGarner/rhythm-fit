import AsyncStorage from '@react-native-async-storage/async-storage';
import { renderHook, waitFor } from '@testing-library/react-native';
import React from 'react';
import { AuthProvider } from '../../context/AuthContext';
import {
  PreferencesProvider,
  usePreferences,
} from '../../context/PreferencesContext';

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <AuthProvider>
    <PreferencesProvider>{children}</PreferencesProvider>
  </AuthProvider>
);

async function loadedAutoAdvanceSets() {
  const { result } = renderHook(() => usePreferences(), { wrapper });
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  return result.current.autoAdvanceSets;
}

beforeEach(() => AsyncStorage.clear());

it('is on when the user never chose, without writing a value', async () => {
  expect(await loadedAutoAdvanceSets()).toBe(true);
  expect(await AsyncStorage.getItem('autoAdvanceSets')).toBeNull();
});

it('stays off when the user turned it off', async () => {
  await AsyncStorage.setItem('autoAdvanceSets', 'false');
  expect(await loadedAutoAdvanceSets()).toBe(false);
  expect(await AsyncStorage.getItem('autoAdvanceSets')).toBe('false');
});

it('stays on when the user turned it on', async () => {
  await AsyncStorage.setItem('autoAdvanceSets', 'true');
  expect(await loadedAutoAdvanceSets()).toBe(true);
});
