import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import UtilitiesPanel from './UtilitiesPanel';
import { planChecks } from '../api/planChecks';
import type { GradingReport } from '../render3d/gradingReport';
import { utilitiesPlan } from '../render3d/utilitiesPlan';
import type { StreetProfile } from '../render3d/streetDesign';

const pts: Array<[number, number]> = Array.from({ length: 11 }, (_, i) => [i * 10, 0]);
const street: StreetProfile = { id: 's1', pts, s: pts.map(p => p[0]), ground: pts.map(() => 2), design: pts.map(p => 2 - p[0] * 0.02), maxGrade: 0.02, minK: null, flatM: 0, junctions: [] };
const plan = utilitiesPlan({ profiles: [street], streets: [[[0, -5], [100, -5], [100, 5], [0, 5]]], zeroFt: 500,
  homes: [{ id: 'sfv1-pad-1', label: 'Belmont Terrace', floorM: 2.5, ring: [[20, 15], [30, 15], [30, 27], [20, 27]] }] });
const report = {
  map: { x0: -10, y0: -20, cellM: 2, nx: 70, ny: 30, depthM: new Float32Array(2100), existingFt: new Float32Array(2100), finishedFt: new Float32Array(2100) },
  outlines: [], walls: [], wallGroups: [], streetArrows: [],
} as unknown as GradingReport;

