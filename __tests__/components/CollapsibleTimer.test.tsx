import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { Animated } from 'react-native';
import CollapsibleTimer from '../../components/CollapsibleTimer';
import StickyCompactTimer from '../../components/StickyCompactTimer';
import { initialTimerState, type TimerState } from '../../shared/timerState';

// The timer section is a mode pill that opens one Timer sheet (mode,
// duration, options) above a flanked clock that docks into a 1-row bar.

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

const modePill = () => screen.getByRole('button', { name: 'Timer options' });
const menuItem = (name: string) => screen.getByRole('menuitem', { name });
const setDuration = () => screen.getByRole('button', { name: 'Set duration' });
const openSheet = () => fireEvent.press(modePill());

describe('CollapsibleTimer mode pill and Timer sheet', () => {
  it('shows the current mode on the pill and opens the Timer sheet', () => {
    render(<CollapsibleTimer activityId="a" />);
    expect(modePill().props.accessibilityValue).toEqual({ text: 'Count Up' });
    expect(screen.queryByRole('header', { name: 'Timer' })).toBeNull();
    openSheet();
    expect(screen.getByRole('header', { name: 'Timer' })).toBeTruthy();
    expect(menuItem('Count Up timer')).toBeSelected();
    fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('header', { name: 'Timer' })).toBeNull();
  });

  it('switches modes from the sheet', () => {
    mockTimer = { ...mockTimer, mode: 'countDown' };
    render(<CollapsibleTimer activityId="a" />);
    openSheet();
    expect(menuItem('Count Down timer')).toBeSelected();
    expect(menuItem('Count Up timer')).not.toBeSelected();
    fireEvent.press(menuItem('EMOM timer'));
    expect(mockActions.setTimerMode).toHaveBeenCalledWith('emom');
  });

  it('locks the modes while the timer runs', () => {
    mockTimer = { ...mockTimer, activityId: 'a', isRunning: true };
    render(<CollapsibleTimer activityId="a" />);
    openSheet();
    expect(
      screen.getByText('Pause the timer to change the mode.')
    ).toBeTruthy();
    for (const name of ['Count Up timer', 'Count Down timer', 'EMOM timer'])
      expect(menuItem(name)).toBeDisabled();
    fireEvent.press(menuItem('EMOM timer'));
    expect(mockActions.setTimerMode).not.toHaveBeenCalled();
  });

  it('opens the duration picker only after the sheet closes', () => {
    mockTimer = { ...mockTimer, mode: 'countDown', targetSeconds: 90 };
    render(<CollapsibleTimer activityId="a" />);
    openSheet();
    expect(screen.getByText('1:30')).toBeTruthy();
    fireEvent.press(setDuration());
    // Never two modals at once: the sheet closes first.
    expect(screen.queryByRole('header', { name: 'Timer' })).toBeNull();
    expect(screen.queryByText('Duration')).toBeNull();
    act(() => jest.runOnlyPendingTimers());
    expect(screen.getByText('Duration')).toBeTruthy();
  });

  it('offers Set duration for EMOM and saves the interval', () => {
    mockTimer = { ...mockTimer, mode: 'emom', emomIntervalSeconds: 60 };
    render(<CollapsibleTimer activityId="a" />);
    openSheet();
    fireEvent.press(setDuration());
    act(() => jest.runOnlyPendingTimers());
    fireEvent.press(screen.getByRole('button', { name: /^Save/ }));
    expect(mockActions.setEmomInterval).toHaveBeenCalledWith(60);
  });

  it('hides Set duration for Count Up and an active set countdown', () => {
    const { unmount } = render(<CollapsibleTimer activityId="a" />);
    openSheet();
    expect(screen.queryByRole('button', { name: 'Set duration' })).toBeNull();
    unmount();

    mockTimer = {
      ...initialTimerState,
      activityId: 'a',
      mode: 'countDown',
      activityCountdown: { setId: 's', seconds: 30 },
    };
    render(<CollapsibleTimer activityId="a" />);
    // An active set countdown locks the pill, so the sheet can't open.
    expect(screen.queryByRole('button', { name: 'Timer options' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Set duration' })).toBeNull();
  });

  it('shows option switches only when passed and toggles them', () => {
    const { unmount } = render(<CollapsibleTimer activityId="a" />);
    openSheet();
    expect(screen.queryByText('OPTIONS')).toBeNull();
    expect(screen.queryByLabelText('Auto rest countdown')).toBeNull();
    unmount();

    const restToggle = { enabled: false, onToggle: jest.fn() };
    const autoAdvanceToggle = { enabled: true, onToggle: jest.fn() };
    render(
      <CollapsibleTimer
        activityId="a"
        restToggle={restToggle}
        autoAdvanceToggle={autoAdvanceToggle}
      />
    );
    // The toggles live in the sheet, not inline.
    expect(screen.queryByLabelText('Auto rest countdown')).toBeNull();
    openSheet();
    expect(screen.getByText('OPTIONS')).toBeTruthy();
    fireEvent(
      screen.getByLabelText('Auto rest countdown'),
      'valueChange',
      true
    );
    fireEvent(
      screen.getByLabelText('Complete timed sets automatically'),
      'valueChange',
      false
    );
    expect(restToggle.onToggle).toHaveBeenCalledWith(true);
    expect(autoAdvanceToggle.onToggle).toHaveBeenCalledWith(false);
  });

  it('shows only the rest switch when only restToggle is passed', () => {
    render(
      <CollapsibleTimer
        activityId="a"
        restToggle={{ enabled: true, onToggle: jest.fn() }}
      />
    );
    openSheet();
    expect(screen.getByLabelText('Auto rest countdown')).toBeTruthy();
    expect(
      screen.queryByLabelText('Complete timed sets automatically')
    ).toBeNull();
  });
});

describe('CollapsibleTimer locked badges and notices', () => {
  it('locks the pill to Rest timer during auto-rest', () => {
    mockTimer = {
      ...mockTimer,
      activityId: 'a',
      mode: 'countDown',
      isRest: true,
    };
    render(<CollapsibleTimer activityId="a" />);
    expect(screen.getByLabelText('Rest timer')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Timer options' })).toBeNull();
  });

  it('locks the pill to Activity timer during a timed set', () => {
    mockTimer = {
      ...mockTimer,
      activityId: 'a',
      mode: 'countDown',
      activityCountdown: { setId: 's', seconds: 30 },
    };
    render(<CollapsibleTimer activityId="a" />);
    expect(screen.getByText('Activity timer')).toBeTruthy();
  });

  it('shows the EMOM round badge while EMOM is active', () => {
    mockTimer = {
      ...mockTimer,
      activityId: 'a',
      mode: 'emom',
      isRunning: true,
      emomCurrentRound: 2,
      emomTotalRounds: 8,
    };
    render(<CollapsibleTimer activityId="a" />);
    expect(screen.getByText('EMOM · Round 2 of 8')).toBeTruthy();
    expect(screen.getByLabelText('EMOM, Round 2 of 8')).toBeTruthy();
    expect(screen.queryByLabelText('Total rounds')).toBeNull();
  });

  it('shows an inline rounds field beside the idle EMOM pill', () => {
    mockTimer = { ...mockTimer, mode: 'emom', emomTotalRounds: 5 };
    render(<CollapsibleTimer activityId="a" />);
    const rounds = screen.getByLabelText('Total rounds');
    expect(rounds.props.value).toBe('5');
    fireEvent.changeText(rounds, '12');
    expect(mockActions.setEmomRounds).toHaveBeenCalledWith(12);
  });

  it('warns when the timer runs on another activity', () => {
    mockTimer = {
      ...mockTimer,
      activityId: 'b',
      activityName: 'Rowing',
      isRunning: true,
    };
    render(<CollapsibleTimer activityId="a" />);
    expect(screen.getByText('Shared timer: Rowing')).toBeTruthy();
  });
});

const renderSticky = (
  props: Partial<React.ComponentProps<typeof StickyCompactTimer>> = {}
) => {
  const scrollY = new Animated.Value(0);
  render(
    <StickyCompactTimer
      activityId="a"
      activityName="Plank"
      scrollY={scrollY}
      threshold={200}
      {...props}
    />
  );
  return scrollY;
};

describe('StickyCompactTimer expanded', () => {
  it('flanks the clock with Reset and Start', () => {
    renderSticky();
    expect(screen.getByRole('button', { name: 'Reset timer' })).toBeDisabled();
    fireEvent.press(screen.getByRole('button', { name: 'Start timer' }));
    expect(mockActions.startTimer).toHaveBeenCalledWith('a', 'Plank');
  });

  it('shows Skip, Pause, and Resume for the matching states', () => {
    const onSkipRest = jest.fn();
    mockTimer = {
      ...mockTimer,
      activityId: 'a',
      mode: 'countDown',
      isRunning: true,
      isRest: true,
      seconds: 30,
      targetSeconds: 60,
    };
    renderSticky({ onSkipRest });
    fireEvent.press(screen.getByRole('button', { name: 'Skip rest' }));
    expect(onSkipRest).toHaveBeenCalled();
    fireEvent.press(screen.getByRole('button', { name: 'Pause timer' }));
    expect(mockActions.pauseTimer).toHaveBeenCalled();
    screen.unmount();

    mockTimer = { ...mockTimer, isRunning: false, isRest: false };
    renderSticky();
    fireEvent.press(screen.getByRole('button', { name: 'Resume timer' }));
    expect(mockActions.resumeTimer).toHaveBeenCalled();
  });

  it('opens the duration picker from the idle Count Down clock', () => {
    mockTimer = { ...mockTimer, mode: 'countDown', targetSeconds: 90 };
    renderSticky();
    fireEvent.press(
      screen.getByRole('button', { name: 'Edit timer duration, 1:30' })
    );
    expect(screen.getByText('Duration')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: /^Save/ }));
    expect(mockActions.setTargetSeconds).toHaveBeenCalledWith(90);
  });

  it('lets the idle EMOM clock edit the interval', () => {
    mockTimer = { ...mockTimer, mode: 'emom', emomIntervalSeconds: 45 };
    renderSticky();
    fireEvent.press(
      screen.getByRole('button', { name: 'Edit timer duration, 0:45' })
    );
    expect(screen.getByText('Duration')).toBeTruthy();
  });

  it('keeps the clock read-only while running or in Count Up', () => {
    const editable = () =>
      screen.queryByRole('button', { name: /^Edit timer duration/ });
    renderSticky();
    expect(editable()).toBeNull();
    screen.unmount();

    mockTimer = {
      ...mockTimer,
      activityId: 'a',
      mode: 'countDown',
      isRunning: true,
      seconds: 20,
      targetSeconds: 60,
    };
    renderSticky();
    expect(editable()).toBeNull();
    expect(screen.getByText('0:20')).toBeTruthy();
    screen.unmount();

    // A paused rest timer stays read-only too.
    mockTimer = { ...mockTimer, isRunning: false, isRest: true };
    renderSticky();
    expect(editable()).toBeNull();
  });
});

describe('StickyCompactTimer docked', () => {
  it('docks into a 1-row bar with the EMOM round tag', () => {
    mockTimer = {
      ...mockTimer,
      activityId: 'a',
      mode: 'emom',
      isRunning: true,
      seconds: 40,
      emomIntervalSeconds: 60,
      emomCurrentRound: 2,
      emomTotalRounds: 8,
    };
    const scrollY = renderSticky();
    expect(screen.queryByText('R2/8')).toBeNull();
    act(() => scrollY.setValue(200));
    expect(screen.getByText('R2/8')).toBeTruthy();
    expect(screen.getByLabelText('Round 2 of 8')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pause timer' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reset timer' })).toBeTruthy();
    act(() => scrollY.setValue(100));
    expect(screen.queryByText('R2/8')).toBeNull();
  });

  it('tags an auto-rest countdown with Rest', () => {
    mockTimer = {
      ...mockTimer,
      activityId: 'a',
      mode: 'countDown',
      isRunning: true,
      isRest: true,
      seconds: 30,
      targetSeconds: 60,
    };
    const scrollY = renderSticky({ onSkipRest: jest.fn() });
    act(() => scrollY.setValue(250));
    expect(screen.getByText('Rest')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Skip rest' })).toBeTruthy();
  });

  it('tags a timed set countdown with Set', () => {
    mockTimer = {
      ...mockTimer,
      activityId: 'a',
      mode: 'countDown',
      activityCountdown: { setId: 's', seconds: 30 },
      seconds: 30,
    };
    const scrollY = renderSticky();
    act(() => scrollY.setValue(200));
    expect(screen.getByText('Set')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Start timer' }));
    expect(mockActions.startCountdown).toHaveBeenCalledWith('a', '', 30, 's');
  });
});
