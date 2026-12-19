import { Ionicons } from '@expo/vector-icons';
import React, { type RefObject } from 'react';
import { Modal, Text, TouchableOpacity, View } from 'react-native';
import {
  TIMER_MODES,
  TIMER_MODE_LABELS,
  type TimerMode,
} from '../shared/timerState';
import { useTheme } from '../theme/ThemeContext';
import { returnAccessibilityFocus } from '../utils/accessibilityFocus';

interface TimerModeMenuProps {
  visible: boolean;
  mode: TimerMode;
  /** Modes can't change while the timer runs. */
  disabled: boolean;
  onSelect: (mode: TimerMode) => void;
  onClose: () => void;
  /** The More button that opened the menu; focus returns to it on close. */
  returnFocusRef?: RefObject<unknown>;
}

/** Lists the timer modes and marks the selected one. */
export function TimerModeMenu({
  visible,
  mode,
  disabled,
  onSelect,
  onClose,
  returnFocusRef,
}: TimerModeMenuProps) {
  const { colors } = useTheme();
  const close = () => {
    onClose();
    returnAccessibilityFocus(returnFocusRef);
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={close}
    >
      <View
        style={{
          flex: 1,
          justifyContent: 'center',
          padding: 24,
        }}
      >
        <TouchableOpacity
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            backgroundColor: 'rgba(0,0,0,0.4)',
          }}
          activeOpacity={1}
          onPress={close}
          accessibilityRole="button"
          accessibilityLabel="Close timer mode menu"
        />
        <View
          accessibilityViewIsModal
          style={{
            backgroundColor: colors.surface,
            borderRadius: 16,
            paddingVertical: 8,
            width: '100%',
            maxWidth: 360,
            alignSelf: 'center',
          }}
        >
          <Text
            accessibilityRole="header"
            style={{
              color: colors.text,
              fontSize: 17,
              fontWeight: '600',
              textAlign: 'center',
              paddingHorizontal: 16,
              paddingVertical: 8,
            }}
          >
            Timer mode
          </Text>
          {disabled && (
            <Text
              style={{
                color: colors.textSecondary,
                fontSize: 14,
                textAlign: 'center',
                paddingHorizontal: 16,
                paddingBottom: 8,
              }}
            >
              Pause the timer to change the mode.
            </Text>
          )}
          {TIMER_MODES.map(option => {
            const selected = option === mode;
            return (
              <TouchableOpacity
                key={option}
                disabled={disabled}
                onPress={() => {
                  onSelect(option);
                  close();
                }}
                accessibilityRole="menuitem"
                accessibilityLabel={`${TIMER_MODE_LABELS[option]} timer`}
                accessibilityState={{ selected, disabled }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  minHeight: 48,
                  paddingHorizontal: 16,
                  paddingVertical: 8,
                  marginHorizontal: 8,
                  borderRadius: 10,
                  backgroundColor: selected
                    ? colors.primary.background
                    : 'transparent',
                  opacity: disabled && !selected ? 0.5 : 1,
                }}
              >
                <Text
                  style={{
                    flex: 1,
                    fontSize: 16,
                    fontWeight: selected ? '600' : '400',
                    color: colors.text,
                  }}
                >
                  {TIMER_MODE_LABELS[option]}
                </Text>
                {selected && (
                  <Ionicons
                    name="checkmark"
                    size={22}
                    color={colors.primary.main}
                    accessibilityElementsHidden
                    importantForAccessibility="no"
                  />
                )}
              </TouchableOpacity>
            );
          })}
          <TouchableOpacity
            onPress={close}
            accessibilityRole="button"
            accessibilityLabel="Cancel"
            style={{
              minHeight: 48,
              justifyContent: 'center',
              alignItems: 'center',
              marginTop: 4,
              borderTopWidth: 1,
              borderTopColor: colors.border,
            }}
          >
            <Text
              style={{
                color: colors.primary.main,
                fontSize: 16,
                fontWeight: '600',
              }}
            >
              Cancel
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}
