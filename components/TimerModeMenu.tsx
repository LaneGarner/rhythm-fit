import { Ionicons } from '@expo/vector-icons';
import React, { type RefObject, useEffect, useRef, useState } from 'react';
import {
  Modal,
  ScrollView,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { DurationPickerBody, useDurationDraft } from './DurationPickerModal';
import { PickerSheetHeader } from './PickerSheet';
import {
  TIMER_MODES,
  TIMER_MODE_LABELS,
  type TimerMode,
} from '../shared/timerState';
import { useTheme } from '../theme/ThemeContext';
import { returnAccessibilityFocus } from '../utils/accessibilityFocus';

// Focus moves within the open sheet, so there is no slide to wait for.
const VIEW_SWAP_FOCUS_DELAY_MS = 100;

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
  /** Second line under the duration label, also read by screen readers. */
  durationNote?: string;
  /** Keeps the Duration row visible but not editable (Count Up). */
  durationUnavailable?: boolean;
  durationMaxMinutes?: number;
  /**
   * Saves a duration picked in the sheet; 0:00 is undefined. The picker
   * replaces the sheet's content instead of opening a second modal.
   */
  onChangeDuration?: (seconds: number | undefined) => void;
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
  durationNote,
  durationUnavailable = false,
  durationMaxMinutes = 99,
  onChangeDuration,
  restToggle,
  autoAdvanceToggle,
}: TimerModeMenuProps) {
  const { colors, colorScheme } = useTheme();
  const isDark = colorScheme === 'dark';
  const sheetBackground = colors.backgroundSecondary;
  const groupBackground = isDark ? colors.backgroundTertiary : colors.surface;
  const [view, setView] = useState<'options' | 'duration'>('options');
  const editingDuration = view === 'duration';
  const durationRowRef = useRef<View>(null);
  const durationTitleRef = useRef<Text>(null);
  const draft = useDurationDraft(
    durationSeconds === undefined
      ? undefined
      : Math.min(durationSeconds, durationMaxMinutes * 60 + 59),
    editingDuration
  );
  const durationDisabled = disabled || durationUnavailable || !onChangeDuration;

  useEffect(() => {
    if (!visible) setView('options');
  }, [visible]);

  const close = () => {
    onClose();
    returnAccessibilityFocus(returnFocusRef);
  };
  const openDurationEditor = () => {
    setView('duration');
    returnAccessibilityFocus(durationTitleRef, VIEW_SWAP_FOCUS_DELAY_MS);
  };
  const backToOptions = () => {
    setView('options');
    returnAccessibilityFocus(durationRowRef, VIEW_SWAP_FOCUS_DELAY_MS);
  };
  const confirmDuration = () => {
    onChangeDuration?.(draft.selection());
    backToOptions();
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
      onRequestClose={editingDuration ? backToOptions : close}
      onDismiss={onDismiss}
    >
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        {/* Like the picker sheets, the duration view ignores backdrop taps:
            only Cancel or Done leave it. */}
        <TouchableOpacity
          testID="timer-sheet-backdrop"
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            backgroundColor: 'rgba(0,0,0,0.4)',
          }}
          activeOpacity={1}
          disabled={editingDuration}
          onPress={close}
          accessibilityRole="button"
          accessibilityLabel="Close timer options"
          accessibilityElementsHidden={editingDuration}
          importantForAccessibility={
            editingDuration ? 'no-hide-descendants' : 'auto'
          }
        />
        <View
          accessibilityViewIsModal
          style={{
            backgroundColor: sheetBackground,
            borderTopLeftRadius: 20,
            borderTopRightRadius: 20,
            maxHeight: '85%',
            paddingBottom: 40,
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
          {editingDuration ? (
            <>
              <PickerSheetHeader
                title="Duration"
                titleRef={durationTitleRef}
                onCancel={backToOptions}
                cancelHint="Discards changes and returns to timer options"
                onDone={confirmDuration}
                doneHint="Saves the duration and returns to timer options"
              />
              <DurationPickerBody
                draft={draft}
                maxMinutes={durationMaxMinutes}
              />
            </>
          ) : (
            <>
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
                {sectionLabel('Mode')}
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
                    {sectionLabel('Duration')}
                    <View style={group}>
                      {/* Disabled text uses textSecondary instead of fading
                          the row, so it stays readable (4.5:1). */}
                      <TouchableOpacity
                        ref={durationRowRef}
                        disabled={durationDisabled}
                        onPress={openDurationEditor}
                        accessibilityRole="button"
                        accessibilityLabel={
                          durationNote
                            ? `${durationLabel}, ${durationNote}`
                            : durationLabel
                        }
                        accessibilityValue={{
                          text: `${Math.floor(durationSeconds / 60)} minutes, ${durationSeconds % 60} seconds`,
                        }}
                        accessibilityState={{ disabled: durationDisabled }}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          minHeight: 48,
                          paddingHorizontal: 16,
                          paddingVertical: 8,
                          gap: 8,
                        }}
                      >
                        <View style={{ flex: 1 }}>
                          <Text
                            style={{
                              fontSize: 16,
                              color: durationDisabled
                                ? colors.textSecondary
                                : colors.text,
                            }}
                          >
                            {durationLabel}
                          </Text>
                          {durationNote && (
                            <Text
                              style={{
                                color: colors.textSecondary,
                                fontSize: 13,
                              }}
                            >
                              {durationNote}
                            </Text>
                          )}
                        </View>
                        <Text
                          style={{
                            fontSize: 16,
                            color: colors.textSecondary,
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          {formatDuration(durationSeconds)}
                        </Text>
                        {/* Hidden, not removed, so the value doesn't move. */}
                        <Ionicons
                          name="chevron-forward"
                          size={18}
                          color={colors.textSecondary}
                          style={{ opacity: durationDisabled ? 0 : 1 }}
                          accessibilityElementsHidden
                          importantForAccessibility="no"
                        />
                      </TouchableOpacity>
                    </View>
                  </>
                )}

                {toggleRows.length > 0 && (
                  <>
                    {sectionLabel('Options')}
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
                              style={{
                                color: colors.textSecondary,
                                fontSize: 13,
                              }}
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
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}
