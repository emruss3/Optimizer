import { describe, it, expect } from 'vitest';
import { measure, firstRecorded, NOT_RECORDED } from './formatMeasure';

describe('measure', () => {
  it('never prints a unit after a missing value', () => {
    expect(measure(null, 'ft')).toBe(NOT_RECORDED);
    expect(measure(undefined, '%')).toBe(NOT_RECORDED);
    expect(measure('', 'DU/acre')).toBe(NOT_RECORDED);
    expect(measure('N/A', 'ft')).toBe(NOT_RECORDED);
    // the zoning records' 'none recorded' sentinels
    expect(measure(-5555)).toBe(NOT_RECORDED);
    expect(measure(-9999, 'ft')).toBe(NOT_RECORDED);
  });
  it('formats recorded values with their unit, and zero is a value', () => {
    expect(measure(45, 'ft')).toBe('45 ft');
    expect(measure(70, '%')).toBe('70%');
    expect(measure(0, 'ft')).toBe('0 ft');
    expect(measure('3.5')).toBe('3.5');
  });
  it('firstRecorded skips missing values but keeps zero', () => {
    expect(firstRecorded(null, undefined, 0, 5)).toBe(0);
    expect(firstRecorded(null, '', 12)).toBe(12);
    expect(firstRecorded(-5555, 30)).toBe(30);
    expect(firstRecorded(null, undefined)).toBeUndefined();
  });
});
