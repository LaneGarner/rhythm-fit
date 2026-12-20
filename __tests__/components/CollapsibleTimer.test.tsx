import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { Animated, StyleSheet } from 'react-native';
import CollapsibleTimer from '../../components/CollapsibleTimer';
import StickyCompactTimer from '../../components/StickyCompactTimer';
import { initialTimerState, type TimerState } from '../../shared/timerState';
import { expectPlainTextHeaderActions } from '../test-utils/pickerSheetHeader';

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
const setDuration = () => screen.getByRole('button', { name: /^Set duration/ });
const openSheet = () => fireEvent.press(modePill());
const timerHeader = () => screen.queryByRole('header', { name: 'Timer' });
const durationHeader = () => screen.queryByRole('header', { name: 'Duration' });

describe('CollapsibleTimer mode pill and Timer sheet', () => {
  it('defaults to Count Down and opens the Timer sheet', () => {
    render(<CollapsibleTimer activityId="a" />);
    expect(modePill().props.accessibilityValue).toEqual({
      text: 'Count Down',
    });
    expect(timerHeader()).toBeNull();
    openSheet();
    expect(timerHeader()).toBeTruthy();
    expect(menuItem('Count Down timer')).toBeSelected();
    expect(screen.getByText('2:00')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(timerHeader()).toBeNull();
  });

  it('lists Count Down, Count Up, then EMOM', () => {
    render(<CollapsibleTimer activityId="a" />);
    openSheet();
    expect(
      screen.getAllByRole('menuitem').map(item => item.props.accessibilityLabel)
    ).toEqual(['Count Down timer', 'Count Up timer', 'EMOM timer']);
  });

  it('uses sentence-case section titles', () => {
    render(
      <CollapsibleTimer
        activityId="a"
        restToggle={{ enabled: false, onToggle: jest.fn() }}
      />
    );
    openSheet();
    for (const title of ['Mode', 'Duration', 'Options'])
      expect(screen.getByText(title)).toBeTruthy();
    for (const title of ['MODE', 'DURATION', 'OPTIONS'])
      expect(screen.queryByText(title)).toBeNull();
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

  it('disables the pill while the timer runs and does not open the sheet', () => {
    mockTimer = { ...mockTimer, activityId: 'a', isRunning: true };
    render(<CollapsibleTimer activityId="a" />);
    expect(modePill()).toBeDisabled();
    expect(modePill().props.accessibilityValue).toEqual({
      text: 'Count Down',
    });
    openSheet();
    expect(timerHeader()).toBeNull();
  });

  it('keeps the pill enabled when idle or paused', () => {
    const { rerender } = render(<CollapsibleTimer activityId="a" />);
    expect(modePill()).toBeEnabled();
    openSheet();
    expect(timerHeader()).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Done' }));

    mockTimer = {
      ...mockTimer,
      activityId: 'a',
      isRunning: false,
      seconds: 30,
    };
    rerender(<CollapsibleTimer activityId="a" />);
    expect(modePill()).toBeEnabled();
    openSheet();
    expect(timerHeader()).toBeTruthy();
  });

  it('keeps an open sheet open but locks the modes once the timer runs', () => {
    mockTimer = {
      ...mockTimer,
      activityId: 'a',
      isRunning: false,
      seconds: 30,
    };
    const { rerender } = render(<CollapsibleTimer activityId="a" />);
    openSheet();
    mockTimer = { ...mockTimer, isRunning: true };
    rerender(<CollapsibleTimer activityId="a" />);
    expect(timerHeader()).toBeTruthy();
    expect(
      screen.getByText('Pause the timer to change the mode.')
    ).toBeTruthy();
    for (const name of ['Count Up timer', 'Count Down timer', 'EMOM timer'])
      expect(menuItem(name)).toBeDisabled();
    fireEvent.press(menuItem('EMOM timer'));
    expect(mockActions.setTimerMode).not.toHaveBeenCalled();
  });

  it('swaps the sheet to the duration picker without a second modal', () => {
    mockTimer = { ...mockTimer, mode: 'countDown', targetSeconds: 90 };
    render(<CollapsibleTimer activityId="a" />);
    openSheet();
    expect(screen.getByText('1:30')).toBeTruthy();
    fireEvent.press(setDuration());
    // Immediately, with no timer-driven handoff between two modals.
    expect(timerHeader()).toBeNull();
    expect(durationHeader()).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
    expectPlainTextHeaderActions();

    // Cancel discards and returns to the Timer view.
    fireEvent(screen.getByLabelText('Minutes'), 'valueChange', 3);
    fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(mockActions.setTargetSeconds).not.toHaveBeenCalled();
    expect(timerHeader()).toBeTruthy();
    expect(durationHeader()).toBeNull();

    // Done saves and returns to the Timer view.
    fireEvent.press(setDuration());
    fireEvent(screen.getByLabelText('Minutes'), 'valueChange', 3);
    fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(mockActions.setTargetSeconds).toHaveBeenCalledWith(210);
    expect(timerHeader()).toBeTruthy();
  });

  it('ignores backdrop taps in the duration view', () => {
    mockTimer = { ...mockTimer, mode: 'countDown', targetSeconds: 90 };
    render(<CollapsibleTimer activityId="a" />);
    openSheet();
    fireEvent.press(setDuration());
    fireEvent.press(screen.getByRole('button', { name: 'Clear duration' }));
    // The sheet is accessibilityViewIsModal, which hides its backdrop.
    const backdrop = screen.getByTestId('timer-sheet-backdrop', {
      includeHiddenElements: true,
    });
    expect(backdrop.props.importantForAccessibility).toBe(
      'no-hide-descendants'
    );
    fireEvent.press(backdrop);
    expect(mockActions.setTargetSeconds).not.toHaveBeenCalled();
    expect(durationHeader()).toBeTruthy();
    expect(
      screen.queryByLabelText('Save duration and close', {
        includeHiddenElements: true,
      })
    ).toBeNull();
  });

  it('closes without saving when the backdrop is tapped in the Timer view', () => {
    mockTimer = { ...mockTimer, mode: 'countDown', targetSeconds: 90 };
    render(<CollapsibleTimer activityId="a" />);
    openSheet();
    fireEvent.press(
      screen.getByTestId('timer-sheet-backdrop', {
        includeHiddenElements: true,
      })
    );
    expect(timerHeader()).toBeNull();
    expect(mockActions.setTargetSeconds).not.toHaveBeenCalled();

    // Reopening starts on the Timer view.
    openSheet();
    expect(timerHeader()).toBeTruthy();
  });

  it('offers Set duration for EMOM and saves the interval', () => {
    mockTimer = { ...mockTimer, mode: 'emom', emomIntervalSeconds: 60 };
    render(<CollapsibleTimer activityId="a" />);
    openSheet();
    fireEvent.press(setDuration());
    fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(mockActions.setEmomInterval).toHaveBeenCalledWith(60);
  });

  it('shows a disabled Set duration in Count Up and hides it for a set countdown', () => {
    mockTimer = { ...mockTimer, mode: 'countUp', targetSeconds: 120 };
    const { unmount } = render(<CollapsibleTimer activityId="a" />);
    openSheet();
    const row = screen.getByRole('button', {
      name: 'Set duration, Not used in Count Up',
    });
    expect(row).toBeDisabled();
    expect(screen.getByText('Not used in Count Up')).toBeTruthy();
    expect(screen.getByText('2:00')).toBeTruthy();
    fireEvent.press(row);
    expect(durationHeader()).toBeNull();
    expect(timerHeader()).toBeTruthy();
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
    expect(screen.queryByRole('button', { name: /^Set duration/ })).toBeNull();
  });

  it('shows option switches only when passed and toggles them', () => {
    const { unmount } = render(<CollapsibleTimer activityId="a" />);
    openSheet();
    expect(screen.queryByText('Options')).toBeNull();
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
    expect(screen.getByText('Options')).toBeTruthy();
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

const editableClock = () =>
  screen.queryByRole('button', { name: /^Edit timer duration/ });

describe('StickyCompactTimer side button widths', () => {
  const states: [string, Partial<TimerState>, boolean][] = [
    ['Start', {}, false],
    [
      'Pause',
      { activityId: 'a', isRunning: true, seconds: 30, targetSeconds: 60 },
      false,
    ],
    [
      'Resume',
      { activityId: 'a', isRunning: false, seconds: 30, targetSeconds: 60 },
      false,
    ],
    [
      'Skip + Pause',
      {
        activityId: 'a',
        isRunning: true,
        isRest: true,
        seconds: 30,
        targetSeconds: 60,
      },
      true,
    ],
  ];

  const mockWindow = (width: number, fontScale: number) =>
    jest
      .spyOn(jest.requireActual('react-native'), 'useWindowDimensions')
      .mockReturnValue({ width, height: 800, scale: 3, fontScale });

  const sideWidths = (docked: boolean) => {
    const widths: { label: string; primary: unknown; reset: unknown }[] = [];
    for (const [label, timer, skip] of states) {
      mockTimer = { ...initialTimerState, mode: 'countDown', ...timer };
      const scrollY = renderSticky(skip ? { onSkipRest: jest.fn() } : {});
      if (docked) act(() => scrollY.setValue(250));
      expect(
        screen.getByText(label.includes('Pause') ? 'Pause' : label)
      ).toBeTruthy();
      const style = (id: string) =>
        StyleSheet.flatten(screen.getByTestId(id).props.style);
      const primary = style('timer-primary-button');
      const reset = style('timer-reset-button');
      expect(primary.minWidth).toBeUndefined();
      expect(reset.minWidth).toBeUndefined();
      widths.push({ label, primary: primary.width, reset: reset.width });
      screen.unmount();
    }
    return widths;
  };

  afterEach(() => jest.restoreAllMocks());

  // Fixed (not filled) widths also prove the row stays flanked, not stacked.
  it.each([
    [360, 1],
    [375, 1],
    [390, 1],
    [430, 1],
    [430, 1.3],
    [375, 1.35],
    [390, 1.35],
  ])(
    'keeps both flanking buttons one fixed width on a %i pt screen at %fx text',
    (width, fontScale) => {
      mockWindow(width, fontScale);
      const widths = sideWidths(false);
      const expected = widths[0].primary;
      expect(typeof expected).toBe('number');
      // Fits "Resume" (about 58 pt of 15 pt text) plus padding and border.
      expect(expected as number).toBeGreaterThanOrEqual(
        Math.ceil(58 * fontScale + 19)
      );
      for (const w of widths) {
        expect(w).toEqual({
          label: w.label,
          primary: expected,
          reset: expected,
        });
      }
    }
  );

  it('keeps the docked bar buttons one fixed width in every state', () => {
    mockWindow(390, 1);
    const widths = sideWidths(true);
    const expected = widths[0].primary;
    expect(expected as number).toBeGreaterThanOrEqual(77);
    for (const w of widths) {
      expect(w).toEqual({ label: w.label, primary: expected, reset: expected });
    }
  });
});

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

  it('shows a fresh Count Down at 2:00 on the plain background', () => {
    renderSticky();
    const clock = screen.getByRole('button', {
      name: 'Edit timer duration, 2:00',
    });
    expect(StyleSheet.flatten(clock.props.style).backgroundColor).toBe(
      undefined
    );
    fireEvent.press(clock);
    expect(screen.getByRole('header', { name: 'Duration' })).toBeTruthy();
    // The digits open the picker, not the Timer sheet.
    expect(screen.queryByRole('header', { name: 'Timer' })).toBeNull();
  });

  it('keeps the same unfilled clock box when the clock is read-only', () => {
    renderSticky();
    const editable = StyleSheet.flatten(editableClock()!.props.style);
    screen.unmount();

    mockTimer = {
      ...mockTimer,
      activityId: 'a',
      isRunning: true,
      seconds: 100,
    };
    renderSticky();
    expect(editableClock()).toBeNull();
    expect(screen.getByText('1:40')).toBeTruthy();
    const readOnly = StyleSheet.flatten(
      screen.getByTestId('timer-clock').props.style
    );
    // TouchableOpacity adds only its press opacity on top of the shared box.
    expect(editable).toMatchObject(readOnly);
    expect(readOnly.backgroundColor).toBeUndefined();
    expect(readOnly.minHeight).toBe(56);
  });

  it('draws the clock digits in the bold system font that shrinks to fit', () => {
    renderSticky();
    const digits = screen.getByText('2:00');
    const style = StyleSheet.flatten(digits.props.style);
    expect(style.fontFamily).toBeUndefined();
    expect(style.fontWeight).toBe('700');
    expect(style.fontVariant).toEqual(['tabular-nums']);
    expect(digits.props.adjustsFontSizeToFit).toBe(true);
    expect(digits.props.minimumFontScale).toBe(0.5);
    expect(digits.props.numberOfLines).toBe(1);
  });

  it('confirms the clock duration with Done', () => {
    renderSticky();
    fireEvent.press(
      screen.getByRole('button', { name: 'Edit timer duration, 2:00' })
    );
    fireEvent(screen.getByLabelText('Minutes'), 'valueChange', 1);
    fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(mockActions.setTargetSeconds).toHaveBeenCalledWith(60);
    expect(screen.queryByRole('header', { name: 'Duration' })).toBeNull();
  });

  it('opens the duration picker from the idle Count Down clock', () => {
    mockTimer = { ...mockTimer, mode: 'countDown', targetSeconds: 90 };
    renderSticky();
    fireEvent.press(
      screen.getByRole('button', { name: 'Edit timer duration, 1:30' })
    );
    expect(screen.getByText('Duration')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Done' }));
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
    mockTimer = { ...mockTimer, mode: 'countUp' };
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
