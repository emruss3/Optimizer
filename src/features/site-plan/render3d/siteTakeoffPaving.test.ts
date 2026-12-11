/** Site audit 12-10, tie-out finding 4 (owner: "They should all tie out together"): on 1023 21st Ave N the pro forma was
 *  sent 75,649 sq ft of paving on a 2.89-acre site with a 61,211 sq ft building. Nearly all of it was the podium garage's
 *  own plate, under the apartments and under the courtyard on its deck; the pavement outside is the garage entry. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import type { LineString, MultiPolygon, Polygon } from 'geojson';
import podium from './__fixtures__/21st-ave-n-553602-podium.json';
import { feature4326To3857 } from '../../../utils/reproject';
import { frontageLinesInPlanFrame } from '../api/accessFinding';
import { seedFamilyPlanToElements, type SeedFamilyResponse } from '../api/generateMfPlan';
import type { ParcelFrontage } from '../api/parcelFrontage';
import type { ParcelTopo } from '../api/parcelTopo';
import { polygonArea } from '../scene/frame';
import { buildMassingData, type MassingData } from '../ui/massingData';
import { ringIn3857 } from '../ui/parcelRing';
import { financialsPlan } from '../api/planFinancials';
import { disturbedForPricing, gradedEarthwork, gradedEarthworkOnSite } from './gradingReport';
import { plantingTakeoff, planUtilities, siteTakeoff } from './siteTakeoff';
import { gradeMassingSite, GRADED_KINDS, type Grade } from './terrain';
import type { UtilitiesPlan } from './utilitiesPlan';

const SQFT_PER_M2 = 10.7639;
type Capture = { plan: unknown; topo: unknown; parcelGeometry: unknown; frontage: unknown; roads: Array<{ geom: unknown }> };

/** The takeoff the way the workspace builds it: the plan's elements, the 3D model on the survey, its grading, its utilities. */
function replay(c: Capture) {
  const parcelRing = ringIn3857(c.parcelGeometry as Polygon | MultiPolygon)!;
  const street = frontageLinesInPlanFrame(c.frontage as ParcelFrontage);
  const { elements } = seedFamilyPlanToElements(c.plan as SeedFamilyResponse, { parcelRing, frontageLines: street });
  const data = buildMassingData(elements, { topo: c.topo as ParcelTopo, parcelRing, ...(street[0] ? { pedestrianFrontage: street[0] } : {}),
    contextRoads: c.roads.map(r => ({ line: feature4326To3857(r.geom as LineString) as LineString })) });
  const grade = gradeMassingSite(data)!;
  const frontage = street.map(l => l.map(p => { const q = data.toLocal(p); return [q[0]!, q[1]!] as [number, number]; }));
  const sqft = (q: { polygon: number[][][] }) => polygonArea(q.polygon) * SQFT_PER_M2;
  return { data, grade, sqft, takeoff: siteTakeoff(data, grade, planUtilities(data, grade, undefined, frontage))! };
}

it('takes a podium garage off as structure, not site asphalt (1023 21st Ave N)', () => {
  const { data, sqft, takeoff } = replay(podium);
  const of = (id: string) => sqft(data.polygons.find(q => q.id === id)!);
  // the garage plate the audit measured, and the apartments standing on it
  expect(Math.round(of('mfgen-garage'))).toBe(74798);
  expect(Math.round(of('mfgen-bldg-1'))).toBe(61211);
  // Less the building alone, the plate leaves most of the 14,100 sq ft the audit took for exterior paving. That part is
  // the courtyard on the garage deck (13,585 sq ft by the engine's own area): the garage runs under it, and none of the
  // plate is open pavement.
  const deckCourt = podium.plan.greens.find(g => g.role === 'podium_deck_courtyard')!;
  expect(Math.abs(of('mfgen-garage') - of('mfgen-bldg-1') - deckCourt.area_sqft)).toBeLessThan(2);
  // what is paved outside: the garage entry (500 sq ft), its curb connection (18) and the apron to the street (333),
  // less the few square feet where they lap
  const outside = Math.round(data.polygons.filter(q => !q.building && GRADED_KINDS.includes(q.kind ?? '') && q.id !== 'mfgen-garage').reduce((t, q) => t + sqft(q), 0));
  expect(outside).toBeLessThan(1000);
  expect(takeoff.pave_sf).toBeLessThanOrEqual(outside);
  expect(takeoff.pave_sf).toBeGreaterThan(outside - 25);
  // the ground under roof or deck: the apartments, the deck courtyard and the pool deck, each once
  const cover = of('mfgen-garage') + of('mfgen-amenity-1');
  expect(takeoff.footprint_sf).toBeCloseTo(cover, -1);
  // so every hard surface is counted once (plate plus footprints had come to 138,660 sq ft, more than the parcel)
  expect(takeoff.pave_sf + takeoff.footprint_sf!).toBeLessThanOrEqual(Math.round(outside + cover) + 1);
  expect(takeoff.bioretention_cy).toBe(Math.round((takeoff.pave_sf + takeoff.sidewalk_sf + takeoff.footprint_sf!) * 0.05 * 2 / 27));
  expect(takeoff.bioretention_cy).toBeLessThan(450); // 626 CY with the building counted twice
  // sod on the audit's 202,554 sq ft of disturbed ground: 3,716 SY when the garage plate was taken out as paving as well
  expect(plantingTakeoff(takeoff, 202554, takeoff.footprint_sf!, takeoff.perimeter_ft!).sod_sy).toBeGreaterThan(10000);
});

