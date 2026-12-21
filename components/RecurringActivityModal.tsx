import dayjs from 'dayjs';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import {
  RecurringConfig,
  RecurringFrequency,
  RecurringPattern,
} from '../shared/activity';
import { usePreferences } from '../context/PreferencesContext';
import { validateOccurrences } from '../shared/inputValidation';
import InlineError from './InlineError';

interface RecurringActivityModalProps {
  visible: boolean;
  onClose: () => void;
  onSave: (config: RecurringConfig) => void;
  startDate: string;
  initialConfig?: RecurringConfig | null;
}

const DAYS_OF_WEEK_MONDAY_START = [
  { value: 1, label: 'Monday' },
  { value: 2, label: 'Tuesday' },
  { value: 3, label: 'Wednesday' },
  { value: 4, label: 'Thursday' },
  { value: 5, label: 'Friday' },
  { value: 6, label: 'Saturday' },
  { value: 0, label: 'Sunday' },
];

const DAYS_OF_WEEK_SUNDAY_START = [
  { value: 0, label: 'Sunday' },
  { value: 1, label: 'Monday' },
  { value: 2, label: 'Tuesday' },
  { value: 3, label: 'Wednesday' },
  { value: 4, label: 'Thursday' },
  { value: 5, label: 'Friday' },
  { value: 6, label: 'Saturday' },
];

