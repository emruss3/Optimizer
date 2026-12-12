/**
 * One list of checks, read by every surface (site audit, 12-10). On 2400 W Heiman St the KPI bar read "1 of 14 checks
 * fail" (a block 2,020 ft long against a 1,600 ft limit) while Code Compliance read "No failing check reported", the
 * Checks tab listed one generator note and Grading read "all pass"; on 5525 Mt View Rd a plan with 44 stalls and no
 * drive to the street read "Checks · all pass" on Utilities. These tests hold each surface to the one list.
 */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { accessFlag, checkLine, checksCount, planChecks, sectionVerdict, type PlanChecks } from './api/planChecks';
import { accessFinding, ACCESS_READING_CONFLICT, NO_DRIVE_TO_STREET } from './api/accessFinding';
import { complianceFindings } from './api/complianceSummary';
import KpiStrip from './ui/KpiStrip';
import FlagsPanel from './ui/FlagsPanel';
import GradingPanel from './ui/GradingPanel';
import UtilitiesPanel from './ui/UtilitiesPanel';
import AccessFailBanner from './ui/AccessFailBanner';
import FinancialImpact from './ui/FinancialImpact';
import { CompliancePage } from './ui/ProjectPages';
import type { GradingReport } from './render3d/gradingReport';
import type { UtilitiesPlan } from './render3d/utilitiesPlan';
import type { SiteMetrics } from '../../engine/types';

// the engine's own tests on the 43-lot plan of 2400 W Heiman St (fid 550510), as its answer carries them
const heimanTests = [
  { id: 'block.length', pass: false, limit: 1600, value: 2020 },
  { id: 'lot.min_area', pass: true, limit: 6000, value: 6015, lots_under: 0 },
  { id: 'storm.low_point', pass: true, area_sf: 7963, needed_sf: 7475 },
  { id: 'street.grade_max', pass: true, limit: 10, value: 13.4, ft_over_limit: 100 },
  { id: 'access.landlocked', pass: true, value: 'no mapped street edge; access assumed through adjoining vacant land', access_assumed: true },
  { id: 'street.dead_end_max', pass: true, limit: 750, value: 0 },
  { id: 'yield.vs_arithmetic', pass: null, lots: 43, ratio: 0.7, arithmetic_at_62pct: 61 },
  { id: 'access.second_connection', pass: true, value: 3, needed: 2 },
];
const heimanEngine = { tests: heimanTests, fails: ['block.length'] };
// the engine reads no street on the parcel's boundary (fn_parcel_access: type none)
const noStreet = accessFinding({ frontage: null, engineAccess: { type: 'none', message: 'no boundary on a mapped street, no unparcelled right-of-way beside it and no mapped lane reaching it' }, flags: [], drives: null });
const onStreet = accessFinding({ frontage: null, engineAccess: { type: 'public_street', message: null }, flags: [], drives: null });
const graded = { terrain: true, measured: { cutCy: 10724, fillCy: 12059, served: 43, buildings: 43 } };

/** 2400 W Heiman St as the engine answers it: the block fails, and no street is on record. */
const heiman = planChecks({ engine: heimanEngine, access: noStreet, site: graded });
/** The same plan on a parcel a street reaches: the block failure alone. */
const blockOnly = planChecks({ engine: heimanEngine, access: onStreet, site: graded });
/** 5525 Mt View Rd: 44 stalls drawn, no drive to the street. */
const mtView = planChecks({
  access: { state: 'needs_verification', headline: NO_DRIVE_TO_STREET, why: 'No drive on this plan reaches the street edge, so the parking has no drawn way out.' },
  gapFt: 14, parking: { evaluated: true, bays: 4, served: 0, stallsServed: 0, stallsStriped: 44 }, site: { terrain: true, measured: { cutCy: 4222, fillCy: 8403, served: 1, buildings: 1 } },
});

