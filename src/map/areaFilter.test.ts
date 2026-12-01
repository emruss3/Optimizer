import { describe, it, expect } from 'vitest';
import { AREA_PRESETS, presetOf, toSf, fromSf, areaFilterExpr, describeArea, ANY_AREA } from './areaFilter';

describe('area filter', () => {
  it('names the presets by their threshold, not "large" or "huge"', () => {
    expect(AREA_PRESETS.map(p => p.label)).toEqual(['Any size', '5,000+ SF', '20,000+ SF']);
    expect(presetOf({ minSf: 5000, maxSf: null })).toBe('5k');
    expect(presetOf({ minSf: 5000, maxSf: 9000 })).toBeNull();
  });
  it('converts acres and SF both ways', () => {
    expect(toSf(0.5, 'ac')).toBe(21780);
    expect(toSf(2500, 'sf')).toBe(2500);
    expect(toSf(-1, 'sf')).toBeNull();
    expect(fromSf(43560, 'ac')).toBe(1);
  });
  it('builds the map filter for a minimum, a maximum and both', () => {
    expect(areaFilterExpr(ANY_AREA)).toBe(true);
    expect(areaFilterExpr({ minSf: 5000, maxSf: null })).toEqual(['>=', ['to-number', ['get', 'sqft']], 5000]);
    expect(areaFilterExpr({ minSf: 5000, maxSf: 43560 })).toEqual(['all', ['>=', ['to-number', ['get', 'sqft']], 5000], ['<=', ['to-number', ['get', 'sqft']], 43560]]);
  });
  it('describes the range in SF below an acre and in acres above', () => {
    expect(describeArea(ANY_AREA)).toBeNull();
    expect(describeArea({ minSf: 20000, maxSf: null })).toBe('Area 20,000 SF or more');
    expect(describeArea({ minSf: 5000, maxSf: 87120 })).toBe('Area 5,000 SF to 2 ac');
    expect(describeArea({ minSf: null, maxSf: 10000 })).toBe('Area up to 10,000 SF');
  });
});
