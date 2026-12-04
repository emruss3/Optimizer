import { describe, it, expect } from 'vitest';
import { streetGaps } from './siteScene';

const box = (x: number, y: number, w = 40, h = 40) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

describe('streetGaps', () => {
  it('paves the gap between two parcels that face each other across a street', () => {
    // two lots 18 m apart: a street between them
    const strips = streetGaps([box(0, 0), box(58, 0)]);
    // paved once, not once from each side
    expect(strips.length).toBe(1);
    for (const s of strips) {
      const xs = s.map(p => p[0] ?? 0);
      // each strip spans the gap, to within the 2 m step it is probed at
      expect(Math.min(...xs)).toBeGreaterThanOrEqual(38);
      expect(Math.max(...xs)).toBeLessThanOrEqual(60);
    }
  });

  it('paves nothing beside open land or along a shared lot line', () => {
    expect(streetGaps([box(0, 0)])).toEqual([]);
    // two lots that share a line
    expect(streetGaps([box(0, 0), box(40, 0)])).toEqual([]);
    // two lots a field apart
    expect(streetGaps([box(0, 0), box(140, 0)])).toEqual([]);
  });

  it('does not care which way a parcel ring is wound', () => {
    const a = box(0, 0), b = [...box(58, 0)].reverse();
    expect(streetGaps([a, b]).length).toBe(1);
  });
});

import { planCurb } from './streetDetails';
import { pointInPolygon } from '../scene/frame';

describe('curbs on streets laid between parcels (owner, 12-02: "The curbs should be on every road")', () => {
  it('curbs a strip along both long sides and leaves the end open where it meets another road', () => {
    // an 18 m wide strip between two parcels, 40 m long; it runs past the parcels; beyond y = 40 it meets a cross street (paved)
    const strip = streetGaps([box(0, 0), box(58, 0)])[0]!;
    const ring = [...strip, strip[0]!].map(p => [p[0] ?? 0, p[1] ?? 0]);
    const paved = (x: number, y: number) => pointInPolygon(x, y, [strip as never]) || y > 40;
    const g = planCurb(ring, paved)!;
    expect(g).toBeTruthy();
    const pos = g.getAttribute('position');
    const xs: number[] = [], ys: number[] = [], zs: number[] = [];
    for (let i = 0; i < pos.count; i++) { xs.push(pos.getX(i)); ys.push(pos.getY(i)); zs.push(pos.getZ(i)); }
    // both long sides carry curb, at curb height
    expect(xs.some(x => x < 41)).toBe(true);
    expect(xs.some(x => x > 57)).toBe(true);
    expect(Math.max(...zs)).toBeGreaterThan(0.4);
    // nothing is drawn across the open north end
    expect(Math.max(...ys)).toBeLessThan(42); // stops at the cross street (within one 1.25 m curb segment); the strip runs on to y = 58
  });
});

describe('the drawn apron out to the street ramps down to it (2700 Charlotte Ave, 12-03)', () => {
  it('its top runs from the pavement at the mouth to just above the street at the far end', async () => {
    const THREE = await import('three');
    const { rampApron } = await import('./siteScene');
    const { GROUND } = await import('./groundLayers');
    // an 8 m wide apron, 6 m long, mouth along y = 0
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.32, 8, 0, 0.32, 8, 6, 0.32, 0, 6, 0.32, 0, 6, 0], 3));
    rampApron(g, { mouth: [[0, 0], [8, 0]], lengthM: 6 }, 0.32);
    const z = (i: number) => g.getAttribute('position').getZ(i);
    expect(z(0)).toBeCloseTo(0.32, 5);
    expect(z(1)).toBeCloseTo(0.32, 5);
    expect(z(2)).toBeCloseTo(GROUND.streetGap + 0.012, 5);
    expect(z(3)).toBeCloseTo(GROUND.streetGap + 0.012, 5);
    expect(z(4)).toBe(0); // the base stays where it is
  });
});
