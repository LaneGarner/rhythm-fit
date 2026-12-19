import React, { useEffect, useState } from 'react';
import {
  Alert,
  Animated,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import TimerDigits from './TimerDigits';
import { useTimer } from '../context/TimerContext';
import { timerHeading } from '../shared/timerState';
import { useTheme } from '../theme/ThemeContext';
import { shouldStackTimerActions } from '../utils/activityControlLayout';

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
  const actionButtonWidth = Math.ceil(32 + 56 * fontScale);
  const stackActions = shouldStackTimerActions(width, fontScale);
  const {
    timer,
    startTimer,
    startCountdown,
    switchTimer,
    pauseTimer,
    resumeTimer,
    resetTimer,
    formatTime,
  } = useTimer();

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

  const dockAt = Math.max(1, threshold ?? 1);
  const digitsSize =
    threshold === null
      ? 72
      : scrollY.interpolate({
          inputRange: [Math.max(0, dockAt - 80), dockAt],
          outputRange: [72, 32],
          extrapolate: 'clamp',
        });

  const topPadding =
    threshold === null
      ? 0
      : scrollY.interpolate({
          inputRange: [Math.max(0, dockAt - 80), dockAt],
          outputRange: [0, 4],
          extrapolate: 'clamp',
        });

  // The expanded timer shows this heading at its top. Once that scrolls
  // away, the docked bar takes it over so the timer type stays visible.
  const [headingHeight, setHeadingHeight] = useState(0);
  const [docked, setDocked] = useState(false);
  useEffect(() => {
    if (threshold === null) return;
    const id = scrollY.addListener(({ value }) => setDocked(value >= dockAt));
    return () => scrollY.removeListener(id);
  }, [scrollY, threshold, dockAt]);
  const headingProgress =
    threshold === null
      ? 0
      : scrollY.interpolate({
          inputRange: [Math.max(0, dockAt - 40), dockAt],
          outputRange: [0, 1],
          extrapolate: 'clamp',
        });
  const headingSpace = Animated.multiply(headingProgress, headingHeight);
  // Cancels the container gap while the heading has no height.
  const headingGapOffset = Animated.add(
    Animated.multiply(headingProgress, 4),
    -4
  );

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

  return (
    <Animated.View
      style={{
        backgroundColor,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
        paddingTop: topPadding,
        paddingBottom: 10,
        paddingHorizontal: 16,
        alignItems: 'center',
        gap: 4,
      }}
    >
      <Animated.View
        accessibilityElementsHidden={!docked}
        importantForAccessibility={docked ? 'auto' : 'no-hide-descendants'}
        style={{
          alignSelf: 'stretch',
          height: headingSpace,
          marginBottom: headingGapOffset,
          opacity: headingProgress,
          overflow: 'hidden',
        }}
      >
        <Text
          accessibilityRole="header"
          onLayout={({ nativeEvent: { layout } }) =>
            setHeadingHeight(layout.height)
          }
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            color: colors.textSecondary,
            fontWeight: '600',
            textAlign: 'center',
          }}
        >
          {timerHeading(timer)}
        </Text>
      </Animated.View>
      <View
        style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 1 }}
      >
        <TimerDigits
          animatedSize={digitsSize}
          compact
          value={formatTime(
            hasTimer
              ? timerSeconds
              : timer.mode === 'countDown'
                ? timer.targetSeconds
                : timer.mode === 'emom'
                  ? timer.emomIntervalSeconds
                  : 0
          )}
        />
        {timer.mode === 'emom' && hasTimer && timer.emomCurrentRound > 0 && (
          <Text
            style={{
              fontSize: 12,
              fontWeight: '600',
              color: colors.textSecondary,
              marginLeft: 8,
            }}
            accessibilityLabel={`Round ${timer.emomCurrentRound} of ${timer.emomTotalRounds}`}
          >
            R{timer.emomCurrentRound}/{timer.emomTotalRounds}
          </Text>
        )}
      </View>
      <View
        style={{
          flexDirection: stackActions ? 'column' : 'row',
          gap: 8,
          width: stackActions ? '100%' : undefined,
        }}
      >
        {!isTimerRunning ? (
          <TouchableOpacity
            onPress={isPaused ? resumeTimer : handleStart}
            style={{
              backgroundColor,
              borderWidth: 2,
              borderColor: colors.success.foreground,
              paddingHorizontal: 14,
              width: stackActions ? '100%' : actionButtonWidth,
              alignItems: 'center',
              justifyContent: 'center',
              minHeight: 44,
              paddingVertical: 6,
              borderRadius: 6,
            }}
            accessibilityRole="button"
            accessibilityLabel={isPaused ? 'Resume timer' : 'Start timer'}
          >
            <Text
              style={{
                color: colors.success.foreground,
                fontWeight: '600',
                fontSize: 13,
              }}
            >
              {isPaused ? 'Resume' : 'Start'}
            </Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            onPress={pauseTimer}
            style={{
              backgroundColor,
              borderWidth: 2,
              borderColor: colors.warning.foreground,
              paddingHorizontal: 14,
              width: stackActions ? '100%' : actionButtonWidth,
              alignItems: 'center',
              justifyContent: 'center',
              minHeight: 44,
              paddingVertical: 6,
              borderRadius: 6,
            }}
            accessibilityRole="button"
            accessibilityLabel="Pause timer"
          >
            <Text
              style={{
                color: colors.warning.foreground,
                fontWeight: '600',
                fontSize: 13,
              }}
            >
              Pause
            </Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity
          onPress={onSkipRest ?? resetTimer}
          disabled={!hasTimer}
          style={{
            backgroundColor,
            borderWidth: 2,
            borderColor: hasTimer ? colors.error.foreground : colors.border,
            width: stackActions ? '100%' : actionButtonWidth,
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: 44,
            paddingVertical: 6,
            borderRadius: 6,
          }}
          accessibilityRole="button"
          accessibilityLabel={onSkipRest ? 'Skip rest' : 'Reset timer'}
          accessibilityState={{ disabled: !hasTimer }}
        >
          <Text
            style={{
              color: hasTimer ? colors.error.foreground : colors.textSecondary,
              fontWeight: '600',
              fontSize: 13,
            }}
          >
            {onSkipRest ? 'Skip' : 'Reset'}
          </Text>
        </TouchableOpacity>
      </View>
    </Animated.View>
  );
}
