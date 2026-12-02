import { describe, expect, it } from 'vitest';
import type { Element } from '../../../engine/types';
import { METERS_PER_FOOT } from '../../../engine/units';
import { placedArchitecture } from '../housing/architecture';
import { designBounds, roofHeight } from '../housing/drawings';
import { findHome } from '../housing/originalDesigns';
import { buildMassingData } from '../ui/massingData';
import { appearanceRevision, buildDrawingScene } from './buildScene';
import { createGroundFrame } from './frame';
import { authoredHomeRevision, resolveHomeRender } from './homeRenderIdentity';

const design = findHome('tn-west-heiman-e2-study-v1')!;
const frame = createGroundFrame(-9679825, 4334090);
const [x, y, w, d] = design.volumes[0]!.rect;
const ring = ([[x,y], [x+w,y], [x+w,y+d], [x,y+d], [x,y]] as Array<[number, number]>).map(p => frame.fromFeet(p));
function house(changes: Element['properties'] = {}): Element {
  return {
    id: 'E2', type: 'building', name: design.name,
    geometry: { type: 'Polygon', coordinates: [ring] },
    properties: {
      house: true, floors: design.levels.length, heightFt: roofHeight(design), housingDesignId: design.id,
      housingAssetVersion: authoredHomeRevision(design), housingElevation: 'Original', housingMirror: 'none',
      homeOrigin: frame.fromFeet([0, 0]), homeAxis: frame.fromFeet([1, 0]), ...changes,
    },
    metadata: { createdAt: '', updatedAt: '', source: 'ai-generated' },
  };
}

describe('selected home identity in the drawing and 3D model', () => {
  it('compiles the same full architecture before applying each lot transform', () => {
    const a = placedArchitecture(design, 'house-a', 'Lot 1', [0, 0], [1, 0], false, [])!;
    const b = placedArchitecture(design, 'house-b', 'Lot 2', [20, 10], [20, 11], false, [])!;
    const round = (p: number) => Math.round(p * 1e8) / 1e8;
    const form = (model: typeof a, placed: boolean) => {
      const toLocal = ([x = 0, y = 0, z = 0]: number[]) => (placed ? [y - 10, 20 - x, z] : [x, y, z]).map(round);
      return {
        slabs: model.slabs.map(s => [s.polygon.map(r => r.map(toLocal)), s.elevation, s.color, s.surface, s.part]),
        glass: model.glass.map(s => [s.polygon.map(toLocal), s.color, s.clear, s.surface]),
        flats: model.flats.map(s => [s.polygon.map(toLocal), s.color, s.surface]),
      };
    };
    expect(form(b, true)).toEqual(form(a, false));
  });

  it('reflects the authored geometry and entrance without reversing the front and rear', () => {
    const base = house(), mirror = house({ housingMirror: 'left-right' });
    const a = buildMassingData([base], { parcelRing: ring }), b = buildMassingData([mirror], { parcelRing: ring });
    const approach = (data: typeof a, kind: 'walk' | 'apron') => data.slabs.find(s => s.approach?.kind === kind)!.approach!;
    const [left, , width] = designBounds(design);
    const centreX = a.toLocal(frame.fromFeet([0, 0]))[0]! + (left + width / 2) * METERS_PER_FOOT;
    expect(a.authoredHomes).toEqual(['E2']);
    expect(b.authoredHomes).toEqual(['E2']);
    expect(b.homeModelIssues).toEqual([]);
    expect(b.slabs.length).toBe(a.slabs.length);
    for (const kind of ['walk', 'apron'] as const) {
      expect(approach(b, kind).start[0]).toBeCloseTo(2 * centreX - approach(a, kind).start[0], 6);
      expect(approach(b, kind).start[1]).toBeCloseTo(approach(a, kind).start[1], 6);
      expect(approach(b, kind).facing?.[1]).toBe(approach(a, kind).facing?.[1]);
    }
    expect(approach(b, 'walk').start[0]).not.toBeCloseTo(approach(a, 'walk').start[0]);
    expect(appearanceRevision([base])).not.toBe(appearanceRevision([mirror]));
    const scene = buildDrawingScene({ parcelId: 'site', schemeId: 'plan', elements: [mirror] });
    expect(scene?.buildings[0]?.housing).toMatchObject({ mirror: 'left-right', model: { status: 'plan-model', fingerprint: expect.stringMatching(/^[0-9a-f]{8}$/) } });
  });

  it.each([
    ['superseded B2/E2 mesh revision', { housingAssetVersion: '1' }, /revision is unavailable/],
    ['unknown revision', { housingAssetVersion: 'unknown' }, /revision is unavailable/],
    ['unmodeled alternate elevation', { housingElevation: 'Farmhouse' }, /elevation has not been modeled/],
    ['degenerate placement frame', { homeAxis: frame.fromFeet([0, 0]) }, /frame is missing or invalid/],
    ['stock listing', { housingDesignId: 'abhp:1754-00010' }, /No authored 3D geometry/],
  ] as const)('does not pass %s off as the selected model', (_name, changes, reason) => {
    const el = house(changes);
    const data = buildMassingData([el], { parcelRing: ring });
    expect(resolveHomeRender(el.properties)).toMatchObject({ status: 'schematic', reason: expect.stringMatching(reason) });
    expect(data.authoredHomes).toEqual([]);
    expect(data.homeModelIssues).toEqual([{
      id: el.id,
      reason: expect.stringMatching(reason),
      designId: expect.any(String),
    }]);
    expect(data.slabs.find(s => s.id === el.id)?.label).toContain('schematic only');
    expect(appearanceRevision([el])).not.toBe(appearanceRevision([house()]));
  });
});
