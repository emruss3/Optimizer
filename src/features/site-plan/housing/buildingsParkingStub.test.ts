import { describe, expect, it } from 'vitest';
import { isApartmentMassingPlan, schemeAllowsHomeDesigns } from './homeDesignsGate';

describe('MF Buildings & Parking stub (Eric #282)', () => {
  it('hides detached-home Buildable plans on apartment massing', () => {
    expect(
      isApartmentMassingPlan({ layoutShown: 'multifamily', product: 'apartments' }),
    ).toBe(true);
    expect(
      schemeAllowsHomeDesigns({
        layoutShown: 'multifamily',
        product: 'apartments',
        houseCount: 12,
      }),
    ).toBe(false);
  });

  it('still allows home designs on neighborhood / townhome sheets', () => {
    expect(
      schemeAllowsHomeDesigns({
        layoutShown: 'neighborhood',
        product: 'townhomes',
        houseCount: 4,
      }),
    ).toBe(true);
  });
});