const gradingReport: GradingReport = {
  map: { x0: 0, y0: 0, cellM: 2, nx: 2, ny: 2, depthM: new Float32Array([-1, 0.5, 0, 2]), existingFt: new Float32Array([500, 501, 502, 503]), finishedFt: new Float32Array([499, 501.5, 502, 505]) },
  streetArrows: [], earthwork: { cutCy: 10724, fillCy: 12059, netCy: 1335, streetCutCy: 2275, streetFillCy: 420, disturbedAcres: 9.1, cellFt: 7 },
  pads: [], padBanks: [], drives: [], walks: [], walls: [], wallGroups: [], tieIn: { maxSlopePct: 30, steepShare: 0 }, streets: [],
  checks: [{ id: 'street.grade', label: 'Street grade', value: '6.8% steepest', limit: '10% max', pass: true }, { id: 'drive.grade', label: 'Driveway grade', value: '12% steepest of 34 modeled segments', limit: '12% max', pass: true }],
  reconciliation: [], costs: { earthwork: null, walls: null }, outlines: [],
};
const utilitiesPlan = {
  sewer: { mains: [], manholes: [], laterals: [] }, water: { mains: [], hydrants: [], services: [] }, electric: { conduit: [], services: [], lights: [] },
  storm: { trunks: [], inlets: [], crossings: [], outfall: null },
  quantities: { sewerMainLf: 27, sewerLateralLf: 0, manholes: 0, waterMainLf: 54, waterServiceLf: 0, hydrants: 0, conduitLf: 0, electricServiceLf: 0, stormPipeLf: 0, inlets: 0, lights: 0 },
  checks: [{ id: 'sewer.gravity', label: 'Homes that drain to the sewer by gravity', value: '1 of 1', limit: 'drain below the floor', pass: true }], sags: [],
} as unknown as UtilitiesPlan;

const sub = { totalBuiltSF: 0, openSpacePct: 19, totalUnits: 43, violations: [], zoningCompliant: true } as unknown as SiteMetrics;
const apartments = { totalBuiltSF: 45279, totalUnits: 32, stallsProvided: 44, stallsRequired: 44, violations: [], zoningCompliant: true, openSpacePct: 0 } as unknown as SiteMetrics;
const complianceBase = { contextState: 'standards-direct' as const, violations: [], actionableFlags: 0, rejected: 0, openItems: [], parking: null, routeUnresolved: false, hasTopo: true, planDrawn: true };
const allPass = /\ball\b[^.]*\bpass|checks? pass(es|ed)?\b/i;

