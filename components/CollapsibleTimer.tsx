import { Ionicons } from '@expo/vector-icons';
import React, { useRef, useState } from 'react';
import DurationPickerModal from './DurationPickerModal';
import { TimerModeMenu } from './TimerModeMenu';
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
import { TIMER_MODE_LABELS, timerHeading } from '../shared/timerState';
import { shouldStackTimerControls } from '../utils/activityControlLayout';

interface TimerToggle {
  enabled: boolean;
  onToggle: (value: boolean) => void;
}

interface CollapsibleTimerProps {
  activityId: string;
  restToggle?: TimerToggle;
  autoAdvanceToggle?: TimerToggle;
}

export default function CollapsibleTimer({
  activityId,
  restToggle,
  autoAdvanceToggle,
}: CollapsibleTimerProps) {
  const { colors } = useTheme();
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
  const { width, fontScale } = useWindowDimensions();
  const stackControls = shouldStackTimerControls(width, fontScale);
  const {
    timer,
    setTimerMode,
    setTargetSeconds,
    setEmomInterval,
    setEmomRounds,
  } = useTimer();
  const hasTimer = timer.activityId !== null;
  const [editingDuration, setEditingDuration] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const moreButtonRef = useRef<View>(null);
  const editButtonRef = useRef<View>(null);
  const heading = timerHeading(timer);
  const isEmom = timer.mode === 'emom';
  const duration = isEmom ? timer.emomIntervalSeconds : timer.targetSeconds;
  const durationLabel = isEmom ? 'EMOM interval' : 'Time set';
  const showDuration =
    isEmom ||
    (timer.mode === 'countDown' && !(hasTimer && timer.activityCountdown));

  return (
    <View className="px-4 pt-2 pb-1">
      {/* Heading names the active timer; the More menu holds the modes. */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: 44,
        }}
      >
        {/* Balances the More button so the heading stays centered. */}
        <View style={{ width: 44 }} />
        <Text
          accessibilityRole="header"
          style={{
            flex: 1,
            color: colors.textSecondary,
            fontSize: 15,
            fontWeight: '600',
            textAlign: 'center',
          }}
        >
          {heading}
        </Text>
        <TouchableOpacity
          ref={moreButtonRef}
          onPress={() => setMenuOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="Timer mode"
          accessibilityValue={{ text: TIMER_MODE_LABELS[timer.mode] }}
          accessibilityHint={
            timer.isRunning
              ? 'Shows the timer modes. Pause the timer to change it.'
              : 'Shows the timer modes'
          }
          hitSlop={4}
          style={{
            width: 44,
            height: 44,
            borderRadius: 22,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.backgroundTertiary,
          }}
        >
          <Ionicons
            name="ellipsis-horizontal"
            size={22}
            color={colors.text}
            accessibilityElementsHidden
            importantForAccessibility="no"
          />
        </TouchableOpacity>
      </View>
      <TimerModeMenu
        visible={menuOpen}
        mode={timer.mode}
        disabled={timer.isRunning}
        onSelect={setTimerMode}
        onClose={() => setMenuOpen(false)}
        returnFocusRef={moreButtonRef}
      />

      {showDuration && (
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'center',
            alignItems: 'center',
            gap: 12,
            marginTop: 4,
            marginBottom: 4,
          }}
        >
          <View
            accessible
            accessibilityLabel={durationLabel}
            accessibilityValue={{
              text: `${Math.floor(duration / 60)} minutes, ${duration % 60} seconds`,
            }}
            style={{ alignItems: 'center' }}
          >
            <Text style={{ color: colors.textSecondary, fontSize: 13 }}>
              {durationLabel}
            </Text>
            <Text
              style={{ color: colors.text, fontSize: 17, fontWeight: '600' }}
            >
              {Math.floor(duration / 60)} min{' '}
              {String(duration % 60).padStart(2, '0')} sec
            </Text>
          </View>
          <TouchableOpacity
            ref={editButtonRef}
            accessibilityRole="button"
            accessibilityLabel={`Edit ${durationLabel.toLowerCase()}`}
            accessibilityHint={
              timer.isRunning ? 'Pause the timer to edit.' : undefined
            }
            accessibilityState={{ disabled: timer.isRunning }}
            disabled={timer.isRunning}
            onPress={() => setEditingDuration(true)}
            style={{
              minHeight: 44,
              minWidth: 64,
              paddingHorizontal: 16,
              borderRadius: 8,
              borderWidth: 1.5,
              justifyContent: 'center',
              alignItems: 'center',
              borderColor: timer.isRunning
                ? colors.border
                : colors.primary.main,
            }}
          >
            <Text
              style={{
                fontWeight: '600',
                color: timer.isRunning
                  ? colors.textSecondary
                  : colors.primary.main,
              }}
            >
              Edit
            </Text>
          </TouchableOpacity>
          {editingDuration && (
            <DurationPickerModal
              visible
              value={Math.min(duration, 99 * 60 + 59)}
              maxMinutes={99}
              returnFocusRef={editButtonRef}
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
              flexDirection: stackControls ? 'column' : 'row',
              justifyContent: 'center',
              alignItems: 'center',
              gap: stackControls ? 8 : 0,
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
                ...(stackControls ? { width: '100%' } : {}),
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
              className={stackControls ? 'text-base' : 'ml-2 text-base'}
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

      {toggleRows.length > 0 && (
        <View
          className="mt-4 pt-4"
          style={{
            borderTopWidth: 1,
            borderTopColor: colors.border,
            gap: 12,
          }}
        >
          {toggleRows.map(row => (
            <View
              key={row.title}
              className="flex-row items-center justify-between"
            >
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text
                  className="text-base font-medium"
                  style={{ color: colors.text }}
                >
                  {row.title}
                </Text>
                <Text
                  className="text-sm"
                  style={{ color: colors.textSecondary }}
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
      )}
    </View>
  );
}
