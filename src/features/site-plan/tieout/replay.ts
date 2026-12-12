/**
 * One plan, every view (NUM-12). A fixture's recorded engine answer is run through the same functions the workspace
 * uses, and each view's figures are returned side by side for the tie-out tests:
 *
 *   plan summary     the engine answer as the header and the dock read it (`seedFamilyPlanToElements`, `sfV1ToElements`,
 *                    `thV3ToElements`)
 *   drawing          the scene the sheet and the 3D are built from (`buildDrawingScene`)
 *   floor-plan count the unit schedule and the floor-plate fit (apartments), the houses on the lots (for-sale)
 *   Grading tab      `gradingReport` on the plan's grading
 *   Utilities view   `planUtilities` on the same grading
 *   takeoff          `planTakeoff`, the workspace's own reading for pricing
 *   pricing sheet    `financialsSheetOf`, the workspace's own builder
 *   pricing request  `financialsPlan(sheet)` before inventory pricing. For-sale replays also capture the final
 *                    `rpcPlan` after the app adds the selected house mix and any allowance.
 *   workbook input   `rentalBasis` / `forSaleSpecs` on the pricing answer: what the Financials tab and the downloaded
 *                    workbook start from
 *
 * Nothing here calls the engine or the database. The pricing answer is a recorded one where the audit recorded it
 * (553602), and otherwise a stand-in that prices exactly what it is sent, so the row tests the app's side of the tie.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { LineString, MultiPolygon, Polygon } from 'geojson';
import type { Element } from '../../../engine/types';
import { feature4326To3857 } from '../../../utils/reproject';
import { accessFinding, frontageLinesInPlanFrame, reconcileBasisAccess } from '../api/accessFinding';
import { financialsSheetOf } from '../api/financialsSheet';
import { parcelRingInCanvasMeters, seedFamilyPlanToElements, type SeedFamilyResponse } from '../api/generateMfPlan';
import type { ParcelFrontage } from '../api/parcelFrontage';
import type { ParcelTopo } from '../api/parcelTopo';
import { fetchPlanFinancials, financialsPlan, type FinancialsResult, type PricingFetcher } from '../api/planFinancials';
import heiman from '../api/__fixtures__/heiman-550510.json';
import { sfV1ToElements, type SfV1Response } from '../api/sfV1Plan';
import { thV3ToElements, type ThV3Response } from '../api/thV3Plan';
import { rentalBasis } from '../finance/detailedResult';
import { forSaleCase, forSaleSpecs } from '../finance/ForSaleFinancials';
import type { ProformaSources } from '../finance/sources';
import { housePricingTakeoff } from '../housing/pricingTakeoff';
import { placeStarterHomesWithReport } from '../housing/starterHomes';
import { apartmentFitTakeoff } from '../render3d/apartmentFitTakeoff';
import { gradingReport } from '../render3d/gradingReport';
import { planTakeoff } from '../render3d/planTakeoff';
import { planUtilities } from '../render3d/siteTakeoff';
import type { UtilitiesPlan } from '../render3d/utilitiesPlan';
import { gradeMassingSite } from '../render3d/terrain';
import podium from '../render3d/__fixtures__/21st-ave-n-553602-podium.json';
import { buildDrawingScene } from '../scene/buildScene';
import { buildMassingData } from '../ui/massingData';
import { ringIn3857 } from '../ui/parcelRing';
import { parkingCounts, parkingFact, parkingStallsUntraced, stallsOverRequired } from '../ui/parkingCounts';
import { parkingReceipt, tabulationRatio, tabulationRows, tabulationStalls } from '../ui/tabulationRows';
import { apartmentParkingInput, exhibitSchedule } from '../api/exhibitSchedule';
import { schemeStalls } from '../api/parkingRecord';
import { builtSummary } from '../ui/BuiltHeadline';
import { adequacyStat, stallsStat } from '../ui/KpiStrip';
import { savedSchemeStalls } from '../ui/SchemesRail';
import { drawingStalls } from '../scene/buildScene';
import { renderSitePlanSheet } from '../scene/sheetSvg';
import { buildStackParking } from '../render3d/buildingStack';
import { complianceFindings } from '../api/complianceSummary';
import { reconcileUnitMix } from '../ui/unitMixReconcile';
import { PRICED_553602 } from './__fixtures__/pricedAnswer553602';
import topo667574 from './__fixtures__/topo-667574.json';
import mf487850 from './__fixtures__/mf-487850.json';
import { accessBreak } from '../api/mfAccess';
import { planBasisInWords, readSurfaceParking, reconcileBasisStalls, withSurfaceParking } from '../api/surfaceParkingRecord';
import { mfCountLimitLine } from '../api/countLimits';
import { assessPlanFeasibility } from '../api/planFeasibility';

const SQFT_PER_ACRE = 43560;
const SQFT_PER_M2 = 10.7639104;
const DRAWN_PAVING = new Set(['street', 'alley', 'road', 'drive', 'driveway', 'parking', 'parking-aisle', 'parking-bay', 'circulation']);
const ringAreaM2 = (ring: number[][]) => Math.abs(ring.reduce((t, p, i) => { const q = ring[(i + 1) % ring.length]!; return t + (p[0] ?? 0) * (q[1] ?? 0) - (q[0] ?? 0) * (p[1] ?? 0); }, 0)) / 2;

/** No registry rows: the workbook's rates and rents are not under test, only the program it is handed. */
const NO_REGISTRY: ProformaSources = { assumptions: [], market: [], market_rent: [], tax: [], staffing: [], income: [], comps: [] };