describe('the plan\'s one list of checks', () => {
  it('lists the failing check by name with its numbers in feet, and the app\'s own checks beside the engine\'s', () => {
    const block = heiman.failed.find(c => c.id === 'block.length')!;
    expect(checkLine(block)).toBe('Block length: 2,020 ft (limit 1,600 ft)');
    expect(heiman.failed.map(c => c.id)).toEqual(['access.street', 'block.length']);
    expect(heiman.noAccess?.id).toBe('access.street');
    expect(heiman.checks.find(c => c.id === 'grading.plan')).toMatchObject({ status: 'pass', result: 'drawn: 10,724 CY of cut, 12,059 CY of fill' });
    expect(heiman.checks.find(c => c.id === 'utilities.served')).toMatchObject({ status: 'pass', result: '43 buildings served' });
  });

  it('counts a verdict only where there is one: a measurement and an assumed access are not passes', () => {
    expect(heiman.checks.find(c => c.id === 'yield.vs_arithmetic')!.status).toBe('none');
    expect(heiman.checks.find(c => c.id === 'access.landlocked')!.status).toBe('none');
    // 6 engine tests with a verdict, street access, the grading plan and the utilities
    expect(heiman.graded).toBe(9);
    expect(checksCount(heiman)).toBe('2 of 9 checks fail');
    expect(checksCount(planChecks({ engine: { tests: heimanTests.filter(t => t.id !== 'block.length'), fails: [] }, access: onStreet, site: graded }))).toBe('All 8 checks pass');
  });

  it('a pass over its limit says so, in feet', () => {
    expect(heiman.checks.find(c => c.id === 'street.grade_max')).toMatchObject({ status: 'pass', result: '13.4%', standard: 'limit 10%', detail: 'over the limit for 100 ft, within the engine\'s allowance' });
  });

  it('a townhome figure short of its minimum is a flag that says which way it runs, not a failed check', () => {
    const th = planChecks({ engine: { tests: [{ id: 'eff.homes_per_acre', ok: false, op: '>=', kind: 'context', value: 5.8, threshold: '13.4' } as never, { id: 'street.dead_end_max', ok: true, op: '<=', kind: 'required', value: 0, threshold: '750' } as never], fails: [] } });
    expect(th.failed).toEqual([]);
    expect(th.checks.find(c => c.id === 'eff.homes_per_acre')).toMatchObject({ status: 'none', result: '5.8', standard: 'minimum 13.4', detail: 'a figure under its minimum: a flag, not a failed check' });
    expect(th.checks.find(c => c.id === 'street.dead_end_max')).toMatchObject({ status: 'pass', result: '0 ft', standard: 'limit 750 ft' });
  });

  it('a takeoff that reaches no building is a failing check, not a pass', () => {
    const none = planChecks({ access: onStreet, site: { terrain: true, measured: { cutCy: 900, fillCy: 400, served: 0, buildings: 32 } } });
    expect(none.failed.map(checkLine)).toEqual(['Utilities reach the buildings: 0 of 32 buildings served (a water and sewer service to each building)']);
    expect(sectionVerdict(utilitiesPlan.checks, 'utilities', none).text).toBe('0 of 32 buildings served');
    const partial = planChecks({ access: onStreet, site: { terrain: true, measured: { cutCy: 90, fillCy: 40, served: 1, buildings: 2 } } });
    expect(partial.checks.find(c => c.id === 'utilities.served')).toMatchObject({ status: 'fail', result: '1 of 2 buildings served' });
    const modeled = planChecks({ access: onStreet, site: { terrain: true, measured: { cutCy: 90, fillCy: 40, served: 2, buildings: 2, assumedPrivate: 2 } } });
    expect(modeled.checks.find(c => c.id === 'utilities.served')).toMatchObject({ status: 'none', result: 'Modeled private mains for 2 buildings. Confirm the public tap.' });
  });

  it('says what is not known yet instead of passing it: no terrain data, a grading still being measured', () => {
    const noTerrain = planChecks({ access: onStreet, site: { terrain: false, measured: null } });
    expect(noTerrain.checks.find(c => c.id === 'grading.plan')).toMatchObject({ status: 'none', result: 'not drawn: no terrain data on hand for this parcel' });
    expect(planChecks({ access: onStreet, site: { terrain: true, measured: null } }).checks.find(c => c.id === 'utilities.served')).toMatchObject({ status: 'none', result: 'being laid out' });
    // a measuring that stopped without a result says so, and is no pass either
    expect(planChecks({ access: onStreet, site: { terrain: true, ended: true, measured: null } }).checks.find(c => c.id === 'grading.plan')).toMatchObject({ status: 'none', result: 'could not be measured' });
    // street access is the one verdict: the two unknowns are not counted as passes
    expect(checksCount(noTerrain)).toBe('The 1 check passes');
  });
});

