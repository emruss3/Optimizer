import { describe, expect, it } from 'vitest';
import type { Element } from '../../../engine/types';
import brittany from '../api/__fixtures__/brittany-678964.json';
import nashboro from '../api/__fixtures__/nashboro-672524.json';
import { sfV1ToElements, type SfV1Response } from '../api/sfV1Plan';
import { authoredHomeModelFingerprint, authoredHomeRevision, resolveHomeRender } from '../scene/homeRenderIdentity';
import { buildMassingData } from '../ui/massingData';
import { assignmentsFromElements, carryAssignments, commitConcept, commitConceptBatch, stampHomeAssignment } from './carry';
import { catalogEvidenceFor } from './catalogEvidence';
import { catalogFitRows, isStudyCatalogCandidate, isVerifiedCatalogCandidate } from './catalogFit';
import { designBounds, program, wallsFor } from './drawings';
import { housePricingTakeoff } from './pricingTakeoff';
import { findHome } from './originalDesigns';
import { SUBURBAN_DESIGNS } from './suburbanDesigns';

const [stonegate, willowbend] = SUBURBAN_DESIGNS as [typeof SUBURBAN_DESIGNS[number], typeof SUBURBAN_DESIGNS[number]];
const bs = sfV1ToElements(brittany.plan as unknown as SfV1Response);
const site = brittany.siteBoundary as Element['geometry'];

describe('suburban houses on Brittany Park and Nashboro frontage layouts', () => {
  it('delivers two distinct programs based on the modeled rooms, excluding garages and porches', () => {
    expect(program(stonegate)).toMatchObject({ beds: 4, baths: 2.5, heated: 2692 });
    expect(program(willowbend)).toMatchObject({ beds: 3, baths: 2, heated: 2264 });
    expect(designBounds(stonegate).slice(2)).toEqual([46, 61]);
    expect(designBounds(willowbend).slice(2)).toEqual([52, 68]);
    const keys = wallsFor(willowbend, 0).filter(w => w.other && w.cuts.length).map(w => [w.room, w.other].sort().join('|'));
    expect(keys).toEqual(expect.arrayContaining(['Garage|Mudroom', 'Main hall|Mudroom', 'Laundry|Mudroom']));
    expect(SUBURBAN_DESIGNS.every(h => catalogEvidenceFor(h.id).kind === 'authored-schematic')).toBe(true);
  });

  it('keeps oversized plans out of the action list on constrained frontage lots', () => {
    const n = sfV1ToElements(nashboro.plan as unknown as SfV1Response);
    const house = n.elements.find(e => e.id === 'sfv1-pad-1')!;
    const rows = catalogFitRows(SUBURBAN_DESIGNS, house, n.elements, nashboro.siteBoundary as Element['geometry'], null, { governingRulesLoaded: false });
    // Willowbend's driveway now crosses the seam to the frontage (12-07); the house itself was always inside the setbacks
    expect(rows.filter(isStudyCatalogCandidate).map(r => r.design.id)).toEqual([stonegate.id, willowbend.id]);
    expect(rows.filter(isVerifiedCatalogCandidate)).toEqual([]);
  });

  it('commits two different homes on real subdivision geometry with drives, stable models, and the correct reopened takeoff', () => {
    const requests = [{ houseId: 'sfv1-pad-1', designId: stonegate.id }, { houseId: 'sfv1-pad-11', designId: willowbend.id }];
    const applied = commitConceptBatch(requests, bs.elements, site);
    if (!applied.ok) throw new Error(applied.reason);
    const saved = requests.reduce((els, req) => stampHomeAssignment(els, req.houseId, bs.elements, true, 'study'), applied.elements);
    const reopened = JSON.parse(JSON.stringify(saved)) as Element[];
    const scene = buildMassingData(reopened, {
      parcelRing: (site.coordinates as number[][][])[0]!, reviewHomeIds: new Set(requests.map(r => r.designId)),
    });
    expect(scene.polygons.some(p => p.kind === 'street')).toBe(false);
    expect(scene.roads).toHaveLength(0);
    expect(scene.polygons.some(p => p.id?.startsWith('illustration:street-connection'))).toBe(false);
    for (const req of requests) {
      expect(scene.slabs.filter(s => s.id === req.houseId).map(s => s.approach?.kind)).toEqual(expect.arrayContaining(['apron', 'walk']));
    }
    for (const req of requests) {
      const design = findHome(req.designId)!;
      const house = reopened.find(e => e.id === req.houseId)!;
      expect(house.properties.homeVehicle3857).toHaveLength(2);
      expect(house.properties.homeEntry3857).toHaveLength(2);
      expect(reopened.some(e => e.id.startsWith(req.houseId + '-home-') && e.name === 'Driveway')).toBe(true);
      expect(reopened.some(e => e.id.startsWith(req.houseId + '-home-') && e.name === 'Walk')).toBe(true);
      expect(resolveHomeRender(house.properties)).toMatchObject({
        status: 'plan-model', revision: authoredHomeRevision(design), modelFingerprint: authoredHomeModelFingerprint(design),
      });
      expect(scene.authoredHomes).toContain(req.houseId);
    }
    expect(assignmentsFromElements(reopened).filter(a => a.lock).map(a => a.designId)).toEqual(requests.map(r => r.designId));
    expect(housePricingTakeoff(reopened, bs.summary.lots)).toMatchObject({
      assignedHomes: 2, assignedHeatedSf: 4956, unassignedHomes: 11,
    });
    expect(applied.elements.find(e => e.id === 'sfv1-pad-2')).toBe(bs.elements.find(e => e.id === 'sfv1-pad-2'));
  }, 30_000);
  it('preserves a locked pre-detail model through a re-solve', () => {
    const houseId = 'sfv1-pad-1';
    const old = commitConcept(stonegate.id, houseId, bs.elements, site, null, '1');
    if (!old.ok) throw new Error(old.reason);
    const saved = stampHomeAssignment(old.elements, houseId, bs.elements, true, 'study');
    const assignments = assignmentsFromElements(saved);
    const carried = carryAssignments(assignments, bs.elements, { front: 0, side: 0, rear: 0 }, null, site);
    expect(carried.lost).toEqual([]);
    expect(carried.next[0]?.identity).toEqual(assignments[0]?.identity);
    const house = carried.elements.find(e => e.id === houseId)!;
    expect(resolveHomeRender(house.properties)).toMatchObject({
      status: 'plan-model', revision: '1', modelFingerprint: authoredHomeModelFingerprint(stonegate),
    });
    expect(authoredHomeRevision(findHome(stonegate.id)!)).toBe('7');
  });

});

it.each(['tn-court-cottage-v1','tn-lantern-narrow-v1'])('places the revised %s on the same real frontage as revision 3', id => {
  const houseId = 'sfv1-pad-1';
  const old = commitConcept(id, houseId, bs.elements, site, null, '3');
  const next = commitConcept(id, houseId, bs.elements, site);
  if (!old.ok) throw new Error(old.reason);
  if (!next.ok) throw new Error(next.reason);
  const before = old.elements.find(e => e.id === houseId)!;
  const after = next.elements.find(e => e.id === houseId)!;
  expect(after.geometry).toEqual(before.geometry);
  expect(after.properties.homeEntry3857).toEqual(before.properties.homeEntry3857);
  expect(after.properties.homeVehicle3857).toEqual(before.properties.homeVehicle3857);
  expect(resolveHomeRender(after.properties)).toMatchObject({ status: 'plan-model', revision: '7' });
});
