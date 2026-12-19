import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { Alert } from 'react-native';
import ActivityLibraryScreen from '../../screens/ActivityLibraryScreen';
import * as libraryService from '../../services/libraryService';

// #76: name and save errors show inline and keep the modal open.

jest.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ getAccessToken: async () => 'token' }),
}));
jest.mock('../../services/libraryService', () => ({
  getCachedLibrary: jest.fn(),
  addToLibrary: jest.fn(),
  updateLibraryItem: jest.fn(),
  removeFromLibrary: jest.fn(),
}));

const service = jest.mocked(libraryService);
let alert: jest.SpyInstance;

beforeEach(() => {
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  service.getCachedLibrary.mockResolvedValue([]);
});

async function openNewActivity() {
  render(<ActivityLibraryScreen navigation={{ goBack: jest.fn() }} />);
  await act(async () => {});
  fireEvent.press(screen.getByLabelText('Add Activity'));
}

async function pressSave() {
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  });
}

it('shows an inline error for an empty name', async () => {
  await openNewActivity();
  fireEvent.changeText(screen.getByLabelText('Activity name'), '   ');
  await pressSave();
  expect(screen.getByText('Enter an activity name.')).toBeOnTheScreen();
  expect(service.addToLibrary).not.toHaveBeenCalled();
  expect(alert).not.toHaveBeenCalled();

  fireEvent.changeText(screen.getByLabelText('Activity name'), 'Squat');
  expect(screen.queryByText('Enter an activity name.')).toBeNull();
});

it('keeps the modal and name when the save fails', async () => {
  service.addToLibrary.mockResolvedValue({
    success: false,
    error: 'Already in your library',
  });
  await openNewActivity();
  fireEvent.changeText(screen.getByLabelText('Activity name'), 'Squat');
  await pressSave();
  expect(screen.getByText('Already in your library')).toBeOnTheScreen();
  expect(screen.getByLabelText('Activity name').props.value).toBe('Squat');
  expect(alert).not.toHaveBeenCalled();
});

it('keeps the modal open when the save throws', async () => {
  service.addToLibrary.mockRejectedValue(new Error('network'));
  await openNewActivity();
  fireEvent.changeText(screen.getByLabelText('Activity name'), 'Squat');
  await pressSave();
  expect(
    screen.getByText("Couldn't create the activity. Try again.")
  ).toBeOnTheScreen();
});

it('closes after a successful save', async () => {
  service.addToLibrary.mockResolvedValue({ success: true });
  await openNewActivity();
  fireEvent.changeText(screen.getByLabelText('Activity name'), 'Squat');
  await pressSave();
  expect(service.addToLibrary).toHaveBeenCalledWith('token', {
    name: 'Squat',
    type: 'weight-training',
  });
  expect(screen.queryByLabelText('Activity name')).toBeNull();
});