describe('the Heiman block-length failure shows on every surface', () => {
  const shows = (text: string | null | undefined) => { expect(text ?? '').toContain('Block length'); return text ?? ''; };

  it('the KPI bar counts the list and names the failing checks', () => {
    render(<KpiStrip metrics={sub} investment={null} checks={heiman} subdivision={{ lots: 43, densityDuAc: 3.91, fails: ['block.length'], status: 'done', tests: heimanTests.map(t => t.id), measuredOnly: 1 }} />);
    const chip = screen.getByTestId('kpi-subdivision-verdict');
    expect(shows(chip.textContent)).toBe('2 of 9 checks fail: Street access, Block length');
    expect(chip.getAttribute('title')).toContain('Block length: 2,020 ft (limit 1,600 ft)');
  });

  it('Code Compliance names it instead of "No failing check reported", and reads the grading the Grading view draws', () => {
    const findings = complianceFindings({ ...complianceBase, checks: heiman });
    const row = findings.find(f => f.key === 'checks')!;
    expect(row.status).toBe('unresolved');
    expect(shows(row.finding)).toContain('2,020 ft (limit 1,600 ft)');
    const terrain = findings.find(f => f.key === 'terrain')!;
    expect(terrain.finding).toContain('Concept grading plan drawn: 10,724 CY of cut, 12,059 CY of fill');
    expect(terrain.status).toBe('review');
    render(<CompliancePage findings={findings} evidence={{}} planSvg={null} planState={{ state: 'none' }} decisionRows={[]} rules={null} contextLabel="R6" uses={[]}
      checks={<FlagsPanel checks={heiman} violations={[]} lineageFlags={['precedent_set_from_district']} />} onShowOnPlan={() => {}} onOpenProfile={() => {}} />);
    // the findings row and the "Checks and engine notes" card share the test id: both show it
    const [findingRow, checksCard] = screen.getAllByTestId('compliance-checks');
    expect(shows(findingRow!.textContent)).toContain('Unresolved');
    expect(shows(checksCard!.textContent)).toContain('Block length · 2,020 ft · limit 1,600 ft');
    expect(screen.getByTestId('compliance-findings').textContent).not.toMatch(/No failing check/);
    expect(screen.getByTestId('compliance-findings').textContent).not.toMatch(/Not drawn/);
  });

  it('the Checks tab lists it first, above the generator notes', () => {
    render(<FlagsPanel checks={heiman} violations={[]} lineageFlags={['precedent_set_from_district']} />);
    expect(screen.getByTestId('plan-checks-count').textContent).toBe('2 of 9 checks fail');
    const failing = screen.getAllByTestId('plan-check').filter(r => r.getAttribute('data-status') === 'fail');
    expect(failing.map(r => r.getAttribute('data-check'))).toEqual(['access.street', 'block.length']);
    expect(failing[1]!.textContent).toBe('Block length · 2,020 ft · limit 1,600 ft');
    // the passing checks and the generator note are still there, behind the failing ones
    expect(screen.getByTestId('plan-checks-pass').querySelector('summary')?.textContent).toBe('7 pass');
    expect(screen.getByTestId('flag-notes')).toBeTruthy();
  });

  it('the Grading header says "all pass" of its own checks only, and lists the plan\'s failing check under it', () => {
    render(<GradingPanel state={{ status: 'done', report: gradingReport }} planChecks={blockOnly} />);
    const section = screen.getByTestId('grading-checks-section');
    expect(section.querySelector('h4')?.textContent).toBe('Design checks · all 2 grading checks pass');
    expect(shows(screen.getByTestId('grading-plan-fails').textContent)).toContain('2,020 ft (limit 1,600 ft)');
  });

  it('the Utilities header does the same', () => {
    render(<UtilitiesPanel state={{ status: 'done', report: gradingReport, plan: utilitiesPlan, rates: null }} planChecks={blockOnly} />);
    expect(screen.getByTestId('utilities-checks-section').querySelector('h4')?.textContent).toBe('Checks · the 1 utilities check passes');
    shows(screen.getByTestId('utilities-plan-fails').textContent);
  });
});

