import { describe, expect, it } from 'vitest';
import {
  classifyFitFailure,
  fitBadge,
  fitStateForResult,
  maturityForAuthoredDesign,
  placementStateFromHouse,
} from './planStates';
import { catalogFitRows } from './catalogFit';
import { WEST_HEIMAN_DESIGNS } from './westHeimanDesigns';
import type { Element } from '../../../engine/types';

describe('design maturity ≠ fit ≠ placement', () => {
  it('marks geometric clears as provisional when governing rules are not loaded', () => {
    expect(
      fitStateForResult({ ran: true, placed: true, governingRulesLoaded: false }),
    ).toBe('provisional');
    expect(
      fitStateForResult({ ran: true, placed: true, governingRulesLoaded: true }),
    ).toBe('checked');
    expect(
      fitStateForResult({ ran: true, placed: false, governingRulesLoaded: false }),
    ).toBe('failed');
    expect(fitBadge('provisional')).toMatch(/provisional/);
  });

  it('classifies fit failures into named categories', () => {
    expect(classifyFitFailure('The roof height exceeds the recorded 35 ft limit.').category).toBe('height');
    expect(classifyFitFailure('The rear garage needs a separately mapped alley.').category).toBe('alley');
    expect(classifyFitFailure('Choose a detached house lot.').category).toBe('typology');
  });

  it('labels recorded / illustrative placement distinctly from pads and locks', () => {
    expect(placementStateFromHouse({})).toBe('pad');
    expect(
      placementStateFromHouse({
        housingDesignId: 'tn-west-heiman-b2-study-v1',
        housingAssignmentSource: 'recorded',
        housingPlacementStatus: 'schematic',
      }),
    ).toBe('recorded');
    expect(
      placementStateFromHouse({
        housingDesignId: 'x',
        housingAssignmentSource: 'manual',
        housingPlacementStatus: 'placed',
      }),
    ).toBe('applied');
    expect(placementStateFromHouse({
      housingDesignId: 'x', housingPlacementStatus: 'placed', housingAssignmentLocked: true,
    })).toBe('applied-locked');
  });

  it('keeps authored designs schematic until dimensioned sheets exist', () => {
    expect(maturityForAuthoredDesign({ designId: 'tn-west-heiman-b2-study-v1' })).toBe('schematic');
    expect(
      maturityForAuthoredDesign({
        designId: 'tn-west-heiman-b2-study-v1',
        dimensionedIds: new Set(['tn-west-heiman-b2-study-v1']),
      }),
    ).toBe('dimensioned');
  });

  it('does not sell zero-fit under missing SP as a verified rejection badge', () => {
    const house = {
      id: 'h1',
      name: 'House',
      type: 'building',
      geometry: {
        type: 'Polygon',
        coordinates: [[[0, 0], [6, 0], [6, 12], [0, 12], [0, 0]]],
      },
      properties: { house: true },
      metadata: { createdAt: '', updatedAt: '', source: 'test' },
    } as unknown as Element;
    const rows = catalogFitRows(WEST_HEIMAN_DESIGNS, house, [house], null, null, {
      governingRulesLoaded: false,
    });
    for (const r of rows.filter((x) => x.status === 'no-fit')) {
      expect(r.badge).toMatch(/not loaded|geometry/i);
      expect(r.badge).not.toMatch(/SP compliance verified/i);
      expect(r.fitState).toBe('failed');
      expect(r.failure?.category).toBeTruthy();
    }
  });
});
