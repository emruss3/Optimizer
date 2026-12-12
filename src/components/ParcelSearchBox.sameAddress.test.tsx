import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CommandPalette from './CommandPalette';
import ParcelSearchBox from './ParcelSearchBox';

// LIVE-10: use the actual search, sorting and display code. The parcel numbers
// and smaller parcels are synthetic. The acreage query returns a different order.
const { rpc, from, hasSession } = vi.hoisted(() => ({
  rpc: vi.fn(), from: vi.fn(), hasSession: vi.fn(),
}));
vi.mock('../lib/supabase', () => ({ supabase: { rpc, from } }));
vi.mock('../lib/authSession', () => ({ hasSession }));

const parcels = [1, 2, 680719, 3].map(ogc_fid => ({
  ogc_fid, address: '0 MARTINGALE DR', parcelnumb: 'APN-' + ogc_fid, zoning: 'R10',
}));
const areas = [
  { ogc_fid: 2, deeded_acres: 1.2 },
  { ogc_fid: 680719, deeded_acres: 70.73 },
  { ogc_fid: 3, deeded_acres: 0.6 },
  { ogc_fid: 1, deeded_acres: 0.044 },
];
const change = { target: { value: '0 Martingale Dr' } };

async function search(role: 'button' | 'option') {
  const input = screen.getByRole(role === 'button' ? 'textbox' : 'combobox');
  fireEvent.change(input, change);
  return screen.findAllByRole(role, { name: /0 MARTINGALE DR/ }, { timeout: 3000 });
}

function labels(rows: HTMLElement[]) {
  return rows.map(row => within(row).getByText(/^APN-/).textContent);
}

function expectLargestFirst(rows: HTMLElement[]) {
  expect(labels(rows)).toEqual([
    'APN-680719 · 70.73 ac · R10',
    'APN-2 · 1.2 ac · R10',
    'APN-3 · 0.6 ac · R10',
    'APN-1 · 0.044 ac · R10',
  ]);
}

describe('LIVE-10: four parcels at one address', () => {
  beforeEach(() => {
    hasSession.mockResolvedValue(true);
    rpc.mockReturnValue({ abortSignal: async () => ({ data: parcels, error: null }) });
    const result = { abortSignal: async () => ({ data: areas, error: null }) };
    from.mockReturnValue({ select: () => ({ in: () => result }) });
  });
  afterEach(() => { vi.clearAllMocks(); vi.unstubAllGlobals(); });

  it('shows the deeded acres beside the right parcel number and picks the largest parcel first', async () => {
    const onPick = vi.fn();
    render(<ParcelSearchBox idPrefix="header" floating onPick={onPick} />);
    const rows = await search('button');
    expectLargestFirst(rows);
    fireEvent.click(rows[0]!);
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ ogcFid: 680719, acres: 70.73 }));
  });

  it('lists the same parcel numbers and acres in the command palette', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
    render(<CommandPalette isOpen onClose={() => {}} />);
    expectLargestFirst(await search('option'));
  });

  it('keeps all four parcel numbers in search order when signed out, without asking for acres', async () => {
    hasSession.mockResolvedValue(false);
    render(<ParcelSearchBox idPrefix="start" onPick={() => {}} />);
    const rows = await search('button');
    expect(labels(rows)).toEqual(parcels.map(p => p.parcelnumb + ' · R10'));
    expect(from).not.toHaveBeenCalled();
  });
});
