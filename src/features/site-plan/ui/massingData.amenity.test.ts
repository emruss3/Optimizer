import { describe, expect, it } from 'vitest';
import type { Element } from '../../../engine/types';
import { buildDrawingScene } from '../scene/buildScene';
import { assessPools, poolWaterSf } from './architecture/poolPlanning';
import { pointInPolygon, polygonArea } from '../scene/frame';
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

  it('raises the full pool kit on the podium but rejects a reservation crossing the garage', () => {
    const garage = element('garage', 'Garage', [rect(0, 0, 60, 40)], { structured: true, levels: 1 }, 'parking');
    const court = element('court', 'Deck courtyard', [rect(1, 1, 58, 37)], {}, 'greenspace');
    const elevated = buildMassingData([garage, court, pool([rect(2, 2, 25, 19)])]);
    const water = elevated.slabs.find(s => s.surface === 'pool-water')!;
    const deck = elevated.slabs.find(s => s.id === 'pool' && s.surface === 'pool-deck')!;
    expect(baseZ(water)).toEqual(baseZ(deck));
    expect(baseZ(water)).toBeCloseTo(14 * 0.3048);
    const [cx, cy] = elevated.toLocal([14.5, 11.5]);
    const landscape = elevated.slabs.filter(s => s.surface === 'grass');
    expect(landscape.length).toBeGreaterThan(0);
    expect(landscape.some(s => pointInPolygon(cx!, cy!, s.polygon))).toBe(false);

    const badPlan = [garage, court, pool([rect(-2, 2, 25, 19)])];
    expect(assessPools(badPlan)).toMatchObject([{ status: 'does-not-fit', support: 'unresolved', reason: expect.stringContaining('crosses the garage edge') }]);
    const rejected = buildMassingData(badPlan);
    expect(rejected.slabs.filter(s => s.id === 'pool')).toHaveLength(0);
    expect(rejected.polygons.filter(s => s.id === 'pool')).toHaveLength(0);
    expect(rejected.slabs.filter(s => s.surface === 'grass')).toHaveLength(1);
  });

  it('preserves a garage opening around a separately supported grade pool', () => {
    const p = pool([rect(30, 6, 24, 18)]);
    p.properties.poolLevel = 'grade';
    const garage = element('garage', 'Garage', [rect(0, 0, 90, 45), rect(26, 2, 33, 26)], { structured: true, levels: 1 }, 'parking');
    const data = buildMassingData([garage, p]);
    expect(assessPools([garage, p])[0]).toMatchObject({ status: 'included', support: 'grade' });
    const water = data.slabs.find(s => s.surface === 'pool-water')!;
    const draw = data.slabs.find(s => s.id === 'garage' && s.part === 'base')!;
    const [x, y] = data.toLocal([42, 15]);
    expect(baseZ(water)).toBe(0);
    expect(draw.polygon).toHaveLength(2);
    expect(pointInPolygon(x!, y!, draw.polygon)).toBe(false);
  });

  it('does not drop an explicitly elevated pool onto grade when the garage is missing', () => {
    const p = pool();
    p.properties.poolLevel = 'garage-deck';
    expect(assessPools([p])[0]).toMatchObject({ status: 'does-not-fit', support: 'unresolved' });
    expect(buildMassingData([p]).slabs).toHaveLength(0);
  });

  it('uses the compact furnished layout on a 60 × 30 ft reservation and agrees with 2D', () => {
    const elements = [pool([rect(0, 0, 60 * .3048, 30 * .3048)])];
    const assessment = assessPools(elements)[0]!;
    expect(assessment).toMatchObject({ status: 'included', support: 'grade', fit: { room: { seating: true } } });
    expect(poolWaterSf(assessment.fit!)).toBe(646);
    const data = buildMassingData(elements);
    const water = data.slabs.find(s => s.surface === 'pool-water')!;
    expect(Math.round(polygonArea(water.polygon) / .3048 ** 2)).toBe(646);
    expect(data.slabs.some(s => s.surface === 'metalwork' && baseZ(s) > 1.15)).toBe(true);
    const scene = buildDrawingScene({ elements, parcelId: 'wrap', schemeId: 'compact' });
    expect(scene?.pools).toMatchObject([{ waterSqFt: 646, furnished: true, status: 'included' }]);
  });

  it('labels a dry reservation as failed instead of claiming a pool', () => {
    const elements = [pool([rect(0, 0, 60 * .3048, 14 * .3048)])];
    const scene = buildDrawingScene({ elements, parcelId: 'tight', schemeId: 'narrow' });
    expect(scene?.features[0]?.label).toBe('Pool does not fit');
    expect(scene?.pools).toMatchObject([{ status: 'does-not-fit', waterSqFt: null }]);
    expect(buildMassingData(elements).polygons[0]?.label).toBe('Outdoor terrace · pool does not fit');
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
