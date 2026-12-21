import AppHeader from '../components/AppHeader';
import { Ionicons } from '@expo/vector-icons';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import dayjs from 'dayjs';
import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  Animated,
  Keyboard,
  Modal,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import {
  addActivity,
  deleteActivity,
  updateActivity,
  reorderActivities,
  createSuperset,
  addToSuperset,
  removeFromSuperset,
  breakSuperset,
  swapSupersetOrder,
} from '../redux/activitySlice';
import DateTimePicker from '@react-native-community/datetimepicker';
import { RootState } from '../redux/store';
import { useTheme } from '../theme/ThemeContext';
import { Activity } from '../shared/activity';
import HeaderButton from '../components/HeaderButton';
import DaySessionControl from '../components/DaySessionControl';
import ProgressBar from '../components/ProgressBar';
import SupersetBadge from '../components/SupersetBadge';
import {
  ActivityGroup,
  groupActivitiesWithSupersets,
  getSupersetLabel,
  getSupersetNames,
  isSupersetComplete,
  isActivityComplete,
  getSupersetCompletedCount,
} from '../shared/supersetUtils';
import {
  applyPendingOrder,
  duplicateActivity,
  duplicateSuperset,
  flattenGroupIds,
  getActivitiesForDate,
  getAdjacentSupersetMember,
  getCompletionSummary,
  getSelectedSupersetId,
  getSupersetPositionInfo as getSupersetPositionInfoIn,
  moveActivitiesToDate,
  moveActivityInDay,
  planSupersetFromSelection,
  setSupersetCompletion,
  syncPendingOrder,
  toggleActivityCompletion,
  toggleActivitySelection as toggleSelectionIn,
} from '../shared/dayActivities';
import { useResponsiveLayout } from '../hooks/useResponsiveLayout';
import { useTabBarInset } from '../hooks/useTabBarInset';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import ShareWorkoutModal from '../components/ShareWorkoutModal';
import InlineError from '../components/InlineError';
import { validateIsoDate } from '../shared/inputValidation';

// Check if running in Expo Go (StoreClient) vs a build
const isExpoGo =
  Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

// Only import DraggableFlatList in builds (not Expo Go)
let DraggableFlatList: any = null;
let ScaleDecorator: any = null;
if (!isExpoGo) {
  try {
    const draggableModule = require('react-native-draggable-flatlist');
    DraggableFlatList = draggableModule.default;
    ScaleDecorator = draggableModule.ScaleDecorator;
  } catch (e) {
    // DraggableFlatList not available, using fallback
  }
}

// Stable component types preserve card/modal state when DayScreen changes.
function DayActivityCard({
  render,
  ...data
}: {
  render: (data: { activity: Activity; index: number }) => React.ReactNode;
  activity: Activity;
  index: number;
}) {
  return render(data);
}
function DaySupersetCard({
  render,
  ...data
}: {
  render: (data: { group: ActivityGroup; index: number }) => React.ReactNode;
  group: ActivityGroup;
  index: number;
}) {
  return render(data);
}
function DayModal({ render }: { render: () => React.ReactNode }) {
  return render();
}

