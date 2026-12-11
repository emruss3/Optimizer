/**
 * Tie-out, apartments: 1011 21st Ave N (fid 487850, MUG, 1.84 ac), the draft the owner looked at on live build 1d79fa5
 * ("Check this. Nothing is lining up.", 2026-12-11). The fixture is the live page's own responses (plan, max buildout,
 * district caps, pricing), recorded on that build: docs/audit/2026-12-11/p487850 has the capture index.
 *
 * What it holds: every view that states this plan's homes states the plan's 127; the header states one maximum for the
 * homes and one for the floor area, on one basis; neither maximum sits below the plan (it read "Units 127 / 73 max" and
 * "SF 111,127 / 113,150 max", both the surface-parking buildout, where the code requires no parking and FAR 3 allows
 * 240,239 GSF); the plates' shortfall is named in full; the plan basis carries no raw JSON and one capture; the yield
 * reads one figure. Round 3: the KPI strip, the schemes rail, the scheme comparison, the schemes' pricing call and the
 * Excel workbook are each read through their own code, and the plan-basis summary through the function the page calls.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, within } from '@testing-library/react';

// the schemes' pricing call: a signed-in member, and the homes it is sent (fn_mf_money p_units)
const authMock = vi.hoisted(() => ({ getSession: vi.fn(async () => ({ data: { session: { user: { id: 'u1' } } } })), onAuthStateChange: vi.fn() }));
const rpcMock = vi.hoisted(() => vi.fn(async () => ({ data: { available: true, margin_on_cost: 0.1 }, error: null })));
vi.mock('../../../lib/supabase', () => ({ supabase: { auth: authMock, rpc: rpcMock, from: vi.fn() } }));
import type { Polygon, MultiPolygon } from 'geojson';
import capture from './__fixtures__/p487850/capture.json';
import { tie } from './rows';
import { enrichCandidatesWithMoney, seedFamilyPlanToElements, type MfCandidate, type SeedFamilyResponse } from '../api/generateMfPlan';
import { captureBasis } from '../api/maxBuildout';
import { financialsSheetOf } from '../api/financialsSheet';
import { rentalBasis } from '../finance/detailedResult';
import { selectedRentalScenario } from '../finance/publishScenario';
import { buildWorkbook } from '../finance/excelExport';
import type { ProformaSources } from '../finance/sources';
import KpiStrip from '../ui/KpiStrip';
import SchemesRail from '../ui/SchemesRail';
import SchemeCompare from '../ui/SchemeCompare';
import { frontageLinesInPlanFrame } from '../api/accessFinding';
import type { ParcelFrontage } from '../api/parcelFrontage';
import { mfCountLimitLine, mfCountLimitNote, type MfCountLimits } from '../api/countLimits';
import { buildBasis } from '../finance/inputs';
import { parkingCounts, stallsAgainstMarketTarget } from '../ui/parkingCounts';
import { stallsStat } from '../ui/KpiStrip';
import { complianceFindings } from '../api/complianceSummary';
import { planBasisInWords } from '../api/surfaceParkingRecord';
import { captureBasisParts, normalizeMaxBuildout } from '../api/maxBuildout';
import type { ZoningUnitCaps } from '../api/zoningCaps';
import { impactRows } from '../api/financialImpact';
import type { FinancialsResult } from '../api/planFinancials';
import { planBasisForParking, planBasisSummaryParts, readablePlanBasis } from '../api/planBasisText';
import { buildDrawingScene } from '../scene/buildScene';
import { floorScheduleCheck, homeCountReading } from '../render3d/floorSchedule';
import { verticalCirculation } from '../render3d/verticalCirculation';
import { makeUnitStudy } from '../render3d/unitStudy';
import { planChecks } from '../api/planChecks';
import { ringIn3857 } from '../ui/parcelRing';
import { apartmentMaxima, parkingByCode, schemesRailMaxGsf } from '../ui/overviewLimits';
import MaxBuildoutHeadline from '../ui/MaxBuildoutHeadline';
import ExportReport from '../ui/ExportReport';
import { hbuChipText, hbuFigures } from '../ui/HbuStrip';
import { apartmentFitTakeoff } from '../render3d/apartmentFitTakeoff';
import { ApartmentFitLedger } from '../ui/ApartmentFitLedger';
import { FinancialsPanel } from '../ui/FinancialsPanel';
import { FinancialsPage } from '../ui/ProjectPages';
import { FinancialImpact } from '../ui/FinancialImpact';
import { noiBasisNote } from '../api/financialImpact';
import { programColumns, reconcileUnitMix } from '../ui/unitMixReconcile';
import { plainSource } from '../ui/plainWords';
import { seedToElements } from '../../../engine/seedToElements';
import type { SeedPlan } from '../api/seedPlan';
import financials32daa61 from './__fixtures__/p487850/financials_32daa61.json';

// the exhibit's other sections are not under test here: its maximum is
vi.mock('../ui/TabulationPanel', () => ({ default: () => null }));
vi.mock('../ui/FlagsPanel', () => ({ default: () => null }));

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
const limits = mapped.limits;
const maxBuildout = normalizeMaxBuildout(c.max_buildout);
const scene = buildDrawingScene({
  parcelId: c.parcel.ogc_fid, schemeId: 'tieout', elements: mapped.elements, parcelGeometry: c.parcel.geometry as Polygon, envelope: null, context: null,
  schedule: { units: metrics.totalUnits ?? null, stalls: metrics.stallsDrawn ?? metrics.stallsProvided ?? null, status: metrics.parkingStatus ?? null },
  generator: (c.engine as { generator_version?: string }).generator_version ?? null,
})!;
const fit = floorScheduleCheck(scene)!;
const reading = homeCountReading(fit, metrics.totalUnits ?? 0);
// what SiteWorkspace's apartmentMax passes: the mapped plan's metrics and limits (planLineage.countLimits is mapped.limits),
// the buildout, the district caps, the buildout's entitlement maximum, the context's density (none in MUG)
const maxima = apartmentMaxima({
  units: metrics.totalUnits ?? 0, planGsf: metrics.totalBuiltSF, parkingStrategy: metrics.parkingStrategy, maxBuildout, countLimits: limits,
  caps: c.zoning_caps, entitlementMaxUnits: maxBuildout?.entitlement_capacity?.max_units ?? null, densityDuAc: null, acres: c.parcel.deeded_acres, zoning: c.parcel.zoning,
  targetMaxGsf: metrics.targetMaxGsf, sizedBy: metrics.sizedBy,
  // the stalls against the market target, as SiteWorkspace hands them (the KPI strip's one reading)
  ...(({ drawn, target, targetHomes }) => ({ stallsDrawn: drawn, marketTarget: target, targetHomes }))(stallsAgainstMarketTarget(metrics)),
});
const statement = maxima.statement!;
const num = (s: string | null | undefined) => (s == null ? null : Number(s.replace(/,/g, '')));
// the views as rendered: the max-buildout panel under the plan basis and the exhibit, rendered fresh for each row
// (the page renders them under the same condition as the plan-basis line, which printed on the owner's page)
const views = () => {
  const panel = render(<MaxBuildoutHeadline buildout={maxBuildout} achievedGsf={metrics.totalBuiltSF} currentStories={6} statement={statement} />).container;
  const exhibit = render(<ExportReport address="1011 21st Ave N" zoning="MUG" planPng={null} planBasis={mapped.basis} metrics={metrics} elements={mapped.elements}
    buildout={maxBuildout} currentStories={6} plannerCtx={null} violations={[]} lineageFlags={[]} maxStatement={statement} onClose={() => undefined} />).container;
  const headline = exhibit.querySelector('[data-testid="max-buildout-headline"]');
  return { panel, panelText: panel.textContent ?? '', exhibit, exhibitText: headline?.textContent ?? '' };
};
// every way a view could call parking not limiting, the lot a preference, or the code's zero a reason homes are free
// (round 2: the sweep missed "requires no parking", "requires none" and "preference")
const NOT_LIMITING = /does not limit|not a limit here|not a code limit|search setting|does not require here|market parking target would allow|stalls do not limit|requires no parking|requires none|preference|frees? (?:the )?homes|homes? (?:are |is )?free/i;
const panelCaptions = () => [...render(<MaxBuildoutHeadline buildout={maxBuildout} achievedGsf={metrics.totalBuiltSF} currentStories={6} statement={statement} />)
  .container.querySelectorAll('caption')].map(x => x.textContent ?? '');
const hbuRow = { use: 'multi_family', typology: 'multifamily', allowed: true, maxGsf: maxBuildout!.max_gsf, mostHomes: 108, entitledUnits: null };
const chip = hbuChipText(hbuFigures(hbuRow, statement))!;
const homesIn = (text: string) => num(/([\d,]+) homes max/.exec(text)?.[1]);
const gsfIn = (text: string) => num(/^([\d,]+) GSF/.exec(text)?.[1]);
const total = (mix: Record<string, number>) => Object.values(mix).reduce((a, b) => a + b, 0);
const unitProgram = c.engine.metrics.unit_program as { units: number; unit_mix: Record<string, number> };
const { noParkingRequired } = parkingByCode(limits);
// what the page's plan-basis summary and KPI utilization read: SiteWorkspace's captureBasis call, with the code's parking
const pageCapture = captureBasis(metrics.totalBuiltSF, maxBuildout, metrics.parkingStrategy, noParkingRequired, metrics.sizedBy);
const plateNote = reading.agrees ? null : reading.sentence;
// the KPI strip, rendered with what SiteWorkspace hands it (Units, Concept fit, Utilization)
const kpi = () => render(<KpiStrip metrics={metrics} investment={null} money={null} utilizationPct={pageCapture?.pct ?? null}
  demonstratedFit={{ homes: reading.homes, gap: plateNote }} />).container;
const statOf = (root: Element, label: string) => {
  const el = [...root.querySelectorAll('span')].find(x => x.textContent === label);
  return el?.nextElementSibling?.textContent ?? null;
};
// this draft saved as a scheme: the saved row carries the engine's metrics (fn_list_mf_candidates returns metrics - pins)
const scheme: MfCandidate = { id: 'draft', createdAt: '2026-12-11T16:50:00Z', seed: 1, pins: [], parentId: null,
  metrics: c.engine.metrics as MfCandidate['metrics'], contextId: c.engine.context_id ?? 'ctx', contextHash: null };
const rail = () => render(<SchemesRail candidates={[scheme]} activeId="draft" activeContextId={scheme.contextId} onView={() => undefined} maxGsf={schemesRailMaxGsf(maxima, maxBuildout)} />).container;
const railHomes = (root: Element) => num(/(\d[\d,]*) u$/.exec([...root.querySelectorAll('span')].map(x => x.textContent ?? '').find(t => / u$/.test(t)) ?? '')?.[1]);
const railUtil = (root: Element) => num(/^(\d+)%$/.exec(root.querySelector('span[title="Achieved GSF vs the lot\'s legal max buildout"]')?.textContent ?? '')?.[1]);
const compared = () => render(<SchemeCompare schemes={[{ candidate: scheme, name: 'Option 1' }]} parcelRing={[[0, 0], [1, 0], [1, 1], [0, 0]]}
  load={() => Promise.resolve(null)} activeId="draft" onView={() => undefined} onUnderwrite={() => undefined} onClose={() => undefined} />).container;
/** the homes the schemes' pricing call sends (enrichCandidatesWithMoney → fn_mf_money p_units) */
const homesPriced = async () => {
  rpcMock.mockClear();
  await enrichCandidatesWithMoney(c.parcel.ogc_fid, [scheme]);
  const call = rpcMock.mock.calls.find(x => (x as unknown[])[0] === 'fn_mf_money') as unknown as [string, { p_units: number | null }] | undefined;
  return call?.[1].p_units ?? null;
};
// the Excel workbook as the Financials tab writes it: the sheet's program, the pricing answer, the 08 Rent Roll's units
const NO_REGISTRY: ProformaSources = { assumptions: [], market: [], market_rent: [], tax: [], staffing: [], income: [], comps: [] };
const financialsSheet = financialsSheetOf({ elements: mapped.elements, metrics, sfV1Summary: null, thV3Summary: null, townhomeGeometryOnSheet: false,
  mappedAcres: c.parcel.deeded_acres, lineage: { floors: 6, generatorVersion: (c.engine as { generator_version?: string }).generator_version ?? null }, takeoff: null });