// site audit 12-10, GP-3 and NUM-10b: 4.65 acres disturbed on this 2.88-acre site, and the grading permit, the sod and
// the silt fence priced on all 202,554 sq ft of it
it('prices the disturbed ground on the property, never more than the site (1023 21st Ave N)', () => {
  const { data, grade, takeoff } = replay(podium);
  const parcelSf = polygonArea([data.parcelRing!]) * SQFT_PER_M2;
  expect(Math.round(parcelSf / 100)).toBe(1255); // the 2.88 acres the Grading tab prints
  const whole = gradedEarthwork(data.terrain!, grade.terrain, data.polygons, grade);
  const split = gradedEarthworkOnSite(data.terrain!, grade.terrain, data.polygons, grade, data.parcelRing);
  // the property line moves no earth: the cut and fill the pro forma prices are the same
  expect(split.cutCy).toBe(whole.cutCy);
  expect(split.fillCy).toBe(whole.fillCy);
  expect(split.disturbedAcres).toBe(whole.disturbedAcres);
  // before: everything the grading touched, on the property or not
  const before = Math.round(whole.disturbedAcres * 43560);
  expect(before).toBeGreaterThan(parcelSf * 1.5);
  // after: on the property, in the street right-of-way the plan builds in, and past both; the three are the old total
  const d = split.disturbedSf!;
  expect(d.property).toBeLessThanOrEqual(parcelSf);
  expect(d.offProperty).toBeGreaterThan(43560);
  expect(Math.abs(d.property + d.rightOfWay + d.offProperty - before)).toBeLessThan(250); // the acres are kept to 0.01
  const priced = disturbedForPricing(split);
  expect(priced.permitSf).toBeLessThanOrEqual(parcelSf + d.rightOfWay);
  expect(priced.permitSf).toBeLessThan(before * 0.7);
  // sod on the planted part of the property: the roofs and paving come off the property's own disturbed ground
  const sod = plantingTakeoff(takeoff, priced.plantedSf, takeoff.footprint_sf!, takeoff.perimeter_ft!).sod_sy!;
  expect(sod).toBeLessThan(plantingTakeoff(takeoff, before, takeoff.footprint_sf!, takeoff.perimeter_ft!).sod_sy!);
  expect(sod * 9).toBeLessThanOrEqual(parcelSf - takeoff.footprint_sf! - takeoff.pave_sf - takeoff.sidewalk_sf);
  // and the hard surface sent for the stormwater capacity fee is the same takeoff's, less than the site
  const sent = financialsPlan({ kind: 'mf', units: 329, gsf: 300000, siteTakeoff: { ...takeoff, disturbed_sf: priced.permitSf } })!.metrics as Record<string, number>;
  expect(sent.disturbed_sf).toBe(priced.permitSf);
  expect(sent.impervious_sf).toBe(takeoff.footprint_sf! + takeoff.pave_sf + takeoff.sidewalk_sf);
  expect(sent.impervious_sf).toBeLessThanOrEqual(parcelSf);
});

it('leaves a surface-parked plan as it was: nothing stands over its paving (1710 Meharry Blvd)', () => {
  const store = JSON.parse(readFileSync(resolve(__dirname, '../../../../scripts/visual-battery/fixtures/mock_store.json'), 'utf8')) as Record<string, unknown>;
  const first = <T,>(key: string) => { const v = store[key]; return (Array.isArray(v) ? v[0] : v) as T; };
  const { data, sqft, takeoff } = replay({
    plan: first('rpc:fn_generate_mf_site_plan_v2:488278:multifamily'), topo: first('rpc:fn_parcel_topo:488278:'),
    parcelGeometry: first<{ geometry: unknown }>('rpc:get_parcel_by_id:488278:').geometry, frontage: first('rpc:fn_parcel_frontage:488278:'),
    roads: first<{ roads: Array<{ geom: unknown }> }>('rpc:fn_planner_neighbors:488278:').roads,
  });
  // the measure before the audit: each paved polygon's own area, and each building's
  const paved = data.polygons.filter(q => !q.building && GRADED_KINDS.includes(q.kind ?? ''));
  expect(paved.length).toBeGreaterThan(4);
  expect(takeoff.pave_sf).toBe(Math.round(paved.reduce((t, q) => t + sqft(q), 0)));
  expect(takeoff.pave_sf).toBeGreaterThan(25000);
  expect(takeoff.footprint_sf).toBe(Math.round(data.polygons.filter(q => q.building).reduce((t, q) => t + sqft(q), 0)));
});

it('counts overlapping pavement once, and none of it under a building', () => {
  // a 200 x 100 ft lot, a drive that runs 20 ft onto it, and a building standing over the lot's corner (model metres)
  const rect = (x: number, y: number, w: number, d: number) => [[x, y], [x + w, y], [x + w, y + d], [x, y + d], [x, y]].map(p => p.map(v => v * 0.3048));
  const data = { ...buildMassingData([]), polygons: [
    { id: 'lot', kind: 'parking', polygon: [rect(0, 0, 200, 100)] },
    { id: 'drive', kind: 'drive', polygon: [rect(180, 40, 60, 20)] },
    { id: 'bldg', kind: 'building', building: true, polygon: [rect(0, 0, 100, 50)] },
  ] } as unknown as MassingData;
  const utilities = { sewer: { laterals: [{}] }, quantities: {} } as unknown as UtilitiesPlan;
  const takeoff = siteTakeoff(data, {} as Grade, utilities)!;
  expect(takeoff.pave_sf).toBe(20000 + 1200 - 400 - 5000);
  expect(takeoff.footprint_sf).toBe(5000);
  expect(takeoff.bioretention_cy).toBe(Math.round((15800 + 5000) * 0.05 * 2 / 27));
});
