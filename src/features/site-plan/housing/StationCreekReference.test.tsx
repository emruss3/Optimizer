import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import BuildablePlansWorkspace from './BuildablePlansWorkspace';
import { HOME_DESIGNS } from './originalDesigns';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

it('publishes Station Creek in the library without using the older reference card for lot assignment', () => {
  window.history.replaceState(null, '', '?buildablePlans=1&plansMode=library');
  const place = vi.fn();
  render(<BuildablePlansWorkspace open onOpenLotDesigner={place} />);
  fireEvent.change(screen.getByLabelText('Collection'), { target: { value: 'legacy' } });
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search designs' }), { target: { value: 'Station Creek' } });
  const study = within(screen.getByRole('article', { name: 'Station Creek' }));
  expect(study.getByText(/Lot fit is unverified/)).toBeTruthy();
  fireEvent.click(study.getByText('Review Station Creek'));
  expect(study.getByRole('link', { name: /download the building-only/i }).getAttribute('href')).toMatch(/station-creek\/model\.glb$/);
  expect(study.queryByRole('button', { name: /choose for a lot/i })).toBeNull();
  expect(HOME_DESIGNS.find(d => d.id === 'tn-middle-ga02-v1')?.exteriorAsset?.slug).toBe('ga02');
  expect(place).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('combobox', { name: 'Garage and parking' }), { target: { value: 'rear' } });
  expect(screen.queryByRole('article', { name: 'Station Creek' })).toBeNull();
});
