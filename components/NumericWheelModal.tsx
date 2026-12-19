import { Picker } from '@react-native-picker/picker';
import React, { type RefObject, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import PickerSheet from './PickerSheet';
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
  /** The control that opened the picker; focus returns to it on close. */
  returnFocusRef?: RefObject<unknown>;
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
  returnFocusRef,
}: NumericWheelModalProps) {
  const { colors } = useTheme();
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

  const handleSave = () => {
    onConfirm(
      preserveValue && tempValue === value
        ? value
        : tempValue > 0
          ? tempValue
          : undefined
    );
  };

  return (
    <PickerSheet
      visible={visible}
      title={title}
      onSave={handleSave}
      onCancel={onCancel}
      returnFocusRef={returnFocusRef}
    >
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
    </PickerSheet>
  );
}
