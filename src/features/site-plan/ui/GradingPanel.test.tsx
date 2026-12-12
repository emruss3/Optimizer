import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import GradingPanel, { contourSegments, lotOf } from './GradingPanel';
import type { GradingReport } from '../render3d/gradingReport';
import { DRIVE_LIMIT_PCT } from '../render3d/driveLimit';
import { STREET_STANDARDS } from '../render3d/streetDesign';

const report: GradingReport = {
  map: { x0: 0, y0: 0, cellM: 2, nx: 2, ny: 2, depthM: new Float32Array([-1, 0.5, 0, 2]), existingFt: new Float32Array([500, 501, 502, 503]), finishedFt: new Float32Array([499, 501.5, 502, 505]) },
  streetArrows: [],
  earthwork: { cutCy: 1200, fillCy: 900, netCy: -300, streetCutCy: 400, streetFillCy: 100, disturbedAcres: 1.2, cellFt: 7 },
  pads: [{ id: 'h1', label: 'House 1', engineFt: 506.6, modelFt: 506.6, existingLowFt: 505, existingHighFt: 509, cutFt: 2.4, fillFt: 1.6 }],
  padBanks: [],
  drives: [{ id: 'd1', label: 'House 1', lengthFt: 40, riseFt: 3, maxGradePct: 7.5, stations: [{ ft: 0, existingFt: 500, finishedFt: 500 }, { ft: 40, existingFt: 504, finishedFt: 503 }] }],
  walks: [], walls: [{ path: [[0, 0], [4, 0]], bottomM: 0, topM: 1.5, height_ft: 4.9, length_ft: 13.1, face_sf: 64.2, cost: 5457, engineering: true }],
  wallGroups: [{ id: 'wall-0', source: 'engine', height_ft: 4.9, length_ft: 13.1, face_sf: 64.2, cost: 5457, engineering: true }],
  tieIn: { maxSlopePct: 30, steepShare: 0 }, streets: [],
  checks: [{ id: 'drive.grade', label: 'Driveway grade', value: '7.5% steepest of 1', limit: '12% max', pass: true }, { id: 'wall.height', label: 'Retaining walls over 4 ft', value: '1 of 1', limit: 'engineered design required', pass: false }],
  reconciliation: [{ label: 'Cut', engine: '1,100 CY', model: '1,200 CY', agrees: true }],
  costs: { earthwork: 38700, walls: 5457 }, outlines: [{ kind: 'building', ring: [[0, 0], [2, 0], [2, 2], [0, 2]] }],
};

describe('the Grading tab', () => {
  it('shows the totals, the map, the checks, the engine beside the 3D, the drives, pads and walls', () => {
    render(<GradingPanel state={{ status: 'done', report }} />);
    expect(screen.getByTestId('grading-totals').textContent).toMatch(/1,200 CY.*900 CY.*300 CY export/);
    // the grading plan first (contours, FF, TW/BW, slope arrows), the cut/fill map one press away
    expect(screen.getByTestId('grading-plan')).toBeTruthy();
    fireEvent.click(screen.getByTestId('grading-mode-cutfill'));
    expect(screen.getByTestId('grading-map')).toBeTruthy();
    expect(screen.getByTestId('grading-checks').querySelector('[data-check="wall.height"]')?.getAttribute('data-pass')).toBe('false');
    expect(screen.getByTestId('grading-reconciliation').textContent).toMatch(/agrees/);
    expect(screen.getByTestId('grading-drives').textContent).toMatch(/7.5%/);
    expect(screen.getByTestId('grading-walls').textContent).toMatch(/engineered/);
    expect(screen.getByTestId('grading-totals').textContent).toMatch(/\$38,700/);
  });

  it('says when the grading cannot be measured', () => {
    render(<GradingPanel state={{ status: 'error', reason: 'terrain data is unavailable for this parcel' }} />);
    expect(screen.getByTestId('grading-error').textContent).toMatch(/terrain data is unavailable/);
  });

  it.each([false, true])('shows a downhill approach from the street for either station order (reverse %s)', reverse => {
    const home: [number, number] = [4.75, 0], street: [number, number] = [4.75, 40];
    const stations = [
      { ft: 0, existingFt: 500, finishedFt: reverse ? 500 : 506.6 },
      { ft: reverse ? 31.2 : 100, existingFt: 501, finishedFt: 502 },
      { ft: 131.2, existingFt: 506.6, finishedFt: reverse ? 506.6 : 500 },
    ];
    const axis = { ...report.drives[0]!, basis: 'axis-study' as const, lengthFt: 131.2, stations,
      from: reverse ? home : street, to: reverse ? street : home, riseFt: reverse ? 6.6 : -6.6 };
    const saved = JSON.stringify(axis);
    const state = { status: 'done' as const, report: { ...report, drives: [axis] } };
    const { rerender } = render(<GradingPanel state={state} sheet={{ driveRoute: { path: [home, street], start: 'street' } }} />);
    const chart = screen.getByTestId('grading-drive-profile');
    expect(chart.textContent).toMatch(/street.*house · 131 ft/);
    expect(chart.textContent).not.toContain('garage');
    expect(screen.getByTestId('grading-drives').textContent).toContain('131.2 ft · -6.6 ft');
    const points = chart.querySelectorAll('polyline')[1]!.getAttribute('points')!.split(' ').map(p => p.split(',').map(Number));
    expect(points[0]![1]).toBeLessThan(points[2]![1]!);
    expect(points[1]![0]).toBeCloseTo(40 + (100 / 131.2) * 312, 1);
    expect(JSON.stringify(axis)).toBe(saved);
    rerender(<GradingPanel state={state} sheet={{ driveRoute: { path: [home, street], start: 'frontage' } }} />);
    expect(chart.textContent).toMatch(/frontage.*house · 131 ft/);
    expect(chart.textContent).not.toMatch(/street|garage/);
    rerender(<GradingPanel state={state} sheet={{ driveRoute: { path: [[4.75, 20], street], start: 'street' } }} />);
    expect(chart.textContent).not.toMatch(/frontage|street|garage|house/);
  });
});

