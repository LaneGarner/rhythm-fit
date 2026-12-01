import { Picker } from '@react-native-picker/picker';
import React, { useEffect, useMemo, useState } from 'react';
import { Modal, Text, TouchableOpacity, View } from 'react-native';
import { buildWheelValues } from '../utils/weightIncrement';
import { useTheme } from '../theme/ThemeContext';

interface NumericWheelModalProps {
  visible: boolean;
  title: string;
  value?: number;
  min?: number;
  max: number;
  step: number;
  unit?: string;
  preserveValue?: boolean;
  onConfirm: (value: number | undefined) => void;
  onCancel: () => void;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export default function NumericWheelModal({
  visible,
  title,
  value,
  min = 0,
  max,
  step,
  unit,
  preserveValue = false,
  onConfirm,
  onCancel,
}: NumericWheelModalProps) {
  const { colorScheme, colors } = useTheme();
  const isDark = colorScheme === 'dark';
  const [tempValue, setTempValue] = useState(min);

  const values = useMemo(
    () =>
      buildWheelValues(min, max, step, preserveValue ? (value ?? min) : min),
    [max, min, step, preserveValue, value]
  );

  useEffect(() => {
    if (!visible) return;
    const fallback = value ?? min;
    const nearest = Math.round((fallback - min) / step) * step + min;
    const clamped = Math.min(max, Math.max(min, nearest));
    setTempValue(preserveValue ? fallback : round2(clamped));
  }, [max, min, step, value, visible, preserveValue]);

  const handleDone = () => {
    onConfirm(
      preserveValue && tempValue === value
        ? value
        : tempValue > 0
          ? tempValue
          : undefined
    );
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="overFullScreen"
      transparent={true}
    >
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <TouchableOpacity
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' }}
          activeOpacity={1}
          onPress={onCancel}
        />
        <View
          className="rounded-t-3xl"
          style={{
            backgroundColor: isDark ? colors.surface : '#ffffff',
            paddingBottom: 32,
            paddingTop: 8,
          }}
        >
          <View
            className={`p-4 border-b ${isDark ? 'border-gray-700' : 'border-gray-200'}`}
          >
            <View className="flex-row justify-between items-center">
              <TouchableOpacity
                onPress={onCancel}
                accessibilityRole="button"
                style={{ minHeight: 44, justifyContent: 'center' }}
              >
                <Text
                  className="text-lg"
                  style={{ color: colors.primary.foreground }}
                >
                  Cancel
                </Text>
              </TouchableOpacity>
              <Text
                className={`text-xl font-bold ${isDark ? 'text-white' : 'text-gray-900'}`}
              >
                {title}
              </Text>
              <TouchableOpacity
                onPress={handleDone}
                accessibilityRole="button"
                style={{ minHeight: 44, justifyContent: 'center' }}
              >
                <Text
                  className="text-lg font-semibold"
                  style={{ color: colors.primary.foreground }}
                >
                  Done
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={{ alignItems: 'center', paddingVertical: 12 }}>
            <Picker
              accessibilityLabel={`${title}, increment ${step}${unit ? ` ${unit}` : ''}`}
              accessibilityValue={{
                text: `${tempValue}${unit ? ` ${unit}` : ''}`,
              }}
              selectedValue={tempValue}
              onValueChange={setTempValue}
              style={{ width: 180, height: 200 }}
              itemStyle={{
                color: colors.text,
                fontSize: 24,
              }}
            >
              {values.map(item => (
                <Picker.Item
                  key={item}
                  label={`${item}${unit ? ` ${unit}` : ''}`}
                  value={item}
                />
              ))}
            </Picker>
          </View>
        </View>
      </View>
    </Modal>
  );
}
