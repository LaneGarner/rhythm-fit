import React, { type RefObject } from 'react';
import { Modal, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { returnAccessibilityFocus } from '../utils/accessibilityFocus';

interface PickerSheetProps {
  visible: boolean;
  title: string;
  /** Saves the current selection. Called by Done. */
  onSave: () => void;
  /** Discards changes. Called by Cancel and the Android back button. */
  onCancel: () => void;
  /** The control that opened the sheet; focus returns to it on close. */
  returnFocusRef?: RefObject<unknown>;
  children: React.ReactNode;
}

interface PickerSheetHeaderProps {
  title: string;
  onCancel: () => void;
  cancelHint?: string;
  /** Renders Done on the right when set; otherwise a spacer. */
  onDone?: () => void;
  doneHint?: string;
  titleRef?: RefObject<Text | null>;
}

/** Cancel, title, and optional Done row shared by picker sheets. */
export function PickerSheetHeader({
  title,
  onCancel,
  cancelHint = 'Discards changes and closes',
  onDone,
  doneHint = 'Saves the selection and closes',
  titleRef,
}: PickerSheetHeaderProps) {
  const { colorScheme, colors } = useTheme();
  const isDark = colorScheme === 'dark';
  const button = {
    minHeight: 44,
    minWidth: 80,
    paddingHorizontal: 16,
    borderRadius: 10,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  };
  const label = { fontSize: 17, fontWeight: '600' as const };

  return (
    <View
      className={`p-4 border-b ${isDark ? 'border-gray-700' : 'border-gray-200'}`}
    >
      <View className="flex-row items-center" style={{ gap: 8 }}>
        {/* Equal flex sides keep the title centred whatever the button widths. */}
        <View style={{ flex: 1, alignItems: 'flex-start' }}>
          <TouchableOpacity
            onPress={onCancel}
            accessibilityRole="button"
            accessibilityLabel="Cancel"
            accessibilityHint={cancelHint}
            style={{
              ...button,
              // Translucent so it reads on both white and grey sheets.
              backgroundColor: isDark
                ? 'rgba(255, 255, 255, 0.12)'
                : 'rgba(0, 0, 0, 0.07)',
            }}
          >
            <Text style={{ ...label, color: colors.text }}>Cancel</Text>
          </TouchableOpacity>
        </View>
        <Text
          ref={titleRef}
          accessibilityRole="header"
          className={`text-xl font-bold ${isDark ? 'text-white' : 'text-gray-900'}`}
          style={{ flexShrink: 1, textAlign: 'center' }}
        >
          {title}
        </Text>
        <View style={{ flex: 1, alignItems: 'flex-end' }}>
          {onDone && (
            <TouchableOpacity
              onPress={onDone}
              accessibilityRole="button"
              accessibilityLabel="Done"
              accessibilityHint={doneHint}
              style={{ ...button, backgroundColor: colors.primary.main }}
            >
              <Text style={{ ...label, color: '#ffffff' }}>Done</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </View>
  );
}

/**
 * Bottom sheet for wheel pickers. Done saves and closes; Cancel and the
 * Android back button discard. The dimmed backdrop ignores taps, so a stray
 * touch never saves or loses a selection.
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
        <View
          testID="picker-sheet-backdrop"
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' }}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        />
        <View
          className="rounded-t-3xl"
          style={{
            backgroundColor: isDark ? colors.surface : '#ffffff',
            paddingBottom: 32,
            paddingTop: 8,
          }}
        >
          <PickerSheetHeader title={title} onCancel={cancel} onDone={save} />
          {children}
        </View>
      </View>
    </Modal>
  );
}
