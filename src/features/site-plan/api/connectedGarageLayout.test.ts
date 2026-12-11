import { describe, expect, it } from 'vitest';
import type { Polygon } from 'geojson';
import {
  connectedGarageLayout,
  GARAGE_AISLE_FT,
} from './connectedGarageLayout';
import capture from '../render3d/__fixtures__/garage-in-building-553602.json';

const p = (x: number, y: number) => [-9661500 + x, 4325350 + y];
const rect = (x: number, y: number, w: number, h: number) => [p(x, y), p(x + w, y), p(x + w, y + h), p(x, y + h), p(x, y)];
const slab = (...coordinates: number[][][]): Polygon => ({ type: 'Polygon', coordinates });

function reachableStalls(layout: ReturnType<typeof connectedGarageLayout>) {
  const adj = new Map<string, string[]>();
  for (const [a, b] of layout.edges) {
    adj.set(a, [...(adj.get(a) ?? []), b]);
    adj.set(b, [...(adj.get(b) ?? []), a]);
  }
  const start = layout.aisles[0]?.id;
  if (!start) return new Set<string>();
  const seen = new Set<string>([start]);
  const q = [start];
  for (let i = 0; i < q.length; i++) {
    for (const n of adj.get(q[i]!) ?? []) {
      if (!seen.has(n)) {
        seen.add(n);
        q.push(n);
      }
    }
  }
  return new Set(layout.stalls.filter(s => seen.has(s.id)).map(s => s.id));
}

describe('connected garage layout', () => {
  it('joins arms with link aisles and respects a stall cap', () => {
    const layout = connectedGarageLayout(slab(rect(0, 0, 110, 75)), 290, 'P1', 0);
    expect(layout.stalls.length).toBeGreaterThan(100);
    const links = layout.aisles.filter(a => a.kind === 'link');
    expect(links.length).toBeGreaterThan(0);
    expect(links.every(a => layout.edges.filter(e => e.includes(a.id)).length >= 2)).toBe(true);
    expect(layout.aisles.every(a => a.widthFt === GARAGE_AISLE_FT)).toBe(true);
    const narrow = connectedGarageLayout(slab(rect(0, 0, 60, 18)), 100, 'small', 0);
    expect(narrow.stalls.length).toBeGreaterThan(0);
    const capped = connectedGarageLayout(slab(rect(0, 0, 110, 75)), 42, 'P1', 0);
    expect(capped.stalls.length).toBe(42);
    expect(new Set(capped.stalls.map(s => s.id)).size).toBe(42);
  });

  it('does not place stalls or aisle midpoints inside a void', () => {
    const layout = connectedGarageLayout(slab(rect(0, 0, 110, 75), rect(40, 3, 30, 69)), 600, 'B1', -10);
    expect(layout.stalls.length).toBeGreaterThan(0);
    const [left, bottom] = p(40, 3);
    const [right, top] = p(70, 72);
    expect(layout.stalls.every(s => s.footprint!.every(([x, y]) => !(x! > left! && x! < right! && y! > bottom! && y! < top!)))).toBe(true);
    expect(layout.aisles.every(a => {
      const [f, t] = a.centerlineFt;
      if (!f || !t) return false;
      const q = { x: (f.x + t.x) / 2, y: (f.y + t.y) / 2 };
      return !(q.x > left! && q.x < right! && q.y > bottom! && q.y < top!);
    })).toBe(true);
  });

  it('fills the stored 553602 slab with a ramp and linked stalls on two levels', () => {
    const garage = (capture as { elements: Array<{ type: string; geometry: Polygon; properties: Record<string, unknown> }> })
      .elements.find(e => e.type === 'parking')!;
    const slabPoly = garage.geometry;
    const entries = garage.properties.garageEntries as number[][];
    const p1 = connectedGarageLayout(slabPoly, 9999, 'P1', 0, [], {
      entries,
      streetLevel: true,
      ramp: { riseFt: 10, lower: false, upper: true },
    });
    const b1 = connectedGarageLayout(slabPoly, 9999, 'B1', -10, [], {
      entries,
      ramp: { riseFt: 10, lower: true, upper: false },
    });
    expect((p1.capacity ?? p1.stalls.length) + (b1.capacity ?? b1.stalls.length)).toBeGreaterThanOrEqual(360);
    expect(p1.ramp).not.toBeNull();
    expect(b1.ramp).not.toBeNull();
    expect(p1.ramp!.landings.lower.coordinates[0]!.length).toBeGreaterThan(3);
    expect(p1.ramp!.landings.upper.coordinates[0]!.length).toBeGreaterThan(3);
    const p1Reach = reachableStalls(p1);
    const b1Reach = reachableStalls(b1);
    expect(p1Reach.size).toBe(p1.stalls.length);
    expect(b1Reach.size).toBe(b1.stalls.length);
    expect(p1.aisles.filter(a => a.kind === 'bay').length).toBeGreaterThan(1);
    expect(p1.aisles.length + b1.aisles.length).toBeGreaterThan(10);
  });
});