import { describe, it, expect } from 'vitest';
import type { SiteMetrics } from '../../../engine/types';
import { parkingCounts, parkingCountsDisagree, parkingCountsLine, parkingReviewParts, parkingStallsUntraced, parkingSupplyForAdequacy } from './parkingCounts';
import { builtSummary } from './BuiltHeadline';
import type { Element } from '../../../engine/types';

describe('one parking reading, named the same everywhere (audit 2026-11-26)', () => {
  // 6420 Holt Rd: 150 drawn, 64 in the engine summary, 0 reachable (the drive stops short), 115 required
  const holt = { totalUnits: 66, totalBuiltSF: 70000, stallsDrawn: 150, stallsReported: 64, stallsReachable: 0, stallsProvided: 0, stallsRequired: 115 } as SiteMetrics;

  it('names each count; a reachable zero is shown as reachable, not as the supply', () => {
    const c = parkingCounts(holt);
    expect(parkingCountsDisagree(c)).toBe(true);
    expect(parkingCountsLine(c)).toBe('150 drawn · 64 in the engine summary · 0 reachable from the street · 115 required');
    expect(parkingSupplyForAdequacy(c)).toBe(0);
  });

  it('shows all three review stages even at parity, and separates an unchecked route from zero', () => {
    expect(parkingReviewParts(parkingCounts({ stallsDrawn: 49, stallsReachable: 49, stallsRequired: 49 } as SiteMetrics)))
      .toEqual(['49 drawn', '49 reachable', '49 required']);
    expect(parkingReviewParts(parkingCounts(holt))).toEqual(['150 drawn', '64 reported', '0 reachable', '115 required']);
    expect(parkingReviewParts(parkingCounts({ stallsDrawn: 49, stallsRequired: 49 } as SiteMetrics)))
      .toContain('reachability not checked');
  });

  it('the headline says the same three counts, not "0 stalls"', () => {
    const bar = { id: 'mfgen-bldg-1', type: 'building', name: 'A', geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
      properties: { floors: 3, use: 'residential', unitMix: [{ type: '1br', count: 66, avgSqft: 700 }] }, metadata: {} } as unknown as Element;
    const s = builtSummary(holt, [bar]);
    expect(s?.headline).toContain('stalls: 150 drawn, 64 in the engine summary, 0 reachable from the street');
    expect(s?.headline).not.toMatch(/(^|· )0 stalls/);
    expect(s?.stallsPerUnit).toBeNull();
  });

  it('one figure when the counts agree; unknown reachability is left out, not printed as 0', () => {
    const c = parkingCounts({ stallsDrawn: 64, stallsReported: 64, stallsRequired: 64 } as SiteMetrics);
    expect(parkingCountsDisagree(c)).toBe(false);
    expect(parkingCountsLine(c)).toBe('64 drawn · 64 required');
    expect(c.reachable).toBeNull();
  });
});

describe('stalls nobody traced a route to (audit 9379472: Main 252 against 240)', () => {
  const garage = { id: 'wrap-garage', type: 'parking', geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] }, properties: { structured: true } } as unknown as Element;
  const house = { id: 'sfv1-pad-1', type: 'building', geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] }, properties: {} } as unknown as Element;
  it('counts the supply as untraced when no reachable count was taken', () => {
    expect(parkingStallsUntraced([garage], { stallsDrawn: 252, stallsRequired: 240 } as unknown as SiteMetrics)).toBe(252);
  });
  it('says nothing once the routes were traced, even to zero', () => {
    expect(parkingStallsUntraced([garage], { stallsDrawn: 252, stallsReachable: 252, stallsRequired: 240 } as unknown as SiteMetrics)).toBeNull();
    expect(parkingStallsUntraced([garage], { stallsDrawn: 47, stallsReachable: 0, stallsRequired: 49 } as unknown as SiteMetrics)).toBeNull();
  });
  it('leaves houses on their own lots alone, and a plan with no stalls', () => {
    expect(parkingStallsUntraced([house], { stallsDrawn: 10, stallsRequired: 10 } as unknown as SiteMetrics)).toBeNull();
    expect(parkingStallsUntraced([garage], { stallsDrawn: 0 } as unknown as SiteMetrics)).toBeNull();
  });
});

