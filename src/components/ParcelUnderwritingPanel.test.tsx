import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('../lib/supabase', () => ({ supabase: null }));
import ParcelUnderwritingPanel from './ParcelUnderwritingPanel';
import type { SelectedParcel } from '../types/parcel';

const VANTAGE = { ogc_fid: 469999, parcelnumb: '08104022100', address: '45 VANTAGE WAY', zoning: 'MUG', deeded_acres: 10.9, sqft: 0, usedesc: 'APARTMENT' } as unknown as SelectedParcel;

describe('the parcel underwriting panel (map-to-underwriting brief)', () => {
  it('shows one total development cost in the summary and the editor, and opening the editor changes nothing', async () => {
    const draw = vi.fn();
    render(<ParcelUnderwritingPanel parcel={VANTAGE} onDrawPlan={draw} />);
    await waitFor(() => expect(screen.getByTestId('uw-tdc')).toBeTruthy());
    expect(screen.getByTestId('uw-area').textContent).toContain('10.90 acres');
    expect(screen.getByTestId('uw-area').textContent).toContain('(from deeded acres)');
    expect(screen.getByTestId('uw-assumptions').textContent).toMatch(/assumed program.*not a checked entitlement/i);
    const summary = screen.getByTestId('uw-tdc').textContent;
    expect(screen.getByTestId('uw-editor-tdc').textContent).toContain(summary!);
    fireEvent.click(screen.getByText(/Show Detailed Cost Breakdown/));
    expect(screen.getByTestId('uw-tdc').textContent).toBe(summary);
    fireEvent.click(screen.getByText(/Hide Detailed Cost Breakdown/));
    fireEvent.click(screen.getByText(/Show Detailed Cost Breakdown/));
    expect(screen.getByTestId('uw-tdc').textContent).toBe(summary);
    // an edit moves both, together
    fireEvent.change(screen.getByTestId('uw-hard-rate'), { target: { value: '400' } });
    const after = screen.getByTestId('uw-tdc').textContent;
    expect(after).not.toBe(summary);
    expect(screen.getByTestId('uw-editor-tdc').textContent).toContain(after!);
    // the plan-backed path
    fireEvent.click(screen.getByTestId('uw-draw-plan'));
    expect(draw).toHaveBeenCalled();
    // a working recalculate that keeps the edit
    fireEvent.click(screen.getByTestId('uw-recalculate'));
    await waitFor(() => expect(screen.getByTestId('uw-recalculate').textContent).toMatch(/Recalculated/));
    expect(screen.getByTestId('uw-tdc').textContent).toBe(after);
  });
});
