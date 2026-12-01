import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  LANES_IDS,
  LANES_PHASE1_UNITS,
  LANES_G2_MISSING,
  LANES_PROJECT_DESIGN_IDS,
  isLanesParcel,
  lanesProjectParcelIds,
  lanesProjectParcelsComplete,
  lanesUnitByFid,
  lanesUnitByIndex,
} from './lanesParcels';
import {
  assertProjectPlanParcelsPopulated,
  LANES_PARCEL_TABLE_INCOMPLETE,
  projectPlansFor,
  PROJECT_PLAN_LINKS,
} from './projectPlans';

const sitePath = resolve(__dirname, '../../../../qa/sites/the-lanes/site.json');
const envPath = resolve(__dirname, '../../../../qa/sites/the-lanes/phase1-envelopes.json');

describe('single-source The Lanes fids (Eric #282: re-plat must not empty My Plans)', () => {
  const site = JSON.parse(readFileSync(sitePath, 'utf8')) as {
    masterParcel: { ogcFid: number; parcelNumber: string };
    commonElement: { ogcFid: number; parcelNumber: string };
    units: Array<{ index: number; ogcFid?: number; parcelNumber?: string; type: string; phase: number; address: string }>;
  };
  const envelopes = JSON.parse(readFileSync(envPath, 'utf8')) as {
    units: Array<{ index: number; ogcFid: number; parcelNumber: string; type: string; address: string }>;
  };

  it('derives master/common/Phase 1 from site.json only', () => {
    expect(LANES_IDS.masterFid).toBe(site.masterParcel.ogcFid);
    expect(LANES_IDS.commonFid).toBe(site.commonElement.ogcFid);
    expect(LANES_IDS.masterFid).toBe(661807);
    expect(LANES_IDS.commonFid).toBe(550729);
    expect(LANES_PHASE1_UNITS).toHaveLength(20);
  });

  it('matches phase1-envelopes.json unit fids and types (lock against silent drift)', () => {
    const fromSite = LANES_PHASE1_UNITS.map((u) => [u.unitIndex, u.ogcFid, u.parcelNumber, u.recordedType]);
    const fromEnv = [...envelopes.units]
      .sort((a, b) => a.index - b.index)
      .map((u) => [u.index, u.ogcFid, u.parcelNumber, u.type]);
    expect(fromSite).toEqual(fromEnv);
  });

  it('keeps My Plans populated for parent and every child unit', () => {
    const ids = lanesProjectParcelIds();
    expect(ids).toHaveLength(22);
    expect(lanesProjectParcelsComplete(ids)).toBe(true);
    expect(LANES_PARCEL_TABLE_INCOMPLETE).toBe(false);
    expect(projectPlansFor(LANES_IDS.masterFid)?.designIds).toEqual(LANES_PROJECT_DESIGN_IDS);
    expect(projectPlansFor(LANES_IDS.commonFid)?.designIds).toEqual(LANES_PROJECT_DESIGN_IDS);
    for (const u of LANES_PHASE1_UNITS) {
      expect(projectPlansFor(u.ogcFid)?.project.projectId).toBe('the-lanes-2500-w-heiman');
      expect(isLanesParcel({ ogc_fid: u.ogcFid })).toBe(true);
      expect(isLanesParcel({ parcelnumb: u.parcelNumber })).toBe(true);
    }
    expect(lanesUnitByIndex(37)?.ogcFid).toBe(670578);
    expect(lanesUnitByFid(701235)?.unitIndex).toBe(41);
  });

  it('refuses an empty or partial Lanes project link in vitest (no module-load throw)', () => {
    // Runtime path must stay import-safe for SiteWorkspace; hard failure is here.
    expect(() => assertProjectPlanParcelsPopulated()).not.toThrow();
    expect(lanesProjectParcelsComplete([])).toBe(false);
    expect(lanesProjectParcelsComplete(['1', '2'])).toBe(false);
    expect(() =>
      assertProjectPlanParcelsPopulated([
        {
          projectId: 'the-lanes-2500-w-heiman',
          name: 'broken',
          parcels: [],
          designIds: [],
          missing: null,
          provenance: 'test',
        },
      ]),
    ).toThrow(/expected ≥22/);
    expect(PROJECT_PLAN_LINKS[0]!.parcels.length).toBeGreaterThanOrEqual(22);
  });

  it('imports projectPlans without throwing (SiteWorkspace module-load safety)', async () => {
    await expect(import('./projectPlans')).resolves.toMatchObject({
      LANES_PARCEL_TABLE_INCOMPLETE: false,
      assertProjectPlanParcelsPopulated: expect.any(Function),
    });
  });

  it('names exact G2 sheet/SP gaps (no silent SP compliance)', () => {
    expect(LANES_G2_MISSING.some((g) => /2022SP-062-001/.test(g.item))).toBe(true);
    expect(LANES_G2_MISSING.some((g) => /A, C, D, G, H/.test(g.item))).toBe(true);
    expect(PROJECT_PLAN_LINKS[0]!.missing).toMatch(/2022SP-062-001/);
  });
});
