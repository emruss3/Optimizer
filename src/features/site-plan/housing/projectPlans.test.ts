import { describe, expect, it } from 'vitest';
import { isProjectPlanParcel, PROJECT_PLAN_LINKS, projectPlansFor } from './projectPlans';
import {
  LANES_IDS,
  LANES_PHASE1_UNITS,
  lanesProjectParcelIds,
  lanesUnitByFid,
  lanesUnitByIndex,
} from './theLanesRoute';
import { WEST_HEIMAN_IDS } from './westHeimanDesigns';
import { LANES_PROJECT_DESIGN_IDS, lanesDesignForType } from './lanesParcels';
import { HOME_DESIGNS } from './originalDesigns';
import { isAuthoredDesignExactReady } from './catalogEvidence';

describe('canonical The Lanes project ↔ parcel linkage (P1)', () => {
  const link = PROJECT_PLAN_LINKS.find((l) => l.projectId === 'the-lanes-2500-w-heiman')!;

  it('lists master, common, and all 20 Phase 1 unit fids once', () => {
    const ids = lanesProjectParcelIds();
    expect(ids).toContain(String(LANES_IDS.masterFid));
    expect(ids).toContain(String(LANES_IDS.commonFid));
    expect(LANES_PHASE1_UNITS).toHaveLength(20);
    for (const u of LANES_PHASE1_UNITS) expect(ids).toContain(String(u.ogcFid));
    expect(new Set(ids).size).toBe(ids.length);
    expect(link.parcels).toEqual(ids);
  });

  it('resolves My Plans on the parent (master) parcel', () => {
    const hit = projectPlansFor(LANES_IDS.masterFid);
    expect(hit).not.toBeNull();
    expect(hit!.project.name).toMatch(/The Lanes/);
    expect(hit!.designIds).toEqual([...LANES_PROJECT_DESIGN_IDS]);
    expect(isProjectPlanParcel(661807)).toBe(true);
  });

  it('resolves My Plans on the common element and each Phase 1 child unit', () => {
    expect(projectPlansFor(LANES_IDS.commonFid)?.designIds).toEqual([...LANES_PROJECT_DESIGN_IDS]);
    for (const u of LANES_PHASE1_UNITS) {
      const hit = projectPlansFor(u.ogcFid);
      expect(hit?.project.projectId).toBe('the-lanes-2500-w-heiman');
      expect(hit?.designIds).toHaveLength(8);
      expect(hit?.designIds).toContain(lanesDesignForType(u.recordedType).designId);
    }
    expect(lanesUnitByIndex(37)?.ogcFid).toBe(670578);
    expect(projectPlansFor(670578)?.designIds).toContain(WEST_HEIMAN_IDS[0]);
  });

  it('links all eight distinct sourced studies and does not invent a shipped dimensioned plan', () => {
    const ids = LANES_PROJECT_DESIGN_IDS;
    expect(ids).toHaveLength(8);
    expect(new Set(ids).size).toBe(8);
    for (const id of ids) {
      expect(HOME_DESIGNS.some(d => d.id === id)).toBe(true);
      expect(isAuthoredDesignExactReady(id)).toBe(false);
    }
  });

  it('does not link numbered neighbours or unrelated parcels', () => {
    expect(projectPlansFor(661806)).toBeNull();
    expect(projectPlansFor(675423)).toBeNull();
    expect(projectPlansFor(682644)).toBeNull();
    expect(isProjectPlanParcel('1')).toBe(false);
  });

  it('keeps provenance and names missing sheets/SP — not missing parcels', () => {
    expect(link.missing).toMatch(/2022SP-062-001/);
    expect(link.missing).toMatch(/[Dd]imensioned/);
    expect(link.missing).not.toMatch(/parent and phase parcel numbers/);
    expect(link.provenance).toMatch(/site\.json/);
    expect(link.provenance).toMatch(/phase1-envelopes/);
  });

  it('binds B/E/F catalogue types to known Phase 1 unit indexes', () => {
    const byType = Object.fromEntries(
      LANES_PHASE1_UNITS.map((u) => [u.unitIndex, u.recordedType]),
    ) as Record<number, string>;
    expect(byType[41]).toBe('B');
    expect(byType[40]).toBe('E');
    expect(byType[39]).toBe('F');
    expect(byType[37]).toBe('D');
    expect(lanesUnitByFid(701235)?.unitIndex).toBe(41);
  });
});
