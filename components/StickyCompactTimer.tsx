import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import DurationPickerModal from './DurationPickerModal';
import TimerDigits from './TimerDigits';
import { useTimer } from '../context/TimerContext';
import { useTheme } from '../theme/ThemeContext';
import {
  getExpandedTimerMetrics,
  getTimerSideButtonWidth,
  shouldStackFlankedTimer,
  shouldStackTimerActions,
} from '../utils/activityControlLayout';

interface StickyCompactTimerProps {
  activityId: string;
  activityName: string;
  scrollY: Animated.Value;
  onSkipRest?: () => void;
  threshold: number | null;
}

export default function StickyCompactTimer({
  activityId,
  activityName,
  scrollY,
  onSkipRest,
  threshold,
}: StickyCompactTimerProps) {
  const { colors, colorScheme } = useTheme();
  const backgroundColor =
    colorScheme === 'dark' ? colors.background : colors.surface;
  const { width, fontScale } = useWindowDimensions();
  const stackActions = shouldStackTimerActions(width, fontScale);
  const stackFlanked = shouldStackFlankedTimer(width, fontScale);
  const {
    timer,
    startTimer,
    startCountdown,
    switchTimer,
    pauseTimer,
    resumeTimer,
    resetTimer,
    setTargetSeconds,
    setEmomInterval,
    formatTime,
  } = useTimer();
  const [editingDuration, setEditingDuration] = useState(false);
  const clockRef = useRef<View>(null);

  const hasTimer = timer.activityId !== null;
  const isTimerRunning = hasTimer && timer.isRunning;
  const timerSeconds = hasTimer ? timer.seconds : 0;
  const isPaused =
    hasTimer &&
    !timer.isRunning &&
    ((timer.mode === 'countUp' && timerSeconds > 0) ||
      (timer.mode === 'countDown' &&
        timerSeconds <
          (timer.activityCountdown?.seconds ?? timer.targetSeconds) &&
        timerSeconds > 0) ||
      (timer.mode === 'emom' &&
        timer.emomCurrentRound > 0 &&
        timerSeconds < timer.emomIntervalSeconds &&
        timerSeconds > 0));
  const isEmom = timer.mode === 'emom';
  const emomActive = isEmom && hasTimer && timer.emomCurrentRound > 0;
  const canEditDuration =
    !timer.isRunning &&
    !(hasTimer && timer.isRest) &&
    (isEmom ||
      (timer.mode === 'countDown' && !(hasTimer && timer.activityCountdown)));
  const duration = isEmom ? timer.emomIntervalSeconds : timer.targetSeconds;

  const displayTime = formatTime(
    hasTimer
      ? timerSeconds
      : timer.mode === 'countDown'
        ? timer.targetSeconds
        : isEmom
          ? timer.emomIntervalSeconds
          : 0
  );
  const { clockFontSize, buttonWidth, buttonHeight } = getExpandedTimerMetrics(
    width,
    displayTime.length,
    fontScale
  );

  const dockAt = Math.max(1, threshold ?? 1);
  const [docked, setDocked] = useState(false);
  useEffect(() => {
    if (threshold === null) return;
    const id = scrollY.addListener(({ value }) => setDocked(value >= dockAt));
    return () => scrollY.removeListener(id);
  }, [scrollY, threshold, dockAt]);

  const handleStart = () => {
    if (hasTimer && timer.activityCountdown) {
      startCountdown(
        timer.activityId!,
        timer.activityName,
        timer.activityCountdown.seconds,
        timer.activityCountdown.setId
      );
      return;
    }
    const success = startTimer(
      timer.activityId ?? activityId,
      timer.activityId ? timer.activityName : activityName
    );
    if (!success) {
      Alert.alert(
        'Timer Already Running',
        `You have a timer running for "${timer.activityName}". Only one timer can run at a time.`,
        [
          { text: 'Keep Current Timer', style: 'cancel' },
          {
            text: 'Switch to This Activity',
            onPress: () => switchTimer(activityId, activityName),
          },
        ]
      );
    }
  };

  const primary = isTimerRunning
    ? {
        label: 'Pause',
        a11y: 'Pause timer',
        color: colors.warning.foreground,
        onPress: pauseTimer,
      }
    : {
        label: isPaused ? 'Resume' : 'Start',
        a11y: isPaused ? 'Resume timer' : 'Start timer',
        color: colors.success.foreground,
        onPress: isPaused ? resumeTimer : handleStart,
      };
  const resetColor = hasTimer ? colors.error.foreground : colors.border;

  // `size` sets the expanded (flanked) or docked button dimensions.
  const renderButtons = (size: object, fill: boolean) => {
    const base = {
      backgroundColor,
      borderWidth: 1.5,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
      ...size,
      ...(fill ? { flex: 1, width: undefined } : {}),
    };
    const label = { fontWeight: '600' as const, fontSize: 15 };
    return {
      primaryButton: (
        <TouchableOpacity
          key="primary"
          testID="timer-primary-button"
          onPress={primary.onPress}
          style={{ ...base, borderColor: primary.color }}
          accessibilityRole="button"
          accessibilityLabel={primary.a11y}
        >
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            style={{ ...label, color: primary.color }}
          >
            {primary.label}
          </Text>
        </TouchableOpacity>
      ),
      resetButton: (
        <TouchableOpacity
          key="reset"
          testID="timer-reset-button"
          onPress={onSkipRest ?? resetTimer}
          disabled={!hasTimer}
          style={{ ...base, borderColor: resetColor }}
          accessibilityRole="button"
          accessibilityLabel={onSkipRest ? 'Skip rest' : 'Reset timer'}
          accessibilityState={{ disabled: !hasTimer }}
        >
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            style={{
              ...label,
              color: hasTimer ? colors.error.foreground : colors.textSecondary,
            }}
          >
            {onSkipRest ? 'Skip' : 'Reset'}
          </Text>
        </TouchableOpacity>
      ),
    };
  };

  const durationPicker = editingDuration && (
    <DurationPickerModal
      visible
      value={Math.min(duration, 99 * 60 + 59)}
      maxMinutes={99}
      returnFocusRef={clockRef}
      onCancel={() => setEditingDuration(false)}
      onConfirm={seconds => {
        if (!timer.isRunning) {
          if (isEmom) setEmomInterval(seconds ?? 1);
          else setTargetSeconds(seconds ?? 0);
        }
        setEditingDuration(false);
      }}
    />
  );

  if (docked) {
    const tag = emomActive
      ? {
          text: `R${timer.emomCurrentRound}/${timer.emomTotalRounds}`,
          a11y: `Round ${timer.emomCurrentRound} of ${timer.emomTotalRounds}`,
        }
      : hasTimer && timer.isRest
        ? { text: 'Rest', a11y: 'Rest timer' }
        : hasTimer && timer.activityCountdown
          ? { text: 'Set', a11y: 'Activity timer' }
          : null;
    // Fixed, label-independent width so Start/Pause/Resume never resize;
    // stacked buttons stretch full width instead.
    const { primaryButton, resetButton } = renderButtons(
      {
        minHeight: 44,
        ...(stackActions
          ? {}
          : { width: getTimerSideButtonWidth(fontScale, 76) }),
        paddingHorizontal: 8,
        borderRadius: 10,
      },
      false
    );
    return (
      <View
        style={{
          backgroundColor,
          minHeight: 56,
          paddingHorizontal: 16,
          paddingVertical: 8,
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
          flexDirection: stackActions ? 'column' : 'row',
          alignItems: stackActions ? 'stretch' : 'center',
          justifyContent: 'space-between',
          gap: stackActions ? 8 : 12,
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: stackActions ? 'center' : 'flex-start',
            gap: 8,
            flexShrink: 1,
          }}
        >
          <TimerDigits value={displayTime} size={28} />
          {tag && (
            <Text
              accessibilityLabel={tag.a11y}
              style={{
                color: colors.textSecondary,
                fontSize: 13,
                fontWeight: '600',
                paddingHorizontal: 8,
                paddingVertical: 2,
                borderRadius: 999,
                overflow: 'hidden',
                backgroundColor:
                  colorScheme === 'dark'
                    ? 'rgba(255, 255, 255, 0.08)'
                    : colors.backgroundSecondary,
              }}
            >
              {tag.text}
            </Text>
          )}
        </View>
        <View
          style={{
            flexDirection: stackActions ? 'column' : 'row',
            gap: stackActions ? 8 : 14,
          }}
        >
          {primaryButton}
          {resetButton}
        </View>
        {durationPicker}
      </View>
    );
  }

  // Same box whether pressable or not, so the digits never shift; no fill,
  // so they sit on the timer area's own background.
  const clockContainer = {
    paddingHorizontal: 14,
    paddingVertical: 4,
    minHeight: 56,
    justifyContent: 'center' as const,
    alignItems: 'center' as const,
    flexShrink: 1,
  };
  const clock = canEditDuration ? (
    <TouchableOpacity
      ref={clockRef}
      onPress={() => setEditingDuration(true)}
      accessibilityRole="button"
      accessibilityLabel={`Edit timer duration, ${displayTime}`}
      accessibilityHint="Double tap to edit duration"
      testID="timer-clock"
      style={clockContainer}
    >
      <TimerDigits value={displayTime} size={clockFontSize} />
    </TouchableOpacity>
  ) : (
    <View ref={clockRef} testID="timer-clock" style={clockContainer}>
      <TimerDigits value={displayTime} size={clockFontSize} />
    </View>
  );

  // Both sides share one fixed width (not minWidth) so a wider label such as
  // "Resume" can't grow a button and push the clock off centre.
  const flankedSize = {
    width: buttonWidth,
    paddingHorizontal: 8,
    minHeight: buttonHeight,
    borderRadius: 14,
  };
  const { primaryButton, resetButton } = renderButtons(
    stackFlanked && stackActions
      ? { ...flankedSize, width: '100%' }
      : flankedSize,
    stackFlanked && !stackActions
  );

  return (
    <View
      style={{
        backgroundColor,
        paddingHorizontal: 16,
        paddingTop: 6,
        paddingBottom: 14,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
      }}
    >
      {stackFlanked ? (
        <View style={{ alignItems: 'center', gap: 16 }}>
          {clock}
          <View
            style={{
              flexDirection: stackActions ? 'column' : 'row',
              alignSelf: 'stretch',
              gap: 16,
            }}
          >
            {resetButton}
            {primaryButton}
          </View>
        </View>
      ) : (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          {resetButton}
          {clock}
          {primaryButton}
        </View>
      )}
      {durationPicker}
    </View>
  );
}
