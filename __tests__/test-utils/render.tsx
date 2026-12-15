import { render, RenderOptions } from '@testing-library/react-native';
import React from 'react';
import { Provider } from 'react-redux';
import { TestStore } from './store';

/** Renders a tree inside a Redux Provider for the given store. */
export function renderWithStore(
  ui: React.ReactElement,
  store: TestStore,
  options?: RenderOptions
) {
  const Wrapper = ({ children }: { children: React.ReactNode }) => (
    <Provider store={store}>{children}</Provider>
  );
  return { store, ...render(ui, { wrapper: Wrapper, ...options }) };
}
