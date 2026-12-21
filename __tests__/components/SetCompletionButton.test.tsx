import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';
import SetCompletionButton from '../../components/SetCompletionButton';
import { getColors } from '../../theme/colors';
import { ThemeContext } from '../../theme/ThemeContext';

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map(i => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function renderButton(scheme: 'light' | 'dark', completed: boolean) {
  const onPress = jest.fn();
  const colors = getColors(scheme);
  render(
    <ThemeContext.Provider
      value={{
        themePreference: scheme,
        setThemePreference: () => {},
        themeMode: scheme,
        setThemeMode: () => {},
        colorScheme: scheme,
        colors,
      }}
    >
      <SetCompletionButton
        completed={completed}
        onPress={onPress}
        label="Set 1"
      />
    </ThemeContext.Provider>
  );
  const button = screen.getByRole('button', {
    name: `Set 1 ${completed ? 'completed' : 'incomplete'}. Tap to ${
      completed ? 'mark incomplete' : 'mark complete'
    }`,
  });
  return {
    onPress,
    colors,
    button,
    box: StyleSheet.flatten(button.props.style),
    text: StyleSheet.flatten(
      screen.getByTestId('set-completion-label').props.style
    ),
  };
}

describe.each(['light', 'dark'] as const)(
  'SetCompletionButton (%s)',
  scheme => {
    it('shows incomplete sets as a green outline with bold green text', () => {
      const { button, box, text, colors, onPress } = renderButton(
        scheme,
        false
      );
      expect(screen.getByText('Mark Complete')).toBeOnTheScreen();
      expect(screen.queryByText('Completed')).toBeNull();
      expect(box.borderColor).toBe(colors.success.foreground);
      expect(box.borderWidth).toBe(2);
      expect(box.minHeight).toBe(44);
      expect(text.color).toBe(colors.success.foreground);
      expect(text.fontWeight).toBe('700');
      expect(button.props.accessibilityState).toMatchObject({ checked: false });

      // WCAG AA: 4.5:1 text and 3:1 border against the button and card fill.
      for (const bg of [colors.surface, colors.cardBackground]) {
        expect(contrast(text.color, bg)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(box.borderColor, bg)).toBeGreaterThanOrEqual(3);
      }

      fireEvent.press(button);
      expect(onPress).toHaveBeenCalledTimes(1);
    });

    it('shows completed sets with a quieter neutral border and secondary text', () => {
      const { button, box, text, colors } = renderButton(scheme, true);
      expect(screen.getByText('Completed')).toBeOnTheScreen();
      expect(screen.queryByText('Mark Complete')).toBeNull();
      expect(box.borderColor).toBe(colors.border);
      expect(box.borderColor).not.toBe(colors.success.foreground);
      expect(box.minHeight).toBe(44);
      expect(text.color).toBe(colors.textSecondary);
      expect(text.fontWeight).toBe('600');
      expect(button.props.accessibilityState).toMatchObject({ checked: true });
      expect(contrast(text.color, colors.surface)).toBeGreaterThanOrEqual(4.5);
    });

    it.each([false, true])(
      'rounds its corners 14 pt like the timer Reset and Pause buttons (completed: %s)',
      completed => {
        const { box } = renderButton(scheme, completed);
        expect(box.borderRadius).toBe(14);
      }
    );
  }
);
