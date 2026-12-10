import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import fixture from '../api/__fixtures__/brittany-678964.json';
import { sfV1ToElements, type SfV1Response } from '../api/sfV1Plan';
import { commitConceptBatch } from './carry';
import { schemePlanStatus } from './schemePlanStatus';
import NeighborhoodMixEditor from './NeighborhoodMixEditor';

describe('mixed neighborhood batch', () => {
  it('stages two independently screened designs without editing until one batch is submitted', () => {
    const { elements } = sfV1ToElements(fixture.plan as unknown as SfV1Response);
    const onCommit = vi.fn((requests: Parameters<typeof commitConceptBatch>[0]) => {
      const result = commitConceptBatch(requests, elements, fixture.siteBoundary as never);
      expect(result.ok).toBe(true);
      return result.ok;
    });
    render(<NeighborhoodMixEditor elements={elements} rows={schemePlanStatus(elements).rows}
      selectedHouseIds={[]} siteBoundary={fixture.siteBoundary as never} onCommit={onCommit} />);
    const panel = screen.getByTestId('plans-mixed-homes') as HTMLDetailsElement;
    panel.open = true;
    fireEvent(panel, new Event('toggle', { bubbles: true }));
    const lotSelect = screen.getByLabelText('Lot for mixed batch');
    fireEvent.change(lotSelect, { target: { value: 'sfv1-pad-1' } });
    // no plan is source-verified, so the editor opens on the homes that fit and does not offer the empty verified mode
    expect(screen.queryByText('No verified plans are available for this lot.')).toBeNull();
    expect((screen.getByLabelText('Placement mode') as HTMLSelectElement).value).toBe('study');
    expect(within(screen.getByLabelText('Placement mode')).queryByText('Verified plans only')).toBeNull();
    const select = screen.getByLabelText('Compatible design');
    const available = () => within(select).getAllByRole('option').slice(1).map(e => (e as HTMLOptionElement).value);
    // the lots where a Middle Tennessee or West Heiman home fits (only those are offered, owner 12-07)
    const lots = within(lotSelect).getAllByRole('option').map(e => (e as HTMLOptionElement).value).filter(Boolean);
    const pick = (skip: string | null, avoid: string | null) => {
      for (const lot of lots) {
        if (lot === skip) continue;
        fireEvent.change(lotSelect, { target: { value: lot } });
        const id = available().find(d => d !== avoid);
        if (id) return { lot, id };
      }
      return null;
    };
    const a = pick(null, null)!;
    expect(a).toBeTruthy();
    const first = a.id;
    fireEvent.change(select, { target: { value: first } });
    fireEvent.click(screen.getByRole('button', { name: 'Queue design' }));
    const b = pick(a.lot, first)!;
    expect(b).toBeTruthy();
    const second = b.id;
    fireEvent.change(select, { target: { value: second } });
    fireEvent.click(screen.getByRole('button', { name: 'Queue design' }));
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Apply concept batch to 2 lots' }));
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith([{ houseId: a.lot, designId: first },
      { houseId: b.lot, designId: second }], false, 'study');
  });
});
