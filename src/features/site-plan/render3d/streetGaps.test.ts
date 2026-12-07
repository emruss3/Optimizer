import { describe, it, expect } from 'vitest';
import { streetGaps, streetSurface } from './siteScene';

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

describe('paving connects fluidly (owner, 12-04)', () => {
  it('draws a house driveway and its tie to the street as one slab, other polygons unchanged', async () => {
    const { joinedPavement } = await import('./siteScene');
    const sq = (x0: number, y0: number, x1: number, y1: number) => [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]];
    const polys = [
      { id: 'h1-home-path-0', kind: 'driveway', polygon: sq(0, 0, 4, 10) },
      { id: 'illustration:street-connection', kind: 'driveway', polygon: sq(0, 9.5, 4, 14) },
      { id: 'lawn', kind: 'greenspace', polygon: sq(-5, -5, 20, 20) },
    ];
    const out = joinedPavement(polys);
    const drives = out.filter(p => p.kind === 'driveway');
    expect(drives).toHaveLength(1);
    expect(out.find(p => p.id === 'lawn')).toBeTruthy();
  });

  it('takes the small notches out of a curb line and keeps its shape', async () => {
    const { smoothRing } = await import('./siteScene');
    // a 40 x 8 m strip with a 0.3 m notch where a drive meets it
    const ring = [[0, 0], [18, 0], [18, 0.3], [22, 0.3], [22, 0], [40, 0], [40, 8], [0, 8], [0, 0]];
    const s = smoothRing(ring, 0.6);
    expect(s.length).toBeLessThan(ring.length);
    expect(s.some(p => p[0] === 40 && p[1] === 8)).toBe(true);
    expect(s.every(p => !(p[1] === 0.3))).toBe(true);
  });
});

describe('streetSurface (owner, 12-07: "The curbs are missing/messed up on the road")', () => {
  it('ends the street at the parcel lines, so its curb follows the street edge and not the 2 m probe step', () => {
    const parcels = [box(0, 0), box(57, 0)];
    const road = streetSurface(streetGaps(parcels), parcels);
    expect(road.length).toBeGreaterThan(0);
    for (const poly of road) for (const [x, y] of poly[0]!) {
      // nothing of the street inside either lot
      const inLot = (y! > 0.01 && y! < 39.99) && ((x! > 0.01 && x! < 39.99) || (x! > 57.01 && x! < 96.99));
      expect(inLot).toBe(false);
    }
    // the street reaches the first lot's line, and is cut back to the second's (the probe had run 1 m into it)
    const xs = road.flatMap(poly => poly[0]!.map(p => p[0]!));
    expect(Math.min(...xs)).toBeCloseTo(40, 1);
    const across = road.flatMap(poly => poly[0]!.filter(p => p[1]! > 0.5 && p[1]! < 39.5).map(p => p[0]!));
    expect(across.every(x => x <= 57.01)).toBe(true);
    const inside = (x: number, y: number, r: number[][]) => r.reduce((c, a, i) => { const b = r[(i + 1) % r.length]!; return (a[1]! > y) !== (b[1]! > y) && x < (b[0]! - a[0]!) * (y - a[1]!) / (b[1]! - a[1]!) + a[0]! ? !c : c; }, false);
    // a point half a metre inside the second lot is lawn, not street
    expect(road.some(poly => inside(57.5, 20, poly[0]!))).toBe(false);
    expect(road.some(poly => inside(48, 20, poly[0]!))).toBe(true);
  });
});
