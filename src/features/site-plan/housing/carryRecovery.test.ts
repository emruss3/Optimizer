import { describe, expect, it } from 'vitest';
import type { Element } from '../../../engine/types';
import { feature4326To3857 } from '../../../utils/reproject';
import fixture from '../api/__fixtures__/heiman-550510.json';
import { sfV1ToElements, type SfV1Response } from '../api/sfV1Plan';
import { assignmentFor, carryAssignments, commitConcept, stampHomeAssignment, type HomeAssignment } from './carry';
import { parentLotOf } from './eligibility';
import { pointInPolygon, type Pt } from './lotFit';

const base = sfV1ToElements(fixture.plan as unknown as SfV1Response).elements;
const boundary = feature4326To3857(fixture.parcelGeometry as GeoJSON.Polygon) as Element['geometry'];
const setbacks = { front: 20, side: 5, rear: 20 };
const design = 'tn-middle-gh02-v1'; // Compact Terrace at revision 7, Belmont Terrace at 8.
function saved(id: string, locked: boolean): HomeAssignment {
  const placed = commitConcept(design, id, base, boundary, null, '7');
  if (!placed.ok) throw new Error(placed.reason);
  const stamped = stampHomeAssignment(placed.elements, id, base, locked, 'study');
  const choice = assignmentFor(id, stamped, design, 'concept');
  if (!choice?.identity?.modelFingerprint) throw new Error('Missing placed home identity');
  return JSON.parse(JSON.stringify(choice)) as HomeAssignment;
}
const recover = (a: HomeAssignment) =>
  carryAssignments([a], base, setbacks, null, boundary, 'detached', undefined, undefined, 'recovery');

describe('browser recovery on the original base plan', () => {
  it.each([true, false])('restores Compact Terrace on concave Heiman Lot 3 with lock=%s', lock => {
    const id = 'sfv1-pad-3';
    const a = saved(id, lock);
    const lot = parentLotOf(base.find(e => e.id === id)!, base)!;
    expect(a.lotLabel).toBe('Lot 3');
    expect(pointInPolygon(a.lotCentre, (lot.geometry as GeoJSON.Polygon).coordinates[0] as Pt[])).toBe(false);
    expect(commitConcept(design, id, base, boundary, null, '8').ok).toBe(false);
    const result = recover(a);
    expect(result.lost).toEqual([]);
    expect(result.kept).toEqual([{ lotLabel: 'Lot 3', designId: design }]);
    expect(result.elements.find(e => e.id === id)?.properties.housingAssetVersion).toBe('7');
    expect(result.next).toEqual([a]);
  });

  it('keeps an unlocked release on reload even where the new catalogue release also fits', () => {
    const a = saved('sfv1-pad-5', false);
    expect(recover(a).next[0]?.identity?.assetVersion).toBe('7');
    expect(carryAssignments([a], base, setbacks, null, boundary).next[0]?.identity?.assetVersion).toBe('8');
  });

  it('retains an unlocked choice as a conflict when the saved model cannot be reproduced', () => {
    const a = saved('sfv1-pad-5', false);
    for (const delta of [{ modelFingerprint: 'changed' }, { assetVersion: 'unavailable' }]) {
      const choice = { ...a, identity: { ...a.identity!, ...delta } };
      const result = recover(choice);
      expect(result.kept).toEqual([]);
      expect(result.lost[0]?.reason).toMatch(/fingerprint|revision/);
      expect(result.elements).toBe(base);
      expect(result.next).toEqual([choice]);
    }
  });

  it('refuses a near match on reload even where an ordinary re-solve accepts it', () => {
    const a = saved('sfv1-pad-5', false);
    const changed: HomeAssignment[] = [
      { ...a, lotCentre: [a.lotCentre[0] + 0.1, a.lotCentre[1]] },
      { ...a, lotAreaSf: a.lotAreaSf + 1 },
    ];
    for (const choice of changed) {
      expect(carryAssignments([choice], base, setbacks, null, boundary).kept).toHaveLength(1);
      const result = recover(choice);
      expect(result.lost[0]?.reason).toContain('not on this plan');
      expect(result.elements).toBe(base);
      expect(result.next).toEqual([choice]);
    }
  });

  it('matches an assigned townhome by its saved solver pad and still checks the fit', () => {
    const house = base.find(e => e.id === 'sfv1-pad-5')!;
    const pad = { ...house, properties: { ...house.properties, townhome: true } };
    const a = assignmentFor(pad.id, [pad], design, 'concept')!;
    const replacement = { ...pad, geometry: base.find(e => e.id === 'sfv1-pad-1')!.geometry };
    const stamped = stampHomeAssignment([replacement], pad.id, [pad], false);
    const result = carryAssignments([a], stamped, setbacks, null, boundary, 'attached', undefined,
      (_, id) => `fit check for ${id}`, 'recovery');
    expect(result.lost[0]?.reason).toBe(`fit check for ${pad.id}`);
    expect(result.elements).toBe(stamped);
  });
});
