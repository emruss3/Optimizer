import { describe, expect, it } from 'vitest';
import type { Element } from '../../../engine/types';
import fixture from '../api/__fixtures__/delk-675423.json';
import { sfV1ToElements, type SfV1Response } from '../api/sfV1Plan';
import { housePricingTakeoff } from './pricingTakeoff';

const result = sfV1ToElements(fixture.deep as unknown as SfV1Response);
const assignment = (element: Element, id: string, area: number, beds: number): Element => ({
  ...element,
  properties: { ...element.properties, housingPlacementStatus: 'placed', housingDesignId: id,
    housePlan: id, housingHeatedSf: area, housingBeds: beds, housingAssetVersion: '1' },
});

describe('house pricing takeoff from the committed scheme', () => {
  it('does not mistake the engine’s suggestions for placed homes', () => {
    expect(housePricingTakeoff(result.elements, result.summary.lots)).toBeNull();
  });

  it('prices the stated inventory on the current drawing and leaves the remaining lots provisional', () => {
    const arrange = (area: number, beds: number) => result.elements.map(e =>
      e.id === 'sfv1-pad-1' ? assignment(e, 'first', area, beds)
        : e.id === 'sfv1-pad-2' ? assignment(e, 'second', 1800, 3) : e);
    const before = housePricingTakeoff(arrange(720, 2), result.summary.lots);
    const after = housePricingTakeoff(arrange(1141, 3), result.summary.lots);
    expect(before).toMatchObject({ assignedHomes: 2, assignedHeatedSf: 2520, unassignedHomes: 3, byDesign: [{ beds: 2 }, { beds: 3 }] });
    expect(after).toMatchObject({ assignedHomes: 2, assignedHeatedSf: 2941, unassignedHomes: 3, byDesign: [{ beds: 3 }, { beds: 3 }] });
  });

  it('keeps reference and starter houses out of committed pricing', () => {
    const elements = result.elements.map(e => {
      if (e.id === 'sfv1-pad-1') return { ...assignment(e, 'reference', 1200, 2), properties: { ...assignment(e, 'reference', 1200, 2).properties, housingPlacementKind: 'recorded' } };
      if (e.id === 'sfv1-pad-2') return { ...assignment(e, 'starter', 1400, 3), properties: { ...assignment(e, 'starter', 1400, 3).properties, housingAssignmentSource: 'starter' } };
      return e;
    });
    expect(housePricingTakeoff(elements, result.summary.lots)).toBeNull();
  });
});