// site audit 12-10: GP-3 (4.65 ac disturbed on a 2.88 ac site), GP-6 (no earthwork cost without walls), GRD-10 (two
// driveway limits) and NUM-10a (the site's acreage, named)
describe('the Grading tab\'s site-work figures', () => {
  it('distinguishes a missing driveway profile from a measured drive', () => {
    render(<GradingPanel state={{ status: 'done', report: { ...report, drives: [] } }}
      sheet={{ driveNote: 'Driveway length unknown.' }} />);
    expect(screen.getByTestId('grading-drive-note').textContent).toContain('Driveway length unknown');
    expect(screen.getByTestId('grading-pads').textContent).toContain('No profile');
    expect(screen.queryByTestId('grading-drive-profile')).toBeNull();
  });

  const ring: Array<[number, number]> = [[0, 0], [100, 0], [100, 100], [0, 100]];
  const onSite: GradingReport = { ...report,
    earthwork: { ...report.earthwork, disturbedAcres: 4.65, disturbedSf: { property: 123010, rightOfWay: 4356, offProperty: 75184 } },
    site: { ring, acres: 2.88, onsiteAcres: 2.82, rightOfWayAcres: 0.1, offsiteAcres: 1.73 } };

  it('reads the disturbed ground on the property, never more than the site, with what is past the line beside it', () => {
    render(<GradingPanel state={{ status: 'done', report: onSite }} sheet={{ acres: '2.89 ac mapped' }} />);
    const totals = screen.getByTestId('grading-totals').textContent!;
    expect(totals).toContain('2.82 ac');
    expect(totals).toContain('on the property, of 2.89 ac mapped');
    expect(totals).toContain('0.1 ac in the street right-of-way');
    expect(totals).toContain('1.73 ac off the property');
    expect(totals).not.toContain('4.65 ac');
    // the header names the same acreage the project header does
    expect(screen.getByTestId('grading-title').textContent).toContain('2.89 ac mapped');
  });

  it('falls back to the parcel ring\'s own area when the sheet gives no acreage, and to the whole area with no property line', () => {
    const { unmount } = render(<GradingPanel state={{ status: 'done', report: onSite }} />);
    expect(screen.getByTestId('grading-totals').textContent).toContain('on the property, of 2.88 ac');
    unmount();
    render(<GradingPanel state={{ status: 'done', report }} />);
    expect(screen.getByTestId('grading-totals').textContent).toContain('1.2 ac');
  });

  it('shows the earthwork cost on a plan with no walls, and no wall cost', () => {
    render(<GradingPanel state={{ status: 'done', report: { ...report, walls: [], wallGroups: [], costs: { earthwork: 40959, walls: null } } }} />);
    const totals = screen.getByTestId('grading-totals').textContent!;
    expect(totals).toContain('$40,959');
    expect(totals).not.toContain('no quantity-based price applied');
  });

  it('marks a driveway over the street standards\' 12%, and one at 12% not', () => {
    expect(DRIVE_LIMIT_PCT).toBe(STREET_STANDARDS.driveMaxGrade * 100);
    const drive = (id: string, pct: number) => ({ ...report.drives[0]!, id, label: id, maxGradePct: pct });
    render(<GradingPanel state={{ status: 'done', report: { ...report, pads: [], drives: [drive('a', 12.4), drive('b', 12)] } }} />);
    const cells = Array.from(screen.getByTestId('grading-drives').querySelectorAll('td')).filter(td => /^1[0-9.]+%$/.test(td.textContent ?? ''));
    const red = (pct: string) => cells.find(td => td.textContent === pct)!.className.includes('text-red-700');
    expect(red('12.4%')).toBe(true);
    expect(red('12%')).toBe(false);
    expect(screen.getByTestId('grading-panel').textContent).toContain(`(${DRIVE_LIMIT_PCT}% limit)`);
    expect(screen.getByTestId('grading-panel').textContent).not.toContain('12.5');
  });
});

describe('the lot schedule', () => {
  it('joins each driveway to its lot, including the drive of a placed home named after its pad', () => {
    expect(lotOf('sfv1-pad-24')).toBe(24);
    expect(lotOf('sfv1-drive-19')).toBe(19);
    expect(lotOf('sfv1-pad-12-home-path-0-0')).toBe(12);
    expect(lotOf('house')).toBeNull();
  });
});

describe('contours', () => {
  it('traces a level through a grid by marching squares', () => {
    // a ramp rising 1 ft per cell to the east: the 1.5 ft contour runs north-south between columns 1 and 2
    const v = new Float32Array([0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3]);
    const segs = contourSegments(v, 4, 3, 1.5);
    expect(segs.length).toBe(2);
    for (const [x1, , x2] of segs) { expect(x1).toBeCloseTo(1.5); expect(x2).toBeCloseTo(1.5); }
  });
});
