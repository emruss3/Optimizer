import { describe, expect, it } from 'vitest';
import { Kit, mat } from './kit';
import { fitPool, outdoorAmenity } from './pool';

describe('pool deck loungers', () => {
  it.each([
    { name: 'compact wrap', width: 60 * .3048, depth: 30 * .3048, far: 2.65 },
    { name: 'full amenity deck', width: 25, depth: 19, far: 3.45 },
  ])('faces the water and leaves circulation clear on a rotated $name', ({ width, depth, far }) => {
    const ring = [[0, 0], [width, 0], [width, depth], [0, depth], [0, 0]]
      .map(([x, y]) => [10 + x! * .8 - y! * .6, 7 + x! * .6 + y! * .8]);
    const fit = fitPool([ring])!;
    expect(fit.room).toMatchObject({ far, seating: true });
    const kit = new Kit('pool', 'Pool deck');
    outdoorAmenity(kit, [ring], true, [], fit);
    const fabric = mat(226, 220, 200).color;
    const seats = kit.slabs.filter(s => s.color.every((v, i) => v === fabric[i]));
    const backs = kit.flats.filter(s => s.color.every((v, i) => v === fabric[i]));
    const shadePosts = kit.slabs.filter(s => s.surface === 'metalwork' && s.elevation > 2);
    expect(seats.length).toBeGreaterThan(0);
    expect(backs).toHaveLength(seats.length);
    expect(shadePosts.length).toBeGreaterThan(0);
    expect(kit.flats.filter(s => s.polygon.some(v => v[2]! > 2.5)).length).toBe(shadePosts.length * 8);
    const depthInDeck = (v: number[]) =>
      -(v[0]! - fit.f.w.a[0]) * fit.f.w.n[0] - (v[1]! - fit.f.w.a[1]) * fit.f.w.n[1];
    const alongDeck = (v: number[]) => v[0]! * fit.f.w.t[0] + v[1]! * fit.f.w.t[1];
    const edge = fit.d / 2;
    const sideOf = (point: number[]) => Math.sign(depthInDeck(point));
    expect(new Set(seats.map(s => sideOf(s.polygon[0]![0]!))).size).toBe(far > 3 ? 2 : 1);
    for (const [i, seat] of seats.entries()) {
      const side = sideOf(seat.polygon[0]![0]!);
      const distance = (point: number[]) => side * depthInDeck(point);
      const front = Math.min(...seat.polygon[0]!.map(distance));
      const rear = Math.max(...seat.polygon[0]!.map(distance));
      const points = backs[i]!.polygon;
      const bottom = Math.min(...points.map(p => p[2]!));
      const top = Math.max(...points.map(p => p[2]!));
      expect(front - (edge + .28)).toBeCloseTo(1.22, 7);
      expect(bottom).toBeLessThan(top);
      expect(points.filter(p => p[2] === bottom).every(p => Math.abs(distance(p) - rear) < 1e-7)).toBe(true);
      const heads = points.filter(p => p[2] === top).map(distance);
      expect(Math.min(...heads)).toBeGreaterThan(rear + .25);
      expect(Math.max(...heads) - edge).toBeLessThan(far - .19);
      const [left, right] = [Math.min(...points.map(alongDeck)), Math.max(...points.map(alongDeck))];
      for (const support of shadePosts) {
        if (sideOf(support.polygon[0]![0]!) !== side) continue;
        const along = support.polygon[0]!.map(alongDeck);
        expect(Math.max(...along) < left || Math.min(...along) > right).toBe(true);
      }
    }
  });
});

describe('pool arrival terrace', () => {
  it('marks a clear gate approach and adds seats only outside the wet enclosure on excess paving', () => {
    const rings = [[[-5,-6],[35,-6],[35,26],[-5,26],[-5,-6]]];
    const fit = fitPool(rings, true)!;
    const kit = new Kit('terrace', 'Pool terrace');
    outdoorAmenity(kit, rings, true, [[-8, 10]], fit);
    const path = kit.flats.find(f => f.surface === 'concrete' && f.color[0] === 218)!;
    expect(path).toBeDefined();
    // Footprints of chairs/tables are entirely outside the center strip.
    const [low, high] = [Math.min(...path.polygon.map(p => p[1]!)), Math.max(...path.polygon.map(p => p[1]!))];
    const bistro = kit.slabs.filter(s => s.id === 'terrace' && s.surface === 'wood' && Math.abs(s.polygon[0]![0]![2]! - .75) < 0.0001);
    expect(bistro).toHaveLength(2);
    expect(bistro.every(s => s.polygon[0]!.every(p => p[1]! < low || p[1]! > high))).toBe(true);
  });
});
