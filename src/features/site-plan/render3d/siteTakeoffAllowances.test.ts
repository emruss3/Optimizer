import { describe, expect, it } from 'vitest';
import { bioretentionTakeoff, plantingTakeoff, type SiteTakeoff } from './siteTakeoff';

const site = { pave_sf: 67800, sidewalk_sf: 13563 } as SiteTakeoff;

describe('the site allowances an apartment plan sends (owner, 12-09: price the sitework separately)', () => {
  it('sods the disturbed ground that is not paved, walk or building, and fences the property for silt', () => {
    expect(plantingTakeoff(site, 127195, 28000, 1656)).toEqual({ sod_sy: Math.round((127195 - 67800 - 13563 - 28000) / 9), silt_fence_lf: 1656 });
    expect(plantingTakeoff(site, 50000, 28000, 900).sod_sy).toBe(0);
  });
  it('sizes water-quality bioretention at 5% of the impervious area, 2 ft of media, only where no pond is drawn', () => {
    expect(bioretentionTakeoff(site, 28000, false)).toBe(Math.round((67800 + 13563 + 28000) * 0.05 * 2 / 27));
    expect(bioretentionTakeoff(site, 28000, true)).toBe(0);
  });
});
