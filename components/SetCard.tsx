import { Ionicons } from '@expo/vector-icons';
import React, { useRef, useState } from 'react';
import {
  Keyboard,
  Pressable,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import DurationPickerModal from './DurationPickerModal';
import NumericWheelModal from './NumericWheelModal';
import PlateIcon from './PlateIcon';
import InlineError from './InlineError';
import SetCompletionButton from './SetCompletionButton';
import { usePreferences } from '../context/PreferencesContext';
import { useTheme } from '../theme/ThemeContext';
import { ActivityType, SetData, TrackingField } from '../shared/activity';
import { secondsToTimeString } from '../utils/timeFormat';
import { parseSetDistance } from '../shared/inputValidation';

export interface SetCardProps {
  set: SetData;
  index: number;
  trackingFields: TrackingField[];
  activityType: ActivityType;
  onUpdateSet: (setId: string, updates: Partial<SetData>) => void;
  onShowOptions: (set: SetData) => void;
  onOpenPlateCalculator?: (setId: string) => void;
  inputRefs?: React.MutableRefObject<{ [key: string]: TextInput | null }>;
  onInputFocus?: (refKey: string) => void;
  readOnly?: boolean;
  title?: string;
  showCompletionButton?: boolean;
  timerAction?: React.ReactNode;
}

const FIELD_CONFIG: Record<TrackingField, { label: string; unit?: string }> = {
  weight: { label: 'Weight', unit: 'lbs' },
  reps: { label: 'Reps' },
  time: { label: 'Time', unit: 'm:ss' },
  distance: { label: 'Distance', unit: 'mi' },
  band: { label: 'Band' },
};

export default function SetCard({
  set,
  index,
  trackingFields,
  activityType,
  onUpdateSet,
  onShowOptions,
  onOpenPlateCalculator,
  inputRefs,
  onInputFocus,
  readOnly,
  title,
  showCompletionButton = true,
  timerAction,
}: SetCardProps) {
  const { colorScheme, colors } = useTheme();
  const { weightIncrement } = usePreferences();
  const isDark = colorScheme === 'dark';
  const [showDurationPicker, setShowDurationPicker] = useState(false);
  const [numericWheelField, setNumericWheelField] = useState<
    'reps' | 'weight' | null
  >(null);
  const [distanceText, setDistanceText] = useState<Record<string, string>>({});
  const [distanceError, setDistanceError] = useState<string | null>(null);
  // Picker triggers, so focus can return to them when a picker closes.
  const timeTriggerRef = useRef<View>(null);
  const repsTriggerRef = useRef<View>(null);
  const weightTriggerRef = useRef<View>(null);

  const numericWheelConfig =
    numericWheelField === 'reps'
      ? { title: 'Reps', max: 200, step: 1 }
      : numericWheelField === 'weight'
        ? {
            title: 'Weight',
            max: 1000,
            step: weightIncrement,
            unit: 'lbs',
          }
        : null;

  return (
    <Pressable
      accessible={false}
      onLongPress={readOnly ? undefined : () => onShowOptions(set)}
      delayLongPress={300}
      className="p-4 rounded-lg mb-3 shadow-sm"
      style={{ backgroundColor: colors.cardBackground }}
    >
      <View className="flex-row justify-between items-center mb-3 pt-3">
        <View className="flex-row items-center" style={{ gap: 8 }}>
          <Text
            className="text-lg font-semibold"
            style={{ color: colors.text, opacity: 0.85 }}
          >
            {title || `Set ${index + 1}`}
          </Text>
          {set.completed && (
            <View
              style={{
                backgroundColor: colors.success.main,
                borderRadius: 6,
                paddingHorizontal: 8,
                paddingVertical: 3,
              }}
            >
              <Text
                style={{
                  color: '#FFFFFF',
                  fontSize: 12,
                  fontWeight: '700',
                }}
              >
                Complete
              </Text>
            </View>
          )}
        </View>
        {!readOnly && (
          <TouchableOpacity
            onPress={() => onShowOptions(set)}
            hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }}
            className="p-1"
            accessibilityRole="button"
            accessibilityLabel={`Set ${index + 1} options`}
          >
            <Ionicons
              name="ellipsis-vertical"
              size={20}
              color={colors.textSecondary}
            />
          </TouchableOpacity>
        )}
      </View>
      <View className="flex-row flex-wrap" style={{ gap: 12 }}>
        {trackingFields.map(field => {
          const config = FIELD_CONFIG[field];
          const value = set[field];
          const fullWidth = field === 'band' && !readOnly;
          const showPlateIcon =
            field === 'weight' && activityType === 'weight-training';

          return (
            <View
              key={field}
              style={{
                flex: fullWidth ? undefined : 1,
                width: fullWidth ? '100%' : undefined,
                minWidth:
                  trackingFields.length > 2 && !fullWidth ? '45%' : undefined,
              }}
            >
              <View className="flex-row items-center mb-1">
                <Text
                  className={`text-sm ${
                    isDark ? 'text-gray-300' : 'text-gray-600'
                  }`}
                >
                  {config.label}
                  {config.unit ? ` (${config.unit})` : ''}
                </Text>
                {showPlateIcon && onOpenPlateCalculator && (
                  <TouchableOpacity
                    onPress={() => onOpenPlateCalculator(set.id)}
                    hitSlop={{
                      top: 16,
                      bottom: 16,
                      left: 16,
                      right: 16,
                    }}
                    style={{ marginLeft: 8 }}
                    accessibilityRole="button"
                    accessibilityLabel="Open plate calculator"
                  >
                    <PlateIcon variant="tooltip" />
                  </TouchableOpacity>
                )}
              </View>
              {readOnly ? (
                <View
                  style={{
                    minHeight: 42,
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    justifyContent: 'center',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 16,
                      fontWeight: '500',
                      color:
                        field === 'time'
                          ? value
                            ? colors.text
                            : colors.textSecondary
                          : field === 'band'
                            ? set.band
                              ? colors.text
                              : colors.textSecondary
                            : value != null
                              ? colors.text
                              : colors.textSecondary,
                    }}
                  >
                    {field === 'time'
                      ? value
                        ? typeof value === 'number'
                          ? secondsToTimeString(value)
                          : '\u2014'
                        : '\u2014'
                      : field === 'band'
                        ? set.band || '\u2014'
                        : value != null
                          ? value.toString()
                          : '\u2014'}
                  </Text>
                </View>
              ) : field === 'time' ? (
                <TouchableOpacity
                  ref={timeTriggerRef}
                  onPress={() => setShowDurationPicker(true)}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit time for set ${index + 1}`}
                  className={`px-3 py-2 border rounded-lg ${
                    isDark
                      ? 'bg-zinc-700 border-zinc-600'
                      : 'bg-white border-gray-300'
                  }`}
                  style={{ minHeight: 42 }}
                >
                  <Text
                    style={{
                      color: value ? colors.text : colors.textSecondary,
                      fontSize: 16,
                    }}
                  >
                    {typeof value === 'number'
                      ? secondsToTimeString(value)
                      : '0:00'}
                  </Text>
                </TouchableOpacity>
              ) : field === 'band' ? (
                <TextInput
                  value={set.band || ''}
                  onChangeText={text => {
                    onUpdateSet(set.id, { band: text || undefined });
                  }}
                  keyboardType="default"
                  autoCapitalize="words"
                  placeholder="e.g. Red Heavy"
                  className={`px-3 py-2 border rounded-lg ${
                    isDark
                      ? 'bg-zinc-700 border-zinc-600 text-white'
                      : 'bg-white border-gray-300 text-gray-900'
                  }`}
                  placeholderTextColor={colors.textSecondary}
                  returnKeyType="done"
                  onSubmitEditing={() => Keyboard.dismiss()}
                />
              ) : field === 'reps' || field === 'weight' ? (
                <TouchableOpacity
                  ref={field === 'reps' ? repsTriggerRef : weightTriggerRef}
                  onPress={() => setNumericWheelField(field)}
                  className={`px-3 py-2 border rounded-lg ${
                    isDark
                      ? 'bg-zinc-700 border-zinc-600'
                      : 'bg-white border-gray-300'
                  }`}
                  style={{ minHeight: 42, justifyContent: 'center' }}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit ${config.label.toLowerCase()} for set ${index + 1}`}
                >
                  <Text
                    style={{
                      color: value != null ? colors.text : colors.textSecondary,
                      fontSize: 16,
                    }}
                  >
                    {value != null ? value.toString() : '0'}
                  </Text>
                </TouchableOpacity>
              ) : (
                <TextInput
                  ref={
                    inputRefs
                      ? ref => {
                          inputRefs.current[`${set.id}-${field}`] = ref;
                        }
                      : undefined
                  }
                  value={
                    field === 'distance' && distanceText[set.id] != null
                      ? distanceText[set.id]
                      : value != null
                        ? value.toString()
                        : ''
                  }
                  onChangeText={text => {
                    if (field === 'distance') {
                      if (text && !/^\d*\.?\d{0,2}$/.test(text)) return;
                      setDistanceText(prev => ({
                        ...prev,
                        [set.id]: text,
                      }));
                      setDistanceError(null);
                      return;
                    }
                    onUpdateSet(set.id, {
                      [field]: text ? parseFloat(text) : undefined,
                    });
                  }}
                  onBlur={() => {
                    if (field === 'distance') {
                      const text = distanceText[set.id];
                      if (text != null) {
                        const distance = parseSetDistance(text);
                        if (!distance.ok) {
                          // Keep the text so it can be fixed.
                          setDistanceError(distance.error);
                          return;
                        }
                        onUpdateSet(set.id, { distance: distance.value });
                        setDistanceText(prev => {
                          const next = { ...prev };
                          delete next[set.id];
                          return next;
                        });
                      }
                    }
                  }}
                  keyboardType={
                    field === 'distance' ? 'decimal-pad' : 'numeric'
                  }
                  className={`px-3 py-2 border rounded-lg ${
                    isDark
                      ? 'bg-zinc-700 border-zinc-600 text-white'
                      : 'bg-white border-gray-300 text-gray-900'
                  }`}
                  placeholderTextColor={colors.textSecondary}
                  returnKeyType="done"
                  onSubmitEditing={() => Keyboard.dismiss()}
                  onFocus={() => {
                    if (field === 'distance') {
                      // Keep invalid text from a previous blur.
                      setDistanceText(prev =>
                        prev[set.id] != null
                          ? prev
                          : {
                              ...prev,
                              [set.id]: value != null ? value.toString() : '',
                            }
                      );
                    }
                    if (onInputFocus) {
                      setTimeout(() => {
                        onInputFocus(`${set.id}-${field}`);
                      }, 100);
                    }
                  }}
                />
              )}
              {field === 'distance' && !readOnly && (
                <InlineError message={distanceError} />
              )}
            </View>
          );
        })}
      </View>
      {timerAction}
      {showCompletionButton && (
        <SetCompletionButton
          completed={set.completed}
          onPress={() => onUpdateSet(set.id, { completed: !set.completed })}
          label={`Set ${index + 1}`}
        />
      )}

      <DurationPickerModal
        visible={showDurationPicker}
        value={set.time}
        onConfirm={seconds => {
          onUpdateSet(set.id, { time: seconds });
          setShowDurationPicker(false);
        }}
        onCancel={() => setShowDurationPicker(false)}
        returnFocusRef={timeTriggerRef}
      />

      {numericWheelConfig && (
        <NumericWheelModal
          visible={numericWheelField !== null}
          title={numericWheelConfig.title}
          value={
            numericWheelField === 'reps'
              ? set.reps
              : numericWheelField === 'weight'
                ? set.weight
                : undefined
          }
          max={numericWheelConfig.max}
          step={numericWheelConfig.step}
          unit={numericWheelConfig.unit}
          preserveValue={numericWheelField === 'weight'}
          onConfirm={nextValue => {
            if (numericWheelField) {
              onUpdateSet(set.id, { [numericWheelField]: nextValue });
            }
            setNumericWheelField(null);
          }}
          onCancel={() => setNumericWheelField(null)}
          returnFocusRef={
            numericWheelField === 'reps' ? repsTriggerRef : weightTriggerRef
          }
        />
      )}
    </Pressable>
  );
}
