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

it.each([null, '661807', '667753'])('starts with Middle Tennessee and The Lanes on parcel %s', (parcelId) => {
  window.history.replaceState({}, '', '/?buildablePlans=1&plansMode=library');
  render(<BuildablePlansWorkspace parcelId={parcelId} />);
  expect(screen.getByLabelText('Collection')).toHaveValue('featured');
  const list = within(screen.getByTestId('plans-library-list'));
  expect(list.getAllByRole('listitem')).toHaveLength(8);
  expect(list.getAllByRole('button', { name: /Choose for a lot/ })).toHaveLength(8);
  expect(screen.getAllByTestId(/^original-home-/)).toHaveLength(10);
  expect(within(screen.getByTestId('original-home-gh01')).getByRole('button', { name: /Choose.*for a lot/ })).toBeVisible();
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


it('opens every Middle Tennessee design in the lot designer with its own model ID', () => {
  window.history.replaceState({}, '', '/?buildablePlans=1&plansMode=library');
  const onOpenLotDesigner = vi.fn();
  render(<BuildablePlansWorkspace elements={houses} onOpenLotDesigner={onOpenLotDesigner} />);
  for (const slug of ['br01','br02','gh01','gh02','fr01','fr02','mj01','mj02','ga01','ga02']) {
    fireEvent.click(within(screen.getByTestId('original-home-' + slug)).getByRole('button', { name: /choose.*for a lot/i }));
    expect(onOpenLotDesigner).toHaveBeenLastCalledWith({ designId: 'tn-middle-' + slug + '-v1' });
  }
});
