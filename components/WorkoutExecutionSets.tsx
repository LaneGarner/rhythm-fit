import React from 'react';
import {
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import ReAnimated, {
  LinearTransition,
  useReducedMotion,
} from 'react-native-reanimated';
import { Activity } from '../shared/activity';
import { useTheme } from '../theme/ThemeContext';
import {
  buildExecutionUnits,
  ExecutionSetChange,
} from '../shared/workoutExecution';
import { getSupersetLabel } from '../shared/supersetUtils';
import { secondsToTimeString } from '../utils/timeFormat';
import SetCard from './SetCard';
import SetCompletionButton from './SetCompletionButton';
import WorkoutSetSummary from './WorkoutSetSummary';
import { CompletedDivider } from './CompletedDivider';
import { DEFAULT_TRACKING_FIELDS } from '../shared/activity';
import { shouldStackTimerControls } from '../utils/activityControlLayout';

export default function WorkoutExecutionSets({
  activities,
  grouped = false,
  onChange,
  onStartTimedSet,
  activeTimedSetId,
  onOpenPlateCalculator,
}: {
  activities: Activity[];
  grouped?: boolean;
  onChange: (changes: ExecutionSetChange[]) => void;
  onStartTimedSet?: (setId: string, name: string, seconds: number) => void;
  activeTimedSetId?: string;
  onOpenPlateCalculator?: (activityId: string, setId: string) => void;
}) {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const expandTimedSetActions = shouldStackTimerControls(width, fontScale);
  const reduceMotion = useReducedMotion();
  const units = buildExecutionUnits(activities, grouped);
  const groupLabel = getSupersetLabel(activities.length);
  const completed = units.filter(unit => unit.completed).length;
  const firstCompleted = units.findIndex(unit => unit.completed);
  // Only separate the completed sets when the list is mixed.
  const showCompletedDivider = completed > 0 && completed < units.length;
  return (
    <View>
      {/* Keep progress in normal flow with the Watch controls. Putting it inside
          a layout-animated set row makes it lag as the timer header shrinks. */}
      <WorkoutSetSummary units={units} />
      {units.map((unit, position) => (
        <ReAnimated.View
          key={unit.id}
          layout={reduceMotion ? undefined : LinearTransition.duration(150)}
        >
          {showCompletedDivider && position === firstCompleted && (
            <CompletedDivider count={completed} />
          )}
          {grouped && (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                marginBottom: 12,
                marginTop: position > 0 ? 20 : 12,
              }}
            >
              <View
                style={{
                  flex: 1,
                  height: 1,
                  backgroundColor: colors.text,
                  opacity: 0.55,
                }}
              />
              <Text
                style={{
                  fontSize: 14,
                  fontWeight: '600',
                  color: colors.text,
                  opacity: 0.78,
                }}
              >
                {groupLabel} {unit.number}
              </Text>
              <View
                style={{
                  flex: 1,
                  height: 1,
                  backgroundColor: colors.text,
                  opacity: 0.55,
                }}
              />
            </View>
          )}
          {unit.entries.map(({ activity, set, setIndex }) => {
            const duration = set.time ?? 0;
            return (
              <SetCard
                key={`${activity.id}-${set.id}`}
                set={set}
                index={setIndex}
                title={grouped ? activity.name : undefined}
                trackingFields={
                  activity.trackingFields ||
                  DEFAULT_TRACKING_FIELDS[activity.type]
                }
                activityType={activity.type}
                onUpdateSet={(setId, updates) =>
                  onChange([{ activityId: activity.id, setId, updates }])
                }
                onShowOptions={() => {}}
                onOpenPlateCalculator={
                  onOpenPlateCalculator
                    ? setId => onOpenPlateCalculator(activity.id, setId)
                    : undefined
                }
                timerAction={
                  onStartTimedSet &&
                  !set.completed &&
                  set.id !== activeTimedSetId &&
                  Number.isFinite(duration) &&
                  duration > 0 ? (
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel={`Start ${activity.name} timer, ${secondsToTimeString(Math.ceil(duration))}`}
                      onPress={() =>
                        onStartTimedSet(
                          set.id,
                          activity.name,
                          Math.ceil(duration)
                        )
                      }
                      style={{
                        alignSelf: expandTimedSetActions ? 'stretch' : 'center',
                        width: expandTimedSetActions ? '100%' : undefined,
                        justifyContent: 'center',
                        minHeight: 44,
                        paddingHorizontal: 16,
                        paddingVertical: 8,
                        borderRadius: 8,
                        backgroundColor: colors.inputBackground,
                      }}
                    >
                      <Text
                        style={{
                          color: colors.text,
                          textAlign: 'center',
                          fontWeight: '600',
                        }}
                      >
                        Start {activity.name} timer ·{' '}
                        {secondsToTimeString(Math.ceil(duration))}
                      </Text>
                    </TouchableOpacity>
                  ) : undefined
                }
                showCompletionButton={!grouped}
                readOnly
              />
            );
          })}
          {grouped && (
            <SetCompletionButton
              completed={unit.completed}
              label={`${groupLabel} ${unit.number}`}
              marginTop={0}
              onPress={() =>
                onChange(
                  unit.entries.map(({ activity, set }) => ({
                    activityId: activity.id,
                    setId: set.id,
                    updates: { completed: !unit.completed },
                  }))
                )
              }
            />
          )}
        </ReAnimated.View>
      ))}
      {!units.length && (
        <Text
          style={{
            textAlign: 'center',
            paddingVertical: 32,
            color: colors.textSecondary,
          }}
        >
          No sets yet. Tap "Edit" to add sets.
        </Text>
      )}
    </View>
  );
}
