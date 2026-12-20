import { screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { lightColors } from '../../theme/colors';

/**
 * Picker sheet Cancel and Done match the rest of the app: plain blue text
 * with no fill, border, or rounding, and a 44 pt tap target.
 */
export function expectPlainTextHeaderActions() {
  for (const name of ['Cancel', 'Done']) {
    const button = StyleSheet.flatten(
      screen.getByRole('button', { name }).props.style
    );
    expect(button.backgroundColor).toBeUndefined();
    expect(button.borderWidth).toBeUndefined();
    expect(button.borderRadius).toBeUndefined();
    expect(button.minHeight).toBeGreaterThanOrEqual(44);
    expect(button.minWidth).toBeGreaterThanOrEqual(44);

    const label = StyleSheet.flatten(screen.getByText(name).props.style);
    expect(label.backgroundColor).toBeUndefined();
    expect(label.color).toBe(lightColors.primary.foreground);
  }
}
