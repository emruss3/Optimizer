import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Element } from '../../../engine/types';
import BuildablePlansWorkspace from './BuildablePlansWorkspace';

const houses: Element[] = Array.from({ length: 30 }, (_, i) => ({
  id: `house-${i+1}`, name: `Housing lot ${i+1}`, type: 'building',
  geometry: { type: 'Polygon', coordinates: [[[0,0],[10,0],[10,10],[0,10],[0,0]]] },
  properties: { house: true, housePlan: '20077' },
  metadata: { source: 'ai-generated', createdAt: '', updatedAt: '' },
}));

afterEach(() => window.history.replaceState({}, '', '/'));

describe('Buildable Plans neighborhood workspace', () => {
  it('shows both matching catalog views on an expanded plan and resets the next plan to front', () => {
    window.history.replaceState({}, '', '/?buildablePlans=1&plansMode=library');
    render(<BuildablePlansWorkspace />);
    fireEvent.change(screen.getByLabelText('Collection'), { target: { value: 'legacy' } });
    const court = within(screen.getByTestId('plans-lib-tn-court-cottage-v1'));
    fireEvent.click(court.getByRole('button', { name: 'Preview floor plans' }));
    fireEvent.click(court.getByRole('button', { name: 'Rear view' }));
    expect(court.getByRole('img', { name: 'Court Cottage · rear catalog exterior' })).toHaveAttribute('src', expect.stringMatching(/-rear\.webp\?v=/));
    const lantern = within(screen.getByTestId('plans-lib-tn-lantern-narrow-v1'));
    fireEvent.click(lantern.getByRole('button', { name: 'Preview floor plans' }));
    expect(lantern.getByRole('img', { name: 'Lantern House · front catalog exterior' })).toHaveAttribute('src', expect.stringMatching(/-front\.webp\?v=/));
    expect(court.queryByRole('button', { name: 'Rear view' })).not.toBeInTheDocument();
  });

  it('allows search and selection across all lots, including past the former 24-lot limit', () => {
    window.history.replaceState({}, '', '/?buildablePlans=1&plansMode=designer');
    const onOpenLotDesigner = vi.fn();
    render(<BuildablePlansWorkspace elements={houses} onOpenLotDesigner={onOpenLotDesigner} />);
    expect(screen.getByRole('button', { name: 'Housing lot 30' })).toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find lots or designs' }), { target: { value: 'lot 30' } });
    expect(screen.queryByRole('button', { name: 'Housing lot 29' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Select all 1 shown' }));
    fireEvent.click(screen.getByRole('button', { name: 'Check compatible designs for 1 selected' }));
    expect(onOpenLotDesigner).toHaveBeenCalledWith({ lotKey: 'house-30', houseIds: ['house-30'] });
  });

  it('starts a group check on an editable lot and leaves the locked first row out', () => {
    window.history.replaceState({}, '', '/?buildablePlans=1&plansMode=designer');
    const [first, second] = houses;
    const locked = { ...first!, properties: { ...first!.properties, housingDesignId: 'tn-court-cottage-v1',
      housingPlacementStatus: 'placed', housingAssignmentLocked: true } };
    const onOpenLotDesigner = vi.fn();
    render(<BuildablePlansWorkspace elements={[locked, second!]} onOpenLotDesigner={onOpenLotDesigner} />);
    fireEvent.click(screen.getByRole('button', { name: 'Select all 2 shown' }));
    expect(screen.getByText(/1 locked and excluded from edits/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Check compatible designs for 1 selected' }));
    expect(onOpenLotDesigner).toHaveBeenCalledWith({ lotKey: 'house-2', houseIds: ['house-2'] });
  });

  it('offers review rather than Apply for a raw engine match that has no linked design', () => {
    window.history.replaceState({}, '', '/?buildablePlans=1&plansMode=review');
    const onOpenLotDesigner = vi.fn();
    render(<BuildablePlansWorkspace elements={houses.slice(0, 1)} onOpenLotDesigner={onOpenLotDesigner} />);
    expect(screen.getByText('No linked plan model')).toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Find a different design…' });
    expect(screen.queryByRole('button', { name: /apply/i })).not.toBeInTheDocument();
    fireEvent.click(button);
    expect(onOpenLotDesigner).toHaveBeenCalledWith({ lotKey: 'house-1', designId: null });
  });
});

it('opens a non-committing neighborhood preview from Review / compare', () => {
  window.history.replaceState({}, '', '/?buildablePlans=1&plansMode=review');
  const onPreviewHomes = vi.fn();
  const onCommitMixedHomes = vi.fn();
  render(<BuildablePlansWorkspace elements={houses} onPreviewHomes={onPreviewHomes} onCommitMixedHomes={onCommitMixedHomes} />);
  fireEvent.click(screen.getByRole('button', { name: 'Preview compatible homes in 3D' }));
  expect(onPreviewHomes).toHaveBeenCalledTimes(1);
  expect(onCommitMixedHomes).not.toHaveBeenCalled();
});

it('keeps online references accessible without mixing in older concepts', () => {
  window.history.replaceState({}, '', '/?buildablePlans=1&plansMode=library');
  const onOpenLotDesigner = vi.fn();
  render(<BuildablePlansWorkspace onOpenLotDesigner={onOpenLotDesigner} />);
  expect(screen.queryByTestId('plans-lib-tn-linden-infill-v1')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Collection'), { target: { value: 'compact' } });
  expect(screen.getByLabelText('Collection')).toHaveValue('compact');
  expect(screen.queryByTestId('plans-lib-tn-court-cottage-v1')).not.toBeInTheDocument();
  expect(screen.getAllByRole('link', { name: 'Publisher floor plans' })).toHaveLength(6);
  expect(screen.getByRole('link', { name: '2026 Gallatin listing · Lot 68' })).toHaveAttribute('href', expect.stringContaining('265-Summerlin-Dr'));
  const front = within(screen.getByTestId('published-plan-36098DK'));
  expect(front.getByText(/1-car front garage/)).toBeInTheDocument();
  expect(front.getByRole('link', { name: 'Completed home in North Carolina' })).toHaveAttribute('href', expect.stringContaining('client-photo-albums/1378'));
  expect(screen.queryByRole('button', { name: /choose|apply/i })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Garage and parking'), { target: { value: 'rear' } });
  expect(screen.queryByTestId('published-plan-36098DK')).not.toBeInTheDocument();
  expect(screen.getByTestId('published-plan-69518AM')).toBeInTheDocument();
  expect(screen.getByTestId('published-plan-briley')).toBeInTheDocument();
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search designs' }), { target: { value: 'Montana' } });
  expect(screen.queryByTestId('published-plan-briley')).not.toBeInTheDocument();
  expect(screen.getByTestId('published-plan-69518AM')).toBeInTheDocument();
  expect(onOpenLotDesigner).not.toHaveBeenCalled();
});


it('compares exact published dimensions without counting missing measurements as matches', () => {
  window.history.replaceState({}, '', '/?buildablePlans=1&plansMode=library');
  render(<BuildablePlansWorkspace />);
  fireEvent.change(screen.getByLabelText('Collection'), { target: { value: 'compact' } });
  const w = screen.getByRole('spinbutton', { name: 'Max buildable width (ft)' });
  const d = screen.getByRole('spinbutton', { name: 'Max buildable depth (ft)' });
  fireEvent.change(w, { target: { value: '26' } });
  fireEvent.change(d, { target: { value: '38.75' } });
  expect(screen.getByText('1 within the size limits · 3 exceed the limits · 2 missing dimensions')).toBeInTheDocument();
  expect(screen.getByTestId('published-plan-36098DK')).toBeVisible();
  expect(screen.getByTestId('published-plan-briley')).not.toBeVisible();
  expect(screen.queryByTestId('published-plan-69518AM')).not.toBeInTheDocument();
  fireEvent.change(d, { target: { value: '38.74' } });
  expect(screen.queryByTestId('published-plan-36098DK')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Clear dimensions' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Completed homes only' }));
  expect(screen.getByText('3 published plans shown')).toBeInTheDocument();
  expect(screen.queryByTestId('published-plan-braselton-ii')).not.toBeInTheDocument();
  expect(screen.queryByTestId('published-plan-62759DJ')).not.toBeInTheDocument();
});


it.each([null, '661807', '667753'])('starts with Middle Tennessee and The Lanes on parcel %s', (parcelId) => {
  window.history.replaceState({}, '', '/?buildablePlans=1&plansMode=library');
  render(<BuildablePlansWorkspace parcelId={parcelId} />);
  expect(screen.getByLabelText('Collection')).toHaveValue('featured');
  const list = within(screen.getByTestId('plans-library-list'));
  expect(list.getAllByRole('listitem')).toHaveLength(8);
  expect(list.getAllByRole('button', { name: /Choose for a lot/ })).toHaveLength(8);
  expect(screen.getAllByTestId(/^original-home-/)).toHaveLength(10);
  expect(within(screen.getByTestId('original-home-gh01')).queryByRole('button', { name: /Choose for a lot/ })).not.toBeInTheDocument();
  expect(screen.queryByTestId('published-plan-36098DK')).not.toBeInTheDocument();
  expect(screen.queryByTestId('plans-lib-tn-court-cottage-v1')).not.toBeInTheDocument();
  expect(screen.queryByTestId('plans-lib-tn-oakview-mews-v1')).not.toBeInTheDocument();
});

it('lets people browse either featured collection and return to the combined view', () => {
  window.history.replaceState({}, '', '/?buildablePlans=1&plansMode=library');
  render(<BuildablePlansWorkspace />);
  const select = screen.getByLabelText('Collection');
  fireEvent.change(select, { target: { value: 'project' } });
  expect(within(screen.getByTestId('plans-library-list')).getAllByRole('listitem')).toHaveLength(8);
  expect(screen.queryByTestId('original-home-br01')).not.toBeInTheDocument();
  fireEvent.change(select, { target: { value: 'middle-tn' } });
  expect(screen.queryByTestId('plans-library-list')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Garage and parking')).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search designs' }), { target: { value: 'Hardeman' } });
  expect(screen.getAllByTestId(/^original-home-/)).toHaveLength(1);
  expect(screen.getByTestId('original-home-fr02')).toBeInTheDocument();
  fireEvent.change(select, { target: { value: 'featured' } });
  expect(screen.getByRole('heading', { name: 'The Lanes · Types A–H' })).toBeVisible();
  expect(screen.getByTestId('original-home-fr02')).toBeVisible();
});


it('opens the three mesh-backed studies in the lot designer without offering unregistered meshes', () => {
  window.history.replaceState({}, '', '/?buildablePlans=1&plansMode=library');
  const onOpenLotDesigner = vi.fn();
  render(<BuildablePlansWorkspace elements={houses} onOpenLotDesigner={onOpenLotDesigner} />);
  for (const [slug, id] of [['ga02', 'tn-middle-ga02-v1'], ['mj01', 'tn-middle-mj01-v1'], ['mj02', 'tn-middle-mj02-v1']]) {
    fireEvent.click(within(screen.getByTestId('original-home-' + slug)).getByRole('button', { name: /choose.*for a lot/i }));
    expect(onOpenLotDesigner).toHaveBeenLastCalledWith({ designId: id });
  }
  expect(within(screen.getByTestId('original-home-br01')).getByText(/placement not available/i)).toBeVisible();
});
