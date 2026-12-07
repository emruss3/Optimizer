import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import BuildablePlansWorkspace from './BuildablePlansWorkspace';

vi.mock('../../../lib/parcelSearch', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/parcelSearch')>();
  return {
    ...actual,
    searchParcels: vi.fn(async () => [{
      ogcFid: 661807,
      address: '2518 W Heiman St',
      parcelNumber: '08100003300',
      zoning: 'SP',
    }]),
    nearestOnStreet: vi.fn(async () => []),
    openParcel: vi.fn(),
  };
});

const openLibrary = () => window.history.replaceState(null, '', '?buildablePlans=1&plansMode=library');
afterEach(() => {
  window.history.replaceState(null, '', '/');
  sessionStorage.clear();
});

describe('Buildable Plans library search', () => {
  it('finds Type D with the corrected bedroom count and carries its ID into the lot designer', () => {
    openLibrary();
    const openLot = vi.fn();
    const house = {
      id: 'house-1', name: 'Housing lot 1', type: 'building' as const,
      geometry: { type: 'Polygon' as const, coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]] },
      properties: { house: true, housePlan: '20077' },
      metadata: { source: 'ai-generated' as const, createdAt: '', updatedAt: '' },
    };
    render(<BuildablePlansWorkspace open parcelId="661807" elements={[house]} onOpenLotDesigner={openLot} />);
    const list = within(screen.getByTestId('plans-library-list'));
    expect(list.getAllByRole('listitem')).toHaveLength(8);
    fireEvent.change(screen.getByLabelText('Search designs'), { target: { value: 'West Heiman D' } });
    expect(list.getAllByRole('listitem')).toHaveLength(1);
    expect(list.getByRole('listitem').textContent).toContain('3 beds');
    expect(list.getByRole('listitem').textContent).toContain('Photo-based front · schematic plan');
    fireEvent.click(list.getByRole('button', { name: /Choose for a lot/ }));
    expect(openLot).toHaveBeenCalledWith({ designId: 'tn-west-heiman-d-presentation-v1' });
  });

  it('opens a parcel picker when Choose for a lot has no site, preserving the design', () => {
    openLibrary();
    render(<BuildablePlansWorkspace open />);
    const typeG = within(screen.getByTestId('plans-lib-tn-west-heiman-g-presentation-v1'));
    fireEvent.click(typeG.getByRole('button', { name: /Choose for a lot/ }));
    expect(screen.getByTestId('plans-choose-parcel').textContent).toMatch(/West Heiman G/);
    expect(screen.getByTestId('plans-lot-search')).toBeTruthy();
    expect(window.location.search).toMatch(/plansDesign=tn-west-heiman-g-presentation-v1/);
  });

  it('carries the chosen design through parcel pick into the lot designer once lots exist', async () => {
    const { openParcel } = await import('../../../lib/parcelSearch');
    openLibrary();
    const openLot = vi.fn();
    const house = {
      id: 'house-1', name: 'Housing lot 1', type: 'building' as const,
      geometry: { type: 'Polygon' as const, coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]] },
      properties: { house: true, housePlan: '20077' },
      metadata: { source: 'ai-generated' as const, createdAt: '', updatedAt: '' },
    };
    const { rerender } = render(<BuildablePlansWorkspace open onOpenLotDesigner={openLot} />);
    fireEvent.click(within(screen.getByTestId('plans-lib-tn-west-heiman-g-presentation-v1')).getByRole('button', { name: /Choose for a lot/ }));
    fireEvent.change(screen.getByTestId('plans-lot-search'), { target: { value: '2518 W Heiman' } });
    const hit = await screen.findByRole('button', { name: /2518 W Heiman/i }, { timeout: 3000 });
    fireEvent.click(hit);
    expect(openParcel).toHaveBeenCalledWith(
      expect.objectContaining({ ogcFid: 661807 }),
      true,
    );
    expect(window.location.search).toMatch(/plansDesign=tn-west-heiman-g-presentation-v1/);
    expect(sessionStorage.getItem('pp.plansResumeDesign')).toBe('tn-west-heiman-g-presentation-v1');
    // Parcel opened with lots: resume opens the lot designer with the preserved design.
    window.history.replaceState(null, '', '?buildablePlans=1&plansMode=designer&plansParcel=661807&plansDesign=tn-west-heiman-g-presentation-v1');
    await act(async () => {
      rerender(<BuildablePlansWorkspace open parcelId="661807" elements={[house]} onOpenLotDesigner={openLot} />);
    });
    expect(openLot).toHaveBeenCalledWith({ lotKey: null, designId: 'tn-west-heiman-g-presentation-v1' });
    expect(sessionStorage.getItem('pp.plansResumeDesign')).toBeNull();
  });

  it('offers only the Middle Tennessee portfolio and The Lanes (owner, 12-07: no other houses)', () => {
    openLibrary();
    render(<BuildablePlansWorkspace open />);
    const options = [...(screen.getByLabelText('Collection') as HTMLSelectElement).options].map(o => o.value);
    expect(options).toEqual(['featured', 'middle-tn', 'project']);
    expect(screen.queryByTestId('plans-lib-tn-stonegate-two-story-v1')).toBeNull();
    expect(screen.queryByTestId('plans-lib-tn-court-cottage-v1')).toBeNull();
    expect(screen.queryByText('Stonegate Two-Story')).toBeNull();
  });
});
