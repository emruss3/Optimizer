import { describe, expect, it } from 'vitest';
import { civilCurbSection, type CivilCurbSection } from './streetDetails';

const positions = (section: CivilCurbSection, reversed = false) => {
  const first = { at: [0, 0] as [number, number], elevation: 0.10, outward: [0, 1] as [number, number] };
  const second = { ...first, at: [8, 0] as [number, number], elevation: 0.46 };
  return civilCurbSection(section, reversed ? [second, first] : [first, second], [[2.2, 4.7]])!;
};

describe('source-specific curb assemblies', () => {
  it('keeps the ST-200 gutter and curb at 30 inches wide, with a 6-inch face above the trough', () => {
    const geometry = positions('ndot-st200');
    const p = geometry.getAttribute('position');
    const first = Array.from({ length: p.count }, (_, i) => i).filter(i => p.getX(i) < 0.01);
    expect(Math.max(...first.map(i => p.getY(i)))).toBeCloseTo(30 * 0.0254, 5);
    const top = Math.max(...first.map(i => p.getZ(i)));
    const gutter = first.filter(i => Math.abs(p.getY(i) - 24 * 0.0254) < 1e-5);
    expect(top - Math.max(...gutter.map(i => p.getZ(i)))).toBeCloseTo(6 * 0.0254, 5);
  });

  it('uses a flush paver contact and a near-flush six-inch ribbon, not a raised street curb', () => {
    const geometry = positions('c11-paver-ribbon');
    const p = geometry.getAttribute('position');
    const first = Array.from({ length: p.count }, (_, i) => i).filter(i => p.getX(i) < 0.01);
    expect(Math.max(...first.map(i => p.getY(i)))).toBeCloseTo(6 * 0.0254, 5);
    expect(Math.max(...first.map(i => p.getZ(i))) - .10).toBeCloseTo(0.0254, 5);
  });

  it.each([false, true])('follows interpolated road levels and leaves the whole mapped opening clear (%s)', (reverse) => {
    const geo = positions('ndot-st200', reverse);
    const p = geo.getAttribute('position'), n = geo.getAttribute('normal');
    let anyUp = false, hitStart = false, hitEnd = false;
    const [start, end] = reverse ? [8 - 4.7, 8 - 2.2] : [2.2, 4.7];
    for (let i = 0; i + 2 < p.count; i += 3) {
      const xs = [p.getX(i), p.getX(i + 1), p.getX(i + 2)];
      expect(Math.max(...xs) <= start + 1e-5 || Math.min(...xs) >= end - 1e-5).toBe(true);
      hitStart ||= xs.some(x => Math.abs(x - start) < 1e-5);
      hitEnd ||= xs.some(x => Math.abs(x - end) < 1e-5);
      if (n.getZ(i) > 0.7) anyUp = true;
      for (let v = i; v < i + 3; v++) {
        if (p.getY(v) < 1e-5 && n.getZ(i) > 0.7) {
          expect(p.getZ(v)).toBeCloseTo(.1 + p.getX(v) * .045, 5);
        }
      }
    }
    expect([anyUp, hitStart, hitEnd]).toEqual([true, true, true]);
  });
});