describe('a plan with no street access never reads "all pass"', () => {
  const plans: Array<[string, PlanChecks]> = [['2400 W Heiman St (no street on record)', heiman], ['5525 Mt View Rd (the drive stops short of the street)', mtView]];

  it('Mt View: the drive and the stalls it does not reach are failing checks, in feet', () => {
    expect(mtView.failed.map(checkLine)).toEqual([
      'Street access: the drive stops 14 ft short of the street (a drawn drive to the street)',
      'Parking a car can reach: 0 of 44 stalls reached from the street (every stall on a drive to the street)',
    ]);
  });

  it('stalls stranded behind a drive that meets the street fail the parking check, and nothing reads as a pass', () => {
    const stranded = planChecks({
      access: accessFinding({ frontage: null, engineAccess: { type: 'public_street', message: null }, flags: [], drives: { curb: true, bays: 4, served: 0, drives: 2, stallsServed: 0, stallsStriped: 44, evaluated: true } }),
      parking: { evaluated: true, bays: 4, served: 0, stallsServed: 0, stallsStriped: 44 },
    });
    expect(stranded.failed.map(c => c.id)).toEqual(['parking.reachable']);
    expect(stranded.checks.find(c => c.id === 'access.street')!.status).toBe('none');
    expect(stranded.noAccess?.id).toBe('parking.reachable');
    expect(sectionVerdict(utilitiesPlan.checks, 'utilities', stranded).text).toBe('no parking a car can reach: 0 of 44 stalls reached from the street');
  });

  it.each(plans)('%s: the KPI bar', (_name, list) => {
    // a rental plan whose own arithmetic passes: the badge read "Plan checks pass · open: the drive does not reach the street"
    const { container } = render(<KpiStrip metrics={apartments} investment={null} checks={list} openItems={['the drive does not reach the street']} />);
    expect(screen.getByTestId('kpi-verdict').textContent).toMatch(/checks fail: Street access/);
    expect(container.textContent).not.toMatch(allPass);
  });

  it.each(plans)('%s: the subdivision badge', (_name, list) => {
    const { rerender } = render(<KpiStrip metrics={sub} investment={null} checks={list} subdivision={{ lots: 43, densityDuAc: 3.91, fails: [], status: 'done', tests: ['lot.min_area'] }} />);
    expect(screen.getByTestId('kpi-subdivision-verdict').textContent).toMatch(/checks fail: Street access/);
    expect(screen.getByTestId('kpi-subdivision-verdict').textContent).not.toMatch(allPass);
    // a legacy generator's plan ran no code tests: the app's street access check still shows on its badge
    rerender(<KpiStrip metrics={sub} investment={null} checks={list} subdivision={{ lots: 6, densityDuAc: 2, fails: [], status: 'done', legacy: true }} />);
    expect(screen.getByTestId('kpi-subdivision-verdict').textContent).toMatch(/^Legacy generator · provisional · .*checks fail: Street access/);
  });

  it.each(plans)('%s: Code Compliance', (_name, list) => {
    const row = complianceFindings({ ...complianceBase, checks: list }).find(f => f.key === 'checks')!;
    expect(row.status).toBe('unresolved');
    expect(row.finding).toContain('Street access');
    expect(row.finding).not.toMatch(allPass);
  });

  it.each(plans)('%s: the Checks tab', (_name, list) => {
    const { container } = render(<FlagsPanel checks={list} violations={[]} lineageFlags={[]} />);
    expect(screen.getAllByTestId('plan-check')[0]!.getAttribute('data-check')).toBe('access.street');
    expect(container.textContent).not.toMatch(allPass);
    expect(container.textContent).not.toMatch(/Nothing to check/);
  });

  it.each(plans)('%s: the Grading and Utilities headers', (_name, list) => {
    render(<><GradingPanel state={{ status: 'done', report: gradingReport }} planChecks={list} />
      <UtilitiesPanel state={{ status: 'done', report: gradingReport, plan: utilitiesPlan, rates: null }} planChecks={list} /></>);
    for (const id of ['grading-checks-section', 'utilities-checks-section']) {
      const header = screen.getByTestId(id).querySelector('h4')?.textContent ?? '';
      expect(header).toContain('no street access');
      expect(header).not.toMatch(allPass);
    }
    expect(screen.getByTestId('utilities-plan-fails').textContent).toContain('Street access');
  });

  it('with a street on the boundary and nothing failing, the surfaces may say so', () => {
    const clean = planChecks({ engine: { tests: heimanTests.filter(t => t.id !== 'block.length'), fails: [] }, access: onStreet, site: graded });
    render(<><KpiStrip metrics={sub} investment={null} checks={clean} subdivision={{ lots: 43, densityDuAc: 3.91, fails: [], status: 'done', tests: ['lot.min_area'] }} />
      <GradingPanel state={{ status: 'done', report: gradingReport }} planChecks={clean} /></>);
    expect(screen.getByTestId('kpi-subdivision-verdict').textContent).toBe('All 8 checks pass');
    expect(screen.getByTestId('grading-checks-section').querySelector('h4')?.textContent).toBe('Design checks · all 2 grading checks pass');
    expect(screen.queryByTestId('grading-plan-fails')).toBeNull();
    expect(complianceFindings({ ...complianceBase, checks: clean }).find(f => f.key === 'checks')).toMatchObject({ status: 'met', finding: 'All 8 checks pass' });
  });
});

