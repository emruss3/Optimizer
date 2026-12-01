import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
vi.mock('../lib/supabase', () => ({ supabase: null }));
vi.mock('./MultiParcelAnalysis', () => ({ default: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <div data-testid="assemblage-dialog" /> : null) }));
import SelectionTray from './SelectionTray';
import { useAssembly } from '../store/assembly';
import { useActiveProject } from '../store/project';

describe('the assembly tray on the map (brief, scope 3)', () => {
  beforeEach(() => useAssembly.getState().cancel());

  it('is hidden until Assemble parcels starts it', () => {
    render(<SelectionTray />);
    expect(screen.queryByTestId('selection-tray')).toBeNull();
  });

  it('shows the count, the addresses and the combined area; removes one; continues to the dialog', () => {
    useAssembly.getState().start({ ogc_fid: 1, address: '1 A St', sqft: 30000 });
    useAssembly.getState().add({ ogc_fid: 2, address: '2 B St', sqft: 20000 });
    useAssembly.getState().add({ ogc_fid: 2, address: '2 B St again' });
    render(<SelectionTray />);
    expect(screen.getByTestId('tray-count').textContent).toBe('2 parcels');
    expect(screen.getByTestId('tray-area').textContent).toContain('1.15 acres (from the record)');
    fireEvent.click(screen.getByLabelText('Remove 1 A St'));
    expect(screen.getByTestId('tray-count').textContent).toBe('1 parcel');
    fireEvent.click(screen.getByTestId('tray-continue'));
    expect(screen.getByTestId('assemblage-dialog')).toBeTruthy();
  });

  it('Cancel empties the tray and puts it away', () => {
    useAssembly.getState().start({ ogc_fid: 1, address: '1 A St' });
    render(<SelectionTray />);
    fireEvent.click(screen.getByTestId('tray-cancel'));
    expect(useAssembly.getState()).toMatchObject({ active: false, parcels: [] });
    expect(screen.queryByTestId('selection-tray')).toBeNull();
  });

  it('adds the selection to the open project as a named step, and a retry skips what is already in it', async () => {
    useActiveProject.getState().set('p1', 'Vantage');
    useAssembly.getState().start({ ogc_fid: 11, address: '11 K St' });
    useAssembly.getState().add({ ogc_fid: 12, address: '12 L St' });
    render(<SelectionTray />);
    const btn = screen.getByTestId('tray-add-to-project');
    expect(btn.textContent).toBe('Add 2 to “Vantage”');
    fireEvent.click(btn);
    expect((await screen.findByTestId('tray-add-result')).textContent).toContain('Added 2 to “Vantage”');
    fireEvent.click(screen.getByTestId('tray-add-to-project'));
    await vi.waitFor(() => expect(screen.getByTestId('tray-add-result').textContent).toContain('2 already in it'));
    expect([...useActiveProject.getState().selectedParcels]).toEqual(['11', '12']);
    useActiveProject.getState().clear();
  });
});
