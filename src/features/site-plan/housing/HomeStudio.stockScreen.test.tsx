import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import fixture from '../api/__fixtures__/delk-675423.json';
import { sfV1ToElements, type SfV1Response } from '../api/sfV1Plan';
import { buildableStockPlans } from './catalogue';
import { houseEligibility, stockEligibility } from './eligibility';
import HomeStudio from './HomeStudio';

vi.mock('./eligibility', async importOriginal => {
  const actual = await importOriginal<typeof import('./eligibility')>();
  return { ...actual, houseEligibility: vi.fn(actual.houseEligibility), stockEligibility: vi.fn(actual.stockEligibility) };
});

describe('stock reference screening', () => {
  it('does not screen on open and checks only the selected lot after the stock tab opens', () => {
    const elements = sfV1ToElements(fixture.deep as unknown as SfV1Response).elements;
    render(<HomeStudio elements={elements} designs={[]} stockPlans={buildableStockPlans()} onClose={() => undefined} onPreview={() => undefined} />);
    expect(houseEligibility).not.toHaveBeenCalled();
    expect(stockEligibility).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('home-browse-all'));
    fireEvent.click(screen.getByTestId('home-tab-stock'));
    const target = screen.getByTestId('home-target-lot') as HTMLSelectElement;
    expect(houseEligibility).toHaveBeenCalledTimes(1);
    expect(vi.mocked(houseEligibility).mock.calls[0]?.[0].id).toBe(target.value);

    fireEvent.change(target, { target: { value: target.options[1]!.value } });
    expect(houseEligibility).toHaveBeenCalledTimes(2);
    expect(vi.mocked(houseEligibility).mock.calls[1]?.[0].id).toBe(target.value);
    expect(stockEligibility).not.toHaveBeenCalled();
  });
});
