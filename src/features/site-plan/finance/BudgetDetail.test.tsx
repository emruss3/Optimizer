import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { BudgetDetail, allocate, lineId, type BudgetTemplate } from './BudgetDetail';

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

  it('keeps legacy splits inside the available total when the master cost falls', () => {
    expect(allocate(500, TPL.hard, hIds, { [hIds[0]!]: 600, [hIds[1]!]: 400 })).toEqual([300, 200, 0, 0]);
    expect(allocate(500, TPL.hard, hIds, Object.fromEntries(hIds.map(id => [id, 100])))).toEqual([125, 125, 125, 125]);
    expect(allocate(500, TPL.hard, hIds, Object.fromEntries(hIds.map(id => [id, 0]))).map(Math.round)).toEqual([50, 300, 100, 50]);
  });

  it('opens a group, shows each source, and sends the original share and new amount', () => {
    const onEdit = vi.fn();
    render(<BudgetDetail hardTotal={2_000_000} softTotal={300_000} contingency={100_000} devFee={80_000} gsf={10_000} units={20} edits={{}} onEdit={onEdit} initial={TPL} />);
    const building = screen.getByTestId('fin5-bd-building');
    expect(within(building).getByText('$1,600,000')).toBeTruthy();
    fireEvent.click(screen.getByTestId('fin5-bd-building-toggle'));
    const input = screen.getByLabelText('Plumbing') as HTMLInputElement;
    expect(input.value).toBe('400,000');
    fireEvent.change(input, { target: { value: '500000' } });
    fireEvent.blur(input);
    expect(onEdit).toHaveBeenCalledWith({ id: hIds[2], amount: expect.closeTo(500_000, 6), previous: expect.closeTo(400_000, 6), total: 2_000_000, share: expect.closeTo(0.2), editedAmounts: {} });
    fireEvent.click(screen.getByTestId('fin5-bd-soft-toggle'));
    expect(within(screen.getByTestId('fin5-bd-soft')).getByText('Chosen')).toBeTruthy();
    expect(screen.getByTestId('fin5-bd-total').textContent).toContain('$2,480,000');
  });

  // site audit 12-10, NUM-7: "Site work, 8 lines, $8,351,598" inside the vertical split, and the same kinds of work
  // again under Separate site construction
  it('lists no site work inside the vertical split when site work is priced from the plan; the totals do not move', () => {
    const props = { hardTotal: 2_000_000, softTotal: 300_000, contingency: 100_000, devFee: 80_000, gsf: 10_000, units: 20, edits: {}, onEdit: vi.fn(), initial: TPL };
    const { unmount } = render(<BudgetDetail {...props} />);
    expect(within(screen.getByTestId('fin5-bd-site')).getByText('$200,000')).toBeTruthy();
    const totalBefore = screen.getByTestId('fin5-bd-total').textContent;
    unmount();
    const priced = render(<BudgetDetail {...props} sitePriced />);
    expect(screen.queryByTestId('fin5-bd-site')).toBeNull();
    expect(screen.queryByText('Earthwork')).toBeNull();
    // the same $2,000,000 over framing 0.6, plumbing 0.2 and the contractor's fee 0.1
    const usd = (testid: string) => Number(/\$([\d,]+)/.exec(screen.getByTestId(testid).textContent ?? '')![1]!.replace(/,/g, ''));
    expect(usd('fin5-bd-building') + usd('fin5-bd-gc')).toBeGreaterThanOrEqual(1_999_999);
    expect(usd('fin5-bd-building') + usd('fin5-bd-gc')).toBeLessThanOrEqual(2_000_001);
    expect(screen.getByTestId('fin5-bd-total').textContent).toBe(totalBefore);
    fireEvent.click(screen.getByTestId('fin5-bd-building-toggle'));
    expect((screen.getByLabelText('Plumbing') as HTMLInputElement).value).toBe('444,444');
    // an edit made to a site work line before this change no longer holds money out of the building trades
    priced.rerender(<BudgetDetail {...props} sitePriced edits={{ [hIds[0]!]: 900_000 }} />);
    expect(screen.queryByTestId('fin5-bd-site')).toBeNull();
    expect(Math.abs(usd('fin5-bd-building') + usd('fin5-bd-gc') - 2_000_000)).toBeLessThanOrEqual(1);
    expect((screen.getByLabelText('Plumbing') as HTMLInputElement).value).toBe('444,444');
  });
});