// LIVE-1, last part (site audit 12-10): 5525 Mt View Rd kept a layout with 44 stalls and no drive to the street, and
// priced it at $9.50M. The plan is still priced; the checks fail on every tab and Financials says so over its figures.
describe('a kept plan with no drive to the street is flagged on Financials', () => {
  const noop = () => {};
  const impact = { state: { status: 'idle' as const }, baseline: { status: 'none' as const, why: 'no saved version' }, baselineMeta: null, drawnUnits: 32, revision: 'r1', openChecks: 2,
    collapsed: false, onToggle: noop, onPrice: noop, onOpenProforma: noop, onViewChecks: noop };

  it('the flag names the failing check with its numbers, in feet, and says the figures price the plan as drawn', () => {
    expect(accessFlag(mtView)).toMatchObject({
      line: 'Street access: the drive stops 14 ft short of the street (a drawn drive to the street). The costs and returns price the plan as drawn; they hold only once the plan has a way to the street.',
      short: 'Fails its access check (the drive stops 14 ft short of the street)',
    });
    expect(accessFlag(heiman)?.short).toBe('Fails its access check (none on record)');
  });

  it('stalls no car can reach are flagged the same way, by the parking check', () => {
    const stranded = planChecks({
      access: accessFinding({ frontage: null, engineAccess: { type: 'public_street', message: null }, flags: [], drives: { curb: true, bays: 4, served: 0, drives: 2, stallsServed: 0, stallsStriped: 44, evaluated: true } }),
      parking: { evaluated: true, bays: 4, served: 0, stallsServed: 0, stallsStriped: 44 },
    });
    expect(accessFlag(stranded)?.line).toMatch(/^Parking a car can reach: 0 of 44 stalls reached from the street \(every stall on a drive to the street\)\./);
  });

  it('a plan with access, or with access only unverified or some bays stranded, is not flagged', () => {
    expect(accessFlag(blockOnly)).toBeNull();
    expect(accessFlag(null)).toBeNull();
    const unverified = planChecks({ access: accessFinding({ frontage: null, engineAccess: null, flags: ['frontage_geometry_is_placeholder_until_road_edge_upgrade'], drives: null }) });
    expect(accessFlag(unverified)).toBeNull();
    const someReached = planChecks({ access: onStreet, parking: { evaluated: true, bays: 4, served: 3, stallsServed: 33, stallsStriped: 44 } });
    expect(someReached.failed.map(c => c.id)).toEqual(['parking.reachable']);
    expect(accessFlag(someReached)).toBeNull();
  });

  it('the banner over every pro forma: shown for the plan with no drive, absent for a plan a street reaches', () => {
    let opened = 0;
    const { rerender } = render(<AccessFailBanner checks={mtView} onView={() => { opened += 1; }} />);
    const banner = screen.getByTestId('access-fail-banner');
    expect(banner.getAttribute('role')).toBe('alert');
    expect(banner.getAttribute('data-check')).toBe('access.street');
    expect(banner.textContent).toContain('This plan fails its access check. Street access: the drive stops 14 ft short of the street');
    screen.getByTestId('access-fail-view').click();
    expect(opened).toBe(1);
    rerender(<AccessFailBanner checks={blockOnly} />);
    expect(screen.queryByTestId('access-fail-banner')).toBeNull();
  });

  it('the Financial impact card beside the plan carries the same flag', () => {
    const { rerender } = render(<FinancialImpact {...impact} checks={mtView} />);
    expect(screen.getByTestId('financial-impact').textContent).toContain('This plan fails its access check. Street access: the drive stops 14 ft short of the street');
    rerender(<FinancialImpact {...impact} checks={blockOnly} />);
    expect(screen.queryByTestId('access-fail-banner')).toBeNull();
  });
});