describe('the Utilities view', () => {
  it('keeps the failing plan check visible without quoting zero costs or lengths for an untraced drive', () => {
    const untraced = utilitiesPlan({ profiles: [], streets: [], zeroFt: 500, homes: [
      { id: 'sfv1-pad-1', label: 'House', floorM: 2, ring: [[0, 0], [0, 10], [10, 10], [10, 0]] },
    ] });
    const checks = planChecks({ site: { terrain: true, measured: {
      cutCy: 95, fillCy: 55, served: untraced.sewer.laterals.length, buildings: 1,
    } } });
    render(<UtilitiesPanel state={{ status: 'done', report, plan: { ...untraced, singleDriveFt: null },
      rates: { sewer_main_lf: { value: 125 } } }} planChecks={checks} />);
    expect(screen.getByTestId('utilities-drive-note').textContent).toContain('Service lengths are unknown');
    expect(screen.getByTestId('utilities-panel').textContent).toContain('One building needs confirmed water, sewer and electric routes');
    expect(screen.getByTestId('utilities-plan-fails').textContent).toContain('Utilities reach the buildings: 0 of 1 building served');
    expect(screen.getByTestId('utilities-panel').textContent).not.toMatch(/\$0|\b0 (?:LF|ft)\b|all .*checks pass/i);
    expect(screen.queryByTestId('utilities-totals')).toBeNull();
    expect(screen.queryByTestId('utilities-costs')).toBeNull();
  });

  it('reports unknown services without a zero cost or a gravity verdict for an untraced driveway', () => {
    render(<UtilitiesPanel state={{ status: 'done', report, plan: { ...plan, singleDriveFt: null }, rates: null, sitework: { perLot: 39097, lots: 1 } }}
      sheet={{ address: '0 Martingale Dr', revision: '477ff91a', driveNote: 'Driveway length unknown.' }} />);
    expect(screen.getByTestId('utilities-drive-note').textContent).toContain('Driveway length unknown');
    expect(screen.getByTestId('utilities-panel').textContent).toContain('477ff91a');
    expect(screen.getByTestId('utilities-ties').textContent).toContain('sitework allowance of $39,097 per lot');
    expect(screen.queryByTestId('utilities-costs')).toBeNull();
    expect(screen.queryByText(/every home drains/)).toBeNull();
  });

  it('shows the takeoff, the gravity check, the costs at the cost set prices, and the per-lot allowance when the pro forma uses one', () => {
    render(<UtilitiesPanel state={{ status: 'done', report, plan, rates: { sewer_main_lf: { value: 125 } }, sitework: { perLot: 39097, lots: 24 } }} sheet={{ address: '2601 OSAGE ST', revision: 'd555fc98' }} />);
    expect(screen.getByTestId('utilities-totals').textContent).toMatch(/Sewer main.*328 LF/);
    expect(screen.getByTestId('utilities-checks').querySelector('[data-check="sewer.gravity"]')?.getAttribute('data-pass')).toBe('true');
    expect(screen.getByTestId('utilities-costs').textContent).toMatch(/\$41,000/);
    expect(screen.getByTestId('utilities-ties').textContent).toMatch(/\$39,097 per lot/);
    expect(screen.getByTestId('utilities-laterals').textContent).toMatch(/Belmont Terrace.*gravity/);
  });

  it('reports the measured connection without claiming gravity drainage on an unknown public main', () => {
    const connected = utilitiesPlan({ profiles: [], streets: [], zeroFt: 500, existingStreets: [[[0, 0], [100, 0]]],
      homes: [{ id: 'sfv1-pad-1', label: 'House', floorM: 2, ring: [[0, 10], [10, 10], [10, 20], [0, 20]] }] });
    render(<UtilitiesPanel state={{ status: 'done', report, plan: connected,
      rates: { sewer_lateral_lf: { value: null }, water_service_lf: { value: ' ' } },
      priced: { waterMainLf: 0, sewerMainLf: 0, total: null } }} />);
    const totals = screen.getByTestId('utilities-totals').textContent;
    expect(totals).toMatch(/Water and sewer1 of 1 building/);
    expect(totals).toContain('0 of 1 · 1 unknown');
    expect(totals).not.toMatch(/every .* drains|pump/);
    expect(totals).toContain('prices unavailable');
    expect(screen.getByTestId('utilities-ties').textContent).not.toMatch(/✓/);
    expect(screen.getByTestId('utilities-costs').textContent).not.toContain('$0');
    expect(screen.getByTestId('utilities-checks').querySelector('[data-check="sewer.gravity"]')?.textContent).toContain('Not evaluated');
  });

  it('distinguishes assumed private lines from confirmed taps and marks a partial subtotal', () => {
    const modeled = utilitiesPlan({ profiles: [], streets: [], zeroFt: 500, existingStreets: [[[-10, 0], [25, 0]]],
      homes: [0, 11].map(x => ({ id: 'pad-' + x, label: 'House', floorM: 2, ring: [[x, 40], [x + 10, 40], [x + 10, 52], [x, 52]] })) });
    render(<UtilitiesPanel state={{ status: 'done', report, plan: modeled, rates: { sewer_main_lf: { value: 125 } } }} />);
    expect(screen.getByTestId('utilities-totals').textContent).toContain('2 on modeled private mains · public tap assumed');
    expect(screen.getByTestId('utilities-totals').textContent).toContain('partial cost');
    expect(screen.getByTestId('utilities-laterals').textContent).toContain('modeled private main');
    expect(screen.getByTestId('utilities-map').textContent).toContain('modeled tie-in');
    expect(screen.getByTestId('utilities-checks').querySelector('[data-check="site.private"]')?.textContent).toContain('Not evaluated');
  });

  it('matches services by building and identifies missing routes for each utility', () => {
    const partial = { ...plan, sizing: [...plan.sizing, { ...plan.sizing[0]!, home: 'other' }],
      water: { ...plan.water, services: [{ ...plan.water.services[0]!, home: 'other' }] } };
    render(<UtilitiesPanel state={{ status: 'done', report, plan: partial, rates: null }} />);
    expect(screen.getByTestId('utilities-totals').textContent).toContain('0 of 2 buildings');
    expect(screen.getByTestId('utilities-service-gaps').textContent).toContain('water for 1 building, sewer for 1 building, electric for 1 building');
  });

  it('confirms the tie-out when the pro forma priced the same water and sewer quantities', () => {
    render(<UtilitiesPanel state={{ status: 'done', report, plan, rates: null, priced: { waterMainLf: plan.quantities.waterMainLf, sewerMainLf: plan.quantities.sewerMainLf, total: null } }} />);
    expect(screen.getByTestId('utilities-ties').textContent).toMatch(/Pro forma matches the main lengths/);
    expect(screen.getByTestId('utilities-ties').textContent).not.toMatch(/services|hydrants|manholes|conduit/);
  });

  it('says an apartment plan\'s all-in hard cost includes the sitework, instead of claiming these quantities are priced', () => {
    render(<UtilitiesPanel state={{ status: 'done', report, plan, rates: null, allInHardCost: { perGsf: 277, gsf: 120345 } }} />);
    const ties = screen.getByTestId('utilities-ties').textContent!;
    expect(ties).toMatch(/\$277 per GSF on 120,345 GSF, sitework included/);
    expect(ties).not.toMatch(/prices sitework from these quantities/);
  });

  it('says when the utilities cannot be laid out', () => {
    render(<UtilitiesPanel state={{ status: 'error', reason: 'terrain data is unavailable for this parcel' }} />);
    expect(screen.getByTestId('utilities-error').textContent).toMatch(/terrain data is unavailable/);
  });

  it('counts the unassessed storm outlet in the 451 Ponder utility summary', () => {
    const checks = [
      ...plan.checks.map(c => c.id === 'storm.outfall'
        ? { ...c, pass: false, notEvaluated: true, value: 'No streets' }
        : { ...c, pass: true }),
      { id: 'mains.alignment', label: 'Mains in alleys', pass: true, value: '58 served', limit: 'Follow the alley' },
      { id: 'mains.surface', label: 'Finished surface', pass: true, value: 'Measured', limit: 'Use the plan' },
    ];
    render(<UtilitiesPanel state={{ status: 'done', report, plan: { ...plan, checks }, rates: null }} />);
    const section = screen.getByTestId('utilities-checks-section');
    expect(section).toHaveTextContent('5 passed · 1 not evaluated');
    expect(section).not.toHaveTextContent(/all .*checks pass/i);
  });

  // LIVE-5: a check with nothing measured is "Not evaluated", never Pass
  it('labels a not-evaluated utilities check, and the section header does not say all pass on zeros', () => {
    const empty = utilitiesPlan({ profiles: [street], streets: [[[0, -5], [100, -5], [100, 5], [0, 5]]], zeroFt: 500, homes: [] });
    render(<UtilitiesPanel state={{ status: 'done', report, plan: empty, rates: null }} />);
    const gravity = screen.getByTestId('utilities-checks').querySelector('[data-check="sewer.gravity"]')!;
    expect(gravity.getAttribute('data-pass')).toBeNull();
    expect(gravity.textContent).toMatch(/Not evaluated/i);
    expect(screen.getByTestId('utilities-totals').textContent).not.toMatch(/every .* drains/);
    expect(screen.getByTestId('utilities-checks-section').textContent).not.toMatch(/all \d+ utilities checks pass/i);
  });
});