export default function DayScreen({ navigation, route }: any) {
  const { date } = route.params;
  const dispatch = useDispatch();
  const activities = useSelector((state: RootState) => state.activities.data);

  // Bulk selection state
  const [isBulkMode, setIsBulkMode] = useState(false);
  const [selectedActivities, setSelectedActivities] = useState<Set<string>>(
    new Set()
  );
  const [showMoveModal, setShowMoveModal] = useState(false);
  const [targetDate, setTargetDate] = useState('');
  const [targetDateError, setTargetDateError] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showCopyToDateModal, setShowCopyToDateModal] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [copyActivity, setCopyActivity] = useState<Activity | null>(null);
  const [copyTargetDate, setCopyTargetDate] = useState(new Date());
  const [isCopying, setIsCopying] = useState(false);

  // Pending order state - only saved when user clicks Save
  const [pendingOrderIds, setPendingOrderIds] = useState<string[] | null>(null);

  // Swipe navigation state
  const slideAnim = useRef(new Animated.Value(0)).current;
  const isSwipingRef = useRef(false);
  const isAnimatingRef = useRef(false);

  // Sort activities: by custom order if available, then by id (preserve order regardless of completion)
  const savedActivities: Activity[] = React.useMemo(
    () => getActivitiesForDate(activities, date),
    [activities, date]
  );

  // Use pending order if available, otherwise use saved order
  const dayActivities: Activity[] = React.useMemo(
    () => applyPendingOrder(savedActivities, pendingOrderIds),
    [pendingOrderIds, savedActivities]
  );

  const groupedDayActivities = React.useMemo(
    () => groupActivitiesWithSupersets(dayActivities),
    [dayActivities]
  );

  // Sync pendingOrderIds when activities are deleted or moved away
  useEffect(() => {
    if (pendingOrderIds) {
      const synced = syncPendingOrder(pendingOrderIds, savedActivities);
      if (synced !== pendingOrderIds) setPendingOrderIds(synced);
    }
  }, [savedActivities, pendingOrderIds]);

  // Reset local state when date changes (swipe navigation)
  useEffect(() => {
    setIsBulkMode(false);
    setSelectedActivities(new Set());
    setPendingOrderIds(null);
    setShowMoveModal(false);
    setShowCopyToDateModal(false);
    setShowShareModal(false);
    setCopyActivity(null);
    setIsDeleting(false);
  }, [date]);

  const hasUnsavedChanges = pendingOrderIds !== null;

  const formattedDate = dayjs(date).format('dddd, MMMM D');

  const { colorScheme, colors } = useTheme();
  const { width: screenWidth } = useResponsiveLayout();
  // Extra room so the last card scrolls clear of the floating + button.
  const tabBarInset = useTabBarInset(88);
  const isDark = colorScheme === 'dark';

  // Check if all activities for the day are completed
  const {
    allCompleted,
    completed: completedCount,
    total: totalCount,
  } = getCompletionSummary(dayActivities);

  // Check if only a single superset is selected (for unlink option)
  const selectedSupersetId = getSelectedSupersetId(
    dayActivities,
    selectedActivities
  );

  // Save pending order changes
  const saveChanges = useCallback(() => {
    if (pendingOrderIds) {
      dispatch(reorderActivities({ date, orderedIds: pendingOrderIds }));
      setPendingOrderIds(null);
    }
  }, [pendingOrderIds, dispatch, date]);

  // Discard pending order changes
  const discardChanges = useCallback(() => {
    setPendingOrderIds(null);
  }, []);

  // Swipe day navigation
  const navigateDay = useCallback(
    (direction: 'prev' | 'next') => {
      if (isAnimatingRef.current) return;
      isAnimatingRef.current = true;

      const newDate =
        direction === 'next'
          ? dayjs(date).add(1, 'day').format('YYYY-MM-DD')
          : dayjs(date).subtract(1, 'day').format('YYYY-MM-DD');

      const slideDistance = screenWidth * 1.2;
      const slideOutTo = direction === 'next' ? -slideDistance : slideDistance;

      Animated.timing(slideAnim, {
        toValue: slideOutTo,
        duration: 65,
        useNativeDriver: true,
      }).start(() => {
        navigation.setParams({ date: newDate });
        slideAnim.setValue(
          direction === 'next' ? slideDistance : -slideDistance
        );
        Animated.timing(slideAnim, {
          toValue: 0,
          duration: 65,
          useNativeDriver: true,
        }).start(() => {
          isAnimatingRef.current = false;
          isSwipingRef.current = false;
        });
      });
    },
    [date, screenWidth, slideAnim, navigation]
  );

  const swipeGesture = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX([-20, 20])
    .onStart(() => {
      isSwipingRef.current = true;
    })
    .onUpdate(event => {
      const clampedX = Math.max(-100, Math.min(100, event.translationX));
      slideAnim.setValue(clampedX);
    })
    .onEnd(event => {
      const threshold = 50;
      if (
        event.translationX < -threshold &&
        Math.abs(event.translationX) > Math.abs(event.translationY)
      ) {
        navigateDay('next');
      } else if (
        event.translationX > threshold &&
        Math.abs(event.translationX) > Math.abs(event.translationY)
      ) {
        navigateDay('prev');
      } else {
        Animated.spring(slideAnim, {
          toValue: 0,
          useNativeDriver: true,
        }).start();
        setTimeout(() => {
          isSwipingRef.current = false;
        }, 100);
      }
    })
    .enabled(!isBulkMode);

  // Bulk selection helpers
  const toggleBulkMode = () => {
    if (isBulkMode) {
      // Exiting bulk mode - discard unsaved changes
      discardChanges();
    }
    setIsBulkMode(!isBulkMode);
    setSelectedActivities(new Set());
  };

  const toggleActivitySelection = (activityId: string) => {
    // A superset is selected or deselected as a whole.
    setSelectedActivities(
      toggleSelectionIn(dayActivities, selectedActivities, activityId)
    );
  };

  const selectAll = () => {
    setSelectedActivities(new Set(dayActivities.map(a => a.id)));
  };

  const deselectAll = () => {
    setSelectedActivities(new Set());
  };

  // Move activity up or down in the list (for Expo Go arrow mode)
  // If the activity is in a superset, move the entire superset group together
  const moveActivity = useCallback(
    (activityId: string, direction: 'up' | 'down') => {
      const orderedIds = moveActivityInDay(
        dayActivities,
        activityId,
        direction
      );
      if (orderedIds) setPendingOrderIds(orderedIds);
    },
    [dayActivities]
  );

  // Bulk actions
  const handleBulkDelete = () => {
    if (selectedActivities.size === 0) return;

    Alert.alert(
      'Delete Activities',
      `Are you sure you want to delete ${selectedActivities.size} activit${selectedActivities.size > 1 ? 'ies' : 'y'}? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setIsDeleting(true);
            for (const activityId of selectedActivities) {
              dispatch(deleteActivity(activityId));
            }
            setSelectedActivities(new Set());
            setIsBulkMode(false);
            setIsDeleting(false);
          },
        },
      ]
    );
  };

  const handleBulkMove = () => {
    if (selectedActivities.size === 0) return;
    setTargetDateError(null);
    setShowMoveModal(true);
  };

  const closeMoveModal = () => {
    setShowMoveModal(false);
    setTargetDateError(null);
  };

  const confirmBulkMove = () => {
    const date = validateIsoDate(targetDate);
    if (!date.ok) {
      setTargetDateError(date.error);
      return;
    }

    moveActivitiesToDate(activities, selectedActivities, date.value).forEach(
      activity => dispatch(updateActivity(activity))
    );

    setSelectedActivities(new Set());
    setIsBulkMode(false);
    setShowMoveModal(false);
    setTargetDate('');
    setTargetDateError(null);
  };

  const handleDeleteActivity = (activityId: string) => {
    Alert.alert(
      'Delete Activity',
      'Are you sure you want to delete this activity? This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            dispatch(deleteActivity(activityId));
          },
        },
      ]
    );
  };

  const handleEditActivity = (activity: any) => {
    navigation.navigate('EditActivity', { activityId: activity.id });
  };

  const handleDuplicateActivity = async (activity: Activity) => {
    dispatch(addActivity(duplicateActivity(activity)));

    Alert.alert(
      'Duplicated',
      `${activity.name || activity.type} has been duplicated.`
    );
  };

  const handleDuplicateSuperset = async (activities: Activity[]) => {
    duplicateSuperset(activities).forEach(newActivity =>
      dispatch(addActivity(newActivity))
    );

    Alert.alert('Duplicated', 'Superset has been duplicated.');
  };

  const handleCopyToDate = (activity: Activity) => {
    setCopyActivity(activity);
    setCopyTargetDate(new Date());
    setShowCopyToDateModal(true);
  };

  const confirmCopyToDate = async () => {
    if (!copyActivity || isCopying) return;

    setIsCopying(true);

    const targetDateStr = dayjs(copyTargetDate).format('YYYY-MM-DD');
    const targetDateFormatted = dayjs(copyTargetDate).format('dddd, MMMM D');

    dispatch(addActivity(duplicateActivity(copyActivity, targetDateStr)));

    setIsCopying(false);
    setShowCopyToDateModal(false);
    setCopyActivity(null);

    Alert.alert(
      'Copied',
      `${copyActivity.name || copyActivity.type} copied to ${targetDateFormatted}`
    );
  };

  // Superset handlers
  const handleCreateSuperset = () => {
    if (selectedActivities.size < 2) {
      Alert.alert(
        'Select Activities',
        'Please select at least 2 activities to create a superset.'
      );
      return;
    }

    // Join an existing selected superset, or create one in list order.
    const plan = planSupersetFromSelection(dayActivities, selectedActivities);
    if (plan.kind === 'add') {
      const { supersetId } = plan;
      plan.activityIds.forEach(activityId =>
        dispatch(addToSuperset({ supersetId, activityId }))
      );
    } else {
      dispatch(createSuperset({ activityIds: plan.activityIds }));
    }

    setSelectedActivities(new Set());
    setIsBulkMode(false);
  };

  const handleBreakSuperset = (supersetId: string) => {
    Alert.alert(
      'Break Superset',
      'Are you sure you want to unlink these activities?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Break Superset',
          style: 'destructive',
          onPress: () => dispatch(breakSuperset(supersetId)),
        },
      ]
    );
  };

  const handleRemoveFromSuperset = (activityId: string) => {
    dispatch(removeFromSuperset(activityId));
  };

  const handleToggleCompletion = (activity: any) => {
    // When marking incomplete, also mark all sets as incomplete
    dispatch(updateActivity(toggleActivityCompletion(activity)));
  };

  const showActivityOptions = (activity: any) => {
    if (Platform.OS === 'ios') {
      const options = ['Cancel'];
      const cancelButtonIndex = 0;

      options.push(activity.completed ? 'Mark Incomplete' : 'Mark Complete');
      const toggleIndex = options.length - 1;

      options.push('Edit Activity');
      const editIndex = options.length - 1;

      options.push('Duplicate');
      const duplicateIndex = options.length - 1;

      options.push('Copy to Date');
      const copyToDateIndex = options.length - 1;

      options.push('Delete Activity');
      const destructiveButtonIndex = options.length - 1;

      ActionSheetIOS.showActionSheetWithOptions(
        {
          options,
          cancelButtonIndex,
          destructiveButtonIndex,
          userInterfaceStyle: isDark ? 'dark' : 'light',
        },
        buttonIndex => {
          if (buttonIndex === toggleIndex) {
            handleToggleCompletion(activity);
          } else if (buttonIndex === editIndex) {
            handleEditActivity(activity);
          } else if (buttonIndex === duplicateIndex) {
            handleDuplicateActivity(activity);
          } else if (buttonIndex === copyToDateIndex) {
            handleCopyToDate(activity);
          } else if (buttonIndex === destructiveButtonIndex) {
            handleDeleteActivity(activity.id);
          }
        }
      );
    } else {
      Alert.alert(
        activity.name || activity.type,
        'What would you like to do?',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: activity.completed ? 'Mark Incomplete' : 'Mark Complete',
            onPress: () => handleToggleCompletion(activity),
          },
          {
            text: 'Edit Activity',
            onPress: () => handleEditActivity(activity),
          },
          {
            text: 'Duplicate',
            onPress: () => handleDuplicateActivity(activity),
          },
          {
            text: 'Copy to Date',
            onPress: () => handleCopyToDate(activity),
          },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: () => handleDeleteActivity(activity.id),
          },
        ]
      );
    }
  };

  // Get superset position info for an activity in the current list
  const getSupersetPositionInfo = useCallback(
    (activity: Activity, index: number) =>
      getSupersetPositionInfoIn(dayActivities, activity),
    [dayActivities]
  );

  // Expo Go version: Arrow-based reordering
  const renderActivityItemWithArrows = ({
    activity,
    index,
  }: {
    activity: Activity;
    index: number;
  }) => {
    const isSelected = selectedActivities.has(activity.id);
    const isFirst = index === 0;
    const isLast = index === dayActivities.length - 1;
    const supersetInfo = getSupersetPositionInfo(activity, index);

    const handlePress = () => {
      if (isBulkMode) {
        toggleActivitySelection(activity.id);
      } else {
        navigation.navigate('ActivityExecution', { activityId: activity.id });
      }
    };

    const handleLongPress = () => {
      if (!isBulkMode) {
        showActivityOptions(activity);
      }
    };

    // Determine margins for connected superset items
    const marginBottom =
      supersetInfo.isInSuperset && !supersetInfo.isLastInSuperset ? 0 : 12;
    const borderRadius = supersetInfo.isInSuperset
      ? {
          borderTopLeftRadius: supersetInfo.isFirstInSuperset ? 8 : 0,
          borderTopRightRadius: supersetInfo.isFirstInSuperset ? 8 : 0,
          borderBottomLeftRadius: supersetInfo.isLastInSuperset ? 8 : 0,
          borderBottomRightRadius: supersetInfo.isLastInSuperset ? 8 : 0,
        }
      : { borderRadius: 8 };

    return (
      <View style={{ marginBottom }}>
        <TouchableOpacity
          onPress={handlePress}
          onLongPress={handleLongPress}
          delayLongPress={400}
          className="p-4 shadow-sm"
          style={{
            ...borderRadius,
            backgroundColor: colors.cardBackground,
            borderWidth: isSelected ? 2 : 0,
            borderColor: colors.primary.main,
            borderTopWidth:
              supersetInfo.isInSuperset && !supersetInfo.isFirstInSuperset
                ? 1
                : isSelected
                  ? 2
                  : 0,
            borderTopColor:
              supersetInfo.isInSuperset && !supersetInfo.isFirstInSuperset
                ? isDark
                  ? '#374151'
                  : '#E5E7EB'
                : colors.primary.main,
          }}
        >
          {/* Superset label for first item */}
          {supersetInfo.isInSuperset && supersetInfo.isFirstInSuperset && (
            <View style={{ marginBottom: 8 }}>
              <SupersetBadge
                label={getSupersetLabel(supersetInfo.supersetSize)}
              />
            </View>
          )}
          <View className="flex-row items-center justify-between">
            <View className="flex-row items-center flex-1">
              {isBulkMode && (
                <>
                  <View className="mr-2">
                    <TouchableOpacity
                      onPress={() => moveActivity(activity.id, 'up')}
                      disabled={isFirst}
                      className="p-1"
                      hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }}
                    >
                      <Ionicons
                        name="chevron-up"
                        size={18}
                        color={
                          isFirst ? '#D1D5DB' : isDark ? '#9CA3AF' : '#6B7280'
                        }
                      />
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => moveActivity(activity.id, 'down')}
                      disabled={isLast}
                      className="p-1"
                      hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }}
                    >
                      <Ionicons
                        name="chevron-down"
                        size={18}
                        color={
                          isLast ? '#D1D5DB' : isDark ? '#9CA3AF' : '#6B7280'
                        }
                      />
                    </TouchableOpacity>
                  </View>
                  {supersetInfo.isInSuperset && (
                    <View className="mr-2">
                      {!supersetInfo.isFirstInSuperset && (
                        <TouchableOpacity
                          onPress={() => {
                            const previousMember = getAdjacentSupersetMember(
                              dayActivities,
                              activity,
                              'up'
                            );
                            if (!previousMember) return;
                            dispatch(
                              swapSupersetOrder({
                                supersetId: activity.supersetId!,
                                id1: activity.id,
                                id2: previousMember.id,
                              })
                            );
                          }}
                          hitSlop={{
                            top: 14,
                            bottom: 14,
                            left: 14,
                            right: 14,
                          }}
                          className="p-1"
                          accessibilityRole="button"
                          accessibilityLabel={`Move ${activity.name} up in superset`}
                        >
                          <Ionicons
                            name="arrow-up"
                            size={14}
                            color={colors.primary.foreground}
                          />
                        </TouchableOpacity>
                      )}
                      {!supersetInfo.isLastInSuperset && (
                        <TouchableOpacity
                          onPress={() => {
                            const nextMember = getAdjacentSupersetMember(
                              dayActivities,
                              activity,
                              'down'
                            );
                            if (!nextMember) return;
                            dispatch(
                              swapSupersetOrder({
                                supersetId: activity.supersetId!,
                                id1: activity.id,
                                id2: nextMember.id,
                              })
                            );
                          }}
                          hitSlop={{
                            top: 14,
                            bottom: 14,
                            left: 14,
                            right: 14,
                          }}
                          className="p-1"
                          accessibilityRole="button"
                          accessibilityLabel={`Move ${activity.name} down in superset`}
                        >
                          <Ionicons
                            name="arrow-down"
                            size={14}
                            color={colors.primary.foreground}
                          />
                        </TouchableOpacity>
                      )}
                    </View>
                  )}
                  <TouchableOpacity
                    onPress={() => toggleActivitySelection(activity.id)}
                    className="mr-2"
                  >
                    <Ionicons
                      name={isSelected ? 'checkbox' : 'square-outline'}
                      size={24}
                      color={isSelected ? colors.primary.main : '#6B7280'}
                    />
                  </TouchableOpacity>
                </>
              )}
              {isBulkMode && (
                <Ionicons
                  name={
                    isActivityComplete(activity)
                      ? 'checkmark-circle'
                      : 'ellipse-outline'
                  }
                  size={20}
                  color={
                    isActivityComplete(activity)
                      ? colors.success.main
                      : colors.border
                  }
                  style={{ marginRight: 6 }}
                />
              )}
              <View className="flex-1">
                <Text
                  className={`text-lg font-semibold ${
                    isDark ? 'text-white' : 'text-gray-900'
                  }`}
                >
                  {activity.name || activity.type}
                </Text>
                <Text
                  className={`text-sm ${
                    isDark ? 'text-gray-300' : 'text-gray-600'
                  }`}
                >
                  {dayjs(activity.date).format('MMM D')}
                </Text>
              </View>
            </View>
            {isBulkMode ? (
              <TouchableOpacity
                onPress={() =>
                  navigation.navigate('EditActivity', {
                    activityId: activity.id,
                    fromDayEdit: true,
                    date: date,
                  })
                }
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Text
                  style={{
                    color: colors.primary.foreground,
                    fontSize: 14,
                    fontWeight: '600',
                  }}
                >
                  Edit
                </Text>
              </TouchableOpacity>
            ) : isActivityComplete(activity) ? (
              <Ionicons
                name="checkmark-circle"
                size={24}
                color={colors.success.main}
              />
            ) : (
              <Ionicons name="ellipse-outline" size={24} color="#D1D5DB" />
            )}
          </View>
        </TouchableOpacity>
      </View>
    );
  };

  // Superset Card component (for non-bulk mode)
  const renderSupersetCard = ({
    group,
    index,
  }: {
    group: ActivityGroup;
    index: number;
  }) => {
    const activities = group.activities;
    const supersetComplete = isSupersetComplete(activities);
    const completedCount = getSupersetCompletedCount(activities);

    const showSupersetOptions = () => {
      if (Platform.OS === 'ios') {
        const options = ['Cancel'];
        let editSupersetIndex = -1;
        let duplicateSupersetIndex = -1;
        let markCompleteIndex = -1;
        let breakSupersetIndex = -1;
        let deleteIndex = -1;

        options.push('Edit Superset');
        editSupersetIndex = options.length - 1;

        options.push('Duplicate Superset');
        duplicateSupersetIndex = options.length - 1;

        if (supersetComplete) {
          options.push('Mark Incomplete');
          markCompleteIndex = options.length - 1;
        } else {
          options.push('Mark Complete');
          markCompleteIndex = options.length - 1;
        }
        options.push('Break Superset');
        breakSupersetIndex = options.length - 1;
        options.push('Delete Superset');
        deleteIndex = options.length - 1;

        ActionSheetIOS.showActionSheetWithOptions(
          {
            options,
            cancelButtonIndex: 0,
            destructiveButtonIndex: deleteIndex,
            userInterfaceStyle: isDark ? 'dark' : 'light',
          },
          buttonIndex => {
            if (buttonIndex === editSupersetIndex) {
              navigation.navigate('EditActivity', {
                activityId: activities[0].id,
                supersetId: group.supersetId,
              });
            } else if (buttonIndex === duplicateSupersetIndex) {
              handleDuplicateSuperset(activities);
            } else if (buttonIndex === markCompleteIndex) {
              // Toggle completion for all activities in superset
              setSupersetCompletion(activities, !supersetComplete).forEach(
                a => dispatch(updateActivity(a))
              );
            } else if (buttonIndex === breakSupersetIndex) {
              handleBreakSuperset(group.supersetId!);
            } else if (buttonIndex === deleteIndex) {
              Alert.alert(
                'Delete Superset',
                `Are you sure you want to delete all ${activities.length} activities in this superset?`,
                [
                  { text: 'Cancel', style: 'cancel' },
                  {
                    text: 'Delete',
                    style: 'destructive',
                    onPress: async () => {
                      for (const a of activities) {
                        dispatch(deleteActivity(a.id));
                      }
                    },
                  },
                ]
              );
            }
          }
        );
      } else {
        Alert.alert('Superset Options', 'What would you like to do?', [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Edit Superset',
            onPress: () => {
              navigation.navigate('EditActivity', {
                activityId: activities[0].id,
                supersetId: group.supersetId,
              });
            },
          },
          {
            text: 'Duplicate Superset',
            onPress: () => handleDuplicateSuperset(activities),
          },
          {
            text: supersetComplete ? 'Mark Incomplete' : 'Mark Complete',
            onPress: () => {
              setSupersetCompletion(activities, !supersetComplete).forEach(
                a => dispatch(updateActivity(a))
              );
            },
          },
          {
            text: 'Break Superset',
            onPress: () => handleBreakSuperset(group.supersetId!),
          },
          {
            text: 'Delete Superset',
            style: 'destructive',
            onPress: () => {
              Alert.alert(
                'Delete Superset',
                `Are you sure you want to delete all ${activities.length} activities in this superset?`,
                [
                  { text: 'Cancel', style: 'cancel' },
                  {
                    text: 'Delete',
                    style: 'destructive',
                    onPress: async () => {
                      for (const a of activities) {
                        dispatch(deleteActivity(a.id));
                      }
                    },
                  },
                ]
              );
            },
          },
        ]);
      }
    };

    const handlePress = () => {
      if (isBulkMode) {
        // In bulk mode, toggle all activities in the superset
        const allSelected = activities.every(a => selectedActivities.has(a.id));
        const newSelected = new Set(selectedActivities);
        if (allSelected) {
          // Deselect all
          activities.forEach(a => newSelected.delete(a.id));
        } else {
          // Select all
          activities.forEach(a => newSelected.add(a.id));
        }
        setSelectedActivities(newSelected);
      } else {
        // Navigate to superset execution
        navigation.navigate('SupersetExecution', {
          supersetId: group.supersetId,
        });
      }
    };

    const handleLongPress = () => {
      if (!isBulkMode && group.supersetId) {
        showSupersetOptions();
      }
    };

    // Check if any activity in superset is selected
    const hasSelectedActivity = activities.some(a =>
      selectedActivities.has(a.id)
    );

    return (
      <TouchableOpacity
        onPress={handlePress}
        onLongPress={handleLongPress}
        delayLongPress={400}
        className="p-4 rounded-lg mb-3 shadow-sm"
        style={{
          backgroundColor: colors.cardBackground,
          borderWidth: hasSelectedActivity ? 2 : 0,
          borderColor: colors.primary.main,
        }}
      >
        {/* Superset badge */}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            marginBottom: 8,
          }}
        >
          <SupersetBadge label={getSupersetLabel(activities.length)} />
          <Text
            style={{
              marginLeft: 8,
              color: colors.textSecondary,
              fontSize: 12,
            }}
          >
            {completedCount}/{activities.length} complete
          </Text>
        </View>

        {/* Combined name display */}
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center flex-1 mr-2">
            <Text
              className={`text-lg font-semibold flex-1 ${isDark ? 'text-white' : 'text-gray-900'}`}
              numberOfLines={2}
            >
              {getSupersetNames(activities)}
            </Text>
          </View>
          {supersetComplete ? (
            <Ionicons
              name="checkmark-circle"
              size={24}
              color={colors.success.main}
            />
          ) : (
            <Ionicons name="ellipse-outline" size={24} color="#D1D5DB" />
          )}
        </View>
      </TouchableOpacity>
    );
  };

  // Build version: Drag handle reordering with DraggableFlatList
  // Render a single activity row for bulk mode (used inside groups)
  const renderBulkActivityRow = useCallback(
    (activity: Activity, isActive: boolean, supersetMembers?: Activity[]) => {
      const isSelected = selectedActivities.has(activity.id);
      const memberIndex = supersetMembers
        ? supersetMembers.findIndex(a => a.id === activity.id)
        : -1;
      const isFirstInSuperset = memberIndex === 0;
      const isLastInSuperset =
        supersetMembers != null && memberIndex === supersetMembers.length - 1;

      return (
        <View
          key={activity.id}
          className="flex-row items-center py-2"
          style={{
            borderTopWidth: 1,
            borderTopColor: colors.border,
          }}
        >
          {supersetMembers && supersetMembers.length > 1 && (
            <View style={{ marginRight: 4 }}>
              {!isFirstInSuperset && (
                <TouchableOpacity
                  onPress={() =>
                    dispatch(
                      swapSupersetOrder({
                        supersetId: activity.supersetId!,
                        id1: activity.id,
                        id2: supersetMembers[memberIndex - 1].id,
                      })
                    )
                  }
                  hitSlop={{
                    top: 14,
                    bottom: 14,
                    left: 14,
                    right: 14,
                  }}
                  className="p-1"
                  accessibilityRole="button"
                  accessibilityLabel={`Move ${activity.name} up in superset`}
                >
                  <Ionicons
                    name="arrow-up"
                    size={14}
                    color={colors.primary.foreground}
                  />
                </TouchableOpacity>
              )}
              {!isLastInSuperset && (
                <TouchableOpacity
                  onPress={() =>
                    dispatch(
                      swapSupersetOrder({
                        supersetId: activity.supersetId!,
                        id1: activity.id,
                        id2: supersetMembers[memberIndex + 1].id,
                      })
                    )
                  }
                  hitSlop={{
                    top: 14,
                    bottom: 14,
                    left: 14,
                    right: 14,
                  }}
                  className="p-1"
                  accessibilityRole="button"
                  accessibilityLabel={`Move ${activity.name} down in superset`}
                >
                  <Ionicons
                    name="arrow-down"
                    size={14}
                    color={colors.primary.foreground}
                  />
                </TouchableOpacity>
              )}
            </View>
          )}
          <TouchableOpacity
            onPress={() => toggleActivitySelection(activity.id)}
            className="mr-2"
          >
            <Ionicons
              name={isSelected ? 'checkbox' : 'square-outline'}
              size={24}
              color={isSelected ? colors.primary.main : '#6B7280'}
            />
          </TouchableOpacity>
          <Ionicons
            name={
              isActivityComplete(activity)
                ? 'checkmark-circle'
                : 'ellipse-outline'
            }
            size={18}
            color={
              isActivityComplete(activity) ? colors.success.main : colors.border
            }
            style={{ marginRight: 4 }}
          />
          <View className="flex-1">
            <Text
              className={`text-base font-medium ${
                isDark ? 'text-white' : 'text-gray-900'
              }`}
            >
              {activity.name || activity.type}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() =>
              navigation.navigate('EditActivity', {
                activityId: activity.id,
                fromDayEdit: true,
                date: date,
              })
            }
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Text
              style={{
                color: colors.primary.foreground,
                fontSize: 14,
                fontWeight: '600',
              }}
            >
              Edit
            </Text>
          </TouchableOpacity>
        </View>
      );
    },
    [
      selectedActivities,
      isDark,
      navigation,
      toggleActivitySelection,
      date,
      dispatch,
      colors,
    ]
  );

  // Render a draggable group (single activity or superset)
  const renderDraggableGroup = useCallback(
    ({
      item: group,
      drag,
      isActive,
    }: {
      item: ActivityGroup;
      drag: () => void;
      isActive: boolean;
    }) => {
      const isSuperset = group.type === 'superset';
      const activities = group.activities;
      const hasSelectedActivity = activities.some(a =>
        selectedActivities.has(a.id)
      );

      const content = (
        <View style={{ marginBottom: 12 }}>
          <View
            className="p-4 rounded-lg shadow-sm"
            style={{
              borderWidth: hasSelectedActivity ? 2 : isActive ? 2 : 0,
              borderColor: isActive ? colors.success.main : colors.primary.main,
              backgroundColor: isActive
                ? colors.surfaceSecondary
                : colors.cardBackground,
            }}
          >
            {/* Header with drag handle */}
            <View className="flex-row items-center">
              <TouchableOpacity
                onLongPress={drag}
                delayLongPress={100}
                disabled={isActive}
                className="mr-2 p-2"
                style={{
                  backgroundColor: isActive
                    ? isDark
                      ? '#4B5563'
                      : '#E5E7EB'
                    : 'transparent',
                  borderRadius: 4,
                }}
              >
                <Ionicons
                  name="reorder-three"
                  size={24}
                  color={colors.textSecondary}
                />
              </TouchableOpacity>

              {isSuperset ? (
                <View className="flex-1 flex-row items-center">
                  <SupersetBadge label={getSupersetLabel(activities.length)} />
                  <Text
                    style={{
                      marginLeft: 8,
                      color: colors.textSecondary,
                      fontSize: 12,
                    }}
                  >
                    {activities.filter(isActivityComplete).length}/
                    {activities.length} complete
                  </Text>
                </View>
              ) : (
                <>
                  <TouchableOpacity
                    onPress={() => toggleActivitySelection(activities[0].id)}
                    className="mr-2"
                  >
                    <Ionicons
                      name={
                        selectedActivities.has(activities[0].id)
                          ? 'checkbox'
                          : 'square-outline'
                      }
                      size={24}
                      color={
                        selectedActivities.has(activities[0].id)
                          ? colors.primary.main
                          : '#6B7280'
                      }
                    />
                  </TouchableOpacity>
                  <Ionicons
                    name={
                      isActivityComplete(activities[0])
                        ? 'checkmark-circle'
                        : 'ellipse-outline'
                    }
                    size={20}
                    color={
                      isActivityComplete(activities[0])
                        ? colors.success.main
                        : colors.border
                    }
                    style={{ marginRight: 6 }}
                  />
                  <View className="flex-1">
                    <Text
                      className={`text-lg font-semibold ${
                        isDark ? 'text-white' : 'text-gray-900'
                      }`}
                    >
                      {activities[0].name || activities[0].type}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() =>
                      navigation.navigate('EditActivity', {
                        activityId: activities[0].id,
                        fromDayEdit: true,
                        date: date,
                      })
                    }
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  >
                    <Text
                      style={{
                        color: colors.primary.foreground,
                        fontSize: 14,
                        fontWeight: '600',
                      }}
                    >
                      Edit
                    </Text>
                  </TouchableOpacity>
                </>
              )}
            </View>

            {/* Superset activities list */}
            {isSuperset && (
              <View style={{ marginTop: 8 }}>
                {activities.map(activity =>
                  renderBulkActivityRow(activity, isActive, activities)
                )}
              </View>
            )}
          </View>
        </View>
      );

      return ScaleDecorator ? (
        <ScaleDecorator>{content}</ScaleDecorator>
      ) : (
        content
      );
    },
    [
      selectedActivities,
      isDark,
      navigation,
      toggleActivitySelection,
      renderBulkActivityRow,
      date,
    ]
  );

  // Handle drag end for grouped data
  const handleGroupDragEnd = useCallback(
    ({ data: reorderedGroups }: { data: ActivityGroup[] }) => {
      // Flatten groups back to activity IDs
      setPendingOrderIds(flattenGroupIds(reorderedGroups));
    },
    []
  );

  const renderMoveToDateModal = () => (
    <Modal
      visible={showMoveModal}
      transparent={true}
      animationType="slide"
      onRequestClose={closeMoveModal}
    >
      <View
        className={`flex-1 justify-center items-center ${
          isDark ? 'bg-black bg-opacity-50' : 'bg-gray-500 bg-opacity-50'
        }`}
      >
        <View
          className="p-6 rounded-lg w-80"
          style={{ backgroundColor: colors.cardBackground }}
        >
          <Text
            className={`text-lg font-semibold mb-4 ${
              isDark ? 'text-white' : 'text-gray-900'
            }`}
          >
            Move to Date
          </Text>
          <TextInput
            value={targetDate}
            onChangeText={text => {
              setTargetDate(text);
              setTargetDateError(null);
            }}
            placeholder="YYYY-MM-DD"
            placeholderTextColor={colors.textSecondary}
            accessibilityLabel="Date to move to, YYYY-MM-DD"
            className={`px-4 py-3 border rounded-lg ${
              isDark
                ? 'bg-zinc-700 border-zinc-600 text-white'
                : 'bg-white border-gray-300 text-gray-900'
            }`}
            style={
              targetDateError
                ? { borderColor: colors.error.foreground }
                : undefined
            }
            returnKeyType="done"
            onSubmitEditing={() => Keyboard.dismiss()}
          />
          <InlineError message={targetDateError} />
          <View className="flex-row justify-end space-x-3 mt-4">
            <TouchableOpacity
              onPress={closeMoveModal}
              accessibilityRole="button"
              className="px-4 py-2"
            >
              <Text className={`${isDark ? 'text-gray-300' : 'text-gray-600'}`}>
                Cancel
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={confirmBulkMove}
              accessibilityRole="button"
              className="px-4 py-2 rounded-lg"
              style={{ backgroundColor: colors.primary.main }}
            >
              <Text className="text-white font-semibold">Move</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );

  const renderCopyToDateModal = () => (
    <Modal
      visible={showCopyToDateModal}
      transparent
      animationType="fade"
      onRequestClose={() => setShowCopyToDateModal(false)}
    >
      <View
        style={{
          flex: 1,
          justifyContent: 'center',
          alignItems: 'center',
          backgroundColor: 'rgba(0,0,0,0.5)',
        }}
      >
        <View
          style={{
            backgroundColor: colors.modalBackground,
            borderRadius: 16,
            padding: 20,
            width: '85%',
            maxWidth: 340,
          }}
        >
          <Text
            style={{
              fontSize: 18,
              fontWeight: '600',
              color: colors.text,
              textAlign: 'center',
              marginBottom: 8,
            }}
          >
            Copy Activity
          </Text>
          <Text
            style={{
              fontSize: 14,
              color: colors.textSecondary,
              textAlign: 'center',
              marginBottom: 16,
            }}
          >
            {copyActivity && (copyActivity.name || copyActivity.type)}
          </Text>

          <Text
            style={{
              fontSize: 14,
              color: colors.textSecondary,
              marginBottom: 8,
            }}
          >
            Copy to:
          </Text>
          <View
            style={{
              backgroundColor: colors.cardBackground,
              borderColor: colors.border,
              borderWidth: 1,
              borderRadius: 12,
              padding: 12,
              marginBottom: 16,
            }}
          >
            <Text
              style={{
                fontSize: 16,
                fontWeight: '500',
                color: colors.text,
                textAlign: 'center',
              }}
            >
              {dayjs(copyTargetDate).format('dddd, MMMM D, YYYY')}
            </Text>
          </View>

          <View
            style={{
              backgroundColor: colors.cardBackground,
              borderColor: colors.border,
              borderWidth: 1,
              borderRadius: 12,
              marginBottom: 20,
              overflow: 'hidden',
            }}
          >
            <DateTimePicker
              value={copyTargetDate}
              mode="date"
              display={Platform.OS === 'ios' ? 'spinner' : 'default'}
              onChange={(event, selectedDate) => {
                if (selectedDate) {
                  setCopyTargetDate(selectedDate);
                }
              }}
              textColor={colors.text}
              themeVariant={isDark ? 'dark' : 'light'}
              style={{ height: 150 }}
            />
          </View>

          <View style={{ flexDirection: 'row', gap: 12 }}>
            <TouchableOpacity
              onPress={() => setShowCopyToDateModal(false)}
              disabled={isCopying}
              style={{
                flex: 1,
                paddingVertical: 12,
                borderRadius: 10,
                backgroundColor: colors.backgroundTertiary,
                opacity: isCopying ? 0.5 : 1,
              }}
            >
              <Text
                style={{
                  textAlign: 'center',
                  fontWeight: '600',
                  color: colors.text,
                }}
              >
                Cancel
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={confirmCopyToDate}
              disabled={isCopying}
              style={{
                flex: 1,
                paddingVertical: 12,
                borderRadius: 10,
                backgroundColor: colors.primary.main,
                opacity: isCopying ? 0.8 : 1,
              }}
            >
              {isCopying ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text
                  style={{
                    textAlign: 'center',
                    fontWeight: '600',
                    color: '#fff',
                  }}
                >
                  Copy
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );

  const addActivityButton = (
    <TouchableOpacity
      accessibilityRole="button"
      onPress={() => navigation.navigate('Activity', { date })}
      style={{
        alignSelf: 'flex-end',
        minHeight: 44,
        paddingHorizontal: 12,
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 10,
      }}
    >
      <Text style={{ color: colors.primary.foreground, fontWeight: '600' }}>
        Add activity
      </Text>
    </TouchableOpacity>
  );

  // Render the appropriate list based on environment
  const renderActivitiesList = () => {
    if (dayActivities.length === 0) {
      return (
        <ScrollView
          className="flex-1 p-4"
          contentContainerStyle={{ paddingBottom: tabBarInset }}
        >
          <View className="items-center py-12">
            <Text
              className={`text-lg font-semibold ${
                isDark ? 'text-gray-200' : 'text-gray-700'
              }`}
              style={{ textAlign: 'center' }}
            >
              No activities yet for this day
            </Text>
          </View>
          {addActivityButton}
        </ScrollView>
      );
    }

    // Use arrows in Expo Go or if DraggableFlatList isn't available
    if (isExpoGo || !DraggableFlatList) {
      return (
        <ScrollView
          className="flex-1 p-4"
          contentContainerStyle={{ paddingBottom: tabBarInset }}
        >
          {isBulkMode
            ? // In bulk mode, show all activities individually for selection
              dayActivities.map((activity, index) => (
                <DayActivityCard
                  render={renderActivityItemWithArrows}
                  key={activity.id}
                  activity={activity}
                  index={index}
                />
              ))
            : // In normal mode, group supersets
              groupedDayActivities.map((group, index) =>
                group.type === 'superset' ? (
                  <DaySupersetCard
                    render={renderSupersetCard}
                    key={group.supersetId}
                    group={group}
                    index={index}
                  />
                ) : (
                  <DayActivityCard
                    render={renderActivityItemWithArrows}
                    key={group.activities[0].id}
                    activity={group.activities[0]}
                    index={index}
                  />
                )
              )}
          {!isBulkMode && addActivityButton}
        </ScrollView>
      );
    }

    // Production build: Use DraggableFlatList for bulk mode, ScrollView for normal mode
    if (isBulkMode) {
      const groupedData = groupedDayActivities;
      return (
        <DraggableFlatList
          data={groupedData}
          keyExtractor={(item: ActivityGroup) =>
            item.type === 'superset' ? item.supersetId! : item.activities[0].id
          }
          renderItem={renderDraggableGroup}
          onDragEnd={handleGroupDragEnd}
          containerStyle={{ flex: 1 }}
          contentContainerStyle={{ padding: 16, paddingBottom: tabBarInset }}
          activationDistance={0}
        />
      );
    }

    // Normal mode with grouped superset rendering
    return (
      <ScrollView
        className="flex-1 p-4"
        contentContainerStyle={{ paddingBottom: tabBarInset }}
      >
        {groupedDayActivities.map((group, index) =>
          group.type === 'superset' ? (
            <DaySupersetCard
              render={renderSupersetCard}
              key={group.supersetId}
              group={group}
              index={index}
            />
          ) : (
            <DayActivityCard
              render={renderActivityItemWithArrows}
              key={group.activities[0].id}
              activity={group.activities[0]}
              index={index}
            />
          )
        )}
        {addActivityButton}
      </ScrollView>
    );
  };

  return (
    <View className="flex-1" style={{ backgroundColor: colors.background }}>
      <AppHeader
        clearsTopTabBar
        leftAction={
          <HeaderButton
            label={isBulkMode ? 'Cancel' : 'Back'}
            onPress={() => {
              if (isBulkMode) {
                discardChanges();
                setIsBulkMode(false);
                setSelectedActivities(new Set());
              }
              navigation.popToTop();
            }}
            style={{ minHeight: 44, justifyContent: 'center' }}
          />
        }
        rightAction={
          (dayActivities.length > 0 || isBulkMode) && (
            <View
              style={{
                minHeight: 44,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 16,
              }}
            >
              {!isBulkMode && dayActivities.length > 0 && (
                <TouchableOpacity
                  onPress={() => setShowShareModal(true)}
                  hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }}
                  accessibilityRole="button"
                  accessibilityLabel="Share workout"
                  style={{ padding: 4 }}
                >
                  <Ionicons
                    name="share-outline"
                    size={22}
                    color={colors.primary.foreground}
                  />
                </TouchableOpacity>
              )}
              <HeaderButton
                label={isBulkMode ? 'Save' : 'Edit'}
                style={{ minHeight: 44, justifyContent: 'center' }}
                onPress={() => {
                  if (isBulkMode) {
                    saveChanges();
                    setIsBulkMode(false);
                    setSelectedActivities(new Set());
                  } else {
                    setIsBulkMode(true);
                  }
                }}
              />
            </View>
          )
        }
      >
        <TouchableOpacity
          onPress={() => {
            if (isAnimatingRef.current) return;
            const today = dayjs().format('YYYY-MM-DD');
            if (date === today) return;
            navigation.setParams({ date: today });
          }}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`${formattedDate}. Return to today`}
          accessibilityHint="Tap to jump to today's workouts"
          style={{ minHeight: 44, justifyContent: 'center' }}
        >
          <Text
            style={{
              fontSize: 17,
              fontWeight: '600',
              color: colors.text,
              textAlign: 'center',
            }}
          >
            {formattedDate}
          </Text>
        </TouchableOpacity>
      </AppHeader>

      {/* Swipeable content area */}
      <GestureDetector gesture={swipeGesture}>
        <Animated.View
          style={{ flex: 1, transform: [{ translateX: slideAnim }] }}
        >
          {/* Bulk Actions */}
          {isBulkMode && (
            <View
              className="p-4 border-b"
              style={{
                backgroundColor: colors.cardBackground,
                borderColor: colors.border,
              }}
            >
              {/* Selected count and reorder hint */}
              <Text
                className={`font-semibold mb-2 ${
                  isDark ? 'text-white' : 'text-gray-900'
                }`}
              >
                {selectedActivities.size} selected
              </Text>

              {/* Select/Deselect toggle */}
              <View className="flex-row mb-3">
                <TouchableOpacity
                  onPress={
                    selectedActivities.size === dayActivities.length &&
                    dayActivities.length > 0
                      ? deselectAll
                      : selectAll
                  }
                  className="px-3 py-1 rounded"
                  style={{ backgroundColor: colors.primary.main }}
                >
                  <Text className="text-white text-sm">
                    {selectedActivities.size === dayActivities.length &&
                    dayActivities.length > 0
                      ? 'Deselect All'
                      : 'Select All'}
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Action buttons */}
              <View className="flex-row space-x-2 mb-2">
                <TouchableOpacity
                  onPress={handleBulkDelete}
                  className="flex-1 py-2 rounded-lg"
                  style={{
                    backgroundColor: colors.error.main,
                    opacity: selectedActivities.size === 0 ? 0.5 : 1,
                  }}
                  disabled={selectedActivities.size === 0}
                >
                  <Text className="text-white text-center font-semibold">
                    Delete
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleBulkMove}
                  className="flex-1 py-2 rounded-lg"
                  style={{
                    backgroundColor: colors.primary.main,
                    opacity: selectedActivities.size === 0 ? 0.5 : 1,
                  }}
                  disabled={selectedActivities.size === 0}
                >
                  <Text className="text-white text-center font-semibold">
                    Change Date
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Superset button - show when 2+ activities selected */}
              {selectedActivities.size >= 2 && (
                <TouchableOpacity
                  onPress={() => {
                    if (selectedSupersetId) {
                      dispatch(breakSuperset(selectedSupersetId));
                      setSelectedActivities(new Set());
                    } else {
                      handleCreateSuperset();
                    }
                  }}
                  className="py-2 rounded-lg mb-2"
                  style={{
                    backgroundColor: selectedSupersetId
                      ? 'transparent'
                      : colors.primary.main,
                    borderWidth: selectedSupersetId ? 2 : 0,
                    borderColor: colors.error.main,
                  }}
                >
                  <Text
                    className="text-center font-semibold"
                    style={{
                      color: selectedSupersetId ? colors.error.main : '#fff',
                    }}
                  >
                    {selectedSupersetId
                      ? 'Unlink Superset'
                      : 'Link as Superset'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {!isBulkMode && (
            <DaySessionControl date={date} navigation={navigation} />
          )}

          {/* Sticky Progress Bar */}
          {totalCount > 0 && !isBulkMode && (
            <View
              style={{
                paddingHorizontal: 16,
                paddingTop: 12,
                paddingBottom: 8,
                backgroundColor: colors.background,
              }}
            >
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  marginBottom: 6,
                }}
              >
                {allCompleted && (
                  <Ionicons
                    name="checkmark-circle"
                    size={16}
                    color={colors.success.main}
                    style={{ marginRight: 6 }}
                  />
                )}
                <Text
                  style={{
                    color: colors.textSecondary,
                    fontSize: 14,
                  }}
                >
                  {completedCount}/{totalCount} complete
                </Text>
              </View>
              <ProgressBar
                completed={completedCount}
                total={totalCount}
                isDark={isDark}
              />
            </View>
          )}

          {/* Activities List */}
          {renderActivitiesList()}
        </Animated.View>
      </GestureDetector>

      <DayModal render={renderMoveToDateModal} />
      <DayModal render={renderCopyToDateModal} />
      <ShareWorkoutModal
        visible={showShareModal}
        onClose={() => setShowShareModal(false)}
        activities={dayActivities}
        date={date}
      />

      {/* Deleting overlay */}
      {isDeleting && (
        <View
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0,0,0,0.5)',
            justifyContent: 'center',
            alignItems: 'center',
            zIndex: 100,
          }}
        >
          <ActivityIndicator size="large" color="#fff" />
          <Text style={{ color: '#fff', marginTop: 12, fontSize: 16 }}>
            Deleting...
          </Text>
        </View>
      )}
    </View>
  );
}
