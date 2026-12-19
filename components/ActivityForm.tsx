import AppHeader from './AppHeader';
import HeaderButton from './HeaderButton';
import { getCardioKind } from '../utils/watchWorkoutType';
import type { WorkoutLocation } from '../shared/activity';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import dayjs from 'dayjs';
import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  Alert,
  Keyboard,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { getActivityTypes } from '../services/activityTypeService';
import { useAuth } from '../context/AuthContext';
import { addToLibrary } from '../services/libraryService';
import { usePreferences } from '../context/PreferencesContext';
import { useTheme } from '../theme/ThemeContext';
import {
  Activity,
  ActivityType,
  DEFAULT_TRACKING_FIELDS,
  RecurringConfig,
  SetData,
  TrackingField,
} from '../shared/activity';
import ActivityNameInput from './ActivityNameInput';
import InlineError from './InlineError';
import DurationPickerModal from './DurationPickerModal';
import NumericWheelModal from './NumericWheelModal';
import PlateCalculatorModal from './PlateCalculatorModal';
import PickerSheet from './PickerSheet';
import PlateIcon from './PlateIcon';
import { ProgressionSection } from './ProgressionSection';
import RecurringActivityModal from './RecurringActivityModal';
import { secondsToTimeString } from '../utils/timeFormat';
import {
  parseSetDistance,
  resolveSetInputs,
  setFieldErrorKey,
  type SetNumberField,
} from '../shared/inputValidation';

interface ActivityFormProps {
  mode: 'create' | 'edit';
  initialActivity?: Activity;
  onSave: (activity: Activity, recurringConfig?: RecurringConfig) => void;
  onCancel: () => void;
  onDelete?: () => void;
  supersetMode?: boolean;
  onToggleSupersetMode?: (enabled: boolean) => void;
  supersetDrafts?: Activity[];
  onRemoveDraft?: (index: number) => void;
  saveButtonLabel?: string;
  headerTitle?: string;
  onSaveSuperset?: () => void;
  deleteButtonLabel?: string;
  hideDate?: boolean;
  hideHeader?: boolean;
  hideRecurring?: boolean;
  /** Called when a wheel or date picker sheet opens or closes. */
  onPickerOpenChange?: (open: boolean) => void;
}

export interface ActivityFormHandle {
  getCurrentActivity(): Activity | null;
  /** Shows inline errors for invalid set values; false if any. */
  validateSets(): boolean;
}

