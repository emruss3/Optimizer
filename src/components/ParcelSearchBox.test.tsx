import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

const { searchParcels, nearestOnStreet } = vi.hoisted(() => ({ searchParcels: vi.fn(), nearestOnStreet: vi.fn() }));
vi.mock('../lib/parcelSearch', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/parcelSearch')>();
  return { ...actual, searchParcels, nearestOnStreet };
});
import ParcelSearchBox from './ParcelSearchBox';

describe('ParcelSearchBox nearby fallback (audit 22f25e7, P2)', () => {
  it('says the nearby lookup failed instead of listing nothing silently', async () => {
    searchParcels.mockResolvedValue([]);
    nearestOnStreet.mockRejectedValue(new Error('timeout'));
    render(<ParcelSearchBox onPick={() => {}} idPrefix="t" />);
    fireEvent.change(screen.getByTestId('t-search'), { target: { value: '2500 W Heiman St' } });
    expect(await screen.findByTestId('t-nearest-failed', {}, { timeout: 2000 })).toBeTruthy();
  });
  it('labels nearby numbers as something to check, not a match', async () => {
    searchParcels.mockResolvedValue([]);
    nearestOnStreet.mockResolvedValue([{ ogcFid: 3, address: '2518 W HEIMAN ST', parcelNumber: null, zoning: 'SP' }]);
    render(<ParcelSearchBox onPick={() => {}} idPrefix="u" />);
    fireEvent.change(screen.getByTestId('u-search'), { target: { value: '2500 W Heiman St' } });
    const box = await screen.findByTestId('u-nearest', {}, { timeout: 2000 });
    expect(box.textContent).toContain('not a match');
    expect(screen.queryByTestId('u-nearest-failed')).toBeNull();
  });
});
