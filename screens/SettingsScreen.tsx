import AppHeader from '../components/AppHeader';
import {
  watchWorkout,
  type WatchInstallationStatus,
} from '../modules/watch-workout';
import { rogueTimer } from '../modules/rogue-timer';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  Linking,
  ScrollView,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useDispatch } from 'react-redux';
import HeaderButton from '../components/HeaderButton';
import SegmentedControl from '../components/SegmentedControl';
import { useTutorial } from '../components/tutorial';
import { ThemePreference, useTheme } from '../theme/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { WEIGHT_INCREMENT_OPTIONS } from '../utils/weightIncrement';
import { usePreferences } from '../context/PreferencesContext';
import { clearSyncData, flushPendingSync } from '../services/syncService';
import { clearUserData } from '../utils/storage';
import { clearAllActivities } from '../redux/activitySlice';
import { isBackendConfigured } from '../config/api';
import { useResponsiveLayout } from '../hooks/useResponsiveLayout';
import { useEntitlements } from '../context/EntitlementContext';
import {
  fetchCoachUsage,
  formatCoachReset,
  type CoachUsage,
} from '../services/chatApi';
import { deleteAccount } from '../services/accountService';
import {
  AI_DATA_DISCLOSURE,
  grantAIDataConsent,
  hasAIDataConsent,
  revokeAIDataConsent,
} from '../services/aiConsentService';
import {
  MANAGE_SUBSCRIPTIONS_URL,
  PRIVACY_POLICY_URL,
  SUPPORT_URL,
  TERMS_OF_USE_URL,
} from '../services/legalLinks';