function ActivityForm(
  {
    mode,
    initialActivity,
    onSave,
    onCancel,
    onDelete,
    supersetMode,
    onToggleSupersetMode,
    supersetDrafts,
    onRemoveDraft,
    saveButtonLabel,
    headerTitle,
    onSaveSuperset,
    deleteButtonLabel,
    hideDate,
    hideHeader,
    hideRecurring,
    onPickerOpenChange,
  }: ActivityFormProps,
  ref: React.Ref<ActivityFormHandle>
) {
  const { colorScheme, colors } = useTheme();
  const { weightIncrement } = usePreferences();
  const isDark = colorScheme === 'dark';
  const { getAccessToken } = useAuth();

  const [activityName, setActivityName] = useState(initialActivity?.name || '');
  const [activityType, setActivityType] = useState<ActivityType>(
    initialActivity?.type || 'weight-training'
  );
  const [workoutLocation, setWorkoutLocation] = useState<
    WorkoutLocation | undefined
  >(initialActivity?.workoutLocation);
  const cardioKind = getCardioKind(activityName);
  const showWorkoutLocation = cardioKind !== null && cardioKind !== 'ruck';
  const [trackingFields, setTrackingFields] = useState<TrackingField[]>(
    initialActivity?.trackingFields ||
      DEFAULT_TRACKING_FIELDS[initialActivity?.type || 'weight-training']
  );
  const [notes, setNotes] = useState(initialActivity?.notes || '');
  const [sets, setSets] = useState<SetData[]>(() => {
    if (initialActivity?.sets) return initialActivity.sets;
    if (mode === 'create') {
      return [{ id: Date.now().toString(), completed: false }];
    }
    return [];
  });
  const [bulkEdit, setBulkEdit] = useState<{
    setId: string;
    original: Partial<Pick<SetData, 'weight' | 'reps' | 'time'>>;
  } | null>(null);
  const [selectedDate, setSelectedDate] = useState(
    initialActivity?.date ? dayjs(initialActivity.date).toDate() : new Date()
  );
  const [tempSelectedDate, setTempSelectedDate] = useState(
    initialActivity?.date ? dayjs(initialActivity.date).toDate() : new Date()
  );
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showRecurringModal, setShowRecurringModal] = useState(false);
  const [recurringConfig, setRecurringConfig] =
    useState<RecurringConfig | null>(initialActivity?.recurring || null);
  const [errors, setErrors] = useState<{ [key: string]: string }>({});
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [distanceText, setDistanceText] = useState<Record<string, string>>({});
  const [durationPickerSetId, setDurationPickerSetId] = useState<string | null>(
    null
  );
  const [plateCalcSetId, setPlateCalcSetId] = useState<string | null>(null);
  const [wheelTarget, setWheelTarget] = useState<{
    setId: string;
    field: 'reps' | 'weight';
  } | null>(null);

  // While a picker sheet is open, the header's Cancel and Save are hidden
  // rather than left dimmed behind the backdrop (#76).
  const pickerOpen =
    showDatePicker || durationPickerSetId !== null || wheelTarget !== null;
  const onPickerOpenChangeRef = useRef(onPickerOpenChange);
  onPickerOpenChangeRef.current = onPickerOpenChange;
  useEffect(() => {
    onPickerOpenChangeRef.current?.(pickerOpen);
  }, [pickerOpen]);
  useEffect(() => () => onPickerOpenChangeRef.current?.(false), []);

  const notesInputRef = useRef<TextInput>(null);
  const scrollViewRef = useRef<ScrollView>(null);
  const setInputRefs = useRef<{ [key: string]: TextInput | null }>({});
  // Picker triggers, so focus can return to them when a picker closes.
  const dateTriggerRef = useRef<View>(null);
  const pickerTriggerRefs = useRef<{ [key: string]: View | null }>({});
  const pickerReturnFocusRef = useRef<View | null>(null);
  const openPickerFrom = (key: string) => {
    pickerReturnFocusRef.current = pickerTriggerRefs.current[key] ?? null;
  };

  // Keyboard listeners
  useEffect(() => {
    const keyboardWillShowListener = Keyboard.addListener(
      'keyboardWillShow',
      e => {
        setIsKeyboardVisible(true);
        setKeyboardHeight(e.endCoordinates.height);
      }
    );
    const keyboardWillHideListener = Keyboard.addListener(
      'keyboardWillHide',
      () => {
        setIsKeyboardVisible(false);
        setKeyboardHeight(0);
      }
    );

    return () => {
      keyboardWillShowListener?.remove();
      keyboardWillHideListener?.remove();
    };
  }, []);

  // Auto-set tracking fields when activity type changes (only for new activities)
  useEffect(() => {
    if (mode === 'create') {
      setTrackingFields(DEFAULT_TRACKING_FIELDS[activityType]);
    }
  }, [activityType, mode]);

  const scrollToInput = (inputRef: React.RefObject<TextInput | null>) => {
    if (inputRef.current && scrollViewRef.current) {
      inputRef.current.measureLayout(
        scrollViewRef.current as any,
        (x, y) => {
          scrollViewRef.current?.scrollTo({
            y: y - 100,
            animated: true,
          });
        },
        () => {
          // Failed to measure input position
        }
      );
    }
  };

  const scrollToSetInput = (setId: string) => {
    const inputRef = setInputRefs.current[setId];
    if (inputRef && scrollViewRef.current) {
      inputRef.measureLayout(
        scrollViewRef.current as any,
        (x, y) => {
          scrollViewRef.current?.scrollTo({
            y: y - 100,
            animated: true,
          });
        },
        () => {
          // Failed to measure set input position
        }
      );
    }
  };

  const handleDateChange = (event: any, selectedDate?: Date) => {
    if (selectedDate) {
      setTempSelectedDate(selectedDate);
    }
  };

  const handleDatePickerSave = () => {
    setSelectedDate(tempSelectedDate);
    setShowDatePicker(false);
  };

  const handleDatePickerCancel = () => {
    setTempSelectedDate(selectedDate);
    setShowDatePicker(false);
  };

  const handleSave = () => {
    // Validate required fields
    const newErrors: { [key: string]: string } = {};

    if (!activityName.trim()) {
      newErrors.name = 'Required field';
    }

    if (!activityType) {
      newErrors.type = 'Required field';
    }

    const resolved = resolveSetInputs(sets, distanceText);
    Object.assign(newErrors, resolved.errors);

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    const activity: Activity = {
      id: initialActivity?.id || Date.now().toString(),
      date: dayjs(selectedDate).format('YYYY-MM-DD'),
      type: activityType,
      name: activityName.trim(),
      completed: initialActivity?.completed || false,
      notes: notes.trim() || undefined,
      sets: resolved.sets,
      recurring: recurringConfig || undefined,
      trackingFields: trackingFields,
      workoutLocation: showWorkoutLocation ? workoutLocation : undefined,
      supersetId: initialActivity?.supersetId,
      supersetPosition: initialActivity?.supersetPosition,
      order: initialActivity?.order,
    };

    onSave(activity, recurringConfig || undefined);
  };

  const handleSaveRef = useRef(handleSave);
  handleSaveRef.current = handleSave;

  useImperativeHandle(
    ref,
    () => ({
      getCurrentActivity: () => ({
        id: initialActivity?.id || Date.now().toString(),
        date: dayjs(selectedDate).format('YYYY-MM-DD'),
        type: activityType,
        name: activityName.trim(),
        completed: initialActivity?.completed || false,
        notes: notes.trim() || undefined,
        sets: resolveSetInputs(sets, distanceText).sets,
        recurring: recurringConfig || undefined,
        trackingFields: trackingFields,
        workoutLocation: showWorkoutLocation ? workoutLocation : undefined,
        supersetId: initialActivity?.supersetId,
        supersetPosition: initialActivity?.supersetPosition,
        order: initialActivity?.order,
      }),
      validateSets: () => {
        const { errors: invalid } = resolveSetInputs(sets, distanceText);
        if (Object.keys(invalid).length === 0) return true;
        setErrors(previous => ({ ...previous, ...invalid }));
        return false;
      },
    }),
    [
      initialActivity,
      selectedDate,
      activityType,
      activityName,
      notes,
      sets,
      distanceText,
      recurringConfig,
      trackingFields,
      showWorkoutLocation,
      workoutLocation,
    ]
  );

  const clearSetFieldError = (setId: string, field: SetNumberField) => {
    const key = setFieldErrorKey(setId, field);
    setErrors(previous => {
      if (!(key in previous)) return previous;
      const next = { ...previous };
      delete next[key];
      return next;
    });
  };

  const handleNameSelect = (name: string, type?: string) => {
    setActivityName(name);
    if (type) {
      setActivityType(type as ActivityType);
    }
  };

  const handleAddToLibrary = async (name: string) => {
    // Save to library immediately (syncs to database if logged in)
    try {
      const token = await getAccessToken();
      const result = await addToLibrary(token, {
        name: name,
        type: activityType,
        category: 'Strength',
        muscle_groups: ['Full Body'],
        difficulty: 'Intermediate',
      });

      if (result.success) {
        Alert.alert(
          'Added to Library',
          `"${name}" has been added to your activity library.`,
          [
            {
              text: 'OK',
              onPress: () => {
                handleSaveRef.current();
              },
            },
          ]
        );
      } else {
        Alert.alert(
          'Error',
          result.error || 'Failed to add activity to library.'
        );
      }
    } catch (error) {
      Alert.alert('Error', 'Failed to add activity to library.');
    }
  };

  const handleAddSet = () => {
    const newSetId = Date.now().toString();
    const newSet: SetData = {
      id: newSetId,
      reps: undefined,
      weight: undefined,
      time: undefined,
      distance: undefined,
      completed: false,
    };
    setSets([...sets, newSet]);

    // Focus the first tracking field input of the new set after render
    setTimeout(() => {
      const firstField = trackingFields[0];
      setInputRefs.current[`${newSetId}-${firstField}`]?.focus();
    }, 100);
  };

  const handleUpdateSet = (setId: string, updates: Partial<SetData>) => {
    setSets(sets.map(set => (set.id === setId ? { ...set, ...updates } : set)));
  };

  const confirmSetField = (
    setId: string,
    field: 'weight' | 'reps' | 'time',
    value: number | undefined
  ) => {
    const set = sets.find(item => item.id === setId);
    if (!set) return;
    clearSetFieldError(setId, field);

    if (mode === 'edit') {
      setBulkEdit(previous => {
        const current = previous?.setId === setId ? previous : null;
        if ((set[field] || undefined) === value) return current;

        const original = current?.original ?? {};
        if (field in original) return current;
        return {
          setId,
          original: { ...original, [field]: set[field] || undefined },
        };
      });
    }

    handleUpdateSet(setId, { [field]: value });
  };

  const bulkSource = sets.find(set => set.id === bulkEdit?.setId);
  const bulkFields = (['weight', 'reps', 'time'] as const).filter(field => {
    return (
      sets.length > 1 &&
      bulkEdit &&
      bulkSource &&
      trackingFields.includes(field) &&
      field in bulkEdit.original &&
      bulkSource[field] !== bulkEdit.original[field] &&
      sets.some(set => set[field] !== bulkSource[field])
    );
  });
  const bulkValues = bulkFields.map(field => {
    const value = bulkSource?.[field];
    if (value == null) {
      return { weight: 'no weight', reps: 'no reps', time: 'no time' }[field];
    }
    if (field === 'time') return secondsToTimeString(value);
    return field === 'weight' ? `${value} lb` : `${value} reps`;
  });

  const applyToAllSets = () => {
    if (!bulkSource || !bulkFields.length) return;
    const updates: Partial<SetData> = {};
    for (const field of bulkFields) updates[field] = bulkSource[field];
    setSets(previous => previous.map(set => ({ ...set, ...updates })));
    setBulkEdit(null);
  };

  const handleDuplicateSet = (setToDuplicate: SetData) => {
    const newSet: SetData = {
      id: Date.now().toString(),
      reps: setToDuplicate.reps,
      weight: setToDuplicate.weight,
      time: setToDuplicate.time,
      distance: setToDuplicate.distance,
      band: setToDuplicate.band,
      completed: false,
    };
    setSets([...sets, newSet]);
  };

  const handleDeleteSet = (setId: string) => {
    if (bulkEdit?.setId === setId || sets.length <= 2) setBulkEdit(null);
    setSets(sets.filter(set => set.id !== setId));
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      {!hideHeader && (
        <AppHeader
          clearsTopTabBar
          leftAction={
            pickerOpen ? undefined : (
              <HeaderButton label="Cancel" onPress={onCancel} />
            )
          }
          rightAction={
            pickerOpen ? undefined : (
              <HeaderButton
                label={saveButtonLabel || 'Save'}
                onPress={handleSave}
              />
            )
          }
        >
          <Text style={{ fontSize: 17, fontWeight: '600', color: colors.text, textAlign: 'center' }}>
            {headerTitle || (mode === 'create' ? 'New Activity' : 'Edit Activity')}
          </Text>
        </AppHeader>
      )}

      <ScrollView
        className="flex-1"
        contentContainerStyle={{
          paddingBottom: isKeyboardVisible ? keyboardHeight + 100 : 200,
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={true}
        ref={scrollViewRef}
      >
        <View className="p-4 space-y-8">
          {/* Activity Name */}
          <View>
            <Text
              className={`text-lg font-semibold mb-2 ${
                isDark ? 'text-white' : 'text-gray-900'
              }`}
            >
              Activity Name *
            </Text>
            <ActivityNameInput
              value={activityName}
              onChangeText={setActivityName}
              onSelectSuggestion={handleNameSelect}
              onAddToLibrary={handleAddToLibrary}
              placeholder="e.g., Bench Press, Pull-ups, Running"
              error={errors.name}
            />
          </View>

          {showWorkoutLocation && (
            <View>
              <Text
                style={{
                  color: colors.text,
                  fontWeight: '600',
                  marginBottom: 8,
                }}
              >
                Workout location
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {(['indoor', 'outdoor'] as const).map(location => (
                  <TouchableOpacity
                    key={location}
                    accessibilityRole="button"
                    accessibilityState={{
                      selected: workoutLocation === location,
                    }}
                    onPress={() =>
                      setWorkoutLocation(current =>
                        current === location ? undefined : location
                      )
                    }
                    style={{
                      padding: 12,
                      borderRadius: 8,
                      backgroundColor:
                        workoutLocation === location
                          ? colors.primary.main
                          : colors.backgroundTertiary,
                    }}
                  >
                    <Text
                      style={{
                        color:
                          workoutLocation === location
                            ? colors.textInverse
                            : colors.text,
                      }}
                    >
                      {location === 'indoor' ? 'Indoor' : 'Outdoor'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}
          {/* Date Selection */}
          {!hideDate && (
            <View>
              <Text
                className={`text-lg font-semibold mb-2 ${
                  isDark ? 'text-white' : 'text-gray-900'
                }`}
              >
                Date
              </Text>
              <TouchableOpacity
                ref={dateTriggerRef}
                onPress={() => {
                  setTempSelectedDate(selectedDate);
                  setShowDatePicker(true);
                }}
                accessibilityRole="button"
                accessibilityLabel={`Date, ${dayjs(selectedDate).format('dddd, MMMM D, YYYY')}`}
                accessibilityHint="Opens the date picker"
                className="px-4 py-3 border rounded-lg flex-row justify-between items-center"
                style={{ backgroundColor: colors.inputBackground, borderColor: colors.inputBorder }}
              >
                <Text
                  className={`text-base ${
                    isDark ? 'text-white' : 'text-gray-900'
                  }`}
                >
                  {dayjs(selectedDate).format('dddd, MMMM D, YYYY')}
                </Text>
                <Ionicons
                  name="calendar-outline"
                  size={20}
                  color={colors.textSecondary}
                />
              </TouchableOpacity>
            </View>
          )}

          {/* Activity Type */}
          <View>
            <Text
              className={`text-lg font-semibold mb-2 ${
                isDark ? 'text-white' : 'text-gray-900'
              }`}
            >
              Activity Type *
            </Text>
            <View className="flex-row flex-wrap gap-2">
              {getActivityTypes().map(type => {
                const isSelected = activityType === type.value;
                return (
                  <TouchableOpacity
                    key={type.value}
                    onPress={() => setActivityType(type.value as ActivityType)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      paddingHorizontal: 16,
                      paddingVertical: 8,
                      borderRadius: 12,
                      borderWidth: 2,
                      borderColor: isSelected
                        ? isDark
                          ? colors.primary.main
                          : colors.primary.main
                        : isDark
                          ? '#444'
                          : '#d1d5db',
                      backgroundColor: isSelected
                        ? colors.surfaceSecondary
                        : isDark
                          ? '#1a1a1a'
                          : '#fff',
                    }}
                  >
                    <Text
                      className={`text-base ${
                        isDark ? 'text-white' : 'text-gray-900'
                      }`}
                    >
                      {type.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {errors.type && (
              <Text className="text-sm mt-1" style={{ color: colors.error.foreground }}>{errors.type}</Text>
            )}
          </View>

          {/* Tracking Fields */}
          <View>
            <Text
              className={`text-lg font-semibold mb-2 ${
                isDark ? 'text-white' : 'text-gray-900'
              }`}
            >
              Tracking Fields
            </Text>
            <View className="flex-row flex-wrap gap-2">
              {(
                [
                  { field: 'weight', label: 'Weight' },
                  { field: 'reps', label: 'Reps' },
                  { field: 'time', label: 'Time' },
                  { field: 'distance', label: 'Distance' },
                  { field: 'band', label: 'Band' },
                ] as { field: TrackingField; label: string }[]
              ).map(({ field, label }) => {
                const isSelected = trackingFields.includes(field);
                return (
                  <TouchableOpacity
                    key={field}
                    onPress={() => {
                      if (isSelected) {
                        // Don't allow removing the last field
                        if (trackingFields.length > 1) {
                          setTrackingFields(
                            trackingFields.filter(f => f !== field)
                          );
                        }
                      } else {
                        setTrackingFields([...trackingFields, field]);
                      }
                    }}
                    style={{
                      paddingHorizontal: 16,
                      paddingVertical: 8,
                      borderRadius: 12,
                      borderWidth: 2,
                      borderColor: isSelected
                        ? isDark
                          ? colors.primary.main
                          : colors.primary.main
                        : isDark
                          ? '#444'
                          : '#d1d5db',
                      backgroundColor: isSelected
                        ? colors.surfaceSecondary
                        : isDark
                          ? '#1a1a1a'
                          : '#fff',
                    }}
                  >
                    <Text
                      className={`text-base ${
                        isDark ? 'text-white' : 'text-gray-900'
                      }`}
                    >
                      {label} {isSelected ? '✓' : ''}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* Sets */}
          <View>
            <View className="flex-row justify-between items-center mb-4">
              <Text
                className={`text-lg font-semibold ${
                  isDark ? 'text-white' : 'text-gray-900'
                }`}
              >
                Sets ({sets.length})
              </Text>
              <TouchableOpacity
                onPress={handleAddSet}
                className="px-4 py-2 rounded-lg" style={{ backgroundColor: colors.primary.main }}
              >
                <Text className="text-white font-semibold">Add Set</Text>
              </TouchableOpacity>
            </View>

            {sets.map((set, index) => (
              <View
                key={set.id}
                className="p-4 rounded-lg mb-3 shadow-sm"
                style={{ backgroundColor: colors.cardBackground }}
              >
                <Text
                  className={`text-lg font-semibold mb-3 ${
                    isDark ? 'text-white' : 'text-gray-900'
                  }`}
                >
                  Set {index + 1}
                </Text>
                <View className="flex-row flex-wrap" style={{ gap: 12 }}>
                  {trackingFields.map(field => {
                    const fieldConfig: Record<
                      TrackingField,
                      { label: string; unit?: string }
                    > = {
                      weight: { label: 'Weight', unit: 'lbs' },
                      reps: { label: 'Reps' },
                      time: { label: 'Time', unit: 'm:ss' },
                      distance: { label: 'Distance', unit: 'mi' },
                      band: { label: 'Band' },
                    };
                    const config = fieldConfig[field];
                    const value = set[field];

                    return (
                      <View
                        key={field}
                        style={{
                          flex: field === 'band' ? undefined : 1,
                          width: field === 'band' ? '100%' : undefined,
                          minWidth:
                            trackingFields.length > 2 && field !== 'band'
                              ? '45%'
                              : undefined,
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
                          {field === 'weight' &&
                            activityType === 'weight-training' && (
                              <TouchableOpacity
                                onPress={() => setPlateCalcSetId(set.id)}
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
                        {field === 'time' ? (
                          <TouchableOpacity
                            ref={node => {
                              pickerTriggerRefs.current[`${set.id}-time`] =
                                node;
                            }}
                            onPress={() => {
                              openPickerFrom(`${set.id}-time`);
                              setDurationPickerSetId(set.id);
                            }}
                            accessibilityRole="button"
                            accessibilityLabel={`Edit time for set ${index + 1}`}
                            className="px-3 py-2 border rounded-lg"
                            style={{ backgroundColor: colors.inputBackground, borderColor: colors.inputBorder, minHeight: 42 }}
                          >
                            <Text
                              style={{
                                color: value
                                  ? colors.text
                                  : colors.textSecondary,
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
                              handleUpdateSet(set.id, {
                                band: text || undefined,
                              });
                            }}
                            keyboardType="default"
                            autoCapitalize="words"
                            placeholder="e.g. Red Heavy"
                            className="px-3 py-2 border rounded-lg"
                            style={{ backgroundColor: colors.inputBackground, borderColor: colors.inputBorder, color: colors.text }}
                            placeholderTextColor={colors.textSecondary}
                            returnKeyType="done"
                            onSubmitEditing={() => Keyboard.dismiss()}
                          />
                        ) : field === 'reps' || field === 'weight' ? (
                          <TouchableOpacity
                            ref={node => {
                              pickerTriggerRefs.current[`${set.id}-${field}`] =
                                node;
                            }}
                            onPress={() => {
                              openPickerFrom(`${set.id}-${field}`);
                              setWheelTarget({ setId: set.id, field });
                            }}
                            className="px-3 py-2 border rounded-lg"
                            style={{ backgroundColor: colors.inputBackground, borderColor: colors.inputBorder, minHeight: 42, justifyContent: 'center' }}
                            accessibilityRole="button"
                            accessibilityLabel={`Edit ${config.label.toLowerCase()} for set ${index + 1}`}
                          >
                            <Text
                              style={{
                                color:
                                  value != null
                                    ? colors.text
                                    : colors.textSecondary,
                                fontSize: 16,
                              }}
                            >
                              {value != null ? value.toString() : '0'}
                            </Text>
                          </TouchableOpacity>
                        ) : (
                          <TextInput
                            ref={ref => {
                              setInputRefs.current[`${set.id}-${field}`] = ref;
                            }}
                            value={
                              field === 'distance' &&
                              distanceText[set.id] != null
                                ? distanceText[set.id]
                                : value != null
                                  ? value.toString()
                                  : ''
                            }
                            onChangeText={text => {
                              if (field === 'distance') {
                                if (text && !/^\d*\.?\d{0,2}$/.test(text))
                                  return;
                                setDistanceText(prev => ({
                                  ...prev,
                                  [set.id]: text,
                                }));
                                clearSetFieldError(set.id, 'distance');
                                return;
                              }
                              handleUpdateSet(set.id, {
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
                                    setErrors(previous => ({
                                      ...previous,
                                      [setFieldErrorKey(set.id, 'distance')]:
                                        distance.error,
                                    }));
                                    return;
                                  }
                                  handleUpdateSet(set.id, {
                                    distance: distance.value,
                                  });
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
                            className="px-3 py-2 border rounded-lg"
                            style={{ backgroundColor: colors.inputBackground, borderColor: colors.inputBorder, color: colors.text }}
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
                                        [set.id]:
                                          value != null ? value.toString() : '',
                                      }
                                );
                              }
                              setTimeout(() => {
                                scrollToSetInput(`${set.id}-${field}`);
                              }, 100);
                            }}
                          />
                        )}
                        {field !== 'band' && (
                          <InlineError
                            message={errors[setFieldErrorKey(set.id, field)]}
                          />
                        )}
                      </View>
                    );
                  })}
                </View>
                {bulkSource?.id === set.id && bulkFields.length > 0 && (
                  <TouchableOpacity
                    onPress={applyToAllSets}
                    accessibilityRole="button"
                    style={{
                      minHeight: 44,
                      justifyContent: 'center',
                      marginTop: 8,
                      paddingHorizontal: 12,
                      borderRadius: 8,
                      backgroundColor: colors.surfaceSecondary,
                    }}
                  >
                    <Text
                      style={{
                        color: colors.primary.foreground,
                        fontWeight: '600',
                      }}
                    >
                      {`Apply ${bulkValues.join(' and ')} to all ${sets.length} sets`}
                    </Text>
                  </TouchableOpacity>
                )}
                <View className="flex-row space-x-3 mt-3">
                  <TouchableOpacity
                    onPress={() => handleDuplicateSet(set)}
                    className="flex-1 px-4 py-2 rounded-lg"
                    style={{ backgroundColor: colors.primary.main }}
                  >
                    <Text className="text-white text-center font-semibold">
                      Duplicate
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => handleDeleteSet(set.id)}
                    className="flex-1 px-4 py-2 rounded-lg" style={{ backgroundColor: colors.error.main }}
                  >
                    <Text className="text-white text-center font-semibold">
                      Delete
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}

            {sets.length === 0 && (
              <Text
                className={`text-center py-8 ${
                  isDark ? 'text-gray-400' : 'text-gray-500'
                }`}
              >
                No sets added yet. Tap "Add Set" to get started.
              </Text>
            )}
          </View>

          {mode === 'edit' && initialActivity && (
            <ProgressionSection
              activity={{
                id: initialActivity.id,
                name: activityName,
                date: dayjs(selectedDate).format('YYYY-MM-DD'),
              }}
            />
          )}

          {/* Notes */}
          <View>
            <Text
              className={`text-lg font-semibold mb-2 ${
                isDark ? 'text-white' : 'text-gray-900'
              }`}
            >
              Notes
            </Text>
            <TextInput
              ref={notesInputRef}
              value={notes}
              onChangeText={setNotes}
              placeholder="Optional notes about this activity"
              placeholderTextColor={colors.textSecondary}
              multiline
              numberOfLines={3}
              className="px-4 py-3 border rounded-lg text-base"
              style={{ backgroundColor: colors.inputBackground, borderColor: colors.inputBorder, color: colors.text }}
              textAlignVertical="top"
              returnKeyType="done"
              onSubmitEditing={() => Keyboard.dismiss()}
              onFocus={() => {
                setTimeout(() => {
                  scrollToInput(notesInputRef);
                }, 100);
              }}
            />
          </View>

          {/* Recurring Options */}
          {!hideRecurring && (
            <View>
              <Text
                className={`text-lg font-semibold mb-2 ${
                  isDark ? 'text-white' : 'text-gray-900'
                }`}
              >
                Recurring
              </Text>
              <TouchableOpacity
                onPress={() => setShowRecurringModal(true)}
                className="px-4 py-3 border rounded-lg flex-row justify-between items-center"
                style={{ backgroundColor: colors.inputBackground, borderColor: colors.inputBorder }}
              >
                <Text
                  className={`text-base ${
                    isDark ? 'text-white' : 'text-gray-900'
                  }`}
                >
                  {recurringConfig
                    ? `${recurringConfig.pattern === 'daily' ? 'Every day' : 'Weekly'} (${recurringConfig.occurrences} ${recurringConfig.pattern === 'daily' ? 'days' : 'weeks'})`
                    : 'Set up recurring schedule'}
                </Text>
                <Ionicons
                  name="repeat-outline"
                  size={20}
                  color={colors.textSecondary}
                />
              </TouchableOpacity>
            </View>
          )}

          {/* Superset Toggle (create mode only) */}
          {mode === 'create' && onToggleSupersetMode && (
            <TouchableOpacity
              onPress={() => onToggleSupersetMode(!supersetMode)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingVertical: 12,
                paddingHorizontal: 16,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: supersetMode ? colors.primary.main : colors.border,
                backgroundColor: supersetMode
                  ? colors.surfaceSecondary
                  : colors.surface,
              }}
              accessibilityRole="switch"
              accessibilityState={{ checked: supersetMode }}
              accessibilityLabel="Superset"
            >
              <View
                style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
              >
                <Ionicons
                  name="link-outline"
                  size={20}
                  color={
                    supersetMode ? colors.primary.foreground : colors.textSecondary
                  }
                />
                <Text
                  style={{
                    fontSize: 16,
                    fontWeight: '500',
                    color: supersetMode ? colors.primary.foreground : colors.text,
                  }}
                >
                  Superset
                </Text>
              </View>
              <View
                style={{
                  width: 44,
                  height: 26,
                  borderRadius: 13,
                  backgroundColor: supersetMode
                    ? colors.primary.main
                    : isDark
                      ? '#555'
                      : '#ccc',
                  justifyContent: 'center',
                  paddingHorizontal: 2,
                }}
              >
                <View
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 11,
                    backgroundColor: '#fff',
                    alignSelf: supersetMode ? 'flex-end' : 'flex-start',
                  }}
                />
              </View>
            </TouchableOpacity>
          )}

          {/* Superset Exercise Strip */}
          {supersetMode && supersetDrafts && supersetDrafts.length > 0 && (
            <View>
              <Text
                style={{
                  fontSize: 13,
                  fontWeight: '600',
                  color: colors.textSecondary,
                  marginBottom: 8,
                  textTransform: 'uppercase',
                  letterSpacing: 0.5,
                }}
              >
                Exercises ({supersetDrafts.length})
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8 }}
              >
                {supersetDrafts.map((draft, index) => (
                  <View
                    key={`draft-${index}`}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      paddingHorizontal: 12,
                      paddingVertical: 10,
                      minHeight: 44,
                      borderRadius: 20,
                      backgroundColor: colors.surfaceSecondary,
                      borderWidth: 1,
                      borderColor: isDark
                        ? colors.primary.main + '40'
                        : colors.primary.main,
                      gap: 6,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 14,
                        fontWeight: '500',
                        color: colors.text,
                        maxWidth: 120,
                      }}
                      numberOfLines={1}
                    >
                      {draft.name}
                    </Text>
                    {onRemoveDraft && (
                      <TouchableOpacity
                        onPress={() => onRemoveDraft(index)}
                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                        accessibilityLabel={`Remove ${draft.name}`}
                      >
                        <Ionicons
                          name="close-circle"
                          size={18}
                          color={colors.textSecondary}
                        />
                      </TouchableOpacity>
                    )}
                  </View>
                ))}
              </ScrollView>

              {/* Save Superset Button */}
              {supersetDrafts.length >= 2 && onSaveSuperset && (
                <TouchableOpacity
                  onPress={onSaveSuperset}
                  style={{
                    marginTop: 12,
                    paddingVertical: 14,
                    borderRadius: 12,
                    backgroundColor: colors.primary.main,
                    alignItems: 'center',
                  }}
                  accessibilityLabel="Save superset"
                  accessibilityRole="button"
                >
                  <Text
                    style={{
                      color: '#fff',
                      fontSize: 16,
                      fontWeight: '600',
                    }}
                  >
                    Save Superset
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* Delete Activity Link */}
          {mode === 'edit' && onDelete && (
            <TouchableOpacity onPress={onDelete} className="mt-6 mb-4">
              <Text className="text-center text-base" style={{ color: colors.error.foreground }}>
                {deleteButtonLabel || 'Delete Activity'}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </ScrollView>

      {/* Date Picker Sheet */}
      <PickerSheet
        visible={showDatePicker}
        title="Select Date"
        onSave={handleDatePickerSave}
        onCancel={handleDatePickerCancel}
        returnFocusRef={dateTriggerRef}
      >
        {/* Selected Date Display + Today Button */}
        <View
          className={`flex-row items-center justify-between p-4 border-b ${isDark ? 'border-zinc-700' : 'border-gray-200'}`}
        >
          <Text
            className={`text-lg font-semibold ${isDark ? 'text-white' : 'text-gray-900'}`}
          >
            {dayjs(tempSelectedDate).format('dddd, MMMM D, YYYY')}
          </Text>
          <TouchableOpacity
            onPress={() => setTempSelectedDate(new Date())}
            accessibilityRole="button"
            accessibilityLabel="Select today"
            style={{
              marginLeft: 12,
              paddingHorizontal: 12,
              paddingVertical: 6,
              borderRadius: 8,
              backgroundColor: colors.primary.background,
            }}
          >
            <Text
              style={{
                color: colors.primary.foreground,
                fontWeight: '600',
                fontSize: 16,
              }}
            >
              Today
            </Text>
          </TouchableOpacity>
        </View>
        {/* Date Picker */}
        <View
          style={{
            alignItems: 'center',
            justifyContent: 'center',
            paddingVertical: 8,
          }}
        >
          <DateTimePicker
            value={tempSelectedDate}
            mode="date"
            display="spinner"
            onChange={handleDateChange}
            maximumDate={new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)}
            minimumDate={new Date(Date.now() - 365 * 24 * 60 * 60 * 1000)}
            style={{ height: 200, width: '100%' }}
            themeVariant={isDark ? 'dark' : 'light'}
          />
        </View>
      </PickerSheet>

      {/* Recurring Modal */}
      <RecurringActivityModal
        visible={showRecurringModal}
        onClose={() => setShowRecurringModal(false)}
        onSave={setRecurringConfig}
        startDate={dayjs(selectedDate).format('YYYY-MM-DD')}
        initialConfig={recurringConfig}
      />

      {/* Duration Picker Modal */}
      <DurationPickerModal
        visible={durationPickerSetId !== null}
        value={
          durationPickerSetId
            ? sets.find(s => s.id === durationPickerSetId)?.time
            : undefined
        }
        onConfirm={seconds => {
          if (durationPickerSetId) {
            confirmSetField(durationPickerSetId, 'time', seconds);
          }
          setDurationPickerSetId(null);
        }}
        onCancel={() => setDurationPickerSetId(null)}
        returnFocusRef={pickerReturnFocusRef}
      />

      {/* Reps/Weight Wheel Modal */}
      <NumericWheelModal
        visible={wheelTarget !== null}
        title={wheelTarget?.field === 'weight' ? 'Weight' : 'Reps'}
        value={
          wheelTarget
            ? sets.find(s => s.id === wheelTarget.setId)?.[wheelTarget.field]
            : undefined
        }
        max={wheelTarget?.field === 'weight' ? 1000 : 200}
        step={wheelTarget?.field === 'weight' ? weightIncrement : 1}
        unit={wheelTarget?.field === 'weight' ? 'lbs' : undefined}
        preserveValue={wheelTarget?.field === 'weight'}
        onConfirm={nextValue => {
          if (wheelTarget) {
            confirmSetField(wheelTarget.setId, wheelTarget.field, nextValue);
          }
          setWheelTarget(null);
        }}
        onCancel={() => setWheelTarget(null)}
        returnFocusRef={pickerReturnFocusRef}
      />

      {/* Plate Calculator Modal */}
      <PlateCalculatorModal
        visible={plateCalcSetId !== null}
        onClose={() => setPlateCalcSetId(null)}
        initialWeight={
          plateCalcSetId
            ? (sets.find(s => s.id === plateCalcSetId)?.weight ?? undefined)
            : undefined
        }
        onSelectWeight={weight => {
          if (plateCalcSetId) {
            confirmSetField(plateCalcSetId, 'weight', weight);
          }
          setPlateCalcSetId(null);
        }}
      />
    </View>
  );
}

export default forwardRef<ActivityFormHandle, ActivityFormProps>(ActivityForm);
