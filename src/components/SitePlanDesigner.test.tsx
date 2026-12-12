import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { SelectedParcel } from '../types/parcel';
import SitePlanDesigner from './SitePlanDesigner';

const requested = vi.hoisted(() => vi.fn());
vi.mock('../features/site-plan/SiteWorkspace', () => {
  requested();
  return {
    default: ({ parcel, initialTab, onClose }: { parcel: SelectedParcel; initialTab: string; onClose: () => void }) =>
      <button onClick={onClose}>{parcel.ogc_fid} {initialTab}</button>,
  };
});

it('loads the workspace only on open and preserves the parcel, destination and close action', async () => {
  expect(requested).not.toHaveBeenCalled();
  const onClose = vi.fn();
  const parcel = { ogc_fid: '488278' } as SelectedParcel;
  render(<SitePlanDesigner parcel={parcel} initialTab="financials" onClose={onClose} />);
  expect(screen.getByRole('status').textContent).toContain('Loading site planner');
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDefined();
  const workspace = await screen.findByRole('button', { name: '488278 financials' });
  expect(requested).toHaveBeenCalledOnce();
  fireEvent.click(workspace);
  expect(onClose).toHaveBeenCalledOnce();
});
