import React, { useContext } from 'react';
import { PreferencesContext } from '../../context/PreferencesContext';

type Preferences = React.ContextType<typeof PreferencesContext>;

/**
 * Provides the default preferences with some values replaced, without the
 * real provider's storage loading.
 */
export function PreferencesOverride({
  children,
  ...overrides
}: Partial<Preferences> & { children: React.ReactNode }) {
  const preferences = useContext(PreferencesContext);
  return (
    <PreferencesContext.Provider value={{ ...preferences, ...overrides }}>
      {children}
    </PreferencesContext.Provider>
  );
}

/** Timer completion sound and vibration need native modules Jest lacks. */
export const QUIET_TIMER = { timerSound: false, timerVibration: false };
