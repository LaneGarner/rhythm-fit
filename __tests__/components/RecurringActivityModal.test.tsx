import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import RecurringActivityModal from '../../components/RecurringActivityModal';

// #76: an invalid "How many weeks?" blocks saving instead of becoming 4.

function renderModal() {
  const onSave = jest.fn();
  const onClose = jest.fn();
  render(
    <RecurringActivityModal
      visible
      onSave={onSave}
      onClose={onClose}
      startDate="2026-03-02"
    />
  );
  return { onSave, onClose };
}

const weeksInput = () => screen.getByLabelText('How many weeks?');

it('starts at 4 and saves it', () => {
  const { onSave, onClose } = renderModal();
  expect(weeksInput().props.value).toBe('4');
  fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(onSave).toHaveBeenCalledWith(
    expect.objectContaining({ occurrences: 4 })
  );
  expect(onClose).toHaveBeenCalled();
});

it.each(['', 'abc', '0', '-1', '2.5', '53'])(
  'blocks saving %p with an inline error',
  text => {
    const { onSave, onClose } = renderModal();
    fireEvent.changeText(weeksInput(), text);
    fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(
      screen.getByText('Enter a whole number of weeks from 1 to 52.')
    ).toBeOnTheScreen();
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  }
);

it('clears the error once the value is edited and saves it', () => {
  const { onSave } = renderModal();
  fireEvent.changeText(weeksInput(), '0');
  fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  fireEvent.changeText(weeksInput(), '12');
  expect(
    screen.queryByText('Enter a whole number of weeks from 1 to 52.')
  ).toBeNull();
  fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(onSave).toHaveBeenCalledWith(
    expect.objectContaining({ occurrences: 12 })
  );
});
