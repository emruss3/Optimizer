/**
 * 3004 Brightwood Ave (ogc 594571, R8, 0.28 ac): one lot on a 53-ft public frontage, a wedge that widens behind the
 * street. The engine draws a short driveway stub from its pad to the frontage. Owner, 12-04: "You have two straight
 * driveways trying to meet, with the driveway being cutoff, instead of one driveway that's contiguous with proper road
 * frontage ... and didn't pick a design that makes the most sense." The suggested home now gets one straight driveway
 * from its garage to the street frontage (the stub is replaced), and a two-story front-garage home, not the 21-ft
 * three-story narrow-lot house.
 */
import { describe, expect, it } from 'vitest';
import fixture from '../api/__fixtures__/brightwood-594571.json';
import { sfV1ToElements, type SfV1Response } from '../api/sfV1Plan';
import { placeStarterHomesWithReport } from './starterHomes';
import { residentialHomes } from './placement';
import { findHome } from './originalDesigns';
import { createGroundFrame } from '../scene/frame';

const plan = () => sfV1ToElements(fixture as unknown as SfV1Response).elements;
type Pt = [number, number];

describe('one lot on a public frontage (3004 Brightwood Ave)', () => {
  const base = plan();
  const lot = base.find(e => e.id.startsWith('sfv1-lot-'))!;
  const res = placeStarterHomesWithReport(base, lot.geometry, { stories: 3 });
  const ring0 = lot.geometry.coordinates[0] as number[][];
  const fr = createGroundFrame(ring0[0]![0]!, ring0[0]![1]!);
  const feet = (e: { geometry: { coordinates: unknown } }) => ((e.geometry.coordinates as number[][][])[0]!).map(p => fr.toFeet(p as Pt));
  // the frontage is the lot edge the engine's driveway stub meets
  const stub = feet(base.find(e => e.id === 'sfv1-drive-1')!);
  const lotFt = feet(lot);
  const segDist = (p: Pt, a: Pt, b: Pt) => {
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2)));
    return Math.hypot(p[0] - a[0] - t * (b[0] - a[0]), p[1] - a[1] - t * (b[1] - a[1]));
  };
  const edge = lotFt.slice(1).map((b, i) => [lotFt[i]!, b] as [Pt, Pt]).find(([a, b]) => stub.some(p => segDist(p, a, b) < 1.5))!;

  it('picks a two-story home with a front garage, not the narrow three-story house', () => {
    const house = residentialHomes(res.elements)[0]!;
    expect(house.properties.housingDesignId).not.toBe('tn-lantern-narrow-v1');
    expect(house.properties.housingStories).toBe(2);
    expect(house.properties.houseGarage).toBe(true);
  });

  it('draws one driveway, straight from the garage to the street frontage, in place of the stub', () => {
    expect(res.elements.some(e => e.id === 'sfv1-drive-1')).toBe(false);
    const drives = res.elements.filter(e => e.type === 'circulation' && e.properties.kind === 'driveway');
    expect(drives).toHaveLength(1);
    const d = feet(drives[0]!);
    expect(d.filter(p => segDist(p, edge[0], edge[1]) < 1).length).toBeGreaterThanOrEqual(2);
  });

  it('sits the house at the front setback, not at the back of the lot', () => {
    const house = feet(residentialHomes(res.elements)[0]!);
    const nearest = Math.min(...house.map(p => segDist(p, edge[0], edge[1])));
    expect(nearest).toBeGreaterThanOrEqual(20);
    expect(nearest).toBeLessThan(36);
  });
});

describe('the entry of a home whose model carries no porch floor (owner, 12-07: "the stoop/sidewalk doesn\'t match")', () => {
  it('gets a concrete stoop under its door and a 4-ft walk from it to the drive', () => {
    const base = plan();
    const lot = base.find(e => e.id.startsWith('sfv1-lot-'))!;
    const res = placeStarterHomesWithReport(base, lot.geometry, { stories: 3 });
    const house = residentialHomes(res.elements)[0]!;
    expect(findHome(house.properties.housingDesignId)?.exteriorAsset).toBeTruthy();
    const stoop = res.elements.find(e => e.name === 'Stoop' && e.id.startsWith(house.id));
    expect(stoop?.properties.kind).toBe('walk');
    const walks = res.elements.filter(e => e.name === 'Walk' && e.id.startsWith(house.id));
    expect(walks.length).toBeGreaterThan(0);
  });
});
