import { describe, expect, it } from 'vitest';
import type { Element } from '../../../engine/types';
import fixture from '../api/__fixtures__/delk-675423.json';
import { sfV1ToElements, type SfV1Response } from '../api/sfV1Plan';
import { assignmentsFromElements, commitConcept, stampHomeAssignment } from './carry';
import { program } from './drawings';
import { parentLotOf } from './eligibility';
import { findHome } from './originalDesigns';
import { placementStateFromHouse } from './planStates';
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

  it('keeps recorded existing houses out, and prices the homes the app placed itself (owner, 12-08: everything ties out)', () => {
    const elements = result.elements.map(e => {
      if (e.id === 'sfv1-pad-1') return { ...assignment(e, 'reference', 1200, 2), properties: { ...assignment(e, 'reference', 1200, 2).properties, housingPlacementKind: 'recorded' } };
      if (e.id === 'sfv1-pad-2') return { ...assignment(e, 'starter', 1400, 3), properties: { ...assignment(e, 'starter', 1400, 3).properties, housingAssignmentSource: 'starter' } };
      return e;
    });
    const takeoff = housePricingTakeoff(elements, result.summary.lots)!;
    // the recorded house stays out; the starter home drawn on lot 2 is priced at its 1,400 SF
    expect(takeoff.assignedHomes).toBe(1);
    expect(takeoff.assignedHeatedSf).toBe(1400);
    expect(takeoff.unassignedHomes).toBe(result.summary.lots - 1);
  });

  it('sizes an authored-exterior home placed before its model was measured from the model', () => {
    const elements = result.elements.map(e => e.id !== 'sfv1-pad-2' ? e : { ...e, properties: { ...assignment(e, 'starter', 1, 3).properties,
      housingAssignmentSource: 'starter', housingDesignId: 'tn-middle-gh02-v1', housingAssetVersion:'7', housingHeatedSf: undefined } });
    const takeoff = housePricingTakeoff(elements, result.summary.lots)!;
    expect(takeoff.assignedHeatedSf).toBe(1363.78);
  });

  it('prices and rehydrates a manual replacement on a recorded lot, without changing the lot provenance', () => {
    const houseId = 'sfv1-pad-1';
    const seed = commitConcept('tn-court-cottage-v1', houseId, result.elements);
    if (!seed.ok) throw new Error(seed.reason);
    const lotId = parentLotOf(seed.elements.find(e => e.id === houseId)!, seed.elements)?.id;
    expect(lotId).toBeTruthy();
    const recorded = seed.elements.map(e => e.id !== houseId ? e : {
      ...e,
      properties: {
        ...e.properties,
        housingAssignmentSource: 'recorded',
        housingPlacementKind: 'recorded',
        housingPlacementStatus: 'schematic',
        housingStandIn: true,
        housingNeedsRecheck: true,
        recordedType: 'recorded-lot-type',
        lotId,
      },
    });
    expect(housePricingTakeoff(recorded, result.summary.lots)).toBeNull();
    expect(assignmentsFromElements(recorded)).toEqual([]);

    const design = findHome('tn-pocket-cottage-v1')!;
    const replacement = commitConcept(design.id, houseId, recorded);
    if (!replacement.ok) throw new Error(replacement.reason);
    const assigned = stampHomeAssignment(replacement.elements, houseId, recorded, true, 'study');
    const reopened = JSON.parse(JSON.stringify(assigned)) as Element[];
    const house = reopened.find(e => e.id === houseId)!;

    expect(house.properties).toMatchObject({
      housingAssignmentSource: 'manual',
      housingPlacementStatus: 'placed',
      housingAssignmentIntent: 'study',
      housingDesignId: design.id,
      recordedType: 'recorded-lot-type',
      lotId,
    });
    expect(house.properties.housingPlacementKind).toBeUndefined();
    expect(house.properties.housingStandIn).toBeUndefined();
    expect(house.properties.housingNeedsRecheck).toBeUndefined();
    expect(placementStateFromHouse(house.properties)).toBe('applied-locked');
    expect(assignmentsFromElements(reopened)).toEqual([
      expect.objectContaining({ designId: design.id, kind: 'concept', intent: 'study', lock: true }),
    ]);
    const designProgram = program(design);
    expect(housePricingTakeoff(reopened, result.summary.lots)).toMatchObject({
      assignedHomes: 1,
      assignedHeatedSf: designProgram.heated,
      unassignedHomes: result.summary.lots - 1,
      byDesign: [{ designId: design.id, beds: designProgram.beds, homes: 1 }],
    });
  });
});