export default function RecurringActivityModal({
  visible,
  onClose,
  onSave,
  startDate,
  initialConfig,
}: RecurringActivityModalProps) {
  const { colorScheme, colors } = useTheme();
  const isDark = colorScheme === 'dark';
  const { firstDayOfWeek } = usePreferences();

  const [pattern, setPattern] = useState<RecurringPattern>('weekly');
  const [frequency, setFrequency] = useState<RecurringFrequency>('every');
  const [selectedDays, setSelectedDays] = useState<number[]>([]);
  const [occurrences, setOccurrences] = useState<string>('4');
  const [occurrencesError, setOccurrencesError] = useState<string | null>(
    null
  );

  const daysOfWeek = useMemo(
    () =>
      firstDayOfWeek === 0
        ? DAYS_OF_WEEK_SUNDAY_START
        : DAYS_OF_WEEK_MONDAY_START,
    [firstDayOfWeek]
  );

  // Initialize state from initialConfig or auto-select current day
  useEffect(() => {
    if (visible) {
      setOccurrencesError(null);
      if (initialConfig) {
        setPattern(initialConfig.pattern);
        setFrequency(initialConfig.frequency);
        setSelectedDays(initialConfig.daysOfWeek || []);
        setOccurrences(String(initialConfig.occurrences || 4));
      } else {
        // Auto-select the day of week from startDate
        const dayOfWeek = dayjs(startDate).day();
        setSelectedDays([dayOfWeek]);
        setPattern('weekly');
        setFrequency('every');
        setOccurrences('4');
      }
    }
  }, [visible, initialConfig, startDate]);

  const scrollViewRef = useRef<ScrollView>(null);

  const toggleDay = (day: number) => {
    setSelectedDays(prev =>
      prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day]
    );
  };

  // The limit and wording depend on the pattern, so re-check on next Save.
  useEffect(() => {
    setOccurrencesError(null);
  }, [pattern, frequency]);

  const showsOccurrences = !(pattern === 'weekly' && frequency === 'this');

  const handleSave = () => {
    let occurrenceCount = parseInt(occurrences) || 4;
    if (showsOccurrences) {
      // The modal labels every non-daily pattern in weeks.
      const result = validateOccurrences(
        occurrences,
        pattern === 'daily' ? 'daily' : 'weekly'
      );
      if (!result.ok) {
        setOccurrencesError(result.error);
        scrollToOccurrencesInput();
        return;
      }
      occurrenceCount = result.value;
    }
    const config: RecurringConfig = {
      pattern,
      frequency,
      daysOfWeek: pattern === 'weekly' ? selectedDays : undefined,
      // Preserve original start date when editing, otherwise use the new start date
      startDate: initialConfig?.startDate || startDate,
      occurrences: occurrenceCount,
    };
    onSave(config);
    onClose();
  };

  const scrollToOccurrencesInput = () => {
    // Scroll to end to ensure the input is visible
    scrollViewRef.current?.scrollToEnd({ animated: true });
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      // iOS swipe-down and Android back discard, like Cancel.
      onRequestClose={onClose}
    >
      <View style={{ flex: 1, backgroundColor: colors.modalBackground }}>
        {/* Header */}
        <View
          className={`p-4 border-b ${isDark ? 'border-zinc-700' : 'border-gray-200'}`}
        >
          <View className="flex-row justify-between items-center">
            <TouchableOpacity onPress={onClose}>
              <Text
                className="text-lg" style={{ color: colors.primary.foreground }}
              >
                Cancel
              </Text>
            </TouchableOpacity>
            <Text
              className={`text-xl font-bold ${isDark ? 'text-white' : 'text-gray-900'}`}
            >
              Recurring Activity
            </Text>
            <TouchableOpacity onPress={handleSave} accessibilityRole="button">
              <Text
                className="text-lg font-semibold" style={{ color: colors.primary.foreground }}
              >
                Save
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        <ScrollView
          className="flex-1 p-4"
          ref={scrollViewRef}
          keyboardShouldPersistTaps="handled"
        >
          {/* Pattern Selection */}
          <View className="mb-6">
            <Text
              className={`text-lg font-semibold mb-3 ${isDark ? 'text-white' : 'text-gray-900'}`}
            >
              Pattern
            </Text>
            <View className="flex-row flex-wrap gap-2">
              <TouchableOpacity
                onPress={() => setPattern('daily')}
                style={{
                  paddingHorizontal: 16,
                  paddingVertical: 8,
                  borderRadius: 12,
                  borderWidth: 2,
                  borderColor:
                    pattern === 'daily'
                      ? isDark
                        ? colors.primary.main
                        : colors.primary.main
                      : isDark
                        ? '#444'
                        : '#d1d5db',
                  backgroundColor:
                    pattern === 'daily'
                      ? colors.surfaceSecondary
                      : isDark
                        ? '#1a1a1a'
                        : '#fff',
                }}
              >
                <Text
                  className={`text-base ${isDark ? 'text-white' : 'text-gray-900'}`}
                >
                  Every day
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setPattern('weekly')}
                style={{
                  paddingHorizontal: 16,
                  paddingVertical: 8,
                  borderRadius: 12,
                  borderWidth: 2,
                  borderColor:
                    pattern === 'weekly'
                      ? isDark
                        ? colors.primary.main
                        : colors.primary.main
                      : isDark
                        ? '#444'
                        : '#d1d5db',
                  backgroundColor:
                    pattern === 'weekly'
                      ? colors.surfaceSecondary
                      : isDark
                        ? '#1a1a1a'
                        : '#fff',
                }}
              >
                <Text
                  className={`text-base ${isDark ? 'text-white' : 'text-gray-900'}`}
                >
                  Weekly on specific days
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Frequency Selection (for weekly pattern) */}
          {pattern === 'weekly' && (
            <View className="mb-6">
              <Text
                className={`text-lg font-semibold mb-3 ${isDark ? 'text-white' : 'text-gray-900'}`}
              >
                Frequency
              </Text>
              <View className="flex-row flex-wrap gap-2">
                <TouchableOpacity
                  onPress={() => setFrequency('every')}
                  style={{
                    paddingHorizontal: 16,
                    paddingVertical: 8,
                    borderRadius: 12,
                    borderWidth: 2,
                    borderColor:
                      frequency === 'every'
                        ? isDark
                          ? colors.primary.main
                          : colors.primary.main
                        : isDark
                          ? '#444'
                          : '#d1d5db',
                    backgroundColor:
                      frequency === 'every'
                        ? colors.surfaceSecondary
                        : isDark
                          ? '#1a1a1a'
                          : '#fff',
                  }}
                >
                  <Text
                    className={`text-base ${isDark ? 'text-white' : 'text-gray-900'}`}
                  >
                    Every week
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setFrequency('this')}
                  style={{
                    paddingHorizontal: 16,
                    paddingVertical: 8,
                    borderRadius: 12,
                    borderWidth: 2,
                    borderColor:
                      frequency === 'this'
                        ? isDark
                          ? colors.primary.main
                          : colors.primary.main
                        : isDark
                          ? '#444'
                          : '#d1d5db',
                    backgroundColor:
                      frequency === 'this'
                        ? colors.surfaceSecondary
                        : isDark
                          ? '#1a1a1a'
                          : '#fff',
                  }}
                >
                  <Text
                    className={`text-base ${isDark ? 'text-white' : 'text-gray-900'}`}
                  >
                    This week only
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* Day Selection (for weekly pattern) */}
          {pattern === 'weekly' && (
            <View className="mb-6">
              <Text
                className={`text-lg font-semibold mb-3 ${isDark ? 'text-white' : 'text-gray-900'}`}
              >
                Days of Week
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {daysOfWeek.map(day => (
                  <TouchableOpacity
                    key={day.value}
                    onPress={() => toggleDay(day.value)}
                    style={{
                      paddingHorizontal: 16,
                      paddingVertical: 8,
                      borderRadius: 12,
                      borderWidth: 2,
                      borderColor: selectedDays.includes(day.value)
                        ? isDark
                          ? colors.primary.main
                          : colors.primary.main
                        : isDark
                          ? '#444'
                          : '#d1d5db',
                      backgroundColor: selectedDays.includes(day.value)
                        ? colors.surfaceSecondary
                        : isDark
                          ? '#1a1a1a'
                          : '#fff',
                    }}
                  >
                    <Text
                      className={`text-base ${isDark ? 'text-white' : 'text-gray-900'}`}
                    >
                      {day.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}

          {/* Duration */}
          {!showsOccurrences ? null : (
            <View className="mb-6">
              <Text
                className={`text-lg font-semibold mb-3 ${isDark ? 'text-white' : 'text-gray-900'}`}
              >
                {pattern === 'daily' ? 'How many days?' : 'How many weeks?'}
              </Text>
              <TextInput
                value={occurrences}
                onChangeText={text => {
                  setOccurrences(text);
                  setOccurrencesError(null);
                }}
                keyboardType="number-pad"
                accessibilityLabel={
                  pattern === 'daily' ? 'How many days?' : 'How many weeks?'
                }
                className={`px-3 py-2 border rounded-lg ${
                  isDark
                    ? 'bg-zinc-700 border-zinc-600 text-white'
                    : 'bg-white border-gray-300 text-gray-900'
                }`}
                style={
                  occurrencesError
                    ? { borderColor: colors.error.foreground }
                    : undefined
                }
                placeholder="4"
                placeholderTextColor={colors.textSecondary}
                onFocus={scrollToOccurrencesInput}
                returnKeyType="done"
                onSubmitEditing={() => Keyboard.dismiss()}
              />
              <InlineError message={occurrencesError} />
            </View>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}
