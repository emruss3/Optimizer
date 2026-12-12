import React from 'react';
import { render, fireEvent, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { DriveViews } from './DriveViews';
import { ToolbarMenu } from './ToolbarMenu';

function openViews(options: Partial<React.ComponentProps<typeof DriveViews>> = {}) {
  const onGarage = vi.fn(), onCrossing = vi.fn();
  render(<ToolbarMenu kind="menu" label="Views" testid="views">
    {close => <DriveViews close={close} painted proposed hasApron hasCrossing previewOnly={false} present={false}
      onGarage={onGarage} onCrossing={onCrossing} {...options} />}
  </ToolbarMenu>);
  fireEvent.click(screen.getByRole('button', { name: 'Views' }));
  return { onGarage, onCrossing };
}

it('offers both cameras, moves to the requested view and closes the menu', () => {
  const { onGarage, onCrossing } = openViews();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Garage' }));
  expect(onGarage).toHaveBeenCalledTimes(1);
  expect(onCrossing).not.toHaveBeenCalled();
  expect(screen.queryByRole('menu')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Views' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Driveway crossing' }));
  expect(onCrossing).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('menu')).toBeNull();
});

it('keeps missing views discoverable without sending the camera to another subject', () => {
  const { onGarage, onCrossing } = openViews({ hasApron: false, hasCrossing: false });
  fireEvent.click(screen.getByRole('menuitem', { name: /Garage No garage approach drawn/ }));
  fireEvent.click(screen.getByRole('menuitem', { name: /Driveway crossing No crossing drawn/ }));
  expect(onGarage).not.toHaveBeenCalled();
  expect(onCrossing).not.toHaveBeenCalled();
});

it('explains how to see a crossing on existing ground', () => {
  openViews({ proposed: false });
  expect(screen.getByTestId('camera-frontage').textContent).toContain('Select Concept grade');
  expect(screen.getByTestId('camera-frontage').hasAttribute('disabled')).toBe(true);
});

it('leaves site crossings out of a home preview', () => {
  openViews({ previewOnly: true });
  expect(screen.queryByTestId('camera-frontage')).toBeNull();
  expect(screen.getByTestId('camera-garage').hasAttribute('disabled')).toBe(false);
});

it('explains how to reach Concept grade when the controls are hidden in Present', () => {
  openViews({ proposed: false, present: true });
  expect(screen.getByTestId('camera-frontage').textContent).toContain('Exit Present to select Concept grade');
});
