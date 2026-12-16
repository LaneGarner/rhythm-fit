import React from 'react';
import { Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { getSetProgressLabel, type SetProgressUnit } from '../utils/setLabel';

export default function WorkoutSetSummary({
  units,
}: {
  units: readonly SetProgressUnit[];
}) {
  const { colors } = useTheme();
  const progressLabel = getSetProgressLabel(units);

  return (
    <View
      accessible
      accessibilityLabel={progressLabel}
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        marginBottom: 8,
      }}
    >
      <Text style={{ fontSize: 16, fontWeight: '600', color: colors.text }}>
        {progressLabel}
      </Text>
    </View>
  );
}