// Live finding 12-10 (NEW-2): the engine reads no street access on a parcel where the parcel map shows street frontage
// and a street the plan draws meets it. Two readings that disagree are a reading to check, not a failed check.
describe('an access reading in conflict is not a failed check', () => {
  const frontage = { parcel_ogc_fid: 1, landlocked: false, n_segments: 1, total_frontage_ft: 400,
    primary: { length_ft: 400, bearing_deg: 90, midpoint_2274: [1731153, 669193] as [number, number], geom_2274: { type: 'LineString', coordinates: [[1731058.6, 669370.7], [1731247.6, 669016.7]] } } };
  const none = { type: 'none', message: 'no boundary on a mapped street' };
  const conflict = planChecks({ engine: heimanEngine, access: accessFinding({ frontage, engineAccess: none, flags: [], drives: null, streetOnFrontage: true }), site: graded });

  it('street access is listed with no verdict, says what disagrees, and leaves the block failure as the only failing check', () => {
    const row = conflict.checks.find(c => c.id === 'access.street')!;
    expect(row).toMatchObject({ status: 'none', result: 'readings disagree: the engine reads none; the parcel map shows 400 ft of street frontage and the plan\'s street meets it' });
    expect(conflict.failed.map(c => c.id)).toEqual(['block.length']);
    expect(conflict.noAccess).toBeNull();
    expect(checksCount(conflict)).toBe('1 of 8 checks fail');
    expect(accessFlag(conflict)).toBeNull();
  });

  it('the same parcel and engine reading with no plan street on the frontage still fails street access', () => {
    const still = planChecks({ engine: heimanEngine, access: accessFinding({ frontage, engineAccess: none, flags: [], drives: null, streetOnFrontage: false }), site: graded });
    expect(still.failed.map(c => c.id)).toEqual(['access.street', 'block.length']);
    expect(still.checks.find(c => c.id === 'access.street')!.result).toBe('none on record');
  });

  it('the Grading header may say its own checks pass, and the conflict is not listed as a failure under it', () => {
    render(<GradingPanel state={{ status: 'done', report: gradingReport }} planChecks={conflict} />);
    expect(screen.getByTestId('grading-checks-section').querySelector('h4')?.textContent).toBe('Design checks · all 2 grading checks pass');
    expect(screen.getByTestId('grading-plan-fails').textContent).not.toContain('Street access');
  });

  it('the headline constant is the one the list reads', () => {
    expect(accessFinding({ frontage, engineAccess: none, flags: [], drives: null, streetOnFrontage: true })?.headline).toBe(ACCESS_READING_CONFLICT);
  });
});