/** The size the stand-in engine gives a lot with no house chosen, sq ft. Any figure would do: it is sent back as it was
 *  asked for, and the row checks that the workbook's heated area is the inventory's. */
export const STAND_IN_ALLOWANCE_HOME_SF = 2110;

/** A stand-in for the pricing engine that prices exactly the homes and the home size it is sent. */
const pricesWhatItIsSent: PricingFetcher = async (_fid, plan) => {
  const metrics = (plan.metrics ?? {}) as Record<string, number>;
  const units = Number(plan.n_homes ?? metrics.units);
  return { available: true, units, budget: [{ line: 'Vertical construction', qty: units * (Number(plan.home_sf) || STAND_IN_ALLOWANCE_HOME_SF) }] };
};

/** The recorded browser responses the visual battery replays (scripts/visual-battery). */
let store: Record<string, unknown> | null = null;
function recorded<T>(key: string): T {
  store ??= JSON.parse(readFileSync(resolve(__dirname, '../../../../scripts/visual-battery/fixtures/mock_store.json'), 'utf8')) as Record<string, unknown>;
  const v = store[key];
  if (v == null) throw new Error(`no recorded response for ${key}`);
  return (Array.isArray(v) ? v[0] : v) as T;
}

interface SiteInput {
  parcelId: number;
  elements: Element[];
  /** the parcel as the database returns it (WGS84) */
  parcelGeometry: unknown;
  topo: unknown;
  frontage: unknown;
  roads: Array<{ geom: unknown }>;
  schedule: { units?: number | null; stalls?: number | null; status?: string | null };
  generator: string | null;
}

/** The site side of every plan: the drawing, the grading, and the three readings of it. */
function measureSite({ parcelId, elements, parcelGeometry, topo, frontage, roads, schedule, generator }: SiteInput) {
  const parcelRing = ringIn3857(parcelGeometry as Polygon | MultiPolygon)!;
  const street = frontageLinesInPlanFrame(frontage as ParcelFrontage);
  const scene = buildDrawingScene({ parcelId, schemeId: 'tieout', elements, parcelGeometry: parcelGeometry as Polygon, envelope: null, context: null, schedule, generator });
  const data = buildMassingData(elements, {
    topo: topo as ParcelTopo, parcelRing, ...(street[0] ? { pedestrianFrontage: street[0] } : {}),
    contextRoads: roads.map(r => ({ line: feature4326To3857(r.geom as LineString) as LineString })),
  });
  const grade = gradeMassingSite(data);
  if (!scene || !grade || !data.terrain) throw new Error(`parcel ${parcelId}: the fixture has no drawing or no graded surface`);
  // the property line along the public street, in the model's local metres (the workspace's frontageLocal)
  const frontageLocal = street.slice(0, 1).map(line => line.map(p => { const q = data.toLocal(p); return [q[0]!, q[1]!] as [number, number]; }));
  const dwellings = (id: string) => scene.buildings.find(b => b.id === id && b.use === 'apartments')?.units?.value ?? null;
  // the Utilities view, laid out by its own call as the workspace does
  const utilities = planUtilities(data, grade, undefined, frontageLocal, dwellings);
  if (!utilities) throw new Error(`parcel ${parcelId}: the fixture has no utilities layout`);
  return {
    scene, data, grade, utilities,
    /** the workspace's takeoff for pricing */
    takeoff: planTakeoff(data, grade, scene.buildings, frontageLocal),
    /** the Grading tab */
    grading: gradingReport({ existing: data.terrain, grade, polygons: data.polygons, walks: data.walks, lotCount: data.lots.length, ...(data.parcelRing ? { site: data.parcelRing } : {}) }),
  };
}

