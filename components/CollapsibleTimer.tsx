import { Ionicons } from '@expo/vector-icons';
import React, { useRef, useState } from 'react';
import { TimerModeMenu } from './TimerModeMenu';
import {
  Keyboard,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useTimer } from '../context/TimerContext';
import { useTheme } from '../theme/ThemeContext';
import { TIMER_MODE_LABELS, type TimerMode } from '../shared/timerState';

interface TimerToggle {
  enabled: boolean;
  onToggle: (value: boolean) => void;
}

interface CollapsibleTimerProps {
  activityId: string;
  restToggle?: TimerToggle;
  autoAdvanceToggle?: TimerToggle;
}

// Same height in every mode, so switching modes doesn't move the sheet.
const DURATION_NOTES: Record<TimerMode, string> = {
  countDown: 'Counts down from this time',
  countUp: 'Not used in Count Up',
  emom: 'Length of each round',
};

export default function CollapsibleTimer({
  activityId,
  restToggle,
  autoAdvanceToggle,
}: CollapsibleTimerProps) {
  const { colors, colorScheme } = useTheme();
  const {
    timer,
    setTimerMode,
    setTargetSeconds,
    setEmomInterval,
    setEmomRounds,
  } = useTimer();
  const hasTimer = timer.activityId !== null;
  const [menuOpen, setMenuOpen] = useState(false);
  const modeButtonRef = useRef<View>(null);
  const isEmom = timer.mode === 'emom';
  const duration = isEmom ? timer.emomIntervalSeconds : timer.targetSeconds;
  const showDuration = !(
    hasTimer &&
    (timer.isRest || (timer.mode === 'countDown' && timer.activityCountdown))
  );
  const emomActive = isEmom && hasTimer && timer.emomCurrentRound > 0;
  const lockedLabel =
    hasTimer && timer.isRest
      ? 'Rest timer'
      : hasTimer && timer.activityCountdown
        ? 'Activity timer'
        : emomActive
          ? `EMOM · Round ${timer.emomCurrentRound} of ${timer.emomTotalRounds}`
          : null;
  const pillBackground =
    colorScheme === 'dark'
      ? 'rgba(255, 255, 255, 0.08)'
      : colors.backgroundSecondary;
  const pillStyle = {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 4,
    backgroundColor: pillBackground,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 6,
    minHeight: 32,
  };
  const pillText = {
    color: colors.text,
    fontSize: 15,
    fontWeight: '600' as const,
  };

  const changeDuration = (seconds: number | undefined) => {
    if (timer.isRunning) return;
    if (isEmom) setEmomInterval(seconds ?? 1);
    else setTargetSeconds(seconds ?? 0);
  };

  return (
    <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 4 }}>
      {hasTimer && timer.activityId !== activityId && (
        <Text
          style={{
            color: colors.warning.foreground,
            fontSize: 13,
            fontWeight: '600',
            textAlign: 'center',
            marginBottom: 6,
          }}
        >
          Shared timer: {timer.activityName}
        </Text>
      )}
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          justifyContent: 'center',
          alignItems: 'center',
          gap: 8,
        }}
      >
        {lockedLabel ? (
          <View
            accessible
            accessibilityLabel={
              emomActive && !(hasTimer && timer.isRest)
                ? `EMOM, Round ${timer.emomCurrentRound} of ${timer.emomTotalRounds}`
                : lockedLabel
            }
            style={pillStyle}
          >
            <Text style={pillText}>{lockedLabel}</Text>
          </View>
        ) : (
          <TouchableOpacity
            ref={modeButtonRef}
            onPress={() => setMenuOpen(true)}
            disabled={timer.isRunning}
            accessibilityRole="button"
            accessibilityLabel="Timer options"
            accessibilityValue={{ text: TIMER_MODE_LABELS[timer.mode] }}
            accessibilityState={{ disabled: timer.isRunning }}
            accessibilityHint={
              timer.isRunning
                ? 'Pause the timer to change timer options'
                : 'Shows the timer mode, duration, and options'
            }
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={pillStyle}
          >
            <Text
              style={
                timer.isRunning
                  ? { ...pillText, color: colors.textSecondary }
                  : pillText
              }
            >
              {TIMER_MODE_LABELS[timer.mode]}
            </Text>
            <Ionicons
              name={timer.isRunning ? 'lock-closed' : 'chevron-down'}
              size={14}
              color={timer.isRunning ? colors.textSecondary : colors.text}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
          </TouchableOpacity>
        )}
        {isEmom && !lockedLabel && (
          <View style={pillStyle}>
            <Text style={{ ...pillText, color: colors.textSecondary }}>×</Text>
            <TextInput
              editable={!timer.isRunning}
              accessibilityState={{ disabled: timer.isRunning }}
              value={
                timer.emomTotalRounds > 0 ? String(timer.emomTotalRounds) : ''
              }
              onChangeText={text => setEmomRounds(parseInt(text) || 0)}
              keyboardType="numeric"
              maxLength={3}
              placeholder="0"
              placeholderTextColor={colors.textSecondary}
              returnKeyType="done"
              onSubmitEditing={() => Keyboard.dismiss()}
              accessibilityLabel="Total rounds"
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              style={{
                ...pillText,
                width: 36,
                paddingVertical: 0,
                textAlign: 'center',
              }}
            />
            <Text style={{ ...pillText, color: colors.textSecondary }}>
              rounds
            </Text>
          </View>
        )}
      </View>
      <TimerModeMenu
        visible={menuOpen}
        mode={timer.mode}
        disabled={timer.isRunning}
        onSelect={setTimerMode}
        onClose={() => setMenuOpen(false)}
        returnFocusRef={modeButtonRef}
        durationSeconds={showDuration ? duration : undefined}
        durationNote={DURATION_NOTES[timer.mode]}
        durationUnavailable={timer.mode === 'countUp'}
        durationMaxMinutes={99}
        onChangeDuration={changeDuration}
        restToggle={restToggle}
        autoAdvanceToggle={autoAdvanceToggle}
      />
    </View>
  );
}
