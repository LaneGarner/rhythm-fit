import { Picker } from '@react-native-picker/picker';
import React, { type RefObject, useEffect, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import PickerSheet from './PickerSheet';
import { useTheme } from '../theme/ThemeContext';

interface DurationPickerModalProps {
  visible: boolean;
  value?: number; // seconds
  onConfirm: (seconds: number | undefined) => void;
  onCancel: () => void;
  maxMinutes?: number;
  /** The control that opened the picker; focus returns to it on close. */
  returnFocusRef?: RefObject<unknown>;
}

export interface DurationDraft {
  minutes: number;
  seconds: number;
  setMinutes: (minutes: number) => void;
  setSeconds: (seconds: number) => void;
  /** Selected total in seconds; 0:00 is undefined. */
  selection: () => number | undefined;
}

/** Wheel selection that resets to `value` whenever `active` turns on. */
export function useDurationDraft(
  value: number | undefined,
  active: boolean
): DurationDraft {
  const [minutes, setMinutes] = useState(0);
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (active) {
      const totalSeconds = value ?? 0;
      setMinutes(Math.floor(totalSeconds / 60));
      setSeconds(totalSeconds % 60);
    }
  }, [active, value]);

  return {
    minutes,
    seconds,
    setMinutes,
    setSeconds,
    selection: () => {
      const totalSeconds = minutes * 60 + seconds;
      return totalSeconds > 0 ? totalSeconds : undefined;
    },
  };
}

/** Selected time, Clear, and the minute and second wheels. */
export function DurationPickerBody({
  draft,
  maxMinutes = 60,
}: {
  draft: DurationDraft;
  maxMinutes?: number;
}) {
  const { colorScheme, colors } = useTheme();
  const isDark = colorScheme === 'dark';
  const { minutes, seconds, setMinutes, setSeconds } = draft;

  const handleClear = () => {
    setMinutes(0);
    setSeconds(0);
  };

  const formatDisplay = () => {
    if (minutes === 0 && seconds === 0) {
      return '0:00';
    }
    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
  };

  const minuteItems = Array.from({ length: maxMinutes + 1 }, (_, i) => i);
  const secondItems = Array.from({ length: 60 }, (_, i) => i);

  return (
    <>
      {/* Selected Time Display + Clear Button */}
      <View
        className={`flex-row items-center justify-between p-4 border-b ${isDark ? 'border-gray-700' : 'border-gray-200'}`}
      >
        <Text
          className={`text-2xl font-semibold ${isDark ? 'text-white' : 'text-gray-900'}`}
        >
          {formatDisplay()}
        </Text>
        <TouchableOpacity
          onPress={handleClear}
          accessibilityRole="button"
          accessibilityLabel="Clear duration"
          style={{
            marginLeft: 12,
            paddingHorizontal: 12,
            paddingVertical: 6,
            borderRadius: 8,
            backgroundColor: isDark
              ? colors.inputBackground
              : colors.primary.background,
          }}
        >
          <Text
            style={{
              color: isDark ? colors.text : colors.primary.main,
              fontWeight: '600',
              fontSize: 16,
            }}
          >
            Clear
          </Text>
        </TouchableOpacity>
      </View>
      {/* Duration Pickers */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          paddingVertical: 8,
        }}
      >
        {/* Minutes Picker */}
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text
            className={`text-sm mb-2 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}
          >
            Minutes
          </Text>
          <Picker
            accessibilityLabel="Minutes"
            selectedValue={minutes}
            onValueChange={setMinutes}
            style={{ width: 120, height: 180 }}
            itemStyle={{
              color: colors.text,
              fontSize: 22,
            }}
          >
            {minuteItems.map(m => (
              <Picker.Item key={m} label={m.toString()} value={m} />
            ))}
          </Picker>
        </View>
        {/* Separator */}
        <Text
          className={`text-3xl font-bold ${isDark ? 'text-white' : 'text-gray-900'}`}
          style={{ marginTop: 24 }}
        >
          :
        </Text>
        {/* Seconds Picker */}
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text
            className={`text-sm mb-2 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}
          >
            Seconds
          </Text>
          <Picker
            accessibilityLabel="Seconds"
            selectedValue={seconds}
            onValueChange={setSeconds}
            style={{ width: 120, height: 180 }}
            itemStyle={{
              color: colors.text,
              fontSize: 22,
            }}
          >
            {secondItems.map(s => (
              <Picker.Item
                key={s}
                label={s.toString().padStart(2, '0')}
                value={s}
              />
            ))}
          </Picker>
        </View>
      </View>
    </>
  );
}

export default function DurationPickerModal({
  visible,
  value,
  onConfirm,
  onCancel,
  maxMinutes = 60,
  returnFocusRef,
}: DurationPickerModalProps) {
  const draft = useDurationDraft(value, visible);

  return (
    <PickerSheet
      visible={visible}
      title="Duration"
      onSave={() => onConfirm(draft.selection())}
      onCancel={onCancel}
      returnFocusRef={returnFocusRef}
    >
      <DurationPickerBody draft={draft} maxMinutes={maxMinutes} />
    </PickerSheet>
  );
}
