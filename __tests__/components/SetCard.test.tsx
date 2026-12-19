import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import SetCard from '../../components/SetCard';
import { makeSet } from '../fixtures/activities';

// #76: a typed distance that isn't a number shows an error and is not saved.

function renderCard() {
  const onUpdateSet = jest.fn();
  render(
    <SetCard
      set={makeSet('s1', { reps: undefined, weight: undefined, distance: 1 })}
      index={0}
      trackingFields={['distance']}
      activityType="cardio"
      onUpdateSet={onUpdateSet}
      onShowOptions={jest.fn()}
    />
  );
  return { onUpdateSet, input: () => screen.getByDisplayValue(/.*/) };
}

it('saves a valid typed distance on blur', () => {
  const { onUpdateSet, input } = renderCard();
  fireEvent(input(), 'focus');
  fireEvent.changeText(input(), '3.25');
  fireEvent(input(), 'blur');
  expect(onUpdateSet).toHaveBeenCalledWith('s1', { distance: 3.25 });
});

it('keeps an invalid distance, shows an error and does not save it', () => {
  const { onUpdateSet, input } = renderCard();
  fireEvent(input(), 'focus');
  fireEvent.changeText(input(), '.');
  fireEvent(input(), 'blur');
  expect(onUpdateSet).not.toHaveBeenCalled();
  expect(screen.getByText('Enter the distance as a number.')).toBeOnTheScreen();
  expect(input().props.value).toBe('.');

  // Refocusing keeps the text so it can be corrected.
  fireEvent(input(), 'focus');
  expect(input().props.value).toBe('.');
  fireEvent.changeText(input(), '.5');
  expect(screen.queryByText('Enter the distance as a number.')).toBeNull();
  fireEvent(input(), 'blur');
  expect(onUpdateSet).toHaveBeenCalledWith('s1', { distance: 0.5 });
});
