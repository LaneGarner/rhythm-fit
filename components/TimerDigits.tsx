import React from 'react';
import { Text } from 'react-native';
import { useTheme } from '../theme/ThemeContext';

/** Bold tabular clock digits that shrink to fit their row. */
export default function TimerDigits({
  value,
  size = 72,
}: {
  value: string;
  size?: number;
}) {
  const { colors } = useTheme();
  return (
    <Text
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.5}
      style={{
        fontSize: size,
        fontWeight: '700',
        fontVariant: ['tabular-nums'],
        textAlign: 'center',
        flexShrink: 1,
        color: colors.text,
      }}
    >
      {value}
    </Text>
  );
}
