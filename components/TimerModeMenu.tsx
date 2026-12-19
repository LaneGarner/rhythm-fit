import { Ionicons } from '@expo/vector-icons';
import React, { type RefObject } from 'react';
import {
  Modal,
  ScrollView,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  TIMER_MODES,
  TIMER_MODE_LABELS,
  type TimerMode,
} from '../shared/timerState';
import { useTheme } from '../theme/ThemeContext';
import { returnAccessibilityFocus } from '../utils/accessibilityFocus';

interface TimerToggle {
  enabled: boolean;
  onToggle: (value: boolean) => void;
}

interface TimerModeMenuProps {
  visible: boolean;
  mode: TimerMode;
  /** Modes and duration can't change while the timer runs. */
  disabled: boolean;
  onSelect: (mode: TimerMode) => void;
  onClose: () => void;
  /** Fires once the sheet has fully closed (iOS). */
  onDismiss?: () => void;
  /** The control that opened the sheet; focus returns to it on close. */
  returnFocusRef?: RefObject<unknown>;
  /** Shows the Duration row when defined. */
  durationSeconds?: number;
  durationLabel?: string;
  onEditDuration?: () => void;
  restToggle?: TimerToggle;
  autoAdvanceToggle?: TimerToggle;
}

function formatDuration(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Bottom sheet with the timer mode, duration, and options. */
export function TimerModeMenu({
  visible,
  mode,
  disabled,
  onSelect,
  onClose,
  onDismiss,
  returnFocusRef,
  durationSeconds,
  durationLabel = 'Set duration',
  onEditDuration,
  restToggle,
  autoAdvanceToggle,
}: TimerModeMenuProps) {
  const { colors, colorScheme } = useTheme();
  const isDark = colorScheme === 'dark';
  const sheetBackground = colors.backgroundSecondary;
  const groupBackground = isDark ? colors.backgroundTertiary : colors.surface;
  const close = () => {
    onClose();
    returnAccessibilityFocus(returnFocusRef);
  };

  const toggleRows = [
    restToggle && {
      toggle: restToggle,
      title: 'Auto rest countdown',
      detail: 'Start automatically after completed sets',
    },
    autoAdvanceToggle && {
      toggle: autoAdvanceToggle,
      title: 'Complete timed sets automatically',
      detail: 'Mark the set done when its timer finishes',
    },
  ].filter(row => !!row);

  const sectionLabel = (label: string) => (
    <Text
      style={{
        color: colors.textSecondary,
        fontSize: 13,
        fontWeight: '600',
        letterSpacing: 0.5,
        marginTop: 20,
        marginBottom: 6,
        marginHorizontal: 16,
      }}
    >
      {label}
    </Text>
  );
  const group = {
    backgroundColor: groupBackground,
    borderRadius: 12,
    marginHorizontal: 16,
    overflow: 'hidden' as const,
  };
  const divider = {
    borderTopWidth: 1,
    borderTopColor: colors.border,
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      presentationStyle="overFullScreen"
      onRequestClose={close}
      onDismiss={onDismiss}
    >
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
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
          accessibilityLabel="Close timer options"
        />
        <View
          accessibilityViewIsModal
          style={{
            backgroundColor: sheetBackground,
            borderTopLeftRadius: 20,
            borderTopRightRadius: 20,
            maxHeight: '85%',
            paddingBottom: 32,
          }}
        >
          <View
            accessibilityElementsHidden
            importantForAccessibility="no"
            style={{
              alignSelf: 'center',
              width: 36,
              height: 5,
              borderRadius: 3,
              marginTop: 8,
              backgroundColor: colors.border,
            }}
          />
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              paddingHorizontal: 16,
              minHeight: 48,
            }}
          >
            {/* Balances Done so the title stays centered. */}
            <View style={{ minWidth: 64 }} />
            <Text
              accessibilityRole="header"
              style={{
                flex: 1,
                color: colors.text,
                fontSize: 17,
                fontWeight: '600',
                textAlign: 'center',
              }}
            >
              Timer
            </Text>
            <TouchableOpacity
              onPress={close}
              accessibilityRole="button"
              accessibilityLabel="Done"
              style={{
                minHeight: 44,
                minWidth: 64,
                justifyContent: 'center',
                alignItems: 'flex-end',
              }}
            >
              <Text
                style={{
                  color: colors.primary.foreground,
                  fontSize: 17,
                  fontWeight: '600',
                }}
              >
                Done
              </Text>
            </TouchableOpacity>
          </View>
          <ScrollView bounces={false}>
            {sectionLabel('MODE')}
            <View style={group}>
              {TIMER_MODES.map((option, index) => {
                const selected = option === mode;
                return (
                  <TouchableOpacity
                    key={option}
                    disabled={disabled}
                    onPress={() => onSelect(option)}
                    accessibilityRole="menuitem"
                    accessibilityLabel={`${TIMER_MODE_LABELS[option]} timer`}
                    accessibilityState={{ selected, disabled }}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      minHeight: 48,
                      paddingHorizontal: 16,
                      paddingVertical: 8,
                      opacity: disabled && !selected ? 0.5 : 1,
                      ...(index > 0 ? divider : {}),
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
                        color={colors.primary.foreground}
                        accessibilityElementsHidden
                        importantForAccessibility="no"
                      />
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
            {disabled && (
              <Text
                style={{
                  color: colors.textSecondary,
                  fontSize: 13,
                  marginTop: 6,
                  marginHorizontal: 16,
                }}
              >
                Pause the timer to change the mode.
              </Text>
            )}

            {durationSeconds !== undefined && (
              <>
                {sectionLabel('DURATION')}
                <View style={group}>
                  <TouchableOpacity
                    disabled={disabled || !onEditDuration}
                    onPress={onEditDuration}
                    accessibilityRole="button"
                    accessibilityLabel={durationLabel}
                    accessibilityValue={{
                      text: `${Math.floor(durationSeconds / 60)} minutes, ${durationSeconds % 60} seconds`,
                    }}
                    accessibilityState={{
                      disabled: disabled || !onEditDuration,
                    }}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      minHeight: 48,
                      paddingHorizontal: 16,
                      paddingVertical: 8,
                      gap: 8,
                      opacity: disabled ? 0.5 : 1,
                    }}
                  >
                    <Text style={{ flex: 1, fontSize: 16, color: colors.text }}>
                      {durationLabel}
                    </Text>
                    <Text
                      style={{
                        fontSize: 16,
                        color: colors.textSecondary,
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      {formatDuration(durationSeconds)}
                    </Text>
                    <Ionicons
                      name="chevron-forward"
                      size={18}
                      color={colors.textSecondary}
                      accessibilityElementsHidden
                      importantForAccessibility="no"
                    />
                  </TouchableOpacity>
                </View>
              </>
            )}

            {toggleRows.length > 0 && (
              <>
                {sectionLabel('OPTIONS')}
                <View style={group}>
                  {toggleRows.map((row, index) => (
                    <View
                      key={row.title}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        minHeight: 56,
                        paddingHorizontal: 16,
                        paddingVertical: 10,
                        ...(index > 0 ? divider : {}),
                      }}
                    >
                      <View style={{ flex: 1, paddingRight: 12 }}>
                        <Text
                          style={{
                            color: colors.text,
                            fontSize: 16,
                            fontWeight: '500',
                          }}
                        >
                          {row.title}
                        </Text>
                        <Text
                          style={{ color: colors.textSecondary, fontSize: 13 }}
                        >
                          {row.detail}
                        </Text>
                      </View>
                      <Switch
                        value={row.toggle.enabled}
                        onValueChange={row.toggle.onToggle}
                        trackColor={{
                          false: colors.border,
                          true: colors.primary.main,
                        }}
                        accessibilityLabel={row.title}
                      />
                    </View>
                  ))}
                </View>
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
