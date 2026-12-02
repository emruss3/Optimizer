import { describe, expect, it } from 'vitest';
import {
  dealMarketLabel,
  formatOmAddress,
  formatOmSchemeName,
  formatUnitInventoryLine,
  humanizeProduct,
  humanizeUnitType,
} from './omCopy';

describe('omCopy', () => {
  it('humanizes engine product codes for LP copy', () => {
    expect(humanizeProduct('mf')).toBe('multifamily development');
    expect(humanizeProduct('mf_garden')).toBe('garden multifamily');
    expect(humanizeProduct('mf garden')).toBe('garden multifamily');
    expect(humanizeProduct('mf_podium')).toBe('podium multifamily');
    expect(humanizeProduct('townhomes')).toBe('townhome development');
    expect(humanizeProduct(null)).toBe('multifamily development');
  });

  it('humanizes unit-type tokens from the rent roll', () => {
    expect(humanizeUnitType('1br')).toBe('1 bed');
    expect(humanizeUnitType('2 bed')).toBe('2 bed');
    expect(humanizeUnitType('studio')).toBe('Studio');
    expect(humanizeUnitType('3br')).toBe('3 bed');
  });

  it('title-cases addresses and cleans scheme placeholders', () => {
    expect(formatOmAddress('1710 MEHARRY BLVD')).toBe('1710 Meharry Blvd');
    expect(formatOmAddress('100 MCGAVOCK PIKE, NASHVILLE, TN')).toBe('100 McGavock Pike, Nashville, TN');
    expect(formatOmSchemeName('Current plan (not a saved option)')).toBe('Proposed layout');
    expect(formatOmSchemeName('Option 20')).toBe('Option 20');
    expect(formatUnitInventoryLine(12, '1br')).toBe('12 × 1 bed');
    expect(formatUnitInventoryLine(1, 'studio')).toBe('1 × Studio');
  });

  it('builds a market label only from deal facts', () => {
    expect(dealMarketLabel({ municipalityName: 'Nashville' })).toBe('Nashville');
    expect(dealMarketLabel({ county: 'Davidson' })).toBe('Davidson County');
    expect(dealMarketLabel({
      address: '1710 Meharry Blvd, Nashville, TN',
    })).toBe('Nashville, TN');
    expect(dealMarketLabel({ address: '1710 Meharry Blvd' })).toBeNull();
  });
});