type Site = ReturnType<typeof measureSite>;
type Sheet = NonNullable<ReturnType<typeof financialsSheetOf>>;

/** The figures every product's site work ties on, read from each view. */
export function siteFigures(site: Site, sheet: Sheet | null, request: Record<string, unknown> | null) {
  const sent = (request?.metrics ?? {}) as Record<string, number | undefined>;
  const priced = (sheet && 'siteTakeoff' in sheet ? sheet.siteTakeoff : null) ?? null;
  const report = site.grading;
  const round1 = (v: number) => Math.round(v * 10) / 10;
  return {
    sent, priced, takeoff: site.takeoff.site ?? null,
    earthwork: {
      cutCy: { 'Grading tab': report.earthwork.cutCy, takeoff: site.takeoff.earth?.cutCy ?? null, 'pricing request': sent.earthwork_cut_cy ?? null },
      fillCy: { 'Grading tab': report.earthwork.fillCy, takeoff: site.takeoff.earth?.fillCy ?? null, 'pricing request': sent.earthwork_fill_cy ?? null },
      movedCy: { 'Grading tab (the larger of cut and fill)': Math.max(report.earthwork.cutCy, report.earthwork.fillCy), 'pricing request': sent.earthwork_cy ?? 0 },
    },
    walls: {
      faceSf: { 'Grading tab (walls listed)': round1(report.wallGroups.reduce((t, w) => t + w.face_sf, 0)), takeoff: site.takeoff.walls.face_sf, 'pricing request': sent.retaining_wall_sf ?? 0 },
      lengthFt: { 'Grading tab (walls listed)': round1(report.wallGroups.reduce((t, w) => t + w.length_ft, 0)), takeoff: site.takeoff.walls.length_ft, 'pricing request': sent.retaining_wall_lf ?? 0 },
    },
    disturbedSf: (() => {
      // the permit, sod and silt fence use the disturbed ground on the property and in the street right-of-way the plan
      // builds in, not what is graded past the line (site audit 12-10, GP-3)
      const split = report.earthwork.disturbedSf;
      const permitSf = split ? split.property + split.rightOfWay : Math.round(report.earthwork.disturbedAcres * SQFT_PER_ACRE);
      return { 'Grading tab (permit area, sq ft)': permitSf, 'pricing request': sent.disturbed_sf ?? null };
    })(),
    /** paving, curb and walks: the takeoff against what the engine is sent */
    surface: (key: 'pave_sf' | 'curb_lf' | 'sidewalk_sf') => ({ takeoff: site.takeoff.site?.[key] ?? null, 'pricing sheet': priced?.[key] ?? null, 'pricing request': sent[key] ?? null }),
    /** a utility quantity: the Utilities view against the takeoff and what the engine is sent */
    utility: (view: keyof UtilitiesPlan['quantities'], key: 'water_main_lf' | 'water_service_lf' | 'hydrants' | 'sewer_main_lf' | 'sewer_lateral_lf' | 'manholes' | 'conduit_lf' | 'storm_pipe_lf' | 'inlets' | 'light_poles') =>
      ({ 'Utilities view': site.utilities.quantities[view] ?? null, takeoff: site.takeoff.site?.[key] ?? null, 'pricing request': sent[key] ?? null }),
    acres: { parcelOnGradingTab: report.site?.acres ?? null, gradedOffTheProperty: report.site?.offsiteAcres ?? null, disturbed: report.earthwork.disturbedAcres },
    /** the ground the plan draws as paving (streets, alleys, drives, parking), sq ft, before any takeoff */
    drawnPavedSf: Math.round(site.data.polygons.filter(q => !q.building && DRAWN_PAVING.has(q.kind ?? '')).reduce((t, q) => t + ringAreaM2(q.polygon[0] ?? []), 0) * SQFT_PER_M2),
  };
}