const workbookHomes = async () => {
  if (financialsSheet?.kind !== 'mf') return null;
  const plan = rentalBasis(c.financials, NO_REGISTRY, financialsSheet, c.parcel.deeded_acres, plateNote);
  const { basis, cases } = selectedRentalScenario(plan, 'Base case', {});
  const wb = await buildWorkbook({ basis, cases, current: 'Base case', address: '1011 21st Ave N', zoning: 'MUG', planLine: null, fin: c.financials });
  const ws = wb.getWorksheet('08 Rent Roll Audit')!;
  return ['C8', 'C9', 'C10', 'C11'].reduce((t, ref) => t + Number(ws.getCell(ref).value ?? 0), 0);
};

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
    'header (Units)': num(maxima.facts.units.value),
    'what limits the count (header line)': num(/^([\d,]+) homes/.exec(maxima.facts.units.limit?.text ?? '')?.[1]),
    'unit schedule (mix)': total(unitProgram.unit_mix),
    'drawing (homes on the buildings)': scene.buildings.reduce((t, b) => t + (b.units?.value ?? 0), 0),
    'apartment test fit (the plates\' schedule)': fit.scheduled,
    'apartment test fit sentence': num(/^([\d,]+) homes/.exec(reading.sentence)?.[1]),
    'KPI strip Units (rendered)': num(statOf(kpi(), 'Units')),
    'KPI strip Concept fit (rendered)': num(statOf(kpi(), 'Concept fit')),
    'schemes rail (this draft saved, rendered)': railHomes(rail()),
    'scheme comparison Units (rendered)': num(compared().querySelector('[data-testid="compare-units-0"]')?.textContent),
    'pricing answer': c.financials.units,
  }), { atLeast: HOMES });

  it('prices a saved scheme, and writes the workbook, on the plan\'s homes', async () => {
    // the engine reports a pre-layout estimate under the legacy name; no view may read it as the plan's homes
    expect(c.engine.metrics.units_est).toBe(72);
    expect(await homesPriced()).toBe(HOMES);
    expect(await workbookHomes()).toBe(HOMES);
  });

  // one maximum for the homes and one for the floor area, on one basis, wherever the page states one: the floor-area
  // ceiling with no parking land, since the code requires no parking here. The homes' maximum is that ceiling over this
  // plan's floor area per home. Before: the header 274 / 240,240, the panel and the exhibit 73 / 113,150, the strip 73.
  tie('the floor-area maximum, GSF', () => { const { panel, exhibit } = views(); return {
    'header (Building SF max)': num(maxima.facts.floorArea?.max),
    'plan basis line': num(/^([\d,]+) GSF/.exec(captureBasisParts(maxima.capture!)[0] ?? '')?.[1]),
    'max-buildout panel': gsfIn(panel.querySelector('[data-testid="max-buildout-gsf"]')?.textContent ?? ''),
    'exhibit (print report)': gsfIn(exhibit.querySelector('[data-testid="max-buildout-gsf"]')?.textContent ?? ''),
    'highest-and-best strip (k GSF)': Number(/^(\d+)k GSF/.exec(chip)?.[1]) * 1000 === Math.round(maxima.capture!.denominatorGsf / 1000) * 1000 ? maxima.capture!.denominatorGsf : NaN,
    'max buildout ceiling with no parking land': maxBuildout?.structured_parking_ceiling?.gsf,
    'plan-basis summary (the page\'s captureBasis call)': num(/^([\d,]+) GSF/.exec(planBasisSummaryParts({ basis: mapped.basis, contextLabel: 'context applied', capture: pageCapture, noParkingRequired })[2] ?? '')?.[1]),
    'schemes rail (the maximum it measures against)': schemesRailMaxGsf(maxima, maxBuildout),
  }; });
  tie('the floor-area capture, %', () => ({
    'header (Building SF)': Math.round(maxima.facts.floorArea?.pct ?? NaN),
    'plan-basis summary': num(/^(\d+)% capture$/.exec(planBasisSummaryParts({ basis: mapped.basis, contextLabel: 'context applied', capture: pageCapture, noParkingRequired }).find(p => /% capture$/.test(p)) ?? '')?.[1]),
    'KPI strip Utilization (rendered)': num(/^(\d+)%$/.exec(statOf(kpi(), 'Utilization') ?? '')?.[1]),
    'schemes rail utilization chip (rendered)': railUtil(rail()),
  }));
  tie('the homes maximum', () => { const { panelText, exhibitText } = views(); return {
    'header (Units max)': num(maxima.facts.units.max),
    'max-buildout panel': homesIn(panelText),
    'exhibit (print report)': homesIn(exhibitText),
    'highest-and-best strip': num(/· ([\d,]+) homes/.exec(chip)?.[1]),
    'what limits the count (the max it names)': num(/against the ([\d,]+) max/.exec(maxima.facts.units.limit?.text ?? '')?.[1]),
    'floor-area maximum ÷ GSF per home in this plan': Math.floor(maxima.capture!.denominatorGsf / (PLAN_GSF / HOMES)),
  }; });

  it('states no maximum below the plan, says what the maximum is, and prints no second one', () => {
    const { panel, panelText, exhibitText } = views();
    expect(num(maxima.facts.units.max)!).toBeGreaterThanOrEqual(HOMES);
    expect(maxima.capture!.denominatorGsf).toBeGreaterThanOrEqual(PLAN_GSF);
    expect(maxima.capture!.label).toBe('floor-area ceiling');
    // the maximum is the code's, with parking in a garage: a multifamily plan is parked (owner, 2026-12-11)
    expect(maxima.facts.units.detail).toContain('with parking in a garage, the floor-area ceiling (240,240 GSF by FAR, height and coverage)');
    expect(maxima.facts.floorArea?.detail).toBe('the floor-area ceiling by FAR, height and coverage, with parking in a garage');
    // the surface-parking bound is this plan's limit, named as such, not a comparison that limits nothing
    expect(captureBasisParts(maxima.capture!)).toEqual([
      '240,240 GSF floor-area ceiling with parking in a garage', '46% capture', 'surface-parking bound 113,150 GSF, this plan\'s limit: this plan parks on a surface lot',
    ]);
    // the code's own floor-area limit is FAR 3 × 80,080 sf: the ceiling is that, within a square foot of rounding
    expect(Math.abs(maxima.capture!.denominatorGsf - (maxBuildout?.entitlement_capacity?.max_gfa_sqft ?? 0))).toBeLessThanOrEqual(1);
    expect(maxima.facts.units.max).toBe('274');
    // the panel and the exhibit: the header's maximum, the surface ladder only as a comparison, no "73u", no 1,550 SF homes
    for (const text of [panelText, exhibitText]) {
      expect(text).toContain('240,240 GSF floor-area ceiling with parking in a garage · 274 homes max (at 875 GSF per home in this plan) · 6 stories · binding: FAR');
      expect(text).toContain('Surface-parking bound 113,150 GSF: this plan\'s limit, this plan parks on a surface lot; a garage would allow the ceiling above.');
      expect(text).not.toMatch(/not a limit here/);
      expect(text).not.toMatch(/\b73u\b|\b73 homes|theoretical upper bound|1,550 SF/);
    }
    expect(panelText).toContain('Best feasible plan found: 111,127 GSF · 46% capture · gap 129,113 GSF · optimization incomplete');
    expect(panel.querySelector('[data-testid="structured-ceiling-chip"]')).toBeNull();
    expect(chip).toBe('240k GSF · 274 homes');
  });

  // the owner's parking ruling (2026-12-11, "For multifamily, the reality is that you need parking"): the plan is parked,
  // so its surface lot, which takes the land a larger building would need, is what limits the homes; a garage is what
  // would allow the code's maximum. Before: "limited by building area ... a surface lot the code does not require here
  // ... Parking does not limit homes here: the code requires none (Urban Zoning Overlay). 48 more homes than a market
  // parking target would allow."
  it('says the surface lot limits the count, what that costs, and what a garage would allow', () => {
    expect(maxima.shortfall?.homes).toBe(274 - HOMES);
    expect(maxima.shortfall?.bySurfaceParking).toBe(true);
    expect(maxima.facts.units.limit?.binding).toBe('surface parking');
    // round 2: the lot is the limit, and the line also says the 127 are more than its stalls park at the market ratio
    // (the engine's 79), and that the 108-stall target was set for the 72 homes the engine first laid out, so the line
    // never reads as if the lot parks every home
    expect(maxima.facts.units.limit?.text).toBe('127 homes, limited by surface parking: the plan parks its homes on a surface lot, and the lot takes the '
      + 'land a larger building would need. That costs 147 homes against the 274 max. The plan is short of parking for its 127 homes: it draws 95 '
      + 'stalls against a 108-stall market target (set for the 72 homes the engine first laid out), 13 short, and parking every home at the market '
      + 'ratio would hold it to 79 homes, 48 fewer (the engine\'s count). A garage would allow up to 274 homes (240,240 GSF, FAR 3); see Compare options.');
    // the engine's own line says the same shortfall in parking, never that parking does not limit the homes
    expect(mfCountLimitLine(limits!, HOMES)).toBe('127 homes, limited by building area. The plan is short of parking for its 127 homes: parking every '
      + 'home at the market ratio would hold it to 79 homes, 48 fewer (the engine\'s count).');
    // the figures in the line are the engine's and the KPI strip's own
    expect(limits?.parking?.homesIfParkingLimited).toBe(79);
    expect(stallsStat(metrics).value).toBe('95 drawn · 108 market target · 0 required by code');
  });

  // where the engine's own parking binds on this surface plan (the code requires none, limits_homes true), its cost is
  // kept in the surface-parking line, not replaced by it
  it('keeps the engine\'s parking cost in the surface-parking line where the engine\'s parking binds', () => {
    const bound: MfCountLimits = { ...limits!, binding: 'parking', bindingLimitCostsHomes: 20, parking: { ...limits!.parking!, limitsHomes: true } };
    const m = apartmentMaxima({
      units: HOMES, planGsf: metrics.totalBuiltSF, parkingStrategy: metrics.parkingStrategy, maxBuildout, countLimits: bound,
      caps: c.zoning_caps, entitlementMaxUnits: maxBuildout?.entitlement_capacity?.max_units ?? null, densityDuAc: null, acres: c.parcel.deeded_acres,
      zoning: c.parcel.zoning, targetMaxGsf: metrics.targetMaxGsf, sizedBy: metrics.sizedBy, stallsDrawn: 95, marketTarget: 108, targetHomes: 72,
    });
    expect(m.facts.units.limit?.binding).toBe('surface parking');
    expect(m.facts.units.limit?.text).toContain('That costs 147 homes against the 274 max. Parking every home at the market ratio costs 20 homes. ');
    expect(m.facts.units.limit?.text).toMatch(/see Compare options\.$/);
    expect(m.facts.units.limit?.text.match(/see Compare options/g)).toHaveLength(1);
  });

  // the surface lot is the limit only where it holds the plan: with no parking-land clamp and the plan under 90% of the
  // surface bound, every view says the plan stops where its layout stops, the same limit the header names
  it('names one limit on every view where the surface lot does not hold the plan', () => {
    const small = 90000;
    const cap = captureBasis(small, maxBuildout, metrics.parkingStrategy, true, null)!;

    expect(cap.comparison?.limits).toBe(false);
    expect(cap.comparison?.surface).toBe(true);
    // the engine's limits for such a plan: the code requires none, parking set aside, and parking would hold every home
    const smallLimits: MfCountLimits = { ...limits!, homes: 103, homesOnBuildingAreaAlone: 103, homesWithoutParkingLimit: 103,
      parking: { ...limits!.parking!, homesIfParkingLimited: null, homesKeptByNotLimiting: null } };
    const m = apartmentMaxima({
      units: 103, planGsf: small, parkingStrategy: metrics.parkingStrategy, maxBuildout, countLimits: smallLimits,
      caps: c.zoning_caps, entitlementMaxUnits: null, densityDuAc: null, acres: c.parcel.deeded_acres, zoning: c.parcel.zoning, sizedBy: null,
    });
    expect(m.shortfall?.bySurfaceParking).toBe(false);
    expect(m.facts.units.limit?.text).toContain('because the generator\'s layout stops there');
    const panelText = render(<MaxBuildoutHeadline buildout={maxBuildout} achievedGsf={small} currentStories={6} statement={m.statement!} />).container.textContent ?? '';
    const basis = captureBasisParts(m.capture!).join(' · ');
    for (const [view, text] of [['plan basis', basis], ['max-buildout panel', panelText], ['statement', m.statement?.comparison ?? '']] as const) {
      expect(text, view).not.toMatch(/this plan's limit/);
      expect(text, view).toContain('the plan stops below it, where its layout stops');
    }
    // and with the parking-land clamp, the same plan is held by the lot on every view
    const held = apartmentMaxima({
      units: 103, planGsf: small, parkingStrategy: metrics.parkingStrategy, maxBuildout, countLimits: smallLimits,
      caps: c.zoning_caps, entitlementMaxUnits: null, densityDuAc: null, acres: c.parcel.deeded_acres, zoning: c.parcel.zoning, sizedBy: 'parking land',
    });
    expect(held.facts.units.limit?.binding).toBe('surface parking');
    expect(captureBasisParts(held.capture!).join(' · ')).toContain('this plan\'s limit');
  });

  // every view that states the home limit or the parking basis, read through its own code: none may call parking not
  // limiting, the lot a preference, or the code's zero a reason the homes are free, while the surface lot limits them
  it('says nowhere that parking does not limit the homes while the surface lot limits them', () => {
    const kpiStat = stallsStat(metrics);
    const { panelText, exhibitText } = views();
    const checks = complianceFindings({
      contextState: 'applied', checks: { checks: [], failed: [], graded: 0, noAccess: null }, violations: [], actionableFlags: 0, rejected: 0,
      openItems: [], parking: parkingCounts(metrics), routeUnresolved: false, hasTopo: true, planDrawn: true,
    }).find(f => f.key === 'parking');
    const financials = render(<FinancialsPanel state={{ status: 'done', data: fin32 }} drawnUnits={HOMES} drawnMix={null} platesMix={null}
      options={{ hold_years: 5 }} onOptions={() => undefined} onRun={() => undefined} limitLine={maxima.facts.units.limit?.text ?? null} />).container;
    // a pro forma that carries the engine's limits and finances another count than the plan draws: the "bound by" path
    const finWithLimits = { ...fin32, unit_program: { ...fin32.unit_program, limits: c.engine.metrics.unit_program && (c.engine.metrics.unit_program as { limits: unknown }).limits } } as FinancialsResult;
    const financedOther = render(<FinancialsPanel state={{ status: 'done', data: finWithLimits }} drawnUnits={HOMES + 5} drawnMix={null} platesMix={null}
      options={{ hold_years: 5 }} onOptions={() => undefined} onRun={() => undefined} limitLine={maxima.facts.units.limit?.text ?? null} />).container;
    const financedOtherNoLine = render(<FinancialsPanel state={{ status: 'done', data: finWithLimits }} drawnUnits={HOMES + 5} drawnMix={null} platesMix={null}
      options={{ hold_years: 5 }} onOptions={() => undefined} onRun={() => undefined} />).container;
    const caption = [...panelCaptions()].join(' | ');
    const said: Record<string, string> = {
      'header limit line': maxima.facts.units.limit?.text ?? '',
      'header Units detail': maxima.facts.units.detail ?? '',
      'header Building SF detail': maxima.facts.floorArea?.detail ?? '',
      'plan basis line': planBasisSummaryParts({ basis: mapped.basis, contextLabel: 'context applied', capture: pageCapture, noParkingRequired }).join(' · '),
      'plan basis in words': planBasisInWords(planBasisForParking(mapped.basis, noParkingRequired)!, metrics),
      'max-buildout panel': panelText,
      exhibit: exhibitText,
      'KPI strip Stalls': `${kpiStat.value} | ${kpiStat.title ?? ''}`,
      'Checks (Parking & access)': checks?.finding ?? '',
      'Financials (count limit)': financials.querySelector('[data-testid="financials-count-limit"]')?.textContent ?? '',
      'Financials (engine note)': mfCountLimitNote(limits!),
      'Financials (financed count differs, bound by)': financedOther.querySelector('[data-testid="financials-units"]')?.textContent ?? '',
      'Financials (financed count differs, no page line)': financedOtherNoLine.querySelector('[data-testid="financials-units"]')?.textContent ?? '',
      'Financials page and Excel note (pro forma with limits)': buildBasis({ fin: finWithLimits, src: NO_REGISTRY, drawnUnits: HOMES, limitLine: maxima.facts.units.limit?.text ?? null }).programNote ?? '',
      'Financials page and Excel note (no page line)': buildBasis({ fin: finWithLimits, src: NO_REGISTRY, drawnUnits: HOMES }).programNote ?? '',
      'max-buildout ladder caption': caption,
    };
    for (const [view, text] of Object.entries(said)) {
      expect(text, view).not.toMatch(NOT_LIMITING);
    }
    // the Financials say what the header says where the page has its line, and the engine's note never reads as if
    // building area alone limits a plan short of parking
    expect(said['Financials page and Excel note (pro forma with limits)']).toContain(said['header limit line']);
    expect(said['Financials page and Excel note (no page line)']).toContain('parking every home at the market ratio would hold it to 79 homes');
    expect(said['Financials (financed count differs, no page line)']).toContain('parking every home at the market ratio would hold it to 79 homes');
    expect(said['Financials (financed count differs, bound by)']).not.toMatch(/bound by building area/);
    // the views that state the limit say it is the surface lot, and the Financials say what the header says
    expect(said['header limit line']).toMatch(/^127 homes, limited by surface parking:/);
    expect(said['plan basis line']).toContain('surface-parking bound 113,150 GSF, this plan\'s limit');
    expect(said['Financials (count limit)']).toBe(` · ${said['header limit line']}`);
  });

  // the KPI strip's Stalls tile: drawn against the market target the plan parks toward and the code's 0, toned by the
  // target, not "95 drawn · 0 req." in red against a requirement of none
  it('states the stalls drawn against the market target and the code, toned by the target', () => {
    const k = stallsStat(metrics);
    expect(metrics.parkingMarketTarget).toBe(108);
    expect(k.value).toBe('95 drawn · 108 market target · 0 required by code');
    expect(k.marketTarget).toBe(108);
    expect(k.alert).toBe(true);
    expect(k.title).toMatch(/^95 stalls drawn against a 108-stall market target \(set for the 72 homes the engine first laid out; this plan has 127\), 13 short of it; 0 required by code \(Urban Zoning Overlay/);
    // meeting the target is not an alert, whatever the code's 0
    expect(stallsStat({ ...metrics, parkingMarketTarget: 95 }).alert).toBe(false);
    const tile = kpi();
    expect(statOf(tile, 'Stalls')).toBe('95 drawn · 108 market target · 0 required by code');
  });

  it('names the whole of the plates\' shortfall and keeps the count (MAX-3)', () => {
    expect(fit.scheduled).toBe(HOMES);
    expect(reading.homes).toBe(HOMES);
    expect(reading.drawn).toBeLessThanOrEqual(HOMES);
    // each building's drawn against scheduled is named, so the gaps add up to the shortfall
    const named = [...reading.sentence.matchAll(/([A-Z]) draws (\d+)(?: of|,(?: \d+ more than)?) the (\d+) the plan puts in it/g)].reduce((t, m) => t + Number(m[3]) - Number(m[2]), 0);
    expect(reading.short === 0 || named === reading.short).toBe(true);
    // and each building's floors add up to what it draws
    for (const m of reading.sentence.matchAll(/([A-Z]) draws (\d+)[^:]*: ([^.]*)\./g)) {
      const floors = [...m[3]!.matchAll(/floors? (\d+)(?: to (\d+))? draws? (\d+)/g)].reduce((t, f) => t + Number(f[3]) * ((f[2] ? Number(f[2]) : Number(f[1])) - Number(f[1]) + 1), 0);
      expect(floors).toBe(Number(m[2]));
    }
    // the rooms are what A's ground floor holds, not a cause stated beside a gap they do not match
    expect(reading.sentence).not.toContain('rooms take');
    expect(reading.sentence.endsWith(`The count stays at ${HOMES}.`)).toBe(true);
    // the plates draw each 6-story bar's two exit stairs and elevator bank (owner, 12-11: "You have to have vertical
    // circulation"), which take floor area from homes as real cores do: 121 drawn before, with no core, 109 now. The plan's
    // 127 is not lowered; the 18 the plates fall short are stated, for a follow-up to draw
    expect(reading.sentence).toBe('127 homes. The plates draw 109. A draws 50 of the 64 the plan puts in it (11 a floor, rounded up): floor 1 draws 5 of 11 '
      + '(its ground floor holds 1 Lobby / leasing office and 3 Resident amenity), floors 2 to 6 draw 9 of 11 each. B draws 59 of the 63 the plan '
      + 'puts in it (11 a floor, rounded up): floor 1 draws 9 of 11 (its ground floor holds 1 Lobby / mail / mechanical), floors 2 to 6 draw 10 of 11 each. '
      + 'The count stays at 127.');
    expect(reading.sentence).not.toMatch(/draws (\d+) of (\d+):/);
    for (const m of reading.sentence.matchAll(/draws (\d+) of (?:the )?(\d+)/g)) expect(Number(m[1])).toBeLessThanOrEqual(Number(m[2]));
  });

  // owner, 12-11, on this plan's Building stack: "You have to have vertical circulation. Is this you or the engine?" The
  // engine's code program counted each 6-story bar as 1 story with all its homes on it (no stair, no elevator), and the
  // plates drew that. Every floor above the first has an exit stair, and a building of 4 stories and up an elevator.
  it('draws an exit stair to every floor above the first and an elevator in each 6-story bar', () => {
    for (const b of c.engine.buildings as Array<{ floors: number; building_code: { stories: number } }>) {
      expect(b.floors).toBe(6);
      expect(b.building_code.stories).toBe(1);
    }
    const circ = verticalCirculation(scene);
    expect(circ.map(x => x.building)).toEqual(['A', 'B']);
    for (const x of circ) {
      expect(x.stories).toBe(6);
      expect(x.stairs).toBeGreaterThanOrEqual(2);
      expect(x.elevatorBanks).toBeGreaterThanOrEqual(1);
      expect(x.ok).toBe(true);
    }
    // the stack's plates, floor by floor, above the first: each draws its stairs and its elevator bank
    for (const b of scene.buildings.filter(x => x.use === 'apartments')) {
      const plate = makeUnitStudy(b)!;
      expect(plate.coreKinds.filter(k => k === 'stair').length).toBeGreaterThanOrEqual(2);
      expect(plate.coreKinds).toContain('elevator-bank');
      expect(b.buildingCode).toMatchObject({ exitStairs: 2, elevator: true, elevatorCars: 1, source: 'rulebook' });
    }
  });

  it('records the engine\'s 1-story code program as a finding on the Checks list, not silently', () => {
    const list = planChecks({ circulation: verticalCirculation(scene) });
    const rows = list.checks.filter(x => x.id.startsWith('building.'));
    expect(rows.map(x => [x.id, x.status])).toEqual([
      ['building.circulation.A', 'pass'], ['building.code_program.A', 'none'], ['building.circulation.B', 'pass'], ['building.code_program.B', 'none'],
    ]);
    expect(rows.find(x => x.id === 'building.circulation.A')!.result).toBe('6 stories: the floor plates draw 2 exit stairs and 1 elevator bank');
    expect(rows.find(x => x.id === 'building.code_program.A')!.result).toBe('The engine\'s code program counted 1 story; the plan draws 6. '
      + 'The plates use 6 and draw 2 exit stairs and an elevator bank of 1 car from the interior rulebook.');
    // a plan whose plates draw six floors and no core fails the check by name
    const bare = planChecks({ circulation: [{ building: 'A', stories: 6, stairs: 0, elevatorBanks: 0, needsStair: true, needsElevator: true, ok: false, codeFinding: null }] });
    expect(bare.failed.map(x => x.id)).toEqual(['building.circulation.A']);
  });

  it('prints the plan basis without raw JSON or unformatted figures', () => {
    expect(c.engine.plan_basis).toContain('plan feedback: {}');
    const shown = readablePlanBasis(c.engine.plan_basis)!;
    expect(shown).not.toMatch(/[{}[\]]/);
    expect(shown).not.toMatch(/\b\d{5,}\b/);
    expect(shown).not.toMatch(/_/);
    expect(shown).toBe('Achieved 111,127 GSF with 2 building(s), 6 stories, 110/108 stalls; clamp parking land; access connected.');
    expect(mapped.basis).toBe(shown);
  });

  it('states one capture on the plan-basis line, no stall figure of its own, and the surface lot as the limit', () => {
    expect(noParkingRequired).toBe(true);
    // the "Plan basis:" line (SiteWorkspace basisShown) and the summary the disclosure prints (basisSummary)
    expect(planBasisForParking(mapped.basis, noParkingRequired)).toBe('Achieved 111,127 GSF with 2 building(s), 6 stories; the engine trimmed the building '
      + 'area to leave land for its surface lot, which limits the homes here; access connected.');
    const line = planBasisSummaryParts({ basis: `${mapped.basis} · score 0.708`, contextLabel: 'context applied', capture: pageCapture, noParkingRequired }).join(' · ');
    expect(line).toBe('Achieved 111,127 GSF with 2 building(s), 6 stories; the engine trimmed the building area to leave land for its surface lot, which '
      + 'limits the homes here; access connected. · score 0.708 · context applied · 240,240 GSF floor-area ceiling with parking in a garage · '
      + '46% capture · surface-parking bound 113,150 GSF, this plan\'s limit: this plan parks on a surface lot');
    expect(line.match(/\d+(?:\.\d+)?%/g)).toEqual(['46%']);
    expect(line).not.toMatch(/stalls|clamp parking/);
  });

  it('reads one yield on cost: the card prints what the KPI strip prints', () => {
    const yoc = c.financials.yield_and_coverage?.stabilized_yield_on_cost ?? NaN;
    const kpi = `${(yoc * 100).toFixed(2)}%`;
    expect(impactRows(c.financials, null).find(r => r.key === 'yoc')?.current).toBe(kpi);
  });
  // live build 32daa61, round 1 of the display fixes: each check below fails with its fix reverted
  it('prints stories and construction type in words, with separators, and no engine id in the plan basis panel', () => {
    const typed = render(<MaxBuildoutHeadline buildout={maxBuildout} achievedGsf={metrics.totalBuiltSF} currentStories={6} statement={statement}
      constructionType={{ type: 'podium_5_over_1', description: '5 wood over 1 concrete (IBC 510) — urban standard' }} />).container;
    const text = typed.textContent ?? '';
    expect(text).toContain('274 homes max (at 875 GSF per home in this plan) · 6 stories, 5 over 1 podium · binding: FAR');
    expect(text).toContain('Best feasible plan found: 111,127 GSF · 46% capture · gap 129,113 GSF');
    expect(text).not.toMatch(/stpodium|podium_|GSF\d+%|capturegap/);
    // no snake_case anywhere in the panel's text
    expect(text).not.toMatch(/[A-Za-z0-9]_[A-Za-z0-9]/);
    expect(typed.querySelector('[data-testid="construction-type-chip"]')?.getAttribute('data-type')).toBe('podium_5_over_1');
    // the rezoning source and the fit method read as words
    // the table id names no jurisdiction, so its words name none: the code section beside it does
    expect(plainSource('jurisdiction_zoning_standards · Metro code 17.12.020')).toBe('zoning standards table · Metro code 17.12.020');
    expect(plainSource('ground-plus-repeated-typical-v1')).not.toMatch(/[_-]v1|plus-repeated/);
  });

  it('prints the quick-massing basis line\'s stories and type in words, as the plan basis does', () => {
    const seed: SeedPlan = {
      parcel_ogc_fid: 487850, composition: 'single_L_frontage_plus_wing', stories: 6, construction_type: { type: 'podium_5_over_1' },
      structures: [{ structure_id: 1, is_single_polygon: true, footprint_sqft: 20000, envelope_retention_pct: 96,
        geom_2274: { type: 'Polygon', coordinates: [[[1727050, 669885], [1727117, 669895], [1727137, 669695], [1727050, 669885]]] } }],
    };
    const { basis } = seedToElements(seed);
    expect(basis).toContain('single L frontage plus wing · 6 stories, 5 over 1 podium');
    expect(basis).not.toMatch(/\d st |podium_|[A-Za-z0-9]_[A-Za-z0-9]/);
  });

  it('states each floor\'s homes the same way in the sentence and in the floor-by-floor evidence', () => {
    const takeoff = apartmentFitTakeoff(scene, HOMES)!;
    const ledger = render(<ApartmentFitLedger fit={takeoff} countSaid schedule={fit} />).container;
    const lines = [...ledger.querySelectorAll('[data-testid="apartment-fit-floor-ledger"] li')].map(li => li.textContent ?? '');
    const line = (b: string, story: number) => lines.find(t => t.startsWith(`${b} · Floor ${story} ·`)) ?? '';
    // A's floors 2 to 6: the sentence's "9 of 11" is the evidence's "draws 9 of 11"
    expect(reading.sentence).toContain('floors 2 to 6 draw 9 of 11 each');
    for (const story of [2, 3, 4, 5, 6]) expect(line('A', story)).toContain('draws 9 of 11 · all 9 pass the room fit');
    expect(line('A', 1)).toContain('draws 5 of 11');
    expect(line('B', 1)).toContain('draws 9 of 11 · all 9 pass the room fit');
    // each floor's figures are the schedule's: drawn and its figure a floor, from the one check the sentence reads
    for (const f of fit.floors) expect(line(f.building, f.story)).toContain(f.drawn === f.engine ? `draws ${f.drawn} ·` : `draws ${f.drawn} of ${f.engine}`);
    // B's ground floor holds a lobby beside its core, said as the rooms in place of homes, as A's are
    expect(line('A', 1)).toContain('in place of the homes');
    expect(lines.join(' ')).not.toMatch(/room fits of \d+ outlines/);
  });

  it('keeps the floor lines in the sentence\'s words where a floor is shared or the fit reads other outlines', () => {
    const takeoff = apartmentFitTakeoff(scene, HOMES)!;
    const a2 = fit.floors.find(f => f.building === 'A' && f.story === 2)!;
    // a schedule that counts A and B's second floors together (a joined building), and A's third floor one short of the fit
    const joined = { ...fit, floors: fit.floors.filter(f => f.story !== 2 || f.building !== 'B').map(f =>
      f.building === 'A' && f.story === 2 ? { ...f, building: 'A + B', drawn: 21, engine: 22 }
        : f.building === 'A' && f.story === 3 ? { ...f, drawn: a2.drawn - 1 } : f) };
    const ledger = render(<ApartmentFitLedger fit={takeoff} countSaid schedule={joined} />).container;
    const lines = [...ledger.querySelectorAll('[data-testid="apartment-fit-floor-ledger"] li')].map(li => li.textContent ?? '');
    const line = (b: string, story: number) => lines.find(t => t.startsWith(`${b} · Floor ${story} ·`)) ?? '';
    expect(line('A', 2)).toContain('A + B draw 21 of 22 together · the room fit reads 9 homes on A\'s part, 9 pass');
    expect(line('A', 3)).toContain(`draws ${a2.drawn - 1} of ${a2.engine} · the room fit reads 9 homes on this floor, 9 pass`);
    // and with no schedule at all, each line still says what the floor draws
    const bare = render(<ApartmentFitLedger fit={takeoff} countSaid />).container;
    const bareText = [...bare.querySelectorAll('[data-testid="apartment-fit-floor-ledger"] li')].map(li => li.textContent ?? '');
    expect(bareText.find(t => t.startsWith('A · Floor 2 ·'))).toContain('draws 9 · all 9 pass the room fit');
    expect([...lines, ...bareText].join(' ')).not.toMatch(/room fits of \d+ outlines/);
  });

  // the Financials' unit program names its columns: the plan's homes by type (127) and what the plates draw (109)
  const fin32 = (financials32daa61 as unknown as { financials: FinancialsResult }).financials;
  const planMix = Object.fromEntries(reconcileUnitMix(mapped.elements.filter(el => el.type === 'building'), HOMES).rows.map(r => [r.type, r.units])) as Record<string, number>;
  const platesMix = Object.fromEntries(fit.types.map(t => [t.type, t.drawn])) as Record<string, number>;
  it('names the unit program\'s plan and plate columns, each with its total', () => {
    expect(total(planMix)).toBe(HOMES);
    expect(total(platesMix)).toBe(reading.drawn);
    const panel = render(<FinancialsPanel state={{ status: 'done', data: fin32 }} drawnUnits={HOMES} drawnMix={planMix} platesMix={platesMix}
      options={{ hold_years: 5 }} onOptions={() => undefined} onRun={() => undefined} plateNote={reading.sentence} />).container;
    const program = panel.querySelector('[data-testid="financials-program"]')!;
    const heads = [...program.querySelectorAll('thead th')].map(th => th.textContent);
    expect(heads).toContain('In the plan');
    expect(heads).toContain('Plates draw');
    expect(heads).not.toContain('Drawn');
    const foot = [...program.querySelectorAll('tfoot td')].map(td => td.textContent);
    expect(foot.slice(0, 4)).toEqual(['Total', String(HOMES), String(HOMES), String(reading.drawn)]);
    expect(program.querySelector('[data-testid="financials-program-columns"]')?.textContent).toBe(
      'In the plan: the plan\'s 127 homes by type, the count priced here. Plates draw: the 109 homes the floor plates draw by type, 18 fewer; the count stays at 127.');
    // the plates column is the sentence's 109, not the plan's 127 under another name
    expect(reading.sentence).toContain(`The plates draw ${reading.drawn}.`);
    const page = render(<FinancialsPage state={{ status: 'done', data: fin32 }} options={{ hold_years: 5 }} onOptions={() => undefined} onRun={() => undefined}
      drawnUnits={HOMES} drawnMix={planMix} platesMix={platesMix} planLine={null} openCheck={null} panel={null} frontier={null} onViewCheck={() => undefined} />);
    // the unit program sits on the Assumptions tab: open it, then read the columns there
    fireEvent.click(page.getByTestId('financials-tab-assumptions'));
    const comps = page.getByTestId('financials-page-comps');
    const pageHeads = [...comps.querySelectorAll('th')].map(th => th.textContent);
    expect(pageHeads).toContain('In the plan');
    expect(pageHeads).toContain('Plates draw');
    expect(pageHeads).not.toContain('Drawn');
    const totalRow = [...comps.querySelectorAll('tr')].find(tr => tr.querySelector('td')?.textContent === 'Total');
    expect([...totalRow!.querySelectorAll('td')].slice(0, 4).map(td => td.textContent)).toEqual(['Total', String(HOMES), String(HOMES), String(reading.drawn)]);
    expect(within(comps).getByTestId('financials-page-program-columns').textContent).toBe(
      'In the plan: the plan\'s 127 homes by type, the count priced here. Plates draw: the 109 homes the floor plates draw by type, 18 fewer; the count stays at 127.');
    expect(comps.textContent).not.toMatch(/\bDrawn\b/);
  });

  it('calls the plan\'s homes the priced count only where the pro forma prices that count', () => {
    expect(programColumns(planMix, platesMix, HOMES).note).toContain('127 homes by type, the count priced here.');
    const other = programColumns(planMix, platesMix, 120).note!;
    expect(other).not.toContain('priced here');
    expect(other).toContain('the plan\'s 127 homes by type (the pro forma prices 120).');
  });

  it('says what the preliminary NOI stands on, so it reads against the pro forma\'s', () => {
    expect(fin32.revenue?.stabilized_noi).toBe(2179646);
    expect(fin32.uses?.land).toBe(17398000);
    const note = noiBasisNote(fin32);
    expect(note).toBe('Stabilized NOI $2,179,646 is after $419,965 a year of real estate taxes, assessed on $37.31M, a share of the $53.35M cost with the '
      + '$17.40M land. Taxes follow the cost: the pro forma run on another land cost pays another tax bill and states another NOI.');
    const box = render(<FinancialImpact state={{ status: 'done', result: fin32 }} baseline={{ status: 'none', why: 'No saved version.' }} baselineMeta={null}
      drawnUnits={HOMES} revision={null} openChecks={0} collapsed={false} onToggle={() => undefined} onPrice={() => undefined}
      onOpenProforma={() => undefined} onViewChecks={() => undefined} />).container;
    expect(box.querySelector('[data-testid="financial-impact-source"]')?.textContent).toBe('Preliminary estimate (annual screen)');
    expect(box.querySelector('[data-testid="financial-impact-noi-basis"]')?.textContent).toBe(note);
    // the NOI it explains is the NOI the box prints
    expect(box.querySelector('[data-testid="financial-impact-noi"]')?.textContent).toContain('$2.2M');
  });
});
