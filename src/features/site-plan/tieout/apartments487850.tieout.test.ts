/**
 * Tie-out, apartments: 1011 21st Ave N (fid 487850, MUG, 1.84 ac), the draft the owner looked at on live build 1d79fa5
 * ("Check this. Nothing is lining up.", 2026-12-11). The fixture is the live page's own responses (plan, max buildout,
 * district caps, pricing), recorded on that build: docs/audit/2026-12-11/p487850 has the capture index.
 *
 * What it holds: every view that states this plan's homes states the plan's 127; the header states one maximum for the
 * homes and one for the floor area, on one basis; neither maximum sits below the plan (it read "Units 127 / 73 max" and
 * "SF 111,127 / 113,150 max", both the surface-parking buildout, where the code requires no parking and FAR 3 allows
 * 240,239 GSF); the plates' shortfall is named in full; the plan basis carries no raw JSON; the yield reads one figure.
 */
import { describe, expect, it } from 'vitest';
import type { Polygon, MultiPolygon } from 'geojson';
import capture from './__fixtures__/p487850/capture.json';
import { tie } from './rows';
import { seedFamilyPlanToElements, type SeedFamilyResponse } from '../api/generateMfPlan';
import { frontageLinesInPlanFrame } from '../api/accessFinding';
import type { ParcelFrontage } from '../api/parcelFrontage';
import { mfCountLimitsOf, mfCountLimitLine } from '../api/countLimits';
import { captureBasisParts, normalizeMaxBuildout } from '../api/maxBuildout';
import type { ZoningUnitCaps } from '../api/zoningCaps';
import { impactRows } from '../api/financialImpact';
import type { FinancialsResult } from '../api/planFinancials';
import { readablePlanBasis } from '../api/planBasisText';
import { buildDrawingScene } from '../scene/buildScene';
import { floorScheduleCheck, homeCountReading } from '../render3d/floorSchedule';
import { ringIn3857 } from '../ui/parcelRing';
import { apartmentCeilings } from '../ui/overviewLimits';

const c = capture as unknown as {
  parcel: { ogc_fid: number; zoning: string; deeded_acres: number; geometry: unknown };
  engine: SeedFamilyResponse & { units?: number; plan_basis?: string; metrics: Record<string, unknown> };
  max_buildout: unknown;
  zoning_caps: ZoningUnitCaps;
  financials: FinancialsResult & { units?: number };
  frontage: unknown;
};

const HOMES = 127;
const PLAN_GSF = 111127;
const parcelRing = ringIn3857(c.parcel.geometry as Polygon | MultiPolygon)!;
const mapped = seedFamilyPlanToElements(c.engine, { parcelRing, frontageLines: frontageLinesInPlanFrame(c.frontage as ParcelFrontage) });
const metrics = mapped.metrics!;
const limits = mfCountLimitsOf(c.engine);
const maxBuildout = normalizeMaxBuildout(c.max_buildout);
const scene = buildDrawingScene({
  parcelId: c.parcel.ogc_fid, schemeId: 'tieout', elements: mapped.elements, parcelGeometry: c.parcel.geometry as Polygon, envelope: null, context: null,
  schedule: { units: metrics.totalUnits ?? null, stalls: metrics.stallsDrawn ?? metrics.stallsProvided ?? null, status: metrics.parkingStatus ?? null },
  generator: (c.engine as { generator_version?: string }).generator_version ?? null,
})!;
const fit = floorScheduleCheck(scene)!;
const reading = homeCountReading(fit, metrics.totalUnits ?? 0);
const ceilings = apartmentCeilings({
  units: metrics.totalUnits ?? 0, planGsf: metrics.totalBuiltSF, parkingStrategy: metrics.parkingStrategy, maxBuildout, countLimits: limits,
  caps: c.zoning_caps, entitlementMaxUnits: maxBuildout?.entitlement_capacity?.max_units ?? null, densityDuAc: null, acres: c.parcel.deeded_acres, zoning: c.parcel.zoning,
});
const total = (mix: Record<string, number>) => Object.values(mix).reduce((a, b) => a + b, 0);
const unitProgram = c.engine.metrics.unit_program as { units: number; unit_mix: Record<string, number> };

