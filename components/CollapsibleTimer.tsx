import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import DurationPickerModal from './DurationPickerModal';
import { TimerModeMenu } from './TimerModeMenu';
import {
  Keyboard,
  Platform,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useTimer } from '../context/TimerContext';
import { useTheme } from '../theme/ThemeContext';
import { TIMER_MODE_LABELS } from '../shared/timerState';

interface TimerToggle {
  enabled: boolean;
  onToggle: (value: boolean) => void;
}

interface CollapsibleTimerProps {
  activityId: string;
  restToggle?: TimerToggle;
  autoAdvanceToggle?: TimerToggle;
}

// Opens the duration picker if the sheet's onDismiss never fires
// (Android, web, tests). iOS normally fires onDismiss well before this.
const DURATION_HANDOFF_FALLBACK_MS = Platform.OS === 'ios' ? 900 : 350;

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
  const [editingDuration, setEditingDuration] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const modeButtonRef = useRef<View>(null);
  const pendingDurationRef = useRef(false);
  const handoffTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isEmom = timer.mode === 'emom';
  const duration = isEmom ? timer.emomIntervalSeconds : timer.targetSeconds;
  const showDuration =
    !(hasTimer && timer.isRest) &&
    (isEmom ||
      (timer.mode === 'countDown' && !(hasTimer && timer.activityCountdown)));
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

  useEffect(
    () => () => {
      if (handoffTimerRef.current) clearTimeout(handoffTimerRef.current);
    },
    []
  );

  // Two visible Modals freeze iOS, so the picker opens only after the
  // sheet has closed. Whichever of onDismiss or the fallback comes first
  // opens it, once.
  const openPendingDuration = () => {
    if (handoffTimerRef.current) {
      clearTimeout(handoffTimerRef.current);
      handoffTimerRef.current = null;
    }
    if (!pendingDurationRef.current) return;
    pendingDurationRef.current = false;
    setEditingDuration(true);
  };
  const requestDurationEdit = () => {
    pendingDurationRef.current = true;
    setMenuOpen(false);
    if (handoffTimerRef.current) clearTimeout(handoffTimerRef.current);
    handoffTimerRef.current = setTimeout(
      openPendingDuration,
      DURATION_HANDOFF_FALLBACK_MS
    );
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
            accessibilityRole="button"
            accessibilityLabel="Timer options"
            accessibilityValue={{ text: TIMER_MODE_LABELS[timer.mode] }}
            accessibilityHint="Shows the timer mode, duration, and options"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={pillStyle}
          >
            <Text style={pillText}>{TIMER_MODE_LABELS[timer.mode]}</Text>
            <Ionicons
              name="chevron-down"
              size={14}
              color={colors.text}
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
                minWidth: 28,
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
        onDismiss={openPendingDuration}
        returnFocusRef={modeButtonRef}
        durationSeconds={showDuration ? duration : undefined}
        onEditDuration={requestDurationEdit}
        restToggle={restToggle}
        autoAdvanceToggle={autoAdvanceToggle}
      />
      {editingDuration && (
        <DurationPickerModal
          visible
          value={Math.min(duration, 99 * 60 + 59)}
          maxMinutes={99}
          returnFocusRef={modeButtonRef}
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
  );
}
