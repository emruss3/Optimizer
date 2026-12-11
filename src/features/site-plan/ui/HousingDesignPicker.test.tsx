import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { HousingDesignPicker } from './HousingDesignPicker';
import { DELK_PARCEL_ID, buildableStockPlans, stockEligibility } from '../housing';
import fixture from '../api/__fixtures__/delk-675423.json';
import { sfV1ToElements, type SfV1Response } from '../api/sfV1Plan';
import { homesSchedule } from '../housing/schedule';

const rows = () => stockEligibility(buildableStockPlans(), sfV1ToElements(fixture.deep as unknown as SfV1Response).elements);

describe('HousingDesignPicker (stock plans lot by lot)', () => {
  it('leaves outlines unchecked without hiding the homes schedule or its navigation', () => {
    const onScreen = vi.fn();
    const onOpen = vi.fn();
    const schedule = homesSchedule(sfV1ToElements(fixture.deep as unknown as SfV1Response).elements);
    const { rerender } = render(<HousingDesignPicker parcelId={DELK_PARCEL_ID} rows={null} onOpen={onOpen} onScreen={onScreen} schedule={schedule} />);
    expect(onScreen).not.toHaveBeenCalled();
    expect(screen.getByTestId('housing-fit-summary').textContent).toBe('Not screened on this plan');
    expect(screen.queryByTestId('housing-lot-counts')).toBeNull();
    expect(screen.getByTestId('homes-schedule').textContent).toContain('Homes on this plan');
    // the totals in whole sq ft and plain words: it read "77,561.16 heated sf stated (5 engine homes without a stated heated area)"
    expect(screen.getByTestId('homes-totals').textContent).toMatch(/^5 lots · [\d,]+ sq ft of footprint \(5 lots with no home yet, so no heated area\)\./);
    expect(screen.getByTestId('homes-totals').textContent).not.toMatch(/engine home|\d\.\d/);
    // one name for the one panel
    expect(screen.getByTestId('housing-change-home').textContent).toBe('Open Homes…');
    fireEvent.click(screen.getByTestId('housing-change-home'));
    expect(onOpen).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('housing-screen-stock'));
    expect(onScreen).toHaveBeenCalledTimes(1);
    rerender(<HousingDesignPicker parcelId={DELK_PARCEL_ID} rows={null} onOpen={onOpen} onScreen={onScreen} screening schedule={schedule} />);
    expect(screen.getByTestId('housing-fit-summary').textContent).toBe('Screening lots…');
    expect((screen.getByTestId('housing-screen-stock') as HTMLButtonElement).disabled).toBe(true);
  });

  it('counts the screened outlines on each lot without implying verified fit', () => {
    render(<HousingDesignPicker parcelId={DELK_PARCEL_ID} rows={rows()} onOpen={() => undefined} />);
    const r = rows();
    const withChoice = r.filter(x => x.eligible.length > 0).length;
    expect(screen.getByTestId('housing-fit-summary').textContent).toBe(`${withChoice} of 5 lots clear an outline screen`);
    const items = screen.getByTestId('housing-lot-counts').querySelectorAll('li');
    expect(items).toHaveLength(5);
    expect(Number(items[0]!.getAttribute('data-eligible'))).toBeGreaterThanOrEqual(2);
    expect(items[0]!.textContent).toMatch(/^Lot 1: \d+ outlines clear$/);
  });

  it('says why a lot takes none', () => {
    const r = rows().map((x, i) => (i === 4 ? { ...x, eligible: [], lotProblem: 'irregular or pie lot with no driveway: resolve the frontage edge before placing a stock plan' } : x));
    render(<HousingDesignPicker parcelId={DELK_PARCEL_ID} rows={r} onOpen={() => undefined} />);
    const items = screen.getByTestId('housing-lot-counts').querySelectorAll('li');
    expect(items[4]!.textContent).toMatch(/Lot 5: no outline cleared — irregular or pie lot with no driveway/);
  });

  it('opens the studio instead of applying a plan to every lot', () => {
    const onOpen = vi.fn();
    render(<HousingDesignPicker parcelId={DELK_PARCEL_ID} rows={rows()} onOpen={onOpen} />);
    expect(screen.queryByTestId('housing-design-1754-00010')).toBeNull();
    fireEvent.click(screen.getByTestId('housing-change-home'));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