/** 1023 21st Ave N, fid 553602: apartments over a podium garage (revision fa40af98, recorded before MAX-2 was switched on). */
export function replayApartments553602() {
  const capture = podium as unknown as { plan: SeedFamilyResponse; topo: unknown; parcelGeometry: unknown; frontage: unknown; roads: Array<{ geom: unknown }> };
  const answer = capture.plan.metrics as { units?: number; gsf?: number; stories?: number; floors?: number; stalls?: number; unit_mix?: Record<string, number> };
  const parcelRing = ringIn3857(capture.parcelGeometry as Polygon | MultiPolygon)!;
  const frontageLines = frontageLinesInPlanFrame(capture.frontage as ParcelFrontage);
  const mapped = seedFamilyPlanToElements(capture.plan, { parcelRing, frontageLines });
  const metrics = mapped.metrics!;
  const site = measureSite({
    parcelId: 553602, elements: mapped.elements, parcelGeometry: capture.parcelGeometry, topo: capture.topo, frontage: capture.frontage, roads: capture.roads,
    schedule: { units: metrics.totalUnits ?? null, stalls: metrics.stallsDrawn ?? metrics.stallsProvided ?? null, status: metrics.parkingStatus ?? null },
    generator: capture.plan.generator_version ?? null,
  });
  const sheet = financialsSheetOf({
    elements: mapped.elements, metrics, sfV1Summary: null, thV3Summary: null, townhomeGeometryOnSheet: false, mappedAcres: null,
    lineage: { floors: answer.floors ?? answer.stories ?? null, generatorVersion: capture.plan.generator_version ?? null },
    takeoff: site.takeoff.quantities,
  });
  if (sheet?.kind !== 'mf') throw new Error('553602: the fixture no longer prices as an apartment plan');
  const request = financialsPlan(sheet);
  const schedule = reconcileUnitMix(mapped.elements.filter(e => e.type === 'building'), metrics.totalUnits);
  const apartments = site.scene.buildings.filter(b => b.use === 'apartments');
  // the acreage the workbook is handed is the workspace's mapped acreage, which no fixture carries (NUM-10a)
  const workbook = rentalBasis(PRICED_553602, NO_REGISTRY, sheet, null).program;
  return {
    answer, basisLine: mapped.basis ?? '', metrics, site, sheet, request, workbook,
    figures: siteFigures(site, sheet, request),
    parking: parkingCounts(metrics),
    /** every place the apartment page states a parking count (NUM-9), each read by the workspace's own code */
    parkingViews: {
      /** the plan header (BuiltHeadline) */
      header: builtSummary(metrics, mapped.elements),
      /** the KPI strip's Stalls figure and hover line */
      kpi: stallsStat(metrics),
      /** the Building stack's garage plans and its scheme evidence, with the parcel and street the workspace passes */
      garage: buildStackParking(site.scene, mapped.elements, metrics, parcelRing, frontageLines[0] ?? null),
      /** the Schedule (TabulationPanel): the unit table's "Pkg req" total, the Stalls line, the Ratio and the receipt */
      schedule: (() => {
        const { rows } = tabulationRows(mapped.elements.filter(e => e.type === 'building' && (e.properties?.use ?? 'residential') === 'residential'), metrics);
        return { pkgReqTotal: rows.reduce((t, r) => t + r.pkgReq, 0), stalls: tabulationStalls(metrics), ratio: tabulationRatio(metrics), receipt: parkingReceipt(metrics) };
      })(),
      /** the Results tab: "Stalls" drawn / required and the parking ratio */
      results: { stalls: stallsOverRequired(metrics), ratio: metrics.parkingRatio.toFixed(2) },
      /** the "Parking stalls" fact in the workspace dock and Concept fit */
      fact: parkingFact(metrics, metrics.totalUnits ?? null),
      /** sheet A-01's decision schedule, Parking row (the workspace's apartment input; the facility's reachable count) */
      exhibit: exhibitSchedule({ ...apartmentParkingInput(metrics), stallsUsable: metrics.stallsReachable ?? null }).find(r => r.label === 'Parking') ?? null,
      /** Compare schemes: this scheme with its drawing replayed */
      compare: schemeStalls(typeof answer.stalls === 'number' ? answer.stalls : null, mapped.elements),
      /** the KPI strip's "Parking" adequacy figure (null when the generator gives no share of need) */
      adequacy: adequacyStat(metrics),
      /** the drawing sheet: its "PARKING STALLS" figure, the note it prints when the counts disagree, and the scene's
       *  schedule the render job's quantities read (render3d/exportJob) */
      sheet: (() => {
        const model = renderSitePlanSheet(site.scene, { project: '1023 21st Ave N', date: '' }, 'tabloid');
        return {
          figure: model.figures.find(f => f.label === 'PARKING STALLS')?.value ?? null,
          mismatchNote: /The parking drawn totals|do not add up to the scheme schedule/.test(model.svg),
          schedule: site.scene.schedule,
          renderJob: drawingStalls(site.scene.schedule),
        };
      })(),
      /** the Schemes rail: the figure saved with the scheme (its saved metrics are the engine's answer) */
      rail: savedSchemeStalls(capture.plan.metrics as Record<string, number | string | null>),
      /** the facility record attached to the garage element (the 2D/3D read its ramps and counts) */
      facilityRecord: mapped.elements.filter(e => e.properties?.parkingFacilityId != null)
        .map(e => ({ placed: e.properties?.parkingFacilityPlaced as number | null, reachable: e.properties?.parkingFacilityReachable as number | null })),
      /** Code Compliance's parking row, with the open items the workspace passes it */
      checks: complianceFindings({
        contextState: 'applied', checks: { checks: [], failed: [], graded: 0, noAccess: null }, violations: [], actionableFlags: 0, rejected: 0,
        openItems: (() => { const n = parkingStallsUntraced(mapped.elements, metrics); return n != null ? [`routes to the ${n.toLocaleString()} stalls not checked`] : []; })(),
        parking: parkingCounts(metrics), routeUnresolved: false, hasTopo: true, planDrawn: true,
      }).find(f => f.key === 'parking') ?? null,
    },
    /** the unit schedule the header and the Financials panel show beside the financed mix (financialsDrawnMix) */
    drawnMix: Object.fromEntries(schedule.rows.filter(r => r.units > 0).map(r => [r.type, r.units])) as Record<string, number>,
    drawing: {
      units: apartments.reduce((t, b) => t + (b.units?.value ?? 0), 0),
      mix: Object.fromEntries(apartments.flatMap(b => b.unitMix ?? []).map(m => [m.type, m.count])) as Record<string, number>,
      grossSqFt: apartments.reduce((t, b) => t + (b.grossSqFt?.value ?? 0), 0),
      floors: Math.max(...apartments.map(b => b.floors.value)),
    },
    /** the floor plates drawn on the sheet: the homes the room-fit study places */
    fit: apartmentFitTakeoff(site.scene, metrics.totalUnits ?? 0),
  };
}