describe('tie-out: apartments, 1011 21st Ave N (487850), the draft on live build 1d79fa5', () => {
  it('replays the recorded plan: 127 homes, 111,127 GSF, two buildings', () => {
    expect(metrics.totalUnits).toBe(HOMES);
    expect(metrics.totalBuiltSF).toBe(PLAN_GSF);
    expect(scene.buildings.filter(b => b.use === 'apartments')).toHaveLength(2);
  });

  tie('homes', () => ({
    'header (plan summary)': metrics.totalUnits,
    'engine plan answer': c.engine.metrics.units,
    'engine unit program': unitProgram.units,
    'what limits the count (engine)': limits?.homes,
    'unit schedule (mix)': total(unitProgram.unit_mix),
    'drawing (homes on the buildings)': scene.buildings.reduce((t, b) => t + (b.units?.value ?? 0), 0),
    'Concept fit / apartment test fit / Financials note': reading.homes,
    'pricing answer': c.financials.units,
  }), { atLeast: HOMES });

  // one maximum for the homes and one for the floor area, on one basis: the floor-area ceiling with no parking land,
  // since the code requires no parking here. The homes' maximum is that ceiling over this plan's floor area per home.
  tie('the floor-area maximum, GSF', () => ({
    'header (SF max)': ceilings.floorArea.capture?.denominatorGsf,
    'plan basis line': Number(/^([\d,]+) GSF/.exec(captureBasisParts(ceilings.floorArea.capture!)[0] ?? '')?.[1]?.replace(/,/g, '')),
    'max buildout ceiling with no parking land': maxBuildout?.structured_parking_ceiling?.gsf,
  }));
  tie('the homes maximum', () => ({
    'header (Units max)': ceilings.units.max,
    'floor-area maximum ÷ GSF per home in this plan': Math.floor(ceilings.floorArea.capture!.denominatorGsf / (PLAN_GSF / HOMES)),
  }));

  it('states no maximum below the plan, and says what the maximum is', () => {
    expect(ceilings.units.max!).toBeGreaterThanOrEqual(HOMES);
    expect(ceilings.floorArea.capture!.denominatorGsf).toBeGreaterThanOrEqual(PLAN_GSF);
    expect(ceilings.floorArea.capture!.label).toBe('floor-area ceiling');
    expect(ceilings.units.detail).toContain('the code requires no parking here (Urban Zoning Overlay)');
    expect(ceilings.floorArea.detail).toContain('the code requires no parking here (Urban Zoning Overlay)');
    // the surface-parking bound rides along as a named comparison, not as the maximum
    expect(captureBasisParts(ceilings.floorArea.capture!)).toEqual([
      '240,240 GSF floor-area ceiling', '46% capture', 'surface-parking bound 113,150 GSF (98%: the code requires no parking here)',
    ]);
    // the code's own floor-area limit is FAR 3 × 80,080 sf: the ceiling is that, within a square foot of rounding
    expect(Math.abs(ceilings.floorArea.capture!.denominatorGsf - (maxBuildout?.entitlement_capacity?.max_gfa_sqft ?? 0))).toBeLessThanOrEqual(1);
    expect(ceilings.units.max).toBe(274);
  });

  it('says what limits the count: building area, not parking', () => {
    expect(mfCountLimitLine(limits!, HOMES)).toBe('127 homes, limited by building area. Parking does not limit homes here: the code requires none (Urban Zoning Overlay). 48 more homes than a market parking target would allow.');
  });

  it('names the whole of the plates\' shortfall and keeps the count (MAX-3)', () => {
    expect(fit.scheduled).toBe(HOMES);
    expect(reading.homes).toBe(HOMES);
    expect(reading.drawn).toBeLessThanOrEqual(HOMES);
    // each building's drawn against scheduled is named, so the gaps add up to the shortfall
    const named = [...reading.sentence.matchAll(/([A-Z]) draws (\d+) of (\d+)/g)].reduce((t, m) => t + Number(m[3]) - Number(m[2]), 0);
    expect(reading.short === 0 || named === reading.short).toBe(true);
    expect(reading.sentence.endsWith(`The count stays at ${HOMES}.`)).toBe(true);
    expect(reading.sentence).toBe('127 homes. The plates draw 121. By building: A draws 55 of 64, B draws 66 of 63. Ground-floor rooms take 5 homes: '
      + '4 Resident amenity and 1 Leasing office. A, floor 1, draws 5 of 11. The count stays at 127.');
  });

  it('prints the plan basis without raw JSON or unformatted figures', () => {
    expect(c.engine.plan_basis).toContain('plan feedback: {}');
    const shown = readablePlanBasis(c.engine.plan_basis)!;
    expect(shown).not.toMatch(/[{}[\]]/);
    expect(shown).not.toMatch(/\b\d{5,}\b/);
    expect(shown).not.toMatch(/_/);
    expect(shown).toBe('Achieved 111,127 GSF (100.0%) with 2 building(s), 6 stories, 110/108 stalls; clamp parking land; access connected.');
    expect(mapped.basis).toBe(shown);
  });

  it('reads one yield on cost: the card prints what the KPI strip prints', () => {
    const yoc = c.financials.yield_and_coverage?.stabilized_yield_on_cost ?? NaN;
    const kpi = `${(yoc * 100).toFixed(2)}%`;
    expect(impactRows(c.financials, null).find(r => r.key === 'yoc')?.current).toBe(kpi);
  });
});
