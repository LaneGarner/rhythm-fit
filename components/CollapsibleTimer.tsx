import React, { useState } from 'react';
import DurationPickerModal from './DurationPickerModal';
import {
  Keyboard,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { useTimer } from '../context/TimerContext';
import { useTheme } from '../theme/ThemeContext';
import { shouldStackTimerModes } from '../utils/activityControlLayout';

interface CollapsibleTimerProps {
  activityId: string;
  restToggle?: {
    enabled: boolean;
    onToggle: (value: boolean) => void;
  };
}

export default function CollapsibleTimer({
  activityId,
  restToggle,
}: CollapsibleTimerProps) {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const stackModes = shouldStackTimerModes(width, fontScale);
  const {
    timer,
    setTimerMode,
    setTargetSeconds,
    setEmomInterval,
    setEmomRounds,
  } = useTimer();
  const hasTimer = timer.activityId !== null;
  const [editingDuration, setEditingDuration] = useState(false);
  const isEmom = timer.mode === 'emom';
  const duration = isEmom ? timer.emomIntervalSeconds : timer.targetSeconds;
  const durationLabel = isEmom ? 'EMOM interval' : 'Countdown duration';
  const showDuration =
    isEmom ||
    (timer.mode === 'countDown' && !(hasTimer && timer.activityCountdown));

  return (
    <View className="px-4 pt-2 pb-1">
      {/* Mode Toggle */}
      <View
        style={{
          flexDirection: stackModes ? 'column' : 'row',
          justifyContent: 'center',
          gap: stackModes ? 8 : 0,
          width: '100%',
        }}
      >
        <TouchableOpacity
          onPress={() => setTimerMode('countUp')}
          disabled={timer.isRunning}
          className="px-4 py-2 rounded-l-lg"
          style={{
            minHeight: 44,
            justifyContent: 'center',
            ...(stackModes ? { width: '100%', borderRadius: 8 } : {}),
            backgroundColor:
              timer.mode === 'countUp'
                ? colors.primary.main
                : colors.backgroundTertiary,
          }}
          accessibilityRole="button"
          accessibilityLabel={`Count up timer${timer.mode === 'countUp' ? ', selected' : ''}`}
          accessibilityState={{
            selected: timer.mode === 'countUp',
            disabled: timer.isRunning,
          }}
        >
          <Text
            className="font-semibold"
            style={{
              color: timer.mode === 'countUp' ? '#fff' : colors.textSecondary,
              textAlign: stackModes ? 'center' : undefined,
            }}
          >
            Count Up
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setTimerMode('countDown')}
          disabled={timer.isRunning}
          className="px-4 py-2"
          style={{
            minHeight: 44,
            justifyContent: 'center',
            ...(stackModes ? { width: '100%', borderRadius: 8 } : {}),
            backgroundColor:
              timer.mode === 'countDown'
                ? colors.primary.main
                : colors.backgroundTertiary,
          }}
          accessibilityRole="button"
          accessibilityLabel={`Count down timer${timer.mode === 'countDown' ? ', selected' : ''}`}
          accessibilityState={{
            selected: timer.mode === 'countDown',
            disabled: timer.isRunning,
          }}
        >
          <Text
            className="font-semibold"
            style={{
              color: timer.mode === 'countDown' ? '#fff' : colors.textSecondary,
              textAlign: stackModes ? 'center' : undefined,
            }}
          >
            Count Down
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setTimerMode('emom')}
          disabled={timer.isRunning}
          className="px-4 py-2 rounded-r-lg"
          style={{
            minHeight: 44,
            justifyContent: 'center',
            ...(stackModes ? { width: '100%', borderRadius: 8 } : {}),
            backgroundColor:
              timer.mode === 'emom'
                ? colors.primary.main
                : colors.backgroundTertiary,
          }}
          accessibilityRole="button"
          accessibilityLabel={`EMOM interval timer${timer.mode === 'emom' ? ', selected' : ''}`}
          accessibilityState={{
            selected: timer.mode === 'emom',
            disabled: timer.isRunning,
          }}
        >
          <Text
            className="font-semibold"
            style={{
              color: timer.mode === 'emom' ? '#fff' : colors.textSecondary,
              textAlign: stackModes ? 'center' : undefined,
            }}
          >
            EMOM
          </Text>
        </TouchableOpacity>
      </View>

      {showDuration && (
        <View className="items-center mt-5 mb-1">
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={durationLabel}
            accessibilityValue={{
              text: `${Math.floor(duration / 60)} minutes, ${duration % 60} seconds`,
            }}
            accessibilityState={{ disabled: timer.isRunning }}
            disabled={timer.isRunning}
            onPress={() => setEditingDuration(true)}
            className="px-4 py-2 border rounded-lg"
            style={{
              minHeight: 44,
              justifyContent: 'center',
              alignItems: 'center',
              ...(stackModes ? { width: '100%' } : {}),
              backgroundColor: colors.inputBackground,
              borderColor: colors.inputBorder,
            }}
          >
            <Text style={{ color: colors.text }}>
              {Math.floor(duration / 60)} min{' '}
              {String(duration % 60).padStart(2, '0')} sec
              {isEmom ? ' interval' : ''}
            </Text>
          </TouchableOpacity>
          {editingDuration && (
            <DurationPickerModal
              visible
              value={Math.min(duration, 99 * 60 + 59)}
              maxMinutes={99}
              onCancel={() => setEditingDuration(false)}
              onConfirm={seconds => {
                if (!timer.isRunning) {
                  if (isEmom) setEmomInterval(seconds ?? 1);
                  else setTargetSeconds(seconds ?? 0);
                }
                setEditingDuration(false);
              }}
            />
          )}
        </View>
      )}

      {isEmom && (
        <View className="mt-2 mb-1">
          <View
            style={{
              flexDirection: stackModes ? 'column' : 'row',
              justifyContent: 'center',
              alignItems: 'center',
              gap: stackModes ? 8 : 0,
            }}
          >
            <TextInput
              editable={!timer.isRunning}
              accessibilityState={{ disabled: timer.isRunning }}
              value={
                timer.emomTotalRounds > 0 ? String(timer.emomTotalRounds) : ''
              }
              onChangeText={text => {
                setEmomRounds(parseInt(text) || 0);
              }}
              keyboardType="numeric"
              maxLength={3}
              className="w-16 px-3 py-2 border rounded-lg"
              style={{
                minHeight: 44,
                ...(stackModes ? { width: '100%' } : {}),
                textAlign: 'center',
                backgroundColor: colors.inputBackground,
                borderColor: colors.inputBorder,
                color: colors.text,
              }}
              placeholder="0"
              placeholderTextColor={colors.textSecondary}
              returnKeyType="done"
              onSubmitEditing={() => Keyboard.dismiss()}
              accessibilityLabel="Total rounds"
            />
            <Text
              className={stackModes ? 'text-base' : 'ml-2 text-base'}
              style={{ color: colors.textSecondary, textAlign: 'center' }}
            >
              rounds
            </Text>
          </View>
        </View>
      )}

      {/* Round indicator (EMOM while running/paused) */}
      {timer.mode === 'emom' && hasTimer && timer.emomCurrentRound > 0 && (
        <Text
          className="text-center text-base font-semibold mb-1"
          style={{ color: colors.textSecondary }}
          accessibilityLabel={`Round ${timer.emomCurrentRound} of ${timer.emomTotalRounds}`}
        >
          Round {timer.emomCurrentRound} of {timer.emomTotalRounds}
        </Text>
      )}

      {/* Show notice if timer is running on another activity */}
      {hasTimer && timer.activityId !== activityId && (
        <Text
          className="text-sm text-center mb-3"
          style={{ color: colors.warning.foreground }}
        >
          Shared timer: {timer.activityName}
        </Text>
      )}

      {restToggle && (
        <View
          className="mt-4 pt-4"
          style={{ borderTopWidth: 1, borderTopColor: colors.border }}
        >
          <View className="flex-row items-center justify-between">
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text
                className="text-base font-medium"
                style={{ color: colors.text }}
              >
                Auto rest countdown
              </Text>
              <Text className="text-sm" style={{ color: colors.textSecondary }}>
                Start automatically after completed sets
              </Text>
            </View>
            <Switch
              value={restToggle.enabled}
              onValueChange={restToggle.onToggle}
              trackColor={{
                false: colors.border,
                true: colors.primary.main,
              }}
              accessibilityLabel="Auto rest countdown"
            />
          </View>
        </View>
      )}
    </View>
  );
}
