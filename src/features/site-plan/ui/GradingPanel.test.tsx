import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import GradingPanel, { contourSegments, lotOf } from './GradingPanel';
import type { GradingReport } from '../render3d/gradingReport';

const report: GradingReport = {
  map: { x0: 0, y0: 0, cellM: 2, nx: 2, ny: 2, depthM: new Float32Array([-1, 0.5, 0, 2]), existingFt: new Float32Array([500, 501, 502, 503]), finishedFt: new Float32Array([499, 501.5, 502, 505]) },
  streetArrows: [],
  earthwork: { cutCy: 1200, fillCy: 900, netCy: -300, streetCutCy: 400, streetFillCy: 100, disturbedAcres: 1.2, cellFt: 7 },
  pads: [{ id: 'h1', label: 'House 1', engineFt: 506.6, modelFt: 506.6, existingLowFt: 505, existingHighFt: 509, cutFt: 2.4, fillFt: 1.6 }],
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
