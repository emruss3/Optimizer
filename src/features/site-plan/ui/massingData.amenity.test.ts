import { describe, expect, it } from 'vitest';
import type { Element } from '../../../engine/types';
import { pointInPolygon } from '../scene/frame';
import { buildMassingData } from './massingData';

const rect = (x: number, y: number, w: number, h: number) =>
  [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]];
const element = (id: string, name: string, coordinates: number[][][], properties: Element['properties'], type: Element['type'] = 'building'): Element => ({
  id, name, type, geometry: { type: 'Polygon', coordinates }, properties,
  metadata: { createdAt: '', updatedAt: '', source: 'ai-generated' },
});
const pool = (r = [rect(0, 0, 25, 19)]) => element('pool', 'Pool deck', r, { use: 'amenity', outdoor: true });
const club = element('club', 'Clubhouse', [rect(27, 0, 25, 19)], { use: 'amenity', floors: 1 });
const baseZ = (s: { polygon: number[][][] }) => s.polygon[0]![0]![2]!;

describe('shared 3D amenity model', () => {
  it('shows water through a real opening in both deck and coping, with enclosed clubhouse glazing', () => {
    const data = buildMassingData([pool(), club], { frontEdges: [[[0, -4], [52, -4]]] });
    const water = data.slabs.find(s => s.id === 'pool' && s.surface === 'pool-water')!;
    const deck = data.slabs.find(s => s.id === 'pool' && s.surface === 'pool-deck')!;
    const coping = data.slabs.find(s => s.id === 'pool' && s.surface === 'concrete')!;
    const [a, , c] = water.polygon[0]!;
    const x = (a![0]! + c![0]!) / 2, y = (a![1]! + c![1]!) / 2;
    expect(pointInPolygon(x, y, water.polygon)).toBe(true);
    expect(pointInPolygon(x, y, deck.polygon)).toBe(false);
    expect(pointInPolygon(x, y, coping.polygon)).toBe(false);
    expect(data.polygons.find(p => p.id === 'pool')?.siteSurface).toBe(true);
    expect(data.slabs.filter(s => s.id === 'pool' && s.surface === 'metalwork' && baseZ(s) > 1.2).length).toBeGreaterThan(0);
    expect(data.windows.filter(w => w.id === 'pool')).toHaveLength(0);
    const glass = data.windows.filter(w => w.id === 'club' && w.clear);
    expect(glass.length).toBeGreaterThan(8);
    // Pool and entry doors create full-height openings on two different faces.
    const doors = glass.filter(w => Math.min(...w.polygon.map(p => p[2]!)) < 0.20);
    expect(doors.some(w => w.polygon.every(p => p[0]! < data.toLocal([27.3, 0])[0]!))).toBe(true);
    expect(doors.some(w => w.polygon.every(p => p[1]! < data.toLocal([0, 0.3])[1]!))).toBe(true);
  });

  it('fits the basin and furnishings inside a rotated, concave footprint, away from holes', () => {
    const rotate = ([x, y]: number[]) => [x! * 0.8 - y! * 0.6, x! * 0.6 + y! * 0.8];
    const p = pool([[[0, 0], [34, 0], [34, 22], [21, 22], [21, 17], [0, 17], [0, 0]].map(rotate), rect(2, 5, 3, 3).map(rotate)]);
    const data = buildMassingData([p]);
    const pad = data.polygons.find(p => p.id === 'pool')!.polygon;
    const inside = (v: number[]) => pointInPolygon(v[0]!, v[1]!, pad);
    expect(data.slabs.some(s => s.surface === 'pool-water')).toBe(true);
    for (const s of data.slabs.filter(s => s.surface !== 'pool-deck')) expect(s.polygon.flat().every(inside)).toBe(true);
    for (const f of data.roofs) expect(f.polygon.every(inside)).toBe(true);
  });

  it('keeps generic decks and unbuildably narrow pool reservations dry and open', () => {
    const generic = element('deck', 'Terrace', [rect(0, 8, 22, 20)], { use: 'amenity', outdoor: true });
    const data = buildMassingData([pool([rect(0, 0, 24, 2)]), generic]);
    expect(data.slabs.map(s => s.surface)).toEqual(['pool-deck', 'pool-deck']);
    expect(data.windows).toHaveLength(0);
    expect(data.roofs).toHaveLength(0);
  });

  it('raises an on-podium pool as a kit, never a ground-level or partial-edge pool', () => {
    const garage = element('garage', 'Garage', [rect(0, 0, 60, 40)], { structured: true, levels: 1 }, 'parking');
    const court = element('court', 'Deck courtyard', [rect(1, 1, 58, 37)], {}, 'greenspace');
    for (const [x, elevated] of [[2, true], [-2, false]] as const) {
      const data = buildMassingData([garage, court, pool([rect(x, 2, 25, 19)])]);
      const water = data.slabs.find(s => s.surface === 'pool-water')!;
      const deck = data.slabs.find(s => s.id === 'pool' && s.surface === 'pool-deck')!;
      expect(baseZ(water)).toEqual(baseZ(deck));
      expect(baseZ(water) > 1).toBe(elevated);
      if (elevated) {
        const [cx, cy] = data.toLocal([x + 12.5, 11.5]);
        const landscape = data.slabs.filter(s => s.surface === 'grass');
        expect(landscape.length).toBeGreaterThan(0);
        expect(landscape.some(s => pointInPolygon(cx!, cy!, s.polygon))).toBe(false);
      }
    }
  });

  it.each(['infill', 'modern'] as const)('articulates the in-building amenity in the host only (%s)', style => {
    const host = element('host', 'Apartments', [rect(0, 0, 28, 13)], { use: 'residential', floors: 4, units: 42 });
    const plain = buildMassingData([host], { style });
    const hosted = buildMassingData([{ ...host, properties: { ...host.properties, groundFloorUse: 'amenity' } }], { style });
    expect(hosted.polygons).toEqual(plain.polygons);
    expect(hosted.slabs.every(s => s.id === host.id)).toBe(true);
    expect(hosted.windows).not.toEqual(plain.windows);
    expect(hosted.windows.filter(w => w.polygon[0]![2]! > 4.3)).toEqual(plain.windows.filter(w => w.polygon[0]![2]! > 4.3));
  });
});

describe('stall stripes paint only stalls you can see (owner, 12-02: stripes in the courtyard)', () => {
  it('a structured garage paints no stripes or cars on the ground; a surface lot with the same count still does', () => {
    const garage = element('garage', 'Garage', [rect(0, 0, 60, 12)], { structured: true, levels: 1, parkingSpaces: 44 }, 'parking');
    const lot = element('lot', 'Parking', [rect(0, 0, 60, 12)], { parkingSpaces: 44 }, 'parking');
    const g = buildMassingData([garage], {});
    expect(g.stripes).toHaveLength(0);
    expect(g.cars.filter(c => c.id.startsWith('car-garage'))).toHaveLength(0);
    expect(buildMassingData([lot], {}).stripes.length).toBeGreaterThan(0);
  });
});
