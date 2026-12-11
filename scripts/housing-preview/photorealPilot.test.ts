import { describe, expect, it } from 'vitest';
import { commitConcept } from '../../src/features/site-plan/housing/carry';
import { designBounds, doorAnchors, program } from '../../src/features/site-plan/housing/drawings';
import { authoredHomeModelFingerprint, findAuthoredHome, resolveHomeRender } from '../../src/features/site-plan/scene/homeRenderIdentity';
import { buildMassingData } from '../../src/features/site-plan/ui/massingData';
import { pilotSite } from './photorealPilot';

describe('revision-four exterior pilots', () => {
  it.each([
    ['tn-alley-row-v1', 'c5ea251d'], ['tn-court-cottage-v1', 'cac94da1'],
    ['tn-lantern-narrow-v1', '06d7f8f2'], ['tn-motor-court-v1', '7c4d6d6b'],
  ])('opens an exact saved revision 3 of %s and keeps its authored dimensions', (id, fingerprint) => {
    const old = findAuthoredHome(id,'3')!, next = findAuthoredHome(id)!;
    expect(resolveHomeRender({ housingDesignId:id, housingAssetVersion:'3', homeOrigin:[0,0], homeAxis:[1,0] }))
      .toMatchObject({ status:'plan-model', revision:'3', modelFingerprint:fingerprint });
    expect(authoredHomeModelFingerprint(next)).not.toBe(fingerprint);
    expect(designBounds(next)).toEqual(designBounds(old));
    expect(program(next)).toEqual(program(old));
    expect(doorAnchors(next)).toEqual(doorAnchors(old));
    expect(next.volumes).toEqual(old.volumes);
    expect(next.gables).toEqual(old.gables);
  });

  it('places a three-house row with fewer openings on its interior unit and rejects disconnected alleys', () => {
    const fixture = pilotSite('pilot-alley-row');
    const data = buildMassingData(fixture.elements, {
      parcelRing: fixture.site.coordinates[0] as number[][], reviewHomeIds: new Set(fixture.requests.map(r => r.designId)),
    });
    expect(data.authoredHomes).toEqual(fixture.requests.map(r => r.houseId));
    const glass = (id: string) => data.windows.filter(w => w.id === id).length;
    expect(glass(fixture.targetId)).toBeLessThan(glass('fixture-house-1'));
    expect(glass(fixture.targetId)).toBeLessThan(glass('fixture-house-3'));
    for (const request of fixture.requests) {
      const parts = fixture.elements.filter(e => e.id.startsWith(request.houseId + '-home-'));
      expect(parts.some(e => e.properties.kind === 'driveway')).toBe(true);
      expect(parts.some(e => e.properties.kind === 'walk')).toBe(true);
    }
    for (const removed of ['back', 'link']) {
      expect(commitConcept('tn-alley-row-v1', fixture.targetId, fixture.base.filter(e => e.id !== removed), fixture.site))
        .toMatchObject({ ok:false, reason:expect.stringMatching(/alley/) });
    }
  });

  it('places both Motor Court garage doors on one court and one mapped street approach', () => {
    const fixture = pilotSite('pilot-motor-court');
    const data = buildMassingData(fixture.elements, {
      parcelRing: fixture.site.coordinates[0] as number[][], reviewHomeIds: new Set(fixture.requests.map(r => r.designId)),
    });
    expect(data.authoredHomes).toContain(fixture.targetId);
    expect(data.slabs.filter(s => s.id === fixture.targetId && s.approach?.kind === 'apron')).toHaveLength(2);
    expect(fixture.elements.filter(e => e.id.startsWith(fixture.targetId + '-home-') && e.properties.kind === 'driveway')).toHaveLength(2);
    const court = fixture.elements.find(e => e.properties.homeManeuveringCourt === true)!;
    expect(court).toBeDefined();
    expect(data.cars.some(c => c.id === 'car-' + court.id)).toBe(false);
  });
});
