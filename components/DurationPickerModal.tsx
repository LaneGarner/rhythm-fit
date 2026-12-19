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

export default function DurationPickerModal({
  visible,
  value,
  onConfirm,
  onCancel,
  maxMinutes = 60,
  returnFocusRef,
}: DurationPickerModalProps) {
  const { colorScheme, colors } = useTheme();
  const isDark = colorScheme === 'dark';

  const [tempMinutes, setTempMinutes] = useState(0);
  const [tempSeconds, setTempSeconds] = useState(0);

  useEffect(() => {
    if (visible) {
      const totalSeconds = value ?? 0;
      setTempMinutes(Math.floor(totalSeconds / 60));
      setTempSeconds(totalSeconds % 60);
    }
  }, [visible, value]);

  const handleSave = () => {
    const totalSeconds = tempMinutes * 60 + tempSeconds;
    onConfirm(totalSeconds > 0 ? totalSeconds : undefined);
  };

  const handleClear = () => {
    setTempMinutes(0);
    setTempSeconds(0);
  };

  const formatDisplay = () => {
    if (tempMinutes === 0 && tempSeconds === 0) {
      return '0:00';
    }
    return `${tempMinutes}:${tempSeconds.toString().padStart(2, '0')}`;
  };

  const minuteItems = Array.from({ length: maxMinutes + 1 }, (_, i) => i);
  const secondItems = Array.from({ length: 60 }, (_, i) => i);

  return (
    <PickerSheet
      visible={visible}
      title="Duration"
      onSave={handleSave}
      onCancel={onCancel}
      returnFocusRef={returnFocusRef}
    >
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
            selectedValue={tempMinutes}
            onValueChange={setTempMinutes}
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
            selectedValue={tempSeconds}
            onValueChange={setTempSeconds}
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
    </PickerSheet>
  );
}
