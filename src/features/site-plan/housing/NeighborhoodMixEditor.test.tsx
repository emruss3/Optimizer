import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import fixture from '../api/__fixtures__/delk-675423.json';
import { sfV1ToElements, type SfV1Response } from '../api/sfV1Plan';
import { commitConceptBatch } from './carry';
import { schemePlanStatus } from './schemePlanStatus';
import NeighborhoodMixEditor from './NeighborhoodMixEditor';

describe('mixed neighborhood batch', () => {
  it('stages two independently screened designs without editing until one batch is submitted', () => {
    const { elements } = sfV1ToElements(fixture.deep as unknown as SfV1Response);
    const onCommit = vi.fn((requests: Parameters<typeof commitConceptBatch>[0]) => {
      const result = commitConceptBatch(requests, elements);
      expect(result.ok).toBe(true);
      return result.ok;
    });
    render(<NeighborhoodMixEditor elements={elements} rows={schemePlanStatus(elements).rows}
      selectedHouseIds={[]} onCommit={onCommit} />);
    const panel = screen.getByTestId('plans-mixed-homes') as HTMLDetailsElement;
    panel.open = true;
    fireEvent(panel, new Event('toggle', { bubbles: true }));
    fireEvent.change(screen.getByLabelText('Lot for mixed batch'), { target: { value: 'sfv1-pad-1' } });
    expect(screen.getByText('No verified plans are available for this lot.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Placement mode'), { target: { value: 'study' } });
    const select = screen.getByLabelText('Compatible design');
    const available = () => within(select).getAllByRole('option').slice(1).map(e => (e as HTMLOptionElement).value);
    const first = available()[0]!;
    expect(first).toBeTruthy();
    fireEvent.change(select, { target: { value: first } });
    fireEvent.click(screen.getByRole('button', { name: 'Queue design' }));
    fireEvent.change(screen.getByLabelText('Lot for mixed batch'), { target: { value: 'sfv1-pad-2' } });
    const second = available().find(id => id !== first)!;
    expect(second).toBeTruthy();
    fireEvent.change(select, { target: { value: second } });
    fireEvent.click(screen.getByRole('button', { name: 'Queue design' }));
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Apply concept batch to 2 lots' }));
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith([{ houseId: 'sfv1-pad-1', designId: first },
      { houseId: 'sfv1-pad-2', designId: second }], false, 'study');
  });
});