/** 2400 W Heiman St, fid 550510: a subdivision, with the starter homes placed as the workspace places them. */
export async function replaySubdivision550510() {
  const boundary = feature4326To3857(heiman.parcelGeometry as Polygon) as Element['geometry'];
  const { elements: lots, summary } = sfV1ToElements(heiman.plan as unknown as SfV1Response);
  const { elements } = placeStarterHomesWithReport(lots, boundary, { ft: null, stories: heiman.heightStories }, Number.POSITIVE_INFINITY);
  const site = measureSite({
    parcelId: 550510, elements, parcelGeometry: heiman.parcelGeometry,
    topo: recorded('rpc:fn_parcel_topo:550510:'), frontage: recorded('rpc:fn_parcel_frontage:550510:'),
    roads: recorded<{ roads: Array<{ geom: unknown }> }>('rpc:fn_planner_neighbors:550510:').roads,
    schedule: { units: summary.lots, stalls: null, status: null }, generator: summary.generatorVersion ?? null,
  });
  const sheet = financialsSheetOf({
    elements, metrics: null, sfV1Summary: summary, thV3Summary: null, townhomeGeometryOnSheet: false, mappedAcres: null,
    lineage: { generatorVersion: summary.generatorVersion ?? null }, takeoff: site.takeoff.quantities,
  });
  if (sheet?.kind !== 'sf' || !('streetFt' in sheet)) throw new Error('550510: the fixture no longer prices as a subdivision');
  const request = financialsPlan(sheet);
  return { summary, elements, site, sheet, request, figures: siteFigures(site, sheet, request), inventory: housePricingTakeoff(elements, summary.lots), ...(await forSaleWorkbook(550510, sheet, request)) };
}

