import {
  getCardioKind,
  suggestWatchWorkout,
  watchWorkoutTypes,
} from '../utils/watchWorkoutType';
import { updateActivity } from '../redux/activitySlice';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Alert,
  Animated,
  AppState,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDispatch, useSelector } from 'react-redux';
import { RootState, store } from '../redux/store';
import { batchUpdateActivities } from '../redux/activitySlice';
import { usePreferences } from '../context/PreferencesContext';
import { useWorkoutSession } from '../context/WorkoutSessionContext';
import { useTimerActions, useTimerMetadata } from '../context/TimerContext';
import { useTheme } from '../theme/ThemeContext';
import { useUnfinishedWorkoutNotifications } from '../hooks/useUnfinishedWorkoutNotification';
import {
  getSupersetActivities,
  getSupersetLabel,
  getSupersetNames,
  isActivityComplete,
} from '../shared/supersetUtils';
import {
  buildExecutionUnits,
  describeAutoAdvance,
  ExecutionSetChange,
  getExecutionOutcome,
  getFinishedSetCountdown,
  getNextUnit,
} from '../shared/workoutExecution';
import { watchWorkout } from '../modules/watch-workout';
import {
  buildSessionItems,
  getUpcomingActivities,
  summarizeUpcomingSets,
} from '../shared/workoutSession';
import AppHeader from '../components/AppHeader';
import HeaderButton from '../components/HeaderButton';
import WorkoutExecutionLayout from '../components/WorkoutExecutionLayout';
import WorkoutExecutionSets from '../components/WorkoutExecutionSets';
import PlateCalculatorModal from '../components/PlateCalculatorModal';
import { ProgressionSection } from '../components/ProgressionSection';

