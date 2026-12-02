import { describe, it, expect } from 'vitest';
import { seedFamilyPlanToElements, type SeedFamilyResponse } from '../api/generateMfPlan';
import { buildMassingData } from './massingData';

// 1023 21st Ave N (ogc_fid 553602), podium_v1 as the engine answered on 2026-12-01 after podium-courts-2: the wings
// wrap an open pocket the coverage cut left, now returned as a courtyard at grade (owner: "Fix the 3D gap between the wings")
const G = (coords: number[][][]) => ({ type: 'Polygon' as const, coordinates: coords });
const RESP = {
  parcel_ogc_fid: 553602, typology: 'multifamily', seed: 1, generator_version: 'podium_v1',
  plan_basis: '190911 GSF podium plan @ 6 st (5 over 1 podium) · 175 units @ ~960 GSF · generator: podium_v1',
  buildings: [{ structure_id: 1, role: 'residential_over_podium', stories: 6, residential_levels: 5, podium_levels: 1, over_garage: true, footprint_sqft: 38182, gsf: 190911,
    geom_2274: G([[[1729255.5, 668539], [1729233, 668681.5], [1729280.5, 668687], [1729404, 668705], [1729559.5, 668726.5], [1729570, 668659], [1729600.5, 668478], [1729607, 668440], [1729452, 668418], [1729335, 668400], [1729287, 668393], [1729278.5, 668404.5], [1729266, 668479], [1729361.5, 668493], [1729504.5, 668514.5], [1729486, 668627], [1729334.5, 668605.5], [1729346, 668534], [1729259, 668520], [1729255.5, 668539]],
      [[1729257.5, 668663], [1729276.5, 668544.5], [1729321.5, 668551.5], [1729310, 668624], [1729503.5, 668651.5], [1729529.5, 668496.5], [1729291, 668461.5], [1729298.5, 668416.5], [1729582, 668458], [1729541.5, 668702.5], [1729284, 668666], [1729257.5, 668663]]]) }],
  greens: [
    { role: 'podium_deck_courtyard', area_sqft: 36610, geom_2274: G([[[1729283, 668666], [1729541.5, 668702.5], [1729582, 668458], [1729298.5, 668416.5], [1729291, 668461.5], [1729529.5, 668496.5], [1729503.5, 668651.5], [1729310, 668624], [1729321.5, 668551.5], [1729276.5, 668544.5], [1729257.5, 668663], [1729283, 668666]]]) },
    { role: 'at_grade_courtyard', area_sqft: 21287, geom_2274: G([[[1729266, 668479], [1729259.5, 668520], [1729346, 668534], [1729334.5, 668605.5], [1729486, 668627], [1729504.5, 668514.5], [1729361.5, 668493], [1729266, 668479]]]) },
  ],
  drives: [{ role: 'garage_entry', geom_2274: G([[[1729287, 668393], [1729311, 668396.5], [1729314, 668377], [1729290, 668373], [1729287, 668393]]]) }],
  parking: { bays: [], structured: true, stalls: 243, strategy: 'podium_garage', levels_below_grade: 1, stalls_per_level: 202, ground_level_stalls: 151 },
  metrics: { gsf: 190911, units: 175, stalls: 243, stories: 6 },
  flags: ['podium_cut_to_building_coverage_from_rear', 'podium_wraps_at_grade_courtyard'],
} as unknown as SeedFamilyResponse;

describe('the open pocket a podium wraps is a courtyard at grade in 3D, not a gap', () => {
  const { elements } = seedFamilyPlanToElements(RESP);
  const data = buildMassingData(elements);
  it('maps both courts by role', () => {
    expect(elements.find(e => e.name === 'Podium deck courtyard')?.type).toBe('greenspace');
    expect(elements.find(e => e.name === 'Courtyard at grade')?.properties?.atGrade).toBe(true);
  });
  it('draws the deck court on the deck and the pocket at grade, never as garage deck', () => {
    const deckGreens = data.slabs.filter(s => s.surface === 'grass' && (s.polygon[0]?.[0]?.[2] ?? 0) > 1);
    expect(deckGreens.map(s => s.label)).toContain('Podium deck courtyard');
    expect(deckGreens.map(s => s.label)).not.toContain('Courtyard at grade');
    const court = elements.find(e => e.name === 'Courtyard at grade')!;
    expect(data.polygons.some(p => p.id === court.id)).toBe(true);
  });

  it('draws the garage door where the engine puts the entry, even when the garage has its own ramps (owner, 12-01)', () => {
    const garage = elements.find(e => e.id === 'mfgen-garage');
    expect((garage?.properties?.garageEntries as unknown[] | undefined)?.length).toBeGreaterThan(0);
    const door = data.slabs.filter(s => s.label === 'Garage entry');
    expect(door.length).toBeGreaterThanOrEqual(4); // the opening and its concrete frame
  });
});

describe('the deck court never shares a surface with the deck concrete (owner, 12-02: stripes in the courtyard)', () => {
  const { elements } = seedFamilyPlanToElements(RESP);
  const data = buildMassingData(elements);
  const top = (s: { polygon: number[][][]; elevation: number }) => (s.polygon[0]?.[0]?.[2] ?? 0) + s.elevation;
  it('the court stands clear above the deck top, and the deck concrete has the court cut out of it', () => {
    const court = data.slabs.find(s => s.label === 'Podium deck courtyard')!;
    const deck = data.slabs.filter(s => s.id === 'mfgen-garage' && s.surface === 'concrete' && s.part === 'detail' && s.label !== 'Garage entry' && !String(s.label).startsWith('Garage ramp'));
    expect(deck.length).toBeGreaterThan(0);
    const deckTop = Math.max(...deck.map(top));
    expect(top(court) - deckTop).toBeGreaterThan(0.3);
    // a point in the middle of the court arm lies in the court and in no piece of the deck concrete
    const [x, y] = [(court.polygon[0]![0]![0]! + court.polygon[0]![1]![0]!) / 2, (court.polygon[0]![0]![1]! + court.polygon[0]![1]![1]!) / 2];
    const inRing = (px: number, py: number, ring: number[][]) => { let hit = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i]!, b = ring[j]!; if ((a[1]! > py) !== (b[1]! > py) && px < ((b[0]! - a[0]!) * (py - a[1]!)) / (b[1]! - a[1]!) + a[0]!) hit = !hit; } return hit; };
    const inPoly = (p: number[][][]) => inRing(x, y, p[0]!) && !p.slice(1).some(h => inRing(x, y, h));
    // nudge inward a little so the point is not on the edge
    expect(deck.some(s => inPoly(s.polygon))).toBe(false);
  });
});