export default function SettingsScreen({ navigation }: any) {
  const appVersion = Constants.expoConfig?.version;
  const { themePreference, setThemePreference, colorScheme, colors } =
    useTheme();
  const isDark = colorScheme === 'dark';
  const cardColor = colors.cardBackground;
  const actionColor = colors.primary.foreground;
  const chevronColor = isDark ? colors.textSecondary : colors.textTertiary;
  const { user, signOut, isConfigured, getAccessToken } = useAuth();
  const {
    weightIncrement,
    setWeightIncrement,
    firstDayOfWeek,
    setFirstDayOfWeek,
    autoRestTimer,
    setAutoRestTimer,
    autoAdvanceSets,
    setAutoAdvanceSets,
    timerVibration,
    setTimerVibration,
    timerSound,
    setTimerSound,
    rogueTimerEnabled,
    setRogueTimerEnabled,
    autoRecordWatch,
    setAutoRecordWatch,
  } = usePreferences();
  const [watchInstallation, setWatchInstallation] =
    useState<WatchInstallationStatus>('unknown');
  useFocusEffect(
    useCallback(() => {
      const module = watchWorkout;
      if (!autoRecordWatch || !module?.installationStatus) return;
      let active = true;
      const refresh = () => {
        module
          .installationStatus?.()
          .then(status => {
            if (active) setWatchInstallation(status);
          })
          .catch(console.warn);
      };
      refresh();
      const watchSubscription = module.addListener(
        'onCompanionUpdate',
        refresh
      );
      const appSubscription = AppState.addEventListener('change', state => {
        if (state === 'active') refresh();
      });
      return () => {
        active = false;
        watchSubscription.remove();
        appSubscription.remove();
      };
    }, [autoRecordWatch])
  );

  const {
    startTutorial,
    registerTarget,
    unregisterTarget,
    isActive: tutorialActive,
  } = useTutorial();
  const dispatch = useDispatch();
  const { isLandscape } = useResponsiveLayout();
  const equipmentRef = useRef<View>(null);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [aiDataSharingEnabled, setAIDataSharingEnabled] = useState(false);

  const { hasCoachAccess } = useEntitlements();
  const userId = user?.id;
  const [usage, setUsage] = useState<{ userId: string; value: CoachUsage }>();
  const [usageUnavailable, setUsageUnavailable] = useState(false);
  const coachUsage = usage?.userId === userId ? usage?.value : undefined;

  useFocusEffect(
    useCallback(() => {
      if (!userId || !hasCoachAccess || !isBackendConfigured()) return;
      const controller = new AbortController();
      setUsage(undefined);
      setUsageUnavailable(false);

      async function loadUsage() {
        try {
          const token = await getAccessToken();
          if (!token) throw new Error('Sign-in required');
          const value = await fetchCoachUsage(token, controller.signal);
          if (!controller.signal.aborted && userId) setUsage({ userId, value });
        } catch {
          if (!controller.signal.aborted) setUsageUnavailable(true);
        }
      }

      void loadUsage();
      return () => controller.abort();
    }, [userId, hasCoachAccess, getAccessToken])
  );

  useEffect(() => {
    let active = true;
    if (!user) {
      setAIDataSharingEnabled(false);
      return () => {
        active = false;
      };
    }
    hasAIDataConsent(user.id)
      .then(enabled => {
        if (active) setAIDataSharingEnabled(enabled);
      })
      .catch(() => {
        if (active) setAIDataSharingEnabled(false);
      });
    return () => {
      active = false;
    };
  }, [user]);

  const registerEquipment = useCallback(() => {
    if (equipmentRef.current) {
      equipmentRef.current.measure((x, y, width, height, pageX, pageY) => {
        registerTarget('equipment-setting', {
          x,
          y,
          width,
          height,
          pageX,
          pageY,
        });
      });
    }
  }, [registerTarget]);

  useEffect(() => {
    if (tutorialActive) {
      const timer = setTimeout(registerEquipment, 100);
      return () => clearTimeout(timer);
    }
    return () => {
      unregisterTarget('equipment-setting');
    };
  }, [tutorialActive, registerEquipment, unregisterTarget]);
  const showAccountSection = isConfigured && isBackendConfigured();

  const handleStartTutorial = () => {
    navigation.navigate('Main', { screen: 'Weekly' });
    // Small delay to ensure navigation completes
    setTimeout(() => {
      startTutorial();
    }, 100);
  };

  // The Auth screen is only registered in the navigator while signed out, so
  // we can't reset to it synchronously right after signOut() — `user` only
  // flips to null on the next render. Flag the intent here and let the effect
  // below navigate once the Auth screen is actually back in the stack.
  const pendingSignOutRef = useRef(false);

  useEffect(() => {
    if (pendingSignOutRef.current && !user) {
      pendingSignOutRef.current = false;
      navigation.reset({
        index: 0,
        routes: [{ name: 'Auth' }],
      });
    }
  }, [user, navigation]);

  const performSignOut = async () => {
    await clearSyncData();
    await clearUserData();
    dispatch(clearAllActivities());
    pendingSignOutRef.current = true;
    let failed: boolean;
    try {
      failed = (await signOut()).error !== null;
    } catch {
      failed = true;
    }
    if (failed) {
      // Still signed in. Local data was cleared; sync restarts and refills it.
      pendingSignOutRef.current = false;
      Alert.alert(
        'Couldn’t sign out',
        'Check your connection and try again. Your workouts will reload.'
      );
    }
  };

  const handleLogout = () => {
    Alert.alert('Sign Out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: async () => {
          // Sign-out wipes local data and the pending sync queue — push any
          // unsynced changes first so they aren't silently discarded.
          const token = await getAccessToken();
          const flushed = token ? await flushPendingSync(token) : true;
          if (flushed) {
            await performSignOut();
            return;
          }
          Alert.alert(
            'Some changes haven’t synced',
            'Recent workout changes could not be uploaded. Signing out now will permanently discard them.',
            [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Sign Out Anyway',
                style: 'destructive',
                onPress: performSignOut,
              },
            ]
          );
        },
      },
    ]);
  };

  const openLink = async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert('Unable to Open Link', 'Please try again in a moment.');
    }
  };

  const performAccountDeletion = async () => {
    if (!user || isDeletingAccount) return;
    setIsDeletingAccount(true);
    try {
      const token = getAccessToken();
      if (!token) {
        throw new Error('Your session has expired. Sign in and try again.');
      }
      await deleteAccount(token);
    } catch (error) {
      Alert.alert(
        'Account Not Deleted',
        error instanceof Error
          ? error.message
          : 'The account could not be deleted. Please try again.'
      );
      setIsDeletingAccount(false);
      return;
    }

    // Remote deletion is irreversible. Local cleanup is best-effort and must
    // never make the UI claim the account still exists.
    await Promise.allSettled([
      revokeAIDataConsent(user.id),
      clearUserData(),
      clearSyncData(),
    ]);
    dispatch(clearAllActivities());
    pendingSignOutRef.current = true;
    await signOut();
    setIsDeletingAccount(false);
  };

  const confirmAccountDeletion = () => {
    Alert.alert(
      'Delete Account',
      'This permanently deletes your profile, workouts, preferences, and AI coach history. It does not cancel an Apple subscription.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Manage Subscription',
          onPress: () => openLink(MANAGE_SUBSCRIPTIONS_URL),
        },
        {
          text: 'Continue',
          style: 'destructive',
          onPress: () =>
            Alert.alert(
              'Delete Account Permanently?',
              'This action cannot be undone.',
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Delete Permanently',
                  style: 'destructive',
                  onPress: performAccountDeletion,
                },
              ]
            ),
        },
      ]
    );
  };

  const changeAIDataSharing = async (enabled: boolean) => {
    if (!user) return;
    if (!enabled) {
      await revokeAIDataConsent(user.id);
      setAIDataSharingEnabled(false);
      return;
    }

    Alert.alert('Allow AI coach data sharing?', AI_DATA_DISCLOSURE, [
      { text: 'Not Now', style: 'cancel' },
      {
        text: 'Allow',
        onPress: async () => {
          try {
            await grantAIDataConsent(user.id);
            setAIDataSharingEnabled(true);
          } catch {
            Alert.alert(
              'Choice Not Saved',
              'Please try again before using the AI coach.'
            );
          }
        },
      },
    ]);
  };

  return (
    <View className="flex-1" style={{ backgroundColor: colors.background }}>
      <AppHeader
        leftAction={
          <HeaderButton label="Back" onPress={() => navigation.goBack()} />
        }
      >
        <View className="items-center">
          <Text
            className="text-2xl font-bold mt-0"
            style={{ color: colors.text }}
          >
            Settings
          </Text>
        </View>
      </AppHeader>

      <ScrollView
        className="flex-1 px-6 pt-8"
        contentContainerStyle={{ paddingBottom: 40 }}
      >
        {/* Account Section */}
        {showAccountSection && (
          <>
            <Text
              style={{
                color: colors.textSecondary,
                fontSize: 15,
                fontWeight: '500',
                marginBottom: 8,
                marginLeft: 16,
              }}
            >
              Account
            </Text>
            {user ? (
              <View style={{ marginBottom: 32 }}>
                <View
                  style={{
                    backgroundColor: cardColor,
                    borderRadius: 10,
                    overflow: 'hidden',
                  }}
                >
                  <View className="p-4">
                    <Text
                      className="text-sm"
                      style={{ color: colors.textSecondary }}
                    >
                      Signed in as
                    </Text>
                    <Text
                      className="text-base font-medium mt-1"
                      style={{ color: colors.text }}
                    >
                      {user.email}
                    </Text>
                  </View>
                  <View
                    style={{
                      height: 0.5,
                      backgroundColor: colors.border,
                      marginLeft: 16,
                    }}
                  />
                  <TouchableOpacity
                    hitSlop={14}
                    className="p-4"
                    onPress={handleLogout}
                    accessibilityRole="button"
                  >
                    <Text
                      className="font-medium"
                      style={{ color: colors.error.foreground }}
                    >
                      Sign Out
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <View style={{ marginBottom: 32 }}>
                <View
                  style={{
                    backgroundColor: cardColor,
                    borderRadius: 10,
                    overflow: 'hidden',
                  }}
                >
                  <View className="p-4">
                    <Text
                      className="text-sm"
                      style={{ color: colors.textSecondary }}
                    >
                      Sign in to sync your workouts across devices
                    </Text>
                  </View>
                  <View
                    style={{
                      height: 0.5,
                      backgroundColor: colors.border,
                      marginLeft: 16,
                    }}
                  />
                  <TouchableOpacity
                    hitSlop={14}
                    className="p-4"
                    onPress={() =>
                      navigation.reset({
                        index: 0,
                        routes: [{ name: 'Auth' }],
                      })
                    }
                  >
                    <Text
                      style={{ color: actionColor }}
                      className="text-center font-medium"
                    >
                      Sign In
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </>
        )}

        {user && (
          <>
            <Text
              style={{
                color: colors.textSecondary,
                fontSize: 15,
                fontWeight: '500',
                marginBottom: 8,
                marginLeft: 16,
              }}
            >
              AI Coach
            </Text>
            <View
              style={{
                backgroundColor: cardColor,
                borderRadius: 10,
                marginBottom: 32,
                overflow: 'hidden',
              }}
            >
              <TouchableOpacity
                activeOpacity={0.7}
                className="flex-row items-center justify-between p-4"
                onPress={() => changeAIDataSharing(!aiDataSharingEnabled)}
                accessibilityRole="switch"
                accessibilityLabel="Share data with OpenAI for AI Coach"
                accessibilityState={{ checked: aiDataSharingEnabled }}
              >
                <View className="flex-1 mr-3">
                  <Text className="text-base" style={{ color: colors.text }}>
                    AI Coach Data Sharing
                  </Text>
                  <Text
                    className="text-sm mt-1"
                    style={{ color: colors.textSecondary }}
                  >
                    Share Coach messages and relevant fitness details with
                    OpenAI for replies. Turning this off disables AI Coach.
                  </Text>
                </View>
                <Switch
                  value={aiDataSharingEnabled}
                  onValueChange={changeAIDataSharing}
                  trackColor={{
                    false: colors.toggleTrack,
                    true: colors.primary.main,
                  }}
                  thumbColor="#ffffff"
                />
              </TouchableOpacity>
              {hasCoachAccess && isBackendConfigured() && (
                <View
                  className="p-4"
                  style={{ borderTopWidth: 1, borderTopColor: colors.border }}
                >
                  <View className="flex-row justify-between items-center">
                    <Text className="text-base" style={{ color: colors.text }}>
                      Usage
                    </Text>
                    {coachUsage && (
                      <Text
                        className="text-base"
                        style={{ color: colors.text }}
                      >
                        {coachUsage.percentUsed}%
                      </Text>
                    )}
                  </View>
                  <View
                    className="mt-3 h-2 rounded-full overflow-hidden"
                    style={{ backgroundColor: colors.toggleTrack }}
                    accessible={!!coachUsage}
                    accessibilityRole={coachUsage ? 'progressbar' : undefined}
                    accessibilityLabel={
                      coachUsage ? 'Monthly Coach usage' : undefined
                    }
                    accessibilityValue={
                      coachUsage
                        ? { min: 0, max: 100, now: coachUsage.percentUsed }
                        : undefined
                    }
                  >
                    {coachUsage && (
                      <View
                        className="h-full rounded-full"
                        style={{
                          width: `${coachUsage.percentUsed}%`,
                          backgroundColor: colors.primary.main,
                        }}
                      />
                    )}
                  </View>
                  <Text
                    className="text-sm mt-2"
                    style={{ color: colors.textSecondary }}
                  >
                    {coachUsage
                      ? `Resets ${formatCoachReset(coachUsage.resetsAt)}`
                      : usageUnavailable
                        ? 'Usage unavailable'
                        : 'Loading usage…'}
                  </Text>
                </View>
              )}
            </View>
          </>
        )}

        {/* Library Section */}
        <Text
          style={{
            color: colors.textSecondary,
            fontSize: 15,
            fontWeight: '500',
            marginBottom: 8,
            marginLeft: 16,
            marginTop: 8,
          }}
        >
          Library
        </Text>
        <View
          style={{
            backgroundColor: cardColor,
            borderRadius: 10,
            marginBottom: 32,
            overflow: 'hidden',
          }}
        >
          <TouchableOpacity
            ref={equipmentRef}
            onLayout={registerEquipment}
            hitSlop={14}
            className="p-4 flex-row items-center justify-between"
            onPress={() => navigation.navigate('Equipment')}
          >
            <View className="flex-1">
              <Text
                className="text-base font-medium"
                style={{ color: colors.text }}
              >
                Equipment
              </Text>
              <Text
                className="text-sm mt-1"
                style={{ color: colors.textSecondary }}
              >
                Configure your barbells & plates
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={chevronColor} />
          </TouchableOpacity>
          <View
            style={{
              height: 0.5,
              backgroundColor: colors.border,
              marginLeft: 16,
            }}
          />
          <TouchableOpacity
            hitSlop={14}
            className="p-4 flex-row items-center justify-between"
            onPress={() => navigation.navigate('ActivityLibrary')}
          >
            <View className="flex-1">
              <Text
                className="text-base font-medium"
                style={{ color: colors.text }}
              >
                Custom Activities
              </Text>
              <Text
                className="text-sm mt-1"
                style={{ color: colors.textSecondary }}
              >
                Manage activities you've created
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={chevronColor} />
          </TouchableOpacity>
        </View>

        {/* Tools Section */}
        <Text
          style={{
            color: colors.textSecondary,
            fontSize: 15,
            fontWeight: '500',
            marginBottom: 8,
            marginLeft: 16,
          }}
        >
          Tools
        </Text>
        <View
          style={{
            backgroundColor: cardColor,
            borderRadius: 10,
            marginBottom: 32,
            overflow: 'hidden',
          }}
        >
          <TouchableOpacity
            hitSlop={14}
            className="p-4 flex-row items-center justify-between"
            onPress={() => navigation.navigate('Calculator')}
          >
            <View className="flex-1">
              <Text
                className="text-base font-medium"
                style={{ color: colors.text }}
              >
                Weight Calculator
              </Text>
              <Text
                className="text-sm mt-1"
                style={{ color: colors.textSecondary }}
              >
                Find which plates to load for a target weight
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={chevronColor} />
          </TouchableOpacity>
        </View>

        {/* Preferences Section */}
        <Text
          style={{
            color: colors.textSecondary,
            fontSize: 15,
            fontWeight: '500',
            marginBottom: 8,
            marginLeft: 16,
          }}
        >
          Preferences
        </Text>
        <View
          style={{
            backgroundColor: cardColor,
            borderRadius: 10,
            overflow: 'hidden',
          }}
        >
          {/* First Day of Week */}
          <View className="p-4">
            <Text
              className="text-base font-medium mb-3"
              style={{ color: colors.text }}
            >
              First Day of Week
            </Text>
            <View className="flex-row gap-2">
              <TouchableOpacity
                onPress={() => setFirstDayOfWeek(0)}
                style={{
                  flex: 1,
                  paddingVertical: 10,
                  paddingHorizontal: 16,
                  borderRadius: 8,
                  backgroundColor:
                    firstDayOfWeek === 0
                      ? colors.primary.main
                      : colors.backgroundTertiary,
                }}
                accessibilityRole="button"
                accessibilityLabel={`Sunday${firstDayOfWeek === 0 ? ', selected' : ''}`}
                accessibilityState={{ selected: firstDayOfWeek === 0 }}
              >
                <Text
                  className="text-center font-medium"
                  style={{
                    color:
                      firstDayOfWeek === 0 && !isDark
                        ? colors.textInverse
                        : colors.text,
                  }}
                >
                  Sunday
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setFirstDayOfWeek(1)}
                style={{
                  flex: 1,
                  paddingVertical: 10,
                  paddingHorizontal: 16,
                  borderRadius: 8,
                  backgroundColor:
                    firstDayOfWeek === 1
                      ? colors.primary.main
                      : colors.backgroundTertiary,
                }}
                accessibilityRole="button"
                accessibilityLabel={`Monday${firstDayOfWeek === 1 ? ', selected' : ''}`}
                accessibilityState={{ selected: firstDayOfWeek === 1 }}
              >
                <Text
                  className="text-center font-medium"
                  style={{
                    color:
                      firstDayOfWeek === 1 && !isDark
                        ? colors.textInverse
                        : colors.text,
                  }}
                >
                  Monday
                </Text>
              </TouchableOpacity>
            </View>
          </View>
          <View
            style={{
              height: 0.5,
              backgroundColor: colors.border,
              marginLeft: 16,
            }}
          />
          <View className="p-4">
            <Text
              className="text-base font-medium mb-2"
              style={{ color: colors.text }}
            >
              Weight increment
            </Text>
            <Text
              className="text-sm mb-3"
              style={{ color: colors.textSecondary }}
            >
              Step used by weight wheels and quick choices. Existing weights
              stay as entered.
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {WEIGHT_INCREMENT_OPTIONS.map(increment => (
                <TouchableOpacity
                  key={increment}
                  onPress={() => setWeightIncrement(increment)}
                  accessibilityRole="button"
                  accessibilityLabel={`Weight increment ${increment} pounds`}
                  accessibilityState={{ selected: weightIncrement === increment }}
                  style={{
                    minHeight: 44,
                    minWidth: 44,
                    paddingHorizontal: 12,
                    justifyContent: 'center',
                    alignItems: 'center',
                    borderRadius: 8,
                    backgroundColor:
                      weightIncrement === increment
                        ? colors.primary.main
                        : colors.backgroundTertiary,
                  }}
                >
                  <Text
                    style={{
                      color:
                        weightIncrement === increment
                          ? colors.textInverse
                          : colors.text,
                    }}
                  >
                    {increment} lb
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
          <View
            style={{
              height: 0.5,
              backgroundColor: colors.border,
              marginLeft: 16,
            }}
          />
          {/* Appearance */}
          <View className="p-4">
            <Text className="text-base mb-3" style={{ color: colors.text }}>
              Appearance
            </Text>
            <SegmentedControl<ThemePreference>
              options={[
                {
                  value: 'system',
                  label: 'System',
                  icon: 'phone-portrait-outline',
                },
                { value: 'light', label: 'Light', icon: 'sunny-outline' },
                { value: 'dark', label: 'Dark', icon: 'moon-outline' },
              ]}
              value={themePreference}
              onValueChange={setThemePreference}
              accessibilityLabel="Appearance mode"
            />
            <Text
              className="text-xs mt-2"
              style={{ color: colors.textSecondary }}
            >
              {themePreference === 'system'
                ? 'Matches device settings'
                : themePreference === 'light'
                  ? 'Always light'
                  : 'Always dark'}
            </Text>
          </View>
          <View
            style={{
              height: 0.5,
              backgroundColor: colors.border,
              marginLeft: 16,
            }}
          />
          {/* Auto Rest Timer */}
          <TouchableOpacity
            activeOpacity={0.7}
            className="flex-row items-center justify-between p-4"
            onPress={() => setAutoRestTimer(!autoRestTimer)}
            accessibilityRole="switch"
            accessibilityLabel="Auto rest timer"
            accessibilityState={{ checked: autoRestTimer }}
          >
            <View className="flex-1 mr-3">
              <Text className="text-base" style={{ color: colors.text }}>
                Auto Rest Timer
              </Text>
              <Text
                className="text-sm mt-1"
                style={{ color: colors.textSecondary }}
              >
                Start rest timers automatically by default.
              </Text>
            </View>
            <Switch
              value={autoRestTimer}
              onValueChange={setAutoRestTimer}
              trackColor={{
                false: colors.toggleTrack,
                true: colors.primary.main,
              }}
              thumbColor="#ffffff"
            />
          </TouchableOpacity>
          <View
            style={{
              height: 0.5,
              backgroundColor: colors.border,
              marginLeft: 16,
            }}
          />
          {/* Auto-advance timed sets */}
          <TouchableOpacity
            activeOpacity={0.7}
            className="flex-row items-center justify-between p-4"
            onPress={() => setAutoAdvanceSets(!autoAdvanceSets)}
            accessibilityRole="switch"
            accessibilityLabel="Complete timed sets automatically"
            accessibilityState={{ checked: autoAdvanceSets }}
          >
            <View className="flex-1 mr-3">
              <Text className="text-base" style={{ color: colors.text }}>
                Complete Timed Sets Automatically
              </Text>
              <Text
                className="text-sm mt-1"
                style={{ color: colors.textSecondary }}
              >
                Mark a timed set done and move to the next set when its timer
                finishes.
              </Text>
            </View>
            <Switch
              value={autoAdvanceSets}
              onValueChange={setAutoAdvanceSets}
              trackColor={{
                false: colors.toggleTrack,
                true: colors.primary.main,
              }}
              thumbColor="#ffffff"
            />
          </TouchableOpacity>
          <View
            style={{
              height: 0.5,
              backgroundColor: colors.border,
              marginLeft: 16,
            }}
          />
          {/* Timer Vibration */}
          <TouchableOpacity
            activeOpacity={0.7}
            className="flex-row items-center justify-between p-4"
            onPress={() => setTimerVibration(!timerVibration)}
            accessibilityRole="switch"
            accessibilityLabel="Timer vibration"
            accessibilityState={{ checked: timerVibration }}
          >
            <View className="flex-1 mr-3">
              <Text className="text-base" style={{ color: colors.text }}>
                Timer Vibration
              </Text>
              <Text
                className="text-sm mt-1"
                style={{ color: colors.textSecondary }}
              >
                Vibrate when the countdown timer finishes.
              </Text>
            </View>
            <Switch
              value={timerVibration}
              onValueChange={setTimerVibration}
              trackColor={{
                false: colors.toggleTrack,
                true: colors.primary.main,
              }}
              thumbColor="#ffffff"
            />
          </TouchableOpacity>
          <View
            style={{
              height: 0.5,
              backgroundColor: colors.border,
              marginLeft: 16,
            }}
          />
          {/* Timer Sound */}
          <TouchableOpacity
            activeOpacity={0.7}
            className="flex-row items-center justify-between p-4"
            onPress={() => setTimerSound(!timerSound)}
            accessibilityRole="switch"
            accessibilityLabel="Timer sound"
            accessibilityState={{ checked: timerSound }}
          >
            <View className="flex-1 mr-3">
              <Text className="text-base" style={{ color: colors.text }}>
                Timer Sound
              </Text>
              <Text
                className="text-sm mt-1"
                style={{ color: colors.textSecondary }}
              >
                Play a sound when the countdown timer finishes.
              </Text>
            </View>
            <Switch
              value={timerSound}
              onValueChange={setTimerSound}
              trackColor={{
                false: colors.toggleTrack,
                true: colors.primary.main,
              }}
              thumbColor="#ffffff"
            />
          </TouchableOpacity>
          {rogueTimer && (
            <>
              <View
                style={{
                  height: 0.5,
                  backgroundColor: colors.border,
                  marginLeft: 16,
                }}
              />
              <View
                className="p-4 flex-row items-center justify-between"
                style={{ gap: 12 }}
              >
                <View className="flex-1">
                  <Text className="text-base" style={{ color: colors.text }}>
                    Use a nearby workout timer
                  </Text>
                  <Text
                    className="mt-1 text-sm"
                    style={{ color: colors.textSecondary }}
                  >
                    Works with Rogue Home Timer 2.0
                  </Text>
                </View>
                <Switch
                  accessibilityLabel="Use a nearby workout timer"
                  value={rogueTimerEnabled}
                  onValueChange={setRogueTimerEnabled}
                  trackColor={{
                    false: colors.toggleTrack,
                    true: colors.primary.main,
                  }}
                  thumbColor="#ffffff"
                />
              </View>
            </>
          )}
          {rogueTimer && rogueTimerEnabled && (
            <TouchableOpacity
              className="px-4 pb-4"
              accessibilityRole="button"
              onPress={() => {
                setRogueTimerEnabled(false);
                rogueTimer?.forgetTimer().catch(console.warn);
              }}
            >
              <Text style={{ color: actionColor }}>Forget workout timer</Text>
            </TouchableOpacity>
          )}
          <View
            style={{
              height: 0.5,
              backgroundColor: colors.border,
              marginLeft: 16,
            }}
          />
          {watchWorkout && (
            <View
              className="p-4 flex-row items-center justify-between"
              style={{ gap: 12 }}
            >
              <View className="flex-1">
                <Text className="text-base" style={{ color: colors.text }}>
                  Record sessions on Apple Watch
                </Text>
                <Text
                  className="mt-1 text-sm"
                  style={{ color: colors.textSecondary }}
                >
                  Automatically start a workout on your paired Watch when you
                  start a session.
                </Text>
                {autoRecordWatch &&
                  (watchInstallation === 'missing' ||
                    watchInstallation === 'unpaired') && (
                    <Text
                      accessibilityLiveRegion="polite"
                      className="mt-2 text-sm"
                      style={{ color: colors.text }}
                    >
                      {watchInstallation === 'missing'
                        ? 'Open the Watch app on your iPhone. In My Watch, find Rhythm Fitness under Available Apps and tap Install.'
                        : 'Pair an Apple Watch with this iPhone to record sessions.'}
                    </Text>
                  )}
              </View>
              <Switch
                accessibilityLabel="Record sessions on Apple Watch"
                value={autoRecordWatch}
                onValueChange={setAutoRecordWatch}
                trackColor={{
                  false: colors.toggleTrack,
                  true: colors.primary.main,
                }}
                thumbColor="#ffffff"
              />
            </View>
          )}
          {/* Notifications */}
          <TouchableOpacity
            hitSlop={14}
            className="p-4 flex-row items-center justify-between"
            onPress={() => navigation.navigate('NotificationSettings')}
            accessibilityRole="button"
            accessibilityLabel="Notification settings"
          >
            <View className="flex-1">
              <Text
                className="text-base font-medium"
                style={{ color: colors.text }}
              >
                Notifications
              </Text>
              <Text
                className="text-sm mt-1"
                style={{ color: colors.textSecondary }}
              >
                Reminders, timers, and summaries
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={chevronColor} />
          </TouchableOpacity>
          <View
            style={{
              height: 0.5,
              backgroundColor: colors.border,
              marginLeft: 16,
            }}
          />
          {/* App Tutorial */}
          <TouchableOpacity
            hitSlop={14}
            className="p-4 flex-row items-center justify-between"
            onPress={handleStartTutorial}
            accessibilityRole="button"
            accessibilityLabel="Start app tutorial"
          >
            <View className="flex-1">
              <Text
                className="text-base font-medium"
                style={{ color: colors.text }}
              >
                App Tutorial
              </Text>
              <Text
                className="text-sm mt-1"
                style={{ color: colors.textSecondary }}
              >
                Learn how to use Rhythm
              </Text>
            </View>
            <Ionicons
              name="play-circle-outline"
              size={22}
              color={actionColor}
            />
          </TouchableOpacity>
        </View>

        <Text
          style={{
            color: colors.textSecondary,
            fontSize: 15,
            fontWeight: '500',
            marginBottom: 8,
            marginLeft: 16,
            marginTop: 32,
          }}
        >
          Legal &amp; Support
        </Text>
        <View
          style={{
            backgroundColor: cardColor,
            borderRadius: 10,
            overflow: 'hidden',
          }}
        >
          {[
            ['Privacy Policy', PRIVACY_POLICY_URL],
            ['Terms of Use', TERMS_OF_USE_URL],
            ['Support', SUPPORT_URL],
            ['Manage Subscription', MANAGE_SUBSCRIPTIONS_URL],
          ].map(([label, url], index) => (
            <React.Fragment key={label}>
              {index > 0 && (
                <View
                  style={{
                    height: 0.5,
                    backgroundColor: colors.border,
                    marginLeft: 16,
                  }}
                />
              )}
              <TouchableOpacity
                hitSlop={14}
                className="p-4 flex-row items-center justify-between"
                onPress={() => openLink(url)}
                accessibilityRole="link"
                accessibilityLabel={label}
              >
                <Text className="text-base" style={{ color: colors.text }}>
                  {label}
                </Text>
                <Ionicons name="open-outline" size={18} color={chevronColor} />
              </TouchableOpacity>
            </React.Fragment>
          ))}
          {user && (
            <>
              <View
                style={{
                  height: 0.5,
                  backgroundColor: colors.border,
                  marginLeft: 16,
                }}
              />
              <TouchableOpacity
                hitSlop={14}
                className="p-4"
                onPress={confirmAccountDeletion}
                disabled={isDeletingAccount}
                accessibilityRole="button"
                accessibilityLabel="Delete account"
                accessibilityState={{ disabled: isDeletingAccount }}
                style={{ opacity: isDeletingAccount ? 0.6 : 1 }}
              >
                <Text
                  className="text-base"
                  style={{ color: colors.error.foreground }}
                >
                  {isDeletingAccount ? 'Deleting Account…' : 'Delete Account'}
                </Text>
              </TouchableOpacity>
            </>
          )}
        </View>
        <Text
          style={{
            color: colors.textSecondary,
            fontSize: 15,
            fontWeight: '500',
            marginTop: 32,
            marginBottom: 8,
            marginLeft: 16,
          }}
        >
          Data
        </Text>
        <View
          style={{
            backgroundColor: cardColor,
            borderRadius: 10,
            overflow: 'hidden',
          }}
        >
          <TouchableOpacity
            className="p-4 flex-row items-center justify-between"
            accessibilityRole="button"
            accessibilityLabel="Export workout data"
            onPress={() => navigation.navigate('ExportWorkout')}
          >
            <Text className="text-base" style={{ color: colors.text }}>
              Export workout data
            </Text>
            <Ionicons name="chevron-forward" size={18} color={chevronColor} />
          </TouchableOpacity>
        </View>
        {appVersion && (
          <Text
            className="mt-6 text-center text-sm"
            style={{ color: colors.textSecondary }}
          >
            Version {appVersion}
          </Text>
        )}
      </ScrollView>
    </View>
  );
}
