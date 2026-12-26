import {
  NavigationContainer,
  NavigationContainerRef,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef } from 'react';
import { Linking } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Provider } from 'react-redux';
import DevModeButton from './components/DevModeButton';
import SplashScreen from './components/SplashScreen';
import { TutorialProvider } from './components/tutorial';
import TabNavigator from './navigation/TabNavigator';
import { store } from './redux/store';
import { ThemeProvider, useTheme } from './theme/ThemeContext';
import { WeekProvider } from './WeekContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { WorkoutSessionProvider } from './context/WorkoutSessionContext';
import WatchActivityTimerSync from './context/WatchActivityTimerSync';
import { TimedSetAutoCompleteProvider } from './context/TimedSetAutoComplete';
import { TimerProvider } from './context/TimerContext';
import { PreferencesProvider } from './context/PreferencesContext';
import { CoachProfileProvider } from './context/CoachProfileContext';
import { EntitlementProvider } from './context/EntitlementContext';
import { useOnboardingRedirect } from './hooks/useOnboardingRedirect';
import { useAppInitialization } from './hooks/useAppInitialization';
import { useNotificationScheduler } from './hooks/useNotificationScheduler';
import { useOrientationLock } from './hooks/useOrientationLock';
import { useRealtimeSync } from './hooks/useRealtimeSync';
import {
  configureNotificationHandler,
  getPermissionStatus,
  NotificationPayload,
} from './services/notifications';
import { registerAndSavePushToken } from './services/pushToken';

configureNotificationHandler();

// Import screens

const Stack = createNativeStackNavigator();

// Dev mode configuration - __DEV__ is true in Expo dev, false in production builds
const DEV_MODE_ENABLED = __DEV__;

export type RootStackParamList = {
  Auth: undefined;
  Main: undefined;
  Activity: { date: string };
  DemoActivityExecution: undefined;
  EditActivity: { activityId: string; supersetId?: string };
  Settings: undefined;
  ExportWorkout: undefined;
  NotificationSettings: undefined;
  ActivityLibrary: undefined;
  Equipment: undefined;
  Calculator: undefined;
  ExerciseStats: { exerciseName: string };
  PersonalRecords: undefined;
};

interface AppContentProps {
  navigationRef: React.RefObject<NavigationContainerRef<RootStackParamList> | null>;
  shouldShowTutorial: boolean;
}

