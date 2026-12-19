import React, { type RefObject } from 'react';
import { Modal, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { returnAccessibilityFocus } from '../utils/accessibilityFocus';

interface PickerSheetProps {
  visible: boolean;
  title: string;
  /** Saves the current selection. Called when the backdrop is tapped. */
  onSave: () => void;
  /** Discards changes. Called by Cancel and the Android back button. */
  onCancel: () => void;
  /** The control that opened the sheet; focus returns to it on close. */
  returnFocusRef?: RefObject<unknown>;
  children: React.ReactNode;
}

/**
 * Bottom sheet for wheel pickers. Tapping outside the sheet saves and
 * closes; Cancel is the one explicit way to discard.
 */
export default function PickerSheet({
  visible,
  title,
  onSave,
  onCancel,
  returnFocusRef,
  children,
}: PickerSheetProps) {
  const { colorScheme, colors } = useTheme();
  const isDark = colorScheme === 'dark';

  const save = () => {
    onSave();
    returnAccessibilityFocus(returnFocusRef);
  };
  const cancel = () => {
    onCancel();
    returnAccessibilityFocus(returnFocusRef);
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="overFullScreen"
      transparent={true}
      onRequestClose={cancel}
    >
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <TouchableOpacity
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' }}
          activeOpacity={1}
          onPress={save}
          accessibilityRole="button"
          accessibilityLabel={`Save ${title.toLowerCase()} and close`}
          accessibilityHint="Keeps the selected value. Use Cancel to discard changes."
        />
        <View
          className="rounded-t-3xl"
          style={{
            backgroundColor: isDark ? colors.surface : '#ffffff',
            paddingBottom: 32,
            paddingTop: 8,
          }}
        >
          <View
            className={`p-4 border-b ${isDark ? 'border-gray-700' : 'border-gray-200'}`}
          >
            <View className="flex-row justify-between items-center">
              <TouchableOpacity
                onPress={cancel}
                accessibilityRole="button"
                accessibilityLabel="Cancel"
                accessibilityHint="Discards changes and closes"
                style={{
                  minHeight: 44,
                  minWidth: 64,
                  justifyContent: 'center',
                }}
              >
                <Text
                  className="text-lg"
                  style={{ color: colors.primary.foreground }}
                >
                  Cancel
                </Text>
              </TouchableOpacity>
              <Text
                accessibilityRole="header"
                className={`text-xl font-bold ${isDark ? 'text-white' : 'text-gray-900'}`}
              >
                {title}
              </Text>
              {/* Balances Cancel so the title stays centred. */}
              <View style={{ minWidth: 64 }} />
            </View>
          </View>
          {children}
        </View>
      </View>
    </Modal>
  );
}
