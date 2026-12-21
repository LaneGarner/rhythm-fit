import { act, fireEvent, screen } from '@testing-library/react-native';
import dayjs from 'dayjs';
import React from 'react';
import ActivityForm from '../../components/ActivityForm';
import { makeActivity, makeSet } from '../fixtures/activities';
import { renderWithStore } from '../test-utils/render';
import { createTestStore } from '../test-utils/store';

// #76: while a wheel or date picker sheet is open, the form header's Cancel
// and Save are removed (not left dimmed behind the backdrop) and come back
// when the sheet closes.

jest.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ getAccessToken: async () => null }),
}));

// Closing a picker schedules a focus return; run it inside the test.
beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  act(() => jest.runOnlyPendingTimers());
  jest.useRealTimers();
});

const activity = makeActivity('bench', {
  name: 'Ring Dips',
  // Its default fields in create mode are reps, weight and time.
  type: 'calisthenics',
  date: '2026-03-02',
  trackingFields: ['weight', 'reps', 'time'],
  sets: [makeSet('s1', { reps: 8, weight: 135, time: 60 })],
});

function renderForm(
  props: Partial<React.ComponentProps<typeof ActivityForm>> = {}
) {
  const onPickerOpenChange = jest.fn();
  renderWithStore(
    <ActivityForm
      mode="create"
      initialActivity={activity}
      onSave={jest.fn()}
      onCancel={jest.fn()}
      onPickerOpenChange={onPickerOpenChange}
      {...props}
    />,
    createTestStore()
  );
  return { onPickerOpenChange };
}

const headerButtons = () => [
  screen.queryByRole('button', { name: 'Cancel' }),
  screen.queryByRole('button', { name: 'Save' }),
];

it.each([
  ['reps wheel', 'Edit reps for set 1'],
  ['weight wheel', 'Edit weight for set 1'],
  ['duration picker', 'Edit time for set 1'],
  ['date picker', /^Date, /],
])('hides the header buttons while the %s is open', (_name, trigger) => {
  const { onPickerOpenChange } = renderForm();
  expect(headerButtons().every(Boolean)).toBe(true);

  fireEvent.press(screen.getByRole('button', { name: trigger }));
  // Only the sheet's own Cancel is left.
  expect(screen.getAllByRole('button', { name: 'Cancel' })).toHaveLength(1);
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  expect(onPickerOpenChange).toHaveBeenLastCalledWith(true);

  // Tapping the dimmed backdrop neither saves nor closes the sheet.
  fireEvent.press(
    screen.getByTestId('picker-sheet-backdrop', {
      includeHiddenElements: true,
    })
  );
  expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
  expect(onPickerOpenChange).toHaveBeenLastCalledWith(true);

  fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(headerButtons().every(Boolean)).toBe(true);
  expect(onPickerOpenChange).toHaveBeenLastCalledWith(false);
});

it('saves the date picked in the date sheet with Done', () => {
  renderForm();
  fireEvent.press(screen.getByRole('button', { name: /^Date, / }));
  fireEvent.press(screen.getByRole('button', { name: 'Select today' }));
  fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  expect(
    screen.getByRole('button', {
      name: `Date, ${dayjs().format('dddd, MMMM D, YYYY')}`,
    })
  ).toBeTruthy();
  expect(headerButtons().every(Boolean)).toBe(true);
});

it('keeps the original date when the date sheet is cancelled', () => {
  renderForm();
  fireEvent.press(screen.getByRole('button', { name: /^Date, / }));
  fireEvent.press(screen.getByRole('button', { name: 'Select today' }));
  fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(
    screen.getByRole('button', { name: 'Date, Monday, March 2, 2026' })
  ).toBeTruthy();
});

it('restores the header buttons when the picker is cancelled', () => {
  renderForm();
  fireEvent.press(screen.getByRole('button', { name: 'Edit reps for set 1' }));
  fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(headerButtons().every(Boolean)).toBe(true);
});

it('reports the picker state even with its own header hidden', () => {
  const { onPickerOpenChange } = renderForm({ hideHeader: true });
  fireEvent.press(screen.getByRole('button', { name: 'Edit reps for set 1' }));
  expect(onPickerOpenChange).toHaveBeenLastCalledWith(true);
  act(() => {
    fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  });
  expect(onPickerOpenChange).toHaveBeenLastCalledWith(false);
});
