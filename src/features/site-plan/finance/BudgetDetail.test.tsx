import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { BudgetDetail, allocate, resetAmount, lineId, type BudgetTemplate } from './BudgetDetail';

const TPL: BudgetTemplate = {
  source: { project: 'DELUX WeHo (Three Points)', units: 134, gsf: 115803, contractor: 'Certified Construction Services', document: 'Final draw' },
  hard_total: 1000, soft_total: 100,
  hard: [
    { group: 'Site work', line: 'Earthwork', amount: 100, share: 0.1 },
    { group: 'Building', line: 'Framing & Lumber', amount: 600, share: 0.6 },
    { group: 'Building', line: 'Plumbing', amount: 200, share: 0.2 },
    { group: 'GC fee and markups', line: "Contractor's fee", amount: 100, share: 0.1 },
  ],
  soft: [
    { line: 'Architecture and engineering', amount: 60, share: 0.6, source: 'DELUX owner budget' },
    { line: 'Legal, accounting and title', amount: 40, share: 0.4, chosen: true, source: 'Chosen split' },
  ],
};
const hIds = TPL.hard.map(l => lineId('hard', l));

describe('development budget line items (owner, 12-02: dig into soft and hard costs)', () => {
  it('splits a total by template shares and keeps edited lines fixed', () => {
    expect(allocate(2_000_000, TPL.hard, hIds, {}).map(Math.round)).toEqual([200_000, 1_200_000, 400_000, 200_000]);
    // Framing edited to 1.5M: the other 500k is shared 0.1 : 0.2 : 0.1 among the rest
    const a = allocate(2_000_000, TPL.hard, hIds, { [hIds[1]!]: 1_500_000 });
    expect(a.map(Math.round)).toEqual([125_000, 1_500_000, 250_000, 125_000]);
    expect(Math.round(a.reduce((s, x) => s + x, 0))).toBe(2_000_000);
  });

  it('resets a line to the proportion the unedited lines carry', () => {
    const edits = { [hIds[1]!]: 1_500_000 };
    const rows = TPL.hard.map((line, i) => ({ id: hIds[i]!, line, amount: allocate(2_000_000, TPL.hard, hIds, edits)[i]! }));
    // free lines: 500k over shares 0.4 → framing at 0.6 returns to 750k
    expect(Math.round(resetAmount(rows, hIds[1]!, edits))).toBe(750_000);
  });

  it('opens a group, shows each line with its source, and an edit moves the group total', () => {
    const onEdit = vi.fn();
    render(<BudgetDetail hardTotal={2_000_000} softTotal={300_000} contingency={100_000} devFee={80_000} gsf={10_000} units={20} edits={{}} onEdit={onEdit} initial={TPL} />);
    const building = screen.getByTestId('fin5-bd-building');
    expect(within(building).getByText('$1,600,000')).toBeTruthy();
    fireEvent.click(screen.getByTestId('fin5-bd-building-toggle'));
    const input = screen.getByLabelText('Plumbing') as HTMLInputElement;
    expect(input.value).toBe('400,000');
    fireEvent.change(input, { target: { value: '500000' } });
    fireEvent.blur(input);
    expect(onEdit).toHaveBeenCalledWith('hard', hIds[2], 500_000, 2_100_000);
    fireEvent.click(screen.getByTestId('fin5-bd-soft-toggle'));
    expect(within(screen.getByTestId('fin5-bd-soft')).getByText('Chosen')).toBeTruthy();
    expect(screen.getByTestId('fin5-bd-total').textContent).toContain('$2,480,000');
  });
});
