import AppHeader from './AppHeader';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Keyboard, ScrollView, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import HeaderButton from './HeaderButton';
import StickyCompactTimer from './StickyCompactTimer';
import CollapsibleTimer from './CollapsibleTimer';
import NotesCard from './NotesCard';

export default function WorkoutExecutionLayout({
  title,
  timerId,
  timerName = title,
  onBack,
  onEdit,
  restToggle,
  autoAdvanceToggle,
  onSkipRest,
  children,
  sessionBanner,
  notes,
  progression,
  screenTitle = 'Activity',
  scrollRef,
  footer,
  testID,
}: {
  title: string;
  timerId: string;
  timerName?: string;
  onBack: () => void;
  onEdit: () => void;
  restToggle?: { enabled: boolean; onToggle: (value: boolean) => void };
  autoAdvanceToggle?: {
    enabled: boolean;
    onToggle: (value: boolean) => void;
  };
  onSkipRest?: () => void;
  children: React.ReactNode;
  sessionBanner?: React.ReactNode;
  notes?: string;
  progression?: React.ReactNode;
  screenTitle?: string;
  scrollRef?: React.RefObject<ScrollView | null>;
  footer?: React.ReactNode;
  testID?: string;
}) {
  const { colors, colorScheme } = useTheme();
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const scrollY = useRef(new Animated.Value(0)).current;
  const [sectionBottom, setSectionBottom] = useState<number | null>(null);

  useEffect(() => {
    const show = Keyboard.addListener('keyboardWillShow', event =>
      setKeyboardHeight(event.endCoordinates.height)
    );
    const hide = Keyboard.addListener('keyboardWillHide', () =>
      setKeyboardHeight(0)
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return (
    <View
      style={{ flex: 1, backgroundColor: colors.background }}
      testID={testID}
    >
      <AppHeader
        clearsTopTabBar
        leftAction={
          <HeaderButton
            label="Back"
            onPress={onBack}
            style={{ minWidth: 44, minHeight: 44, justifyContent: 'center' }}
          />
        }
        rightAction={
          <HeaderButton
            label="Edit"
            onPress={onEdit}
            style={{ minWidth: 44, minHeight: 44, justifyContent: 'center' }}
          />
        }
      >
        <Text
          numberOfLines={1}
          ellipsizeMode="tail"
          accessibilityRole="header"
          style={{
            fontSize: 17,
            fontWeight: '600',
            color: colors.text,
            textAlign: 'center',
          }}
        >
          {title || screenTitle}
        </Text>
      </AppHeader>
      <View style={{ flex: 1, position: 'relative' }}>
        <Animated.ScrollView
          ref={scrollRef}
          stickyHeaderIndices={[1]}
          style={{ flex: 1 }}
          contentContainerStyle={{
            paddingBottom: keyboardHeight ? keyboardHeight + 100 : 200,
          }}
          keyboardShouldPersistTaps="handled"
          onScroll={Animated.event(
            [{ nativeEvent: { contentOffset: { y: scrollY } } }],
            { useNativeDriver: false }
          )}
          scrollEventThrottle={16}
        >
          <View
            onLayout={({ nativeEvent: { layout } }) =>
              setSectionBottom(layout.y + layout.height)
            }
            style={{
              backgroundColor:
                colorScheme === 'dark' ? colors.background : colors.surface,
            }}
          >
            <CollapsibleTimer
              key={timerId}
              activityId={timerId}
              restToggle={restToggle}
              autoAdvanceToggle={autoAdvanceToggle}
            />
          </View>
          <View
            style={{
              backgroundColor:
                colorScheme === 'dark' ? colors.background : colors.surface,
            }}
          >
            <StickyCompactTimer
              activityId={timerId}
              activityName={timerName}
              scrollY={scrollY}
              threshold={sectionBottom}
              onSkipRest={onSkipRest}
            />
          </View>
          {sessionBanner}
          <View className="px-4 pt-4 pb-4" style={{ gap: 16 }}>
            {children}
            <NotesCard notes={notes || ''} />
            {progression}
          </View>
        </Animated.ScrollView>
      </View>
      {footer}
    </View>
  );
}