describe('the stall takeoff beside the other counts (audit 99ebcc9, C3)', () => {
  it('names the takeoff where it differs from the reachable supply', async () => {
    const { parkingCounts, parkingCountsLine } = await import('./parkingCounts');
    const c = parkingCounts({ stallsDrawn: 211, stallsReported: 126, stallsReachable: 211, stallsFitted: 190, stallsRequired: 202 } as never);
    expect(c.fitted).toBe(190);
    expect(parkingCountsLine(c)).toBe('211 drawn · 126 in the engine summary · 190 usable at 9 × 18 ft on an aisle · 202 required');
    const same = parkingCounts({ stallsDrawn: 263, stallsReachable: 263, stallsFitted: 263, stallsRequired: 263 } as never);
    expect(parkingCountsLine(same)).toBe('263 drawn · 263 required');
  });
});

it('labels any separate surface takeoff so it cannot be read as the garage count', () => {
  expect(parkingCountsLine(parkingCounts({ stallsStructured: 238, stallsReachable: 176 } as SiteMetrics)))
    .toBe('238 in a garage (structured parking) · 176 reachable from the street');
  expect(parkingCountsLine(parkingCounts({ stallsStructured: 238, stallsReachable: 176, stallsFitted: 0 } as SiteMetrics)))
    .toBe('238 in a garage (structured parking) · 176 reachable from the street · 0 usable surface stalls at 9 × 18 ft on an aisle');
});

it('compares the reported site total with the sum of the garage and surface inventory', () => {
  const measured = { stallsStructured: 59, stallsDrawn: 95, stallsReported: 154 } as SiteMetrics;
  expect(parkingCountsDisagree(parkingCounts(measured))).toBe(false);
  expect(parkingSupplyForAdequacy(parkingCounts(measured))).toBe(154);
  expect(parkingCountsDisagree(parkingCounts({ ...measured, stallsReported: 95 }))).toBe(true);
});


it('does not describe the preliminary bay-fit estimate as usable beside a modeled receipt', () => {
  const counts = parkingCounts({stallsDrawn:126,stallsFitted:128,stallsEligibleSurface:0,stallsRequired:126} as SiteMetrics);
  const line = parkingCountsLine(counts);
  // once the screen has run, its count stands for the bay-fit stage (NUM-9, 1011 21st Ave N)
  expect(line).not.toContain('bay-fit estimate');
  expect(line).toContain('0 meet the modeled surface screen');
  expect(line).not.toContain('128 usable');
  // before it runs, the estimate is named for what it is
  expect(parkingCountsLine(parkingCounts({stallsDrawn:126,stallsFitted:128,stallsEligibleSurface:null,stallsRequired:126} as SiteMetrics)))
    .toContain('128 in the preliminary bay-fit estimate');
});

it('names every drawn surface stall the screen does not pass, and why (1011 21st Ave N)', () => {
  const line = parkingCountsLine(parkingCounts({ stallsDrawn: 95, stallsFitted: 94, stallsEligibleSurface: 93, stallsRequired: 0,
    parkingRequiredBasis: 'Urban Zoning Overlay: no minimum (Metro Code 17.20.040.G)',
    stallsScreenFailures: [{ reason: 'open onto no drive aisle', stalls: 1, bays: ['the 12-stall bay'] }, { reason: 'stand past the property line', stalls: 1, bays: ['the 5-stall bay'] }] } as SiteMetrics));
  expect(line).toBe('95 drawn · 93 meet the modeled surface screen: 1 stall in the 12-stall bay opens onto no drive aisle; 1 stall in the 5-stall bay stands past the property line'
    + ' · 0 required by code (Urban Zoning Overlay: no minimum (Metro Code 17.20.040.G))');
});

it('does not flag Mt View when the modeled surface screen equals the drawn supply', () => {
  const supplied = { stallsDrawn: 48, stallsReported: 48, stallsReachable: 48,
    stallsFitted: 48, stallsEligibleSurface: 48, stallsRequired: 48 } as SiteMetrics;
  expect(parkingCountsDisagree(parkingCounts(supplied))).toBe(false);
  expect(parkingCountsDisagree(parkingCounts({ ...supplied, stallsEligibleSurface: 47 }))).toBe(true);
  expect(parkingSupplyForAdequacy(parkingCounts({ ...supplied, stallsEligibleSurface: null }))).toBe(null);
});
