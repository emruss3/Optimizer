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
    fireEvent.change(screen.getByLabelText('Collection'), { target: { value: 'suburban' } });
    const stonegate = within(screen.getByTestId('plans-lib-tn-stonegate-two-story-v1'));
    fireEvent.click(stonegate.getByRole('button', { name: /Choose for a lot/ }));
    expect(screen.getByTestId('plans-choose-parcel').textContent).toMatch(/Stonegate Two-Story/);
    expect(screen.getByTestId('plans-lot-search')).toBeTruthy();
    expect(window.location.search).toMatch(/plansDesign=tn-stonegate-two-story-v1/);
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
    fireEvent.change(screen.getByLabelText('Collection'), { target: { value: 'suburban' } });
    fireEvent.click(within(screen.getByTestId('plans-lib-tn-stonegate-two-story-v1')).getByRole('button', { name: /Choose for a lot/ }));
    fireEvent.change(screen.getByTestId('plans-lot-search'), { target: { value: '2518 W Heiman' } });
    const hit = await screen.findByRole('button', { name: /2518 W Heiman/i }, { timeout: 3000 });
    fireEvent.click(hit);
    expect(openParcel).toHaveBeenCalledWith(
      expect.objectContaining({ ogcFid: 661807 }),
      true,
    );
    expect(window.location.search).toMatch(/plansDesign=tn-stonegate-two-story-v1/);
    expect(sessionStorage.getItem('pp.plansResumeDesign')).toBe('tn-stonegate-two-story-v1');
    // Parcel opened with lots: resume opens the lot designer with the preserved design.
    window.history.replaceState(null, '', '?buildablePlans=1&plansMode=designer&plansParcel=661807&plansDesign=tn-stonegate-two-story-v1');
    await act(async () => {
      rerender(<BuildablePlansWorkspace open parcelId="661807" elements={[house]} onOpenLotDesigner={openLot} />);
    });
    expect(openLot).toHaveBeenCalledWith({ lotKey: null, designId: 'tn-stonegate-two-story-v1' });
    expect(sessionStorage.getItem('pp.plansResumeDesign')).toBeNull();
  });

  it('shows the suburban collection and model-backed thumbnails without claiming these fit a site', () => {
    openLibrary();
    render(<BuildablePlansWorkspace open />);
    fireEvent.change(screen.getByLabelText('Collection'), { target: { value: 'suburban' } });
    const list = within(screen.getByTestId('plans-library-list'));
    expect(list.getAllByRole('listitem')).toHaveLength(6);
    expect(list.getByRole('img', { name: /Stonegate Two-Story/ }).getAttribute('src')).toMatch(/stonegate-two-story-v1-front.webp\?v=/);
    expect(list.getByRole('img', { name: /Willowbend Courtyard Ranch/ })).toBeTruthy();
    expect(list.queryByText('Court Cottage')).toBeNull();
    expect(list.getAllByText(/conditioned study area/)).toHaveLength(6);
    const stonegate = within(screen.getByTestId('plans-lib-tn-stonegate-two-story-v1'));
    fireEvent.click(stonegate.getByRole('button', { name: 'Preview floor plans' }));
    expect(stonegate.getByRole('heading', { name: 'Upper floor' })).toBeTruthy();
    expect(stonegate.getByText(/Lot fit is checked separately/)).toBeTruthy();
  });

  it('offers only the new original homes in their collection and keeps their concept provenance', () => {
    openLibrary();
    render(<BuildablePlansWorkspace open />);
    fireEvent.change(screen.getByLabelText('Collection'), { target: { value: 'original' } });
    const list = within(screen.getByTestId('plans-library-list'));
    expect(list.getAllByRole('listitem')).toHaveLength(3);
    for (const name of ['Cedar Run Cottage', 'Marrow Glen', 'Alder Mews']) {
      expect(list.getByRole('img', { name: new RegExp(name) })).toBeTruthy();
    }
    expect(list.getAllByText(/Authored concept · schematic/)).toHaveLength(3);
  });

  it('combines project, parking and bedroom filters without implying lot fit', () => {
    openLibrary();
    render(<BuildablePlansWorkspace open parcelId="661807" />);
    fireEvent.change(screen.getByLabelText('Garage and parking'), { target: { value: 'front' } });
    expect(screen.getByText('No designs match these filters.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Collection'), { target: { value: 'all' } });
    expect(within(screen.getByTestId('plans-library-list')).getAllByRole('listitem').length).toBeGreaterThan(0);
    expect(screen.getByText(/Fit is checked in the lot designer/)).toBeTruthy();
  });
});
