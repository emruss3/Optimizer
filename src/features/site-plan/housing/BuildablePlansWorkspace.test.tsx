import { fireEvent, render, screen } from '@testing-library/react';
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
