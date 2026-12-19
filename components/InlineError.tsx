import React, { useEffect } from 'react';
import { AccessibilityInfo, Text } from 'react-native';
import { useTheme } from '../theme/ThemeContext';

interface InlineErrorProps {
  message?: string | null;
}

/**
 * Inline validation or save error, styled like the Activity Name error.
 * Screen readers announce the message when it appears or changes.
 */
export default function InlineError({ message }: InlineErrorProps) {
  const { colors } = useTheme();

  useEffect(() => {
    if (message) AccessibilityInfo.announceForAccessibility(message);
  }, [message]);

  if (!message) return null;
  return (
    <Text
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      className="text-sm mt-1"
      style={{ color: colors.error.foreground }}
    >
      {message}
    </Text>
  );
}
