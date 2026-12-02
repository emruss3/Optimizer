import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import BuildablePlansWorkspace from './BuildablePlansWorkspace';

const openLibrary = () => window.history.replaceState(null, '', '?buildablePlans=1&plansMode=library');
afterEach(() => window.history.replaceState(null, '', '/'));

describe('Buildable Plans library search', () => {
  it('finds Type D with the corrected bedroom count and carries its ID into the lot designer', () => {
    openLibrary();
    const openLot = vi.fn();
    render(<BuildablePlansWorkspace open parcelId="661807" onOpenLotDesigner={openLot} />);
    const list = within(screen.getByTestId('plans-library-list'));
    expect(list.getAllByRole('listitem')).toHaveLength(8);
    fireEvent.change(screen.getByLabelText('Search designs'), { target: { value: 'West Heiman D' } });
    expect(list.getAllByRole('listitem')).toHaveLength(1);
    expect(list.getByRole('listitem').textContent).toContain('3 beds');
    expect(list.getByRole('listitem').textContent).toContain('Presentation-derived · proxy geometry');
    fireEvent.click(list.getByRole('button', { name: /Choose for a lot/ }));
    expect(openLot).toHaveBeenCalledWith({ designId: 'tn-west-heiman-d-presentation-v1' });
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