export default function WorkoutExecutionScreen({ navigation, route }: any) {
  const { activityId, supersetId } = route.params as {
    activityId?: string;
    supersetId?: string;
  };
  const allActivities = useSelector(
    (state: RootState) => state.activities.data
  );
  const dispatch = useDispatch();
  const { colors } = useTheme();
  const { autoRestTimer, autoAdvanceSets, autoRecordWatch } = usePreferences();
  const insets = useSafeAreaInsets();
  const timer = useTimerMetadata();
  const { startCountdown, stopTimer, getTimerState } = useTimerActions();
  const sessionControls = useWorkoutSession();
  const [plateTarget, setPlateTarget] = useState<{
    activityId: string;
    setId: string;
  } | null>(null);
  const activities = useMemo(
    () =>
      supersetId
        ? getSupersetActivities(allActivities, supersetId)
        : allActivities.filter(activity => activity.id === activityId),
    [allActivities, activityId, supersetId]
  );
  // The group hook already handles one or several activities identically.
  useUnfinishedWorkoutNotifications(activities);
  const grouped = Boolean(supersetId);
  const timerId = supersetId || activityId || '';
  const title = getSupersetNames(activities);
  const timerName = grouped ? getSupersetLabel(activities.length) : title;
  const restEnabled = activities.every(
    activity => activity.restTimerEnabled ?? autoRestTimer
  );
  const autoAdvanceEnabled = activities.every(
    activity => activity.autoAdvanceSets ?? autoAdvanceSets
  );
  const hasTimedSets = activities.some(activity =>
    activity.sets?.some(set => (set.time ?? 0) > 0)
  );

  const sessionIndex =
    sessionControls.session?.items.findIndex(item => item.id === timerId) ?? -1;
  const sessionItem =
    sessionIndex >= 0
      ? sessionControls.session?.items[sessionIndex]
      : undefined;
  const inSession = sessionControls.current?.id === timerId;
  const [watchState, setWatchState] = useState<'running' | 'paused' | null>(
    null
  );
  useEffect(() => {
    const module = watchWorkout;
    if (!module?.state || !inSession) return;
    let mounted = true;
    const refresh = () => {
      module
        .state()
        .then(state => {
          if (mounted) setWatchState(state);
        })
        .catch(console.warn);
    };
    refresh();
    const subscription = module.addListener('onCompanionUpdate', refresh);
    const interval = setInterval(refresh, 1000);
    return () => {
      mounted = false;
      subscription.remove();
      clearInterval(interval);
    };
  }, [inSession]);
  const controlWatch = (command: 'pause' | 'resume' | 'end') => {
    watchWorkout?.control(command).catch(() => {
      Alert.alert(
        'Apple Watch unavailable',
        'Use Rhythm on your Watch to control the workout.'
      );
    });
  };

  const plannedActivity = allActivities.find(
    activity => activity.id === sessionItem?.activityIds[0]
  );
  const previousActivity = allActivities.find(
    activity =>
      activity.id ===
      sessionControls.session?.items[sessionIndex - 1]?.activityIds[0]
  );
  const plannedType = plannedActivity
    ? suggestWatchWorkout(plannedActivity)
    : null;
  const previousType = previousActivity
    ? suggestWatchWorkout(previousActivity)
    : null;
  const [matchesPlan, setMatchesPlan] = useState<boolean | null>(null);
  useEffect(() => {
    setMatchesPlan(null);
    const module = watchWorkout;
    if (!module?.matches || !plannedType || !watchState || !inSession) return;
    let active = true;
    const refresh = () => {
      module
        .matches(plannedType)
        .then(matches => {
          if (active) setMatchesPlan(matches);
        })
        .catch(console.warn);
    };
    refresh();
    const timer = setInterval(refresh, 1000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [plannedType, watchState, inSession]);
  const startWatchSegment = () => {
    if (!plannedActivity) return;
    const request = (type: NonNullable<typeof plannedType>) => {
      watchWorkout?.start(type).catch(() => {
        Alert.alert(
          'Apple Watch unavailable',
          'Your Rhythm session is still running.'
        );
      });
    };
    if (plannedType) {
      request(plannedType);
      return;
    }
    Alert.alert('Indoor or outdoor?', plannedActivity.name, [
      ...(['indoor', 'outdoor'] as const).map(location => ({
        text: location === 'indoor' ? 'Indoor' : 'Outdoor',
        onPress: () => {
          const type = suggestWatchWorkout(plannedActivity, location);
          if (!type) return;
          dispatch(
            updateActivity({ ...plannedActivity, workoutLocation: location })
          );
          request(type);
        },
      })),
      { text: 'Cancel', style: 'cancel' },
    ]);
  };
  const canStartWatch = Boolean(
    plannedType || (plannedActivity && getCardioKind(plannedActivity.name))
  );
  const needsHandoff =
    sessionIndex > 0 &&
    canStartWatch &&
    (!plannedType || plannedType !== previousType);
  const upcoming = useMemo(() => {
    if (!activities.length) return [];
    const items = sessionControls.session
      ? sessionControls.session.items
      : buildSessionItems(allActivities, activities[0].date, true);
    const currentIndex = sessionControls.session
      ? sessionControls.session.index
      : items.findIndex(item => item.activityIds.includes(activities[0].id));
    return getUpcomingActivities(items, currentIndex, allActivities);
  }, [sessionControls.session, sessionIndex, activities, allActivities]);
  const previousSessionItem = useRef(sessionControls.current?.id);
  useEffect(() => {
    const wasCurrent = previousSessionItem.current === timerId;
    previousSessionItem.current = sessionControls.current?.id;
    if (
      !wasCurrent ||
      sessionControls.current?.id === timerId ||
      !activities.length ||
      !activities.every(isActivityComplete)
    )
      return;
    // A Watch Stop can finish the current item while this screen is open.
    if (sessionControls.current)
      navigation.replace(
        sessionControls.current.route,
        sessionControls.current.params
      );
    else {
      if (watchState) watchWorkout?.control('end').catch(console.warn);
      navigation.goBack();
    }
  }, [sessionControls.current, timerId, activities, navigation, watchState]);

  const moveNext = () => {
    const next = sessionControls.advance(timerId);
    if (next) navigation.replace(next.route, next.params);
    else if (watchState) controlWatch('end');
    return next;
  };
  const handleChanges = (changes: ExecutionSetChange[]) => {
    const latest = store
      .getState()
      .activities.data.filter(activity =>
        activities.some(item => item.id === activity.id)
      );
    const outcome = getExecutionOutcome(latest, changes);
    if (!outcome.updated.length) return null;
    dispatch(batchUpdateActivities(outcome.updated));
    const active = getTimerState();
    const countdown = active.activityCountdown;
    if (
      active.activityId === timerId &&
      countdown &&
      changes.some(
        change =>
          change.setId === countdown.setId && change.updates.completed === true
      )
    ) {
      stopTimer();
    }
    if (outcome.finished && inSession) {
      if (!moveNext()) {
        Alert.alert(
          'Session complete',
          'Your workouts are saved. Anything left for later is still on your day.',
          [{ text: 'Done', onPress: () => navigation.goBack() }]
        );
      }
    } else if (outcome.finished) {
      navigation.goBack();
    } else if (outcome.startRest && (inSession || restEnabled)) {
      if (inSession && sessionItem)
        sessionControls.startRest(
          sessionItem,
          sessionControls.session?.restDuration || 120
        );
      else
        startCountdown(
          timerId,
          timerName,
          timer.targetSeconds > 0 ? timer.targetSeconds : 120
        );
    }
    return outcome;
  };

  // Auto-complete a timed set when its own countdown runs out (#67).
  const [autoAdvance, setAutoAdvance] = useState<{
    activityId: string;
    setId: string;
    set: string;
    done: string;
    next: string | null;
    restStarted: boolean;
  } | null>(null);
  const latestActivities = () => {
    const latest = store.getState().activities.data;
    return activities.flatMap(
      activity => latest.find(item => item.id === activity.id) ?? []
    );
  };
  const completeFinishedSet = (setId: string) => {
    const latest = latestActivities();
    if (!latest.every(activity => activity.autoAdvanceSets ?? autoAdvanceSets))
      return;
    const entry = buildExecutionUnits(latest, grouped)
      .flatMap(unit => unit.entries)
      .find(candidate => candidate.set.id === setId);
    // Already completed (by hand, the Watch, or an earlier pass): do nothing.
    if (!entry || entry.set.completed) return;
    const outcome = handleChanges([
      { activityId: entry.activity.id, setId, updates: { completed: true } },
    ]);
    if (!outcome) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const message = describeAutoAdvance(
      entry,
      getNextUnit(latestActivities(), grouped),
      grouped
    );
    AccessibilityInfo.announceForAccessibility(
      [message.done, message.next].filter(Boolean).join(' ')
    );
    // The last set follows the existing activity-advance rules above.
    if (outcome.finished) return;
    setAutoAdvance({
      activityId: entry.activity.id,
      setId,
      ...message,
      // The rest countdown starts asynchronously; Undo checks it is running.
      restStarted: outcome.startRest,
    });
  };
  const undoAutoAdvance = () => {
    if (!autoAdvance) return;
    setAutoAdvance(null);
    const active = getTimerState();
    if (
      autoAdvance.restStarted &&
      active.activityId === timerId &&
      active.isRest
    ) {
      if (inSession) sessionControls.skipRest();
      else stopTimer();
    }
    // Incomplete sets sort first, so the restored set is current again.
    handleChanges([
      {
        activityId: autoAdvance.activityId,
        setId: autoAdvance.setId,
        updates: { completed: false },
      },
    ]);
    AccessibilityInfo.announceForAccessibility(
      `${autoAdvance.set} marked incomplete.`
    );
  };
  useEffect(() => {
    if (!autoAdvance) return;
    const timeout = setTimeout(() => setAutoAdvance(null), 5000);
    return () => clearTimeout(timeout);
  }, [autoAdvance]);
  const bannerOffset = useRef(new Animated.Value(0)).current;
  const reduceMotion = useRef(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then(enabled => {
        reduceMotion.current = enabled;
      })
      .catch(() => {});
    const subscription = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      enabled => {
        reduceMotion.current = enabled;
      }
    );
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    if (!autoAdvance) return;
    if (reduceMotion.current) {
      bannerOffset.setValue(0);
      return;
    }
    bannerOffset.setValue(24);
    Animated.timing(bannerOffset, {
      toValue: 0,
      duration: 200,
      useNativeDriver: true,
    }).start();
  }, [autoAdvance, bannerOffset]);
  // The single place that turns a finished set countdown into a completed
  // set. A pause keeps time remaining and a reset, stop, or skip clears the
  // countdown, so only a timer that runs out gets here.
  const completeFinishedSetRef = useRef(completeFinishedSet);
  completeFinishedSetRef.current = completeFinishedSet;
  const previousTimer = useRef(timer);
  const handledFinish = useRef<string | null>(null);
  const pendingFinish = useRef<string | null>(null);
  useEffect(() => {
    const previous = previousTimer.current;
    previousTimer.current = timer;
    const setId = getFinishedSetCountdown(previous, timer, timerId);
    if (!setId) return;
    const key = `${setId}:${previous.startedAt}`;
    if (handledFinish.current === key) return;
    handledFinish.current = key;
    if (AppState.currentState === 'active')
      completeFinishedSetRef.current(setId);
    else pendingFinish.current = setId;
  }, [timer, timerId]);
  useEffect(() => {
    // A countdown that ends in the background completes once on return.
    const subscription = AppState.addEventListener('change', state => {
      const setId = pendingFinish.current;
      if (state !== 'active' || !setId) return;
      pendingFinish.current = null;
      completeFinishedSetRef.current(setId);
    });
    return () => subscription.remove();
  }, []);
  const watchSetExchange = useRef(async (_isActive: () => boolean) => {});
  watchSetExchange.current = async isActive => {
    const latest = store.getState().activities.data;
    const units = buildExecutionUnits(
      activities.flatMap(
        activity => latest.find(item => item.id === activity.id) ?? []
      ),
      grouped
    );
    const unit = units.find(item => !item.completed);
    const active = getTimerState();
    const countdown =
      active.activityId === timerId &&
      (active.isRest || active.activityCountdown) &&
      active.seconds > 0;
    const key = unit
      ? JSON.stringify([
          timerId,
          unit.id,
          ...unit.entries.map(entry => entry.set.id),
        ])
      : null;
    const setAction = await watchWorkout?.exchangeSet(
      JSON.stringify({
        key,
        title: unit?.entries.map(entry => entry.activity.name).join(' → '),
        detail: unit?.entries
          .map(({ set }) =>
            [
              set.weight === undefined ? null : `${set.weight} lb`,
              set.reps === undefined ? null : `${set.reps} reps`,
              set.time ? `${set.time} sec` : null,
            ]
              .filter(Boolean)
              .join(' × ')
          )
          .filter(Boolean)
          .join(' / '),
        number: unit?.number,
        totalSets: units.length,
        timerLabel: countdown
          ? active.isRest
            ? 'Rest timer'
            : 'Activity timer'
          : null,
        remaining: countdown && !active.isRunning ? active.seconds : null,
        deadline:
          countdown && active.startedAt !== null
            ? active.startedAt +
              (active.activityCountdown?.seconds ?? active.targetSeconds) * 1000
            : null,
      })
    );
    if (!isActive() || !key || !unit) return;
    const latestTimer = getTimerState();
    if (
      setAction === `endRest:${key}` &&
      latestTimer.activityId === timerId &&
      latestTimer.isRest
    ) {
      sessionControls.skipRest();
      return;
    }
    if (setAction !== `complete:${key}`) return;
    const current = store.getState().activities.data;
    handleChanges(
      unit.entries
        .filter(({ activity, set }) =>
          current
            .find(item => item.id === activity.id)
            ?.sets?.some(
              latestSet => latestSet.id === set.id && !latestSet.completed
            )
        )
        .map(({ activity, set }) => ({
          activityId: activity.id,
          setId: set.id,
          updates: { completed: true },
        }))
    );
  };
  useEffect(() => {
    if (
      !watchWorkout?.exchangeSet ||
      !inSession ||
      (!watchState && !autoRecordWatch)
    )
      return;
    let active = true;
    let pending = false;
    const exchange = async () => {
      if (!active || pending) return;
      pending = true;
      try {
        await watchSetExchange.current(() => active);
      } catch (error) {
        console.warn(error);
      } finally {
        pending = false;
      }
    };
    void exchange();
    const subscription = watchWorkout.addListener(
      'onCompanionUpdate',
      exchange
    );
    const interval = setInterval(exchange, 750);
    return () => {
      active = false;
      clearInterval(interval);
      subscription.remove();
    };
  }, [watchState, inSession, timerId, autoRecordWatch]);

  if (!activities.length)
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <AppHeader
          clearsTopTabBar
          leftAction={
            <HeaderButton
              label="Back"
              onPress={() => navigation.goBack()}
              style={{ minWidth: 44, minHeight: 44, justifyContent: 'center' }}
            />
          }
        >
          {null}
        </AppHeader>
        <View
          style={{
            flex: 1,
            justifyContent: 'center',
            alignItems: 'center',
          }}
        >
          <Text style={{ color: colors.text }}>Activity not found</Text>
        </View>
      </View>
    );
  const notes = activities
    .filter(activity => activity.notes)
    .map(activity =>
      grouped ? `${activity.name}: ${activity.notes}` : activity.notes
    )
    .join('\n\n');
  const selectedSet = activities
    .find(activity => activity.id === plateTarget?.activityId)
    ?.sets?.find(set => set.id === plateTarget?.setId);
  const showWatchStatus = inSession && autoRecordWatch && !!watchWorkout;
  return (
    <>
      <WorkoutExecutionLayout
        key={timerId}
        title={title}
        timerId={timerId}
        timerName={timerName}
        onBack={() => navigation.goBack()}
        onEdit={() =>
          navigation.navigate('EditActivity', {
            activityId: activities[0].id,
            ...(supersetId && { supersetId }),
          })
        }
        restToggle={
          inSession || buildExecutionUnits(activities, grouped).length <= 1
            ? undefined
            : {
                enabled: restEnabled,
                onToggle: enabled =>
                  dispatch(
                    batchUpdateActivities(
                      activities.map(activity => ({
                        ...activity,
                        restTimerEnabled: enabled,
                      }))
                    )
                  ),
              }
        }
        autoAdvanceToggle={
          hasTimedSets
            ? {
                enabled: autoAdvanceEnabled,
                onToggle: enabled =>
                  dispatch(
                    batchUpdateActivities(
                      activities.map(activity => ({
                        ...activity,
                        autoAdvanceSets: enabled,
                      }))
                    )
                  ),
              }
            : undefined
        }
        footer={
          autoAdvance && (
            <Animated.View
              accessibilityLiveRegion="polite"
              style={{
                transform: [{ translateY: bannerOffset }],
                flexDirection: 'row',
                flexWrap: 'wrap',
                alignItems: 'center',
                columnGap: 12,
                paddingLeft: 16,
                paddingRight: 8,
                paddingTop: 4,
                paddingBottom: 4 + insets.bottom,
                borderTopWidth: 1,
                borderTopColor: colors.border,
                backgroundColor: colors.surface,
              }}
            >
              <Text
                style={{
                  flexGrow: 1,
                  flexShrink: 1,
                  flexBasis: 200,
                  paddingVertical: 8,
                  color: colors.text,
                }}
              >
                <Text style={{ fontWeight: '700' }}>{autoAdvance.done}</Text>
                {autoAdvance.next ? ` ${autoAdvance.next}` : ''}
              </Text>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Undo"
                accessibilityHint={`Marks ${autoAdvance.set.toLowerCase()} incomplete`}
                onPress={undoAutoAdvance}
                style={{
                  minWidth: 44,
                  minHeight: 44,
                  paddingHorizontal: 12,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text
                  style={{
                    color: colors.primary.foreground,
                    fontWeight: '600',
                  }}
                >
                  Undo
                </Text>
              </TouchableOpacity>
            </Animated.View>
          )
        }
        onSkipRest={
          inSession &&
          sessionControls.session &&
          timer.activityId === timerId &&
          timer.isRest &&
          timer.hasTimeRemaining
            ? sessionControls.skipRest
            : undefined
        }
        sessionBanner={
          inSession &&
          sessionControls.session && (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 16,
                minHeight: 48,
                paddingHorizontal: 16,
                backgroundColor: colors.warning.mutedBackground,
              }}
            >
              <Text style={{ flex: 1, color: colors.text }}>
                <Text style={{ fontWeight: '700' }}>Session active</Text>
                {'\u2002\u2009'}
                {sessionIndex + 1} of {sessionControls.session.items.length}
              </Text>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => {
                  const next = sessionControls.skip();
                  if (next && next.id !== timerId)
                    navigation.replace(next.route, next.params);
                }}
                style={{ paddingVertical: 8 }}
              >
                <Text style={{ color: colors.text }}>
                  Skip {grouped ? 'group' : 'activity'}
                </Text>
              </TouchableOpacity>
            </View>
          )
        }
        notes={notes}
        progression={
          <View
            style={{
              gap: 8,
              // Account for the last set card's 12 pt bottom margin.
              marginTop:
                !notes && activities.some(activity => activity.sets?.length)
                  ? -8
                  : 4,
            }}
          >
            {activities.map(activity => (
              <ProgressionSection
                key={activity.id}
                activity={activity}
                title={grouped ? `${activity.name} progression` : undefined}
              />
            ))}
            {upcoming.length > 0 && (
              <View
                style={{
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  borderWidth: 1,
                  borderRadius: 12,
                  padding: 12,
                  marginTop: 12,
                  gap: 6,
                }}
              >
                <Text
                  accessibilityRole="header"
                  style={{ color: colors.textSecondary }}
                >
                  Up next
                </Text>
                {upcoming.map(activity => {
                  const summary = summarizeUpcomingSets(activity);
                  return (
                    <View key={activity.id} style={{ gap: 2 }}>
                      <Text style={{ color: colors.text, fontWeight: '600' }}>
                        {activity.name}
                      </Text>
                      {!!summary && (
                        <Text style={{ color: colors.textSecondary }}>
                          {summary}
                        </Text>
                      )}
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        }
      >
        {(showWatchStatus || (inSession && watchState)) && (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: showWatchStatus ? 12 : 16,
            }}
          >
            {showWatchStatus ? (
              <Text style={{ flex: 1, color: colors.textSecondary }}>
                {watchState === 'paused'
                  ? 'Apple Watch workout paused'
                  : watchState
                    ? 'Recording on Apple Watch'
                    : 'Watch recording unconfirmed'}
              </Text>
            ) : (
              <Text style={{ flex: 1, color: colors.text }}>
                Apple Watch workout
              </Text>
            )}
            {showWatchStatus &&
              canStartWatch &&
              (!watchState ||
                (needsHandoff &&
                  (plannedType ? matchesPlan === false : true))) && (
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={startWatchSegment}
                  style={{
                    paddingVertical: 10,
                    paddingHorizontal: 12,
                    borderRadius: 8,
                    backgroundColor: colors.inputBackground,
                  }}
                >
                  <Text style={{ color: colors.text, fontWeight: '600' }}>
                    {needsHandoff && plannedType
                      ? `Start ${watchWorkoutTypes[plannedType].toLowerCase()}`
                      : needsHandoff
                        ? 'Start next workout'
                        : 'Retry Watch'}
                  </Text>
                </TouchableOpacity>
              )}
            {inSession && watchState && (
              <>
                <Text
                  accessibilityRole="button"
                  style={{ color: colors.primary.foreground }}
                  onPress={() =>
                    controlWatch(watchState === 'paused' ? 'resume' : 'pause')
                  }
                >
                  {watchState === 'paused' ? 'Resume' : 'Pause'}
                </Text>
                <Text
                  accessibilityRole="button"
                  style={{ color: colors.textSecondary }}
                  onPress={() =>
                    Alert.alert(
                      'End Apple Watch workout?',
                      'The workout will be saved to Apple Health.',
                      [
                        { text: 'Cancel', style: 'cancel' },
                        {
                          text: 'End workout',
                          style: 'destructive',
                          onPress: () => controlWatch('end'),
                        },
                      ]
                    )
                  }
                >
                  End
                </Text>
              </>
            )}
          </View>
        )}
        <WorkoutExecutionSets
          activities={activities}
          grouped={grouped}
          onChange={handleChanges}
          activeTimedSetId={
            timer.activityId === timerId
              ? timer.activityCountdown?.setId
              : undefined
          }
          onStartTimedSet={(setId, name, seconds) => {
            const active = getTimerState();
            if (
              active.isRunning &&
              (active.activityId !== timerId || !active.isRest)
            ) {
              Alert.alert(
                'Timer already running',
                'Pause or reset the current timer before starting another.'
              );
              return;
            }
            if (inSession && active.isRest) sessionControls.skipRest();
            startCountdown(timerId, name, seconds, setId);
          }}
          onOpenPlateCalculator={(activityId, setId) =>
            setPlateTarget({ activityId, setId })
          }
        />
      </WorkoutExecutionLayout>
      <PlateCalculatorModal
        visible={plateTarget !== null}
        onClose={() => setPlateTarget(null)}
        initialWeight={selectedSet?.weight}
        onSelectWeight={weight => {
          if (plateTarget)
            handleChanges([{ ...plateTarget, updates: { weight } }]);
          setPlateTarget(null);
        }}
      />
    </>
  );
}
