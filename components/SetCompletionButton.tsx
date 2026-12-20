import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Text, TouchableOpacity } from 'react-native';
import { useTheme } from '../theme/ThemeContext';

/**
 * Incomplete sets show a green outline with bold green "Mark Complete".
 * Completed sets step back to a neutral border with a green check and
 * secondary "Completed" text.
 */
export default function SetCompletionButton({
  completed,
  onPress,
  label,
  marginTop = 20,
}: {
  completed: boolean;
  onPress: () => void;
  label: string;
  marginTop?: number;
}) {
  const { colors } = useTheme();
  return (
    <TouchableOpacity
      testID="set-completion-button"
      onPress={onPress}
      className="px-4 py-4"
      style={{
        marginTop,
        borderRadius: 14,
        alignSelf: 'stretch',
        width: '100%',
        minHeight: 44,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        backgroundColor: colors.surface,
        borderWidth: 2,
        borderColor: completed ? colors.border : colors.success.foreground,
      }}
      accessibilityRole="button"
      accessibilityLabel={`${label} ${completed ? 'completed' : 'incomplete'}. Tap to ${completed ? 'mark incomplete' : 'mark complete'}`}
      accessibilityState={{ checked: completed }}
    >
      {completed && (
        <Ionicons
          name="checkmark-circle"
          size={20}
          color={colors.success.foreground}
          accessibilityElementsHidden
          importantForAccessibility="no"
        />
      )}
      <Text
        testID="set-completion-label"
        className="text-center text-lg"
        style={{
          fontWeight: completed ? '600' : '700',
          color: completed ? colors.textSecondary : colors.success.foreground,
        }}
      >
        {completed ? 'Completed' : 'Mark Complete'}
      </Text>
    </TouchableOpacity>
  );
}
