import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { Animated } from 'react-native';
import CollapsibleTimer from '../../components/CollapsibleTimer';
import StickyCompactTimer from '../../components/StickyCompactTimer';
import { initialTimerState, type TimerState } from '../../shared/timerState';

// #77: the timer modes live in a More menu, the set time is a label with an
// Edit button, and the heading names the timer at the top of the section.

const mockActions = {
  setTimerMode: jest.fn(),
  setTargetSeconds: jest.fn(),
  setEmomInterval: jest.fn(),
  setEmomRounds: jest.fn(),
  startTimer: jest.fn(() => true),
  startCountdown: jest.fn(),
  switchTimer: jest.fn(),
  pauseTimer: jest.fn(),
  resumeTimer: jest.fn(),
  resetTimer: jest.fn(),
  formatTime: (s: number) =>
    `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`,
};
let mockTimer: TimerState = initialTimerState;

jest.mock('../../context/TimerContext', () => ({
  useTimer: () => ({ timer: mockTimer, ...mockActions }),
}));

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockTimer = { ...initialTimerState };
});
afterEach(() => {
  act(() => jest.runOnlyPendingTimers());
  jest.useRealTimers();
});

const moreButton = () => screen.getByRole('button', { name: 'Timer mode' });
const menuItem = (name: string) => screen.getByRole('menuitem', { name });

it('replaces the mode tabs with a More button and a heading', () => {
  render(<CollapsibleTimer activityId="a" />);
  expect(screen.queryByText('Count Down')).toBeNull();
  expect(screen.getByRole('header', { name: 'Count Up timer' })).toBeTruthy();
  expect(moreButton().props.accessibilityValue).toEqual({ text: 'Count Up' });
});

it('marks the current mode in the menu and switches modes', () => {
  mockTimer = { ...mockTimer, mode: 'countDown' };
  render(<CollapsibleTimer activityId="a" />);
  fireEvent.press(moreButton());
  expect(menuItem('Count Down timer')).toBeSelected();
  expect(menuItem('Count Up timer')).not.toBeSelected();
  fireEvent.press(menuItem('EMOM timer'));
  expect(mockActions.setTimerMode).toHaveBeenCalledWith('emom');
  expect(screen.queryByRole('menuitem', { name: 'EMOM timer' })).toBeNull();
});

it('disables mode switching while the timer runs', () => {
  mockTimer = { ...mockTimer, activityId: 'a', isRunning: true };
  render(<CollapsibleTimer activityId="a" />);
  fireEvent.press(moreButton());
  expect(screen.getByText('Pause the timer to change the mode.')).toBeTruthy();
  for (const name of ['Count Up timer', 'Count Down timer', 'EMOM timer'])
    expect(menuItem(name)).toBeDisabled();
  fireEvent.press(menuItem('EMOM timer'));
  expect(mockActions.setTimerMode).not.toHaveBeenCalled();
});

it('shows the set time as a label with an Edit button', () => {
  mockTimer = { ...mockTimer, mode: 'countDown', targetSeconds: 120 };
  render(<CollapsibleTimer activityId="a" />);
  expect(screen.getByText('Time set')).toBeTruthy();
  expect(screen.getByText('2 min 00 sec')).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Edit time set' }));
  expect(screen.getByText('Duration')).toBeTruthy();
});

it('labels the EMOM interval and disables Edit while running', () => {
  mockTimer = {
    ...mockTimer,
    activityId: 'a',
    mode: 'emom',
    isRunning: true,
    emomIntervalSeconds: 45,
  };
  render(<CollapsibleTimer activityId="a" />);
  expect(screen.getByText('EMOM interval')).toBeTruthy();
  const edit = screen.getByRole('button', { name: 'Edit emom interval' });
  expect(edit).toBeDisabled();
  fireEvent.press(edit);
  expect(screen.queryByText('Duration')).toBeNull();
});

it('names a rest timer at the top of the section', () => {
  mockTimer = {
    ...mockTimer,
    activityId: 'a',
    mode: 'countDown',
    isRest: true,
  };
  render(<CollapsibleTimer activityId="a" />);
  expect(screen.getByRole('header', { name: 'Rest timer' })).toBeTruthy();
});

it('shows the heading in the sticky bar only once it docks', () => {
  mockTimer = {
    ...mockTimer,
    activityId: 'a',
    activityCountdown: { setId: 's', seconds: 30 },
  };
  const scrollY = new Animated.Value(0);
  render(
    <StickyCompactTimer
      activityId="a"
      activityName="Plank"
      scrollY={scrollY}
      threshold={200}
    />
  );
  expect(screen.queryByRole('header', { name: 'Activity timer' })).toBeNull();
  act(() => scrollY.setValue(200));
  expect(screen.getByRole('header', { name: 'Activity timer' })).toBeTruthy();
});
