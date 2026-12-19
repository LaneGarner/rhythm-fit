import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { Alert } from 'react-native';
import EquipmentScreen from '../../screens/EquipmentScreen';
import * as equipmentService from '../../services/equipmentService';

// #76: invalid input and failed saves keep the modal open with an inline
// error instead of an alert.

jest.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ getAccessToken: async () => 'token' }),
}));
jest.mock('../../services/equipmentService', () => ({
  getCachedEquipment: jest.fn(),
  addBarbell: jest.fn(),
  addPlate: jest.fn(),
  updatePlateCount: jest.fn(),
  removeBarbell: jest.fn(),
  removePlate: jest.fn(),
  setSelectedBarbell: jest.fn(),
}));

const service = jest.mocked(equipmentService);
let alert: jest.SpyInstance;

beforeEach(() => {
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  service.getCachedEquipment.mockResolvedValue({
    barbells: [{ id: 'bar', name: 'Olympic Bar', weight: 45, isDefault: true }],
    plates: [{ id: 'p45', weight: 45, count: 4 }],
    selectedBarbellId: 'bar',
  });
});

async function renderScreen() {
  render(<EquipmentScreen navigation={{ goBack: jest.fn() }} />);
  await act(async () => {});
}

async function pressSave() {
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  });
}

describe('Add Barbell', () => {
  it('shows inline errors for a missing name and invalid weight', async () => {
    await renderScreen();
    fireEvent.press(screen.getByRole('button', { name: 'Add new barbell' }));
    fireEvent.changeText(
      screen.getByLabelText('Barbell weight in pounds'),
      '.'
    );
    await pressSave();
    expect(screen.getByText('Enter a barbell name.')).toBeOnTheScreen();
    expect(screen.getByText('Enter the weight as a number.')).toBeOnTheScreen();
    expect(service.addBarbell).not.toHaveBeenCalled();
    expect(alert).not.toHaveBeenCalled();

    fireEvent.changeText(screen.getByLabelText('Barbell name'), 'EZ Bar');
    expect(screen.queryByText('Enter a barbell name.')).toBeNull();
  });

  it('keeps the modal and input when the save fails', async () => {
    service.addBarbell.mockResolvedValue({ success: false, error: 'Offline' });
    await renderScreen();
    fireEvent.press(screen.getByRole('button', { name: 'Add new barbell' }));
    fireEvent.changeText(screen.getByLabelText('Barbell name'), 'EZ Bar');
    fireEvent.changeText(
      screen.getByLabelText('Barbell weight in pounds'),
      '25'
    );
    await pressSave();
    expect(screen.getByText('Offline')).toBeOnTheScreen();
    expect(screen.getByLabelText('Barbell name').props.value).toBe('EZ Bar');
  });

  it('closes after a successful save', async () => {
    service.addBarbell.mockResolvedValue({ success: true });
    await renderScreen();
    fireEvent.press(screen.getByRole('button', { name: 'Add new barbell' }));
    fireEvent.changeText(screen.getByLabelText('Barbell name'), 'EZ Bar');
    fireEvent.changeText(
      screen.getByLabelText('Barbell weight in pounds'),
      '25'
    );
    await pressSave();
    expect(service.addBarbell).toHaveBeenCalledWith('token', {
      name: 'EZ Bar',
      weight: 25,
    });
    expect(screen.queryByLabelText('Barbell name')).toBeNull();
  });
});

describe('Add Plate', () => {
  it('rejects a zero weight inline', async () => {
    await renderScreen();
    fireEvent.press(screen.getByRole('button', { name: 'Add new plate' }));
    fireEvent.changeText(screen.getByLabelText('Plate weight in pounds'), '0');
    await pressSave();
    expect(
      screen.getByText('The weight must be more than 0.')
    ).toBeOnTheScreen();
    expect(service.addPlate).not.toHaveBeenCalled();
  });

  it('keeps the modal open when the save throws', async () => {
    service.addPlate.mockRejectedValue(new Error('network'));
    await renderScreen();
    fireEvent.press(screen.getByRole('button', { name: 'Add new plate' }));
    fireEvent.changeText(screen.getByLabelText('Plate weight in pounds'), '10');
    await pressSave();
    expect(
      screen.getByText("Couldn't add the plate. Try again.")
    ).toBeOnTheScreen();
    expect(screen.getByLabelText('Plate weight in pounds')).toBeOnTheScreen();
  });
});

describe('Edit Plate Count', () => {
  async function openEdit() {
    await renderScreen();
    fireEvent(
      screen.getByRole('button', { name: '45 pound plate, 4 total' }),
      'longPress'
    );
  }

  it('rejects a fractional count inline', async () => {
    await openEdit();
    fireEvent.changeText(screen.getByLabelText('Total plate count'), '2.5');
    await pressSave();
    expect(
      screen.getByText('Enter the count as a whole number.')
    ).toBeOnTheScreen();
    expect(service.updatePlateCount).not.toHaveBeenCalled();
    expect(alert).not.toHaveBeenCalled();
  });

  it('keeps the modal open when the update fails', async () => {
    service.updatePlateCount.mockResolvedValue(false);
    await openEdit();
    fireEvent.changeText(screen.getByLabelText('Total plate count'), '6');
    await pressSave();
    expect(
      screen.getByText("Couldn't update the plate count. Try again.")
    ).toBeOnTheScreen();
    expect(screen.getByLabelText('Total plate count').props.value).toBe('6');
  });
});