function AppContent({ navigationRef, shouldShowTutorial }: AppContentProps) {
  const { colorScheme } = useTheme();
  const { user, getAccessToken } = useAuth();

  useNotificationScheduler();
  useOnboardingRedirect(navigationRef);

  // Register Expo push token with backend once the user is authenticated and
  // notification permission is granted.
  useEffect(() => {
    if (!user) return;
    (async () => {
      const status = await getPermissionStatus();
      if (status !== 'granted') return;
      const token = getAccessToken();
      if (token) {
        await registerAndSavePushToken(token);
      }
    })();
  }, [user, getAccessToken]);

  // Handle Live Activity taps (Dynamic Island / Lock Screen banner).
  // The widget's widgetURL is `rhythm://timer/<activityId>`. Opening the app
  // is the primary affordance — the sticky timer component surfaces inside
  // the app, letting the user resume or view the running activity.
  useEffect(() => {
    const handleUrl = (url: string | null) => {
      if (!url || !url.startsWith('rhythm://timer/')) return;
      if (!navigationRef.current) return;
      navigationRef.current.navigate('Main');
    };

    Linking.getInitialURL().then(handleUrl);
    const subscription = Linking.addEventListener('url', ({ url }) =>
      handleUrl(url)
    );
    return () => subscription.remove();
  }, [navigationRef]);

  // Handle notification taps → deep link to relevant screen.
  useEffect(() => {
    const subscription = Notifications.addNotificationResponseReceivedListener(
      response => {
        const data = response.notification.request.content.data as unknown as
          | NotificationPayload
          | undefined;
        if (!data || !navigationRef.current) return;
        switch (data.kind) {
          case 'unfinished-workout':
          case 'scheduled-reminder':
            if (data.date) {
              navigationRef.current.navigate('Activity', { date: data.date });
            }
            break;
          case 'inactivity-nudge':
          case 'weekly-summary':
            navigationRef.current.navigate('Main');
            break;
          case 'timer-completion':
          case 'rest-timer':
          default:
            // Timer notifications — opening the app is enough.
            break;
        }
      }
    );
    return () => subscription.remove();
  }, [navigationRef]);

  return (
    <TutorialProvider
      navigationRef={navigationRef}
      shouldAutoStart={shouldShowTutorial}
    >
      <StatusBar style={colorScheme === 'dark' ? 'light' : 'dark'} />
      <NavigationContainer ref={navigationRef}>
        <Stack.Navigator
          initialRouteName="Main"
          screenOptions={{
            headerShown: false,
          }}
        >
          {/* Auth screen is only part of the stack while signed out. Once the
              user is authenticated it is removed entirely, so the login screen
              can't be reached again (e.g. via the swipe-back gesture) until
              they explicitly sign out. */}
          {!user && (
            <Stack.Screen
              name="Auth"
              getComponent={() => require('./screens/AuthScreen').default}
            />
          )}
          <Stack.Screen name="Main" component={TabNavigator} />
          <Stack.Screen
            name="Activity"
            getComponent={() => require('./screens/ActivityScreen').default}
          />
          <Stack.Screen
            name="DemoActivityExecution"
            getComponent={() =>
              require('./screens/DemoActivityExecutionScreen').default
            }
          />
          <Stack.Screen
            name="EditActivity"
            getComponent={() => require('./screens/EditActivityScreen').default}
          />
          <Stack.Screen
            name="Settings"
            getComponent={() => require('./screens/SettingsScreen').default}
          />
          <Stack.Screen
            name="ExportWorkout"
            getComponent={() =>
              require('./screens/ExportWorkoutScreen').default
            }
          />
          <Stack.Screen
            name="NotificationSettings"
            getComponent={() =>
              require('./screens/NotificationSettingsScreen').default
            }
          />
          <Stack.Screen
            name="ActivityLibrary"
            getComponent={() =>
              require('./screens/ActivityLibraryScreen').default
            }
          />
          <Stack.Screen
            name="Equipment"
            getComponent={() => require('./screens/EquipmentScreen').default}
          />
          <Stack.Screen
            name="Calculator"
            getComponent={() => require('./screens/CalculatorScreen').default}
          />
          <Stack.Screen
            name="ExerciseStats"
            getComponent={() =>
              require('./screens/ExerciseStatsScreen').default
            }
          />
          <Stack.Screen
            name="PersonalRecords"
            getComponent={() =>
              require('./screens/PersonalRecordsScreen').default
            }
          />
        </Stack.Navigator>
      </NavigationContainer>

      {/* Dev mode button */}
      <DevModeButton visible={DEV_MODE_ENABLED} />
    </TutorialProvider>
  );
}

function AppInitializer() {
  const { isReady, shouldShowTutorial, activitiesLoaded } =
    useAppInitialization();
  useRealtimeSync(activitiesLoaded);
  const navigationRef =
    useRef<NavigationContainerRef<RootStackParamList>>(null);

  useOrientationLock();

  if (!isReady) {
    return <SplashScreen />;
  }

  return (
    <WatchActivityTimerSync>
      <TimedSetAutoCompleteProvider>
        <AppContent
          navigationRef={navigationRef}
          shouldShowTutorial={shouldShowTutorial}
        />
      </TimedSetAutoCompleteProvider>
    </WatchActivityTimerSync>
  );
}

export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <Provider store={store}>
          <ThemeProvider>
            <AuthProvider>
              <PreferencesProvider>
                <CoachProfileProvider>
                  <EntitlementProvider>
                    <TimerProvider>
                      <WorkoutSessionProvider>
                        <WeekProvider>
                          <AppInitializer />
                        </WeekProvider>
                      </WorkoutSessionProvider>
                    </TimerProvider>
                  </EntitlementProvider>
                </CoachProfileProvider>
              </PreferencesProvider>
            </AuthProvider>
          </ThemeProvider>
        </Provider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