/** 2622 W Heiman St, fid 667574: 32 townhomes on a mews. */
export async function replayTownhomes667574() {
  const { elements, summary } = thV3ToElements(recorded<ThV3Response>('rpc:fn_generate_th_site_plan_v3_app:667574:'));
  const site = measureSite({
    parcelId: 667574, elements, parcelGeometry: recorded<{ geometry: unknown }>('rpc:get_parcel_by_id:667574:').geometry,
    // the recorded responses hold no ground for this parcel: the grade harness's capture of it does
    // (docs/audit/2026-12-10/grade-harness/plans/th667574.json, opts.topo)
    topo: topo667574, frontage: recorded('rpc:fn_parcel_frontage:667574:'),
    roads: recorded<{ roads: Array<{ geom: unknown }> }>('rpc:fn_planner_neighbors:667574:').roads,
    schedule: { units: summary.homes, stalls: null, status: null }, generator: summary.generatorVersion,
  });
  const sheet = financialsSheetOf({
    elements, metrics: null, sfV1Summary: null, thV3Summary: summary, townhomeGeometryOnSheet: true, mappedAcres: null,
    lineage: { generatorVersion: summary.generatorVersion }, takeoff: site.takeoff.quantities,
  });
  if (sheet?.kind !== 'th') throw new Error('667574: the fixture no longer prices as a townhome plan');
  const request = financialsPlan(sheet);
  return { summary, elements, site, sheet, request, figures: siteFigures(site, sheet, request), inventory: housePricingTakeoff(elements, summary.homes), ...(await forSaleWorkbook(667574, sheet, request)) };
}

// NUM-10(c): compare the drawn surfaces with the metric that actually leaves the app.
export function imperviousArea(plan: { figures: ReturnType<typeof siteFigures>; rpcPlan: Record<string, unknown> }) {
  const { takeoff, priced, sent } = plan.figures;
  const area = (q: typeof takeoff) => q?.footprint_sf == null || q.pave_sf == null || q.sidewalk_sf == null
    ? null : Math.round(q.footprint_sf + q.pave_sf + q.sidewalk_sf);
  return {
    'takeoff (roofs, paving and walks)': area(takeoff),
    'pricing sheet': area(priced),
    'pricing request': sent.impervious_sf,
    'final pricing call': (plan.rpcPlan.metrics as { impervious_sf?: number })?.impervious_sf,
  };
}

/** The pricing answer for a for-sale plan and the workbook inputs built from it, as the Financials tab builds them. */
async function forSaleWorkbook(fid: number, sheet: Sheet, request: Record<string, unknown> | null) {
  if (!request || sheet.kind === 'mf') throw new Error(`parcel ${fid}: the plan has no pricing request`);
  // With empty lots the first call asks for a size allowance. Only the final request prices the mix.
  const calls: Record<string, unknown>[] = [];
  const priced = await fetchPlanFinancials(fid, request, {}, (id, rpcPlan, opts) => {
    calls.push(rpcPlan);
    return pricesWhatItIsSent(id, rpcPlan, opts);
  });
  if (!priced.available) throw new Error(`parcel ${fid}: ${priced.reason}`);
  const fin: FinancialsResult = priced;
  const rpcPlan = calls[calls.length - 1];
  if (!rpcPlan) throw new Error(`parcel ${fid}: pricing never reached the engine`);
  return { rpcPlan, priced: fin, workbook: forSaleCase(forSaleSpecs(fin, NO_REGISTRY, sheet.units, sheet.kind), {}).values };
}

/**
 * 1011 21st Ave N, fid 487850: 127 apartments in two 6-story bars with surface parking behind them, in the Urban Zoning
 * Overlay (the code requires no parking). Recorded on live build 1d79fa5, 2026-12-11 (revision a9846713; no saved plan,
 * the page drew the current draft). Read for its parking: every place the page states a surface plan's stalls, each
 * through the workspace's own code, with the plan's surface reading (api/surfaceParkingRecord) as the workspace takes it.
 */
