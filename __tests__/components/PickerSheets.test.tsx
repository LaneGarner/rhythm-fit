import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { AccessibilityInfo, Modal, View } from 'react-native';
import DurationPickerModal from '../../components/DurationPickerModal';
import NumericWheelModal from '../../components/NumericWheelModal';
import { expectPlainTextHeaderActions } from '../test-utils/pickerSheetHeader';

// #76: Done saves and Cancel (or Android back) discards. Tapping the dimmed
// area outside the sheet does nothing.

function expectInertBackdrop() {
  const backdrop = screen.getByTestId('picker-sheet-backdrop', {
    includeHiddenElements: true,
  });
  expect(backdrop.props.onPress).toBeUndefined();
  expect(backdrop.props.importantForAccessibility).toBe('no-hide-descendants');
  fireEvent.press(backdrop);
  expect(
    screen.queryByRole('button', {
      name: /and close$/,
      includeHiddenElements: true,
    })
  ).toBeNull();
}

function renderWheel(
  props: Partial<React.ComponentProps<typeof NumericWheelModal>> = {}
) {
  const onConfirm = jest.fn();
  const onCancel = jest.fn();
  render(
    <NumericWheelModal
      visible
      title="Reps"
      value={8}
      max={200}
      step={1}
      onConfirm={onConfirm}
      onCancel={onCancel}
      {...props}
    />
  );
  return { onConfirm, onCancel };
}

function renderDuration() {
  const onConfirm = jest.fn();
  const onCancel = jest.fn();
  render(
    <DurationPickerModal
      visible
      value={90}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
  return { onConfirm, onCancel };
}

describe('NumericWheelModal', () => {
  it('shows Cancel and Done as plain blue text', () => {
    renderWheel();
    expectPlainTextHeaderActions();
  });

  it('saves the changed value with Done', () => {
    const { onConfirm, onCancel } = renderWheel();
    fireEvent(screen.getByLabelText('Reps, increment 1'), 'valueChange', 12);
    fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(onConfirm).toHaveBeenCalledWith(12);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('ignores taps on the backdrop', () => {
    const { onConfirm, onCancel } = renderWheel();
    fireEvent(screen.getByLabelText('Reps, increment 1'), 'valueChange', 12);
    expectInertBackdrop();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
  });

  it('discards on the Android back button', () => {
    const { onConfirm, onCancel } = renderWheel();
    fireEvent(screen.getByLabelText('Reps, increment 1'), 'valueChange', 12);
    fireEvent(screen.UNSAFE_getByType(Modal), 'requestClose');
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('discards the changed value on Cancel', () => {
    const { onConfirm, onCancel } = renderWheel();
    fireEvent(screen.getByLabelText('Reps, increment 1'), 'valueChange', 12);
    fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('returns screen reader focus to the trigger after closing', () => {
    jest.useFakeTimers();
    const focus = jest
      .spyOn(AccessibilityInfo, 'setAccessibilityFocus')
      .mockImplementation(() => {});
    // The test renderer has no native view tags; give the trigger one.
    jest
      .spyOn(jest.requireActual('react-native'), 'findNodeHandle')
      .mockReturnValue(42);
    function Screen() {
      const trigger = React.useRef<View>(null);
      return (
        <>
          <View ref={trigger} accessible />
          <NumericWheelModal
            visible
            title="Reps"
            max={200}
            step={1}
            onConfirm={jest.fn()}
            onCancel={jest.fn()}
            returnFocusRef={trigger}
          />
        </>
      );
    }
    render(<Screen />);
    fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(focus).not.toHaveBeenCalled();
    act(() => jest.runAllTimers());
    expect(focus).toHaveBeenCalledWith(42);
    jest.useRealTimers();
  });
});

describe('DurationPickerModal', () => {
  it('shows Cancel and Done as plain blue text', () => {
    renderDuration();
    expectPlainTextHeaderActions();
  });

  it('saves the changed duration with Done', () => {
    const { onConfirm, onCancel } = renderDuration();
    fireEvent(screen.getByLabelText('Seconds'), 'valueChange', 45);
    fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(onConfirm).toHaveBeenCalledWith(105);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('ignores taps on the backdrop', () => {
    const { onConfirm, onCancel } = renderDuration();
    fireEvent(screen.getByLabelText('Minutes'), 'valueChange', 2);
    expectInertBackdrop();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('saves a cleared duration as no value', () => {
    const { onConfirm } = renderDuration();
    fireEvent.press(screen.getByRole('button', { name: 'Clear duration' }));
    fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(onConfirm).toHaveBeenCalledWith(undefined);
  });

  it('discards the changed duration on Cancel', () => {
    const { onConfirm, onCancel } = renderDuration();
    fireEvent(screen.getByLabelText('Minutes'), 'valueChange', 2);
    fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
