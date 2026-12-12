import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ChunkLoadError, loadChunk } from '../lib/staleBuild';
import type { SelectedParcel } from '../types/parcel';
import SitePlanDesigner from './SitePlanDesigner';

vi.mock('../lib/staleBuild', async importOriginal => {
  const actual = await importOriginal<typeof import('../lib/staleBuild')>();
  return { ...actual, loadChunk: vi.fn(actual.loadChunk) };
});

afterEach(() => { vi.restoreAllMocks(); });

const parcel = { ogc_fid: '488278' } as SelectedParcel;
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
  render(<SitePlanDesigner parcel={parcel} initialTab="financials" onClose={onClose} />);
  expect(screen.getByRole('status').textContent).toContain('Loading site planner');
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDefined();
  const workspace = await screen.findByRole('button', { name: '488278 financials' });
  expect(requested).toHaveBeenCalledOnce();
  fireEvent.click(workspace);
  expect(onClose).toHaveBeenCalledOnce();
});

it('retries a rejected download inside the planner with the same parcel and destination', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.mocked(loadChunk).mockRejectedValueOnce(new ChunkLoadError('site planner', new Error('offline'), false, null));
  const onClose = vi.fn();
  render(<SitePlanDesigner parcel={parcel} initialTab="financials" onClose={onClose} />);
  expect((await screen.findByRole('alert')).textContent).toContain('site planner');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByRole('button', { name: '488278 financials' })).toBeDefined();
  expect(onClose).not.toHaveBeenCalled();
});

it('offers a reload for a replaced release and starts fresh if the user closes and reopens', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.mocked(loadChunk).mockRejectedValueOnce(new ChunkLoadError('site planner', new Error('missing'), true, null));
  const onClose = vi.fn();
  const view = render(<SitePlanDesigner parcel={parcel} onClose={onClose} />);
  expect(await screen.findByRole('button', { name: 'Reload page' })).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(onClose).toHaveBeenCalledOnce();
  view.unmount();
  render(<SitePlanDesigner parcel={parcel} initialTab="planner" onClose={onClose} />);
  expect(await screen.findByRole('button', { name: '488278 planner' })).toBeDefined();
});