export function replaySurfaceParking487850(
  /** an edit to the captured engine answer, for a release not yet on live (PR #507's parking-code maximum) */
  editPlan?: (plan: Record<string, unknown>) => Record<string, unknown>,
) {
  type Plan = SeedFamilyResponse & { metrics: Record<string, unknown>; plan_basis?: string };
  const captured = mf487850 as unknown as { plan: Plan; parcelGeometry: unknown; frontage: unknown };
  const capture = editPlan ? { ...captured, plan: editPlan(structuredClone(captured.plan) as unknown as Record<string, unknown>) as unknown as Plan } : captured;
  const parcelRing = parcelRingInCanvasMeters(capture.parcelGeometry as Polygon | MultiPolygon)!;
  const frontage = capture.frontage as ParcelFrontage;
  const frontageLines = frontageLinesInPlanFrame(frontage);
  const mapped = seedFamilyPlanToElements(capture.plan, { parcelRing, frontageLines });
  const elements = mapped.elements;
  // the street edge the workspace traces to: the frontage the parcel map gives (not a placeholder on this parcel)
  const streetEdge = accessFinding({ frontage, engineAccess: null, flags: mapped.flags, drives: null })?.frontageLine ?? null;
  const reading = readSurfaceParking(elements, parcelRing, streetEdge);
  const metrics = withSurfaceParking(mapped.metrics, elements, reading)!;
  const scene = buildDrawingScene({ parcelId: 487850, schemeId: 'tieout', elements, parcelGeometry: capture.parcelGeometry as Polygon, envelope: null, context: null,
    schedule: { units: metrics.totalUnits ?? null, stalls: metrics.stallsDrawn ?? metrics.stallsProvided ?? null, status: metrics.parkingStatus ?? null }, generator: capture.plan.generator_version ?? null });
  if (!scene) throw new Error('parcel 487850: the fixture builds no drawing scene');
  const access = accessFinding({ frontage, engineAccess: null, flags: mapped.flags, drives: reading.access });
  const counts = parkingCounts(metrics);
  const { rows } = tabulationRows(elements.filter(e => e.type === 'building' && (e.properties?.use ?? 'residential') === 'residential'), metrics);
  return {
    answer: capture.plan.metrics, metrics, elements, reading, limits: mapped.limits, parking: counts,
    /** every place the apartment page states the plan's parking, each read by the workspace's own code */
    views: {
      header: builtSummary(metrics, elements),
      headerLimit: mapped.limits ? mfCountLimitLine(mapped.limits, metrics.totalUnits) : null,
      kpi: stallsStat(metrics),
      schedule: { pkgReqTotal: rows.reduce((t, r) => t + r.pkgReq, 0), stalls: tabulationStalls(metrics), ratio: tabulationRatio(metrics), receipt: parkingReceipt(metrics) },
      results: { stalls: stallsOverRequired(metrics), ratio: metrics.parkingRatio.toFixed(2) },
      fact: parkingFact(metrics, metrics.totalUnits ?? null),
      // the workspace's A-01 input for a surface plan
      exhibit: exhibitSchedule({ ...apartmentParkingInput(metrics), stallsUsable: reading.usable, stallsFitted: reading.takeoff?.usable ?? null, stallsEligible: reading.evidence?.eligible ?? null })
        .find(r => r.label === 'Parking') ?? null,
      checks: complianceFindings({
        contextState: 'applied', checks: { checks: [], failed: [], graded: 0, noAccess: null }, violations: [], actionableFlags: 0, rejected: 0,
        openItems: [], parking: counts, routeUnresolved: !!accessBreak(elements, parcelRing, access?.frontageLine ?? null, 3), hasTopo: true, planDrawn: true,
      }).find(f => f.key === 'parking') ?? null,
      compare: schemeStalls(typeof capture.plan.metrics.stalls === 'number' ? capture.plan.metrics.stalls : null, elements),
      rail: savedSchemeStalls(capture.plan.metrics as Record<string, number | string | null>),
      sheet: { figure: renderSitePlanSheet(scene, { project: '1011 21st Ave N', date: '' }, 'tabloid').figures.find(f => f.label === 'PARKING STALLS')?.value ?? null, renderJob: drawingStalls(scene.schedule) },
      basis: planBasisInWords(reconcileBasisStalls(reconcileBasisAccess(capture.plan.plan_basis ?? mapped.basis ?? '', reading.access), metrics), metrics),
      access: { headline: access?.headline ?? null, routeBreak: accessBreak(elements, parcelRing, access?.frontageLine ?? null, 3) },
      feasibility: assessPlanFeasibility({
        revision: 'tieout', drawing: false, multifamily: true, access: 'clear', contextReview: false, heightConflict: false, planRejected: false, openChecks: false,
        parkingRequired: mapped.metrics?.stallsRequired ?? null, parkingEligible: reading.evidence?.eligible ?? null, parkingDisagrees: false, fit: { demonstrated: 1, scheduled: 1 },
      }).reasons,
    },
  };
}
