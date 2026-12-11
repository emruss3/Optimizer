import { describe, expect, it } from 'vitest';
import type { Element } from '../../../engine/types';
import {
  matchPlacementSummary,
  proposeBatchFromMatches,
  schemePlanStatus,
} from './schemePlanStatus';
import { WEST_HEIMAN_IDS } from './westHeimanDesigns';

function house(
  id: string,
  lotId: string,
  props: Record<string, unknown> = {},
): Element {
  return {
    id,
    name: id,
    type: 'building',
    geometry: { type: 'Polygon', coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]] },
    properties: { house: true, lotId, ...props },
    metadata: { createdAt: '', updatedAt: '', source: 'test' },
  } as unknown as Element;
}

function lot(id: string, name: string): Element {
  return {
    id,
    name,
    type: 'other',
    geometry: { type: 'Polygon', coordinates: [[[0, 0], [20, 0], [20, 20], [0, 20], [0, 0]]] },
    properties: {},
    metadata: { createdAt: '', updatedAt: '', source: 'test' },
  } as unknown as Element;
}

describe('catalogue match ≠ selected placement', () => {
  it('counts Bowfield-style matches without counting them as placements', () => {
    const elements = [
      lot('sfv1-lot-1', 'Lot 1'),
      lot('sfv1-lot-2', 'Lot 2'),
      house('sfv1-pad-1', 'sfv1-lot-1', { housePlan: '5633-00365', floorplanId: 'abc' }),
      house('sfv1-pad-2', 'sfv1-lot-2', { housePlan: '526-00035' }),
    ];
    const s = schemePlanStatus(elements);
    expect(s.lots).toBe(2);
    expect(s.catalogueMatches).toBe(2);
    expect(s.selectedPlacements).toBe(0);
    expect(s.provisionalPads).toBe(2);
    // an engine match is not a home on the lot: both lots are Empty, in the words every screen uses
    expect(s.rows.map(r => r.state)).toEqual(['empty', 'empty']);
    expect(matchPlacementSummary(s)).toBe('2 lots: 2 empty');
  });

  it('keys lots by stable lotId, not array index', () => {
    const elements = [
      lot('lanes-lot-41', 'Lot 41'),
      house('lanes-house-41', 'lanes-lot-41', {
        housingDesignId: WEST_HEIMAN_IDS[0],
        housingAssignmentSource: 'recorded',
        housingPlacementStatus: 'schematic',
        unitIndex: 41,
      }),
    ];
    const s = schemePlanStatus(elements);
    expect(s.rows[0]!.lotKey).toBe('lanes-lot-41');
    expect(s.selectedPlacements).toBe(1);
    expect(s.recordedIllustrative).toBe(1);
  });

  it('builds a reviewable batch proposal from matches and recorded types', () => {
    const elements = [
      lot('sfv1-lot-1', 'Lot 1'),
      lot('lanes-lot-37', 'Lot 37'),
      house('sfv1-pad-1', 'sfv1-lot-1', { housePlan: '5633-00365' }),
      house('lanes-house-37', 'lanes-lot-37', { recordedType: 'D' }),
    ];
    const proposals = proposeBatchFromMatches(elements, {
      recordedTypeDesigns: { D: WEST_HEIMAN_IDS[0] },
    });
    expect(proposals).toHaveLength(2);
    expect(proposals.find((p) => p.lotKey === 'sfv1-lot-1')?.source).toBe('engine-match');
    expect(proposals.find((p) => p.lotKey === 'lanes-lot-37')?.note).toMatch(/Stand-in/);
  });
});
