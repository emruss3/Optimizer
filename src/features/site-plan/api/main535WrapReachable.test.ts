import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { seedFamilyPlanToElements, parcelRingInCanvasMeters, type SeedFamilyResponse } from './generateMfPlan';
import { mfAccessSummary } from './mfAccess';
import { parkingCounts, parkingSupplyParts } from '../ui/parkingCounts';
import { assessPools } from '../ui/architecture/poolPlanning';
import type { Polygon, MultiPolygon } from 'geojson';

const here = dirname(fileURLToPath(import.meta.url));
const LIVE = JSON.parse(readFileSync(join(here, 'fixtures/main-535-wrap-seed2.json'), 'utf8')) as SeedFamilyResponse;
const PARCEL = JSON.parse(readFileSync(join(here, 'fixtures/main-535-parcel-3857.json'), 'utf8')) as Polygon | MultiPolygon;

describe('535 Main live wrap — curb→portal→ramp→stall (G3 gap)', () => {
  it('skewed wrap: rear/side portals via real drives → reachable > 0, not plate-fiat', () => {
    const parcelRing = parcelRingInCanvasMeters(PARCEL);
    expect(parcelRing?.length).toBeGreaterThanOrEqual(4);

    const { elements, metrics, parkingFacility, flags } = seedFamilyPlanToElements(LIVE, { parcelRing });
    expect(flags).toContain('parking_facility_operable');
    expect(flags).not.toContain('parking_facility_curb_assumed');
    expect(flags).toContain('pool_deck_large_courtyard_fit');
    const pool = elements.find(e => e.properties?.outdoorUse === 'pool');
    expect(pool?.properties?.areaSqFt).toBe(3892);
    const lawn = elements.find(e => e.type === 'greenspace');
    expect(Number(lawn?.properties?.areaSqFt) + Number(pool?.properties?.areaSqFt)).toBe(31194);
    expect(assessPools(elements)[0]).toMatchObject({ support: 'garage-deck', status: 'included', fit: { room: { near: 3.45, far: 3.45 } } });

    expect(parkingFacility).not.toBeNull();
    expect(parkingFacility!.schematic).toBe(false);
    expect(parkingFacility!.accessPoints.some(a => a.kind === 'portal')).toBe(true);
    expect(parkingFacility!.accessPoints.some(a => a.kind === 'curb' && !a.assumed)).toBe(true);
    expect(parkingFacility!.ramps.every(r => r.lowerLandingFt && r.upperLandingFt)).toBe(true);
    expect(parkingFacility!.counts.placed).toBeGreaterThan(0);
    expect(parkingFacility!.counts.reachable).not.toBeNull();
    expect(parkingFacility!.counts.reachable!).toBeGreaterThan(0);
    expect(parkingFacility!.counts.reachable!).toBeLessThanOrEqual(parkingFacility!.counts.placed!);
    expect(parkingFacility!.drivingGraph.reachableStallIds.length).toBe(parkingFacility!.counts.reachable);

    const curb = parkingFacility!.accessPoints.find(a => a.kind === 'curb')!;
    const portals = parkingFacility!.accessPoints.filter(a => a.kind === 'portal');
    const groundAisle = parkingFacility!.aisles.find(a => a.levelId === parkingFacility!.levels[0]?.id);
    expect(groundAisle).toBeTruthy();

    // At least one portal is curb-linked through a real drive (not every portal by fiat).
    const curbLinked = portals.filter(p =>
      parkingFacility!.drivingGraph.edges.some(([a, b]) =>
        (a === curb.id && b === p.id) || (b === curb.id && a === p.id)));
    expect(curbLinked.length).toBeGreaterThan(0);
    // Every curb-linked portal must also reach the skew-aware aisle (measured, not plate-assumed).
    for (const p of curbLinked) {
      expect(parkingFacility!.drivingGraph.edges.some(([a, b]) =>
        (a === p.id && b === groundAisle!.id) || (b === p.id && a === groundAisle!.id))).toBe(true);
    }

    const mf = mfAccessSummary(elements, parcelRing);
    expect(mf.curb).toBe(true);
    expect(mf.served).toBe(mf.bays);

    expect(metrics?.stallsStructured).toBe(252);
    expect(metrics?.stallsReachable).toBe(parkingFacility!.counts.reachable);
    expect(metrics?.stallsReachable).toBeGreaterThan(0);

    const parts = parkingSupplyParts(parkingCounts(metrics));
    expect(parts.some(p => /in a garage/.test(p))).toBe(true);
    expect(parts.some(p => /^0 reachable from the street$/.test(p))).toBe(false);
    expect(parts.some(p => /\d+ reachable from the street/.test(p))).toBe(true);
  });

  it('keeps the original reservation below the large-complex sizing threshold', () => {
    const smaller = { ...LIVE, metrics: { ...LIVE.metrics, units: 119 } };
    const { elements, flags } = seedFamilyPlanToElements(smaller, { parcelRing: parcelRingInCanvasMeters(PARCEL) });
    expect(flags).not.toContain('pool_deck_large_courtyard_fit');
    expect(elements.find(e => e.properties?.outdoorUse === 'pool')?.properties?.areaSqFt).toBe(1800);
  });
});
