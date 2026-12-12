import { describe, expect, it } from 'vitest';
import { METERS_PER_FOOT as FT } from '../../../engine/units';
import { authoredHomeModelFingerprint, findAuthoredHome } from '../scene/homeRenderIdentity';
import { Kit } from '../ui/architecture/kit';
import { drawHome, placedArchitecture } from './architecture';
import { designBounds } from './drawings';

// siteScene.plane fans out from corner 0. Normalize the start of each triangle
// without reversing its winding. A repeated corner contributes no visible area.
function triangles(points: number[][]) {
  const keys = points.map(p => JSON.stringify(p));
  return keys.slice(2).flatMap((c, i) => {
    const a = keys[0]!, b = keys[i + 1]!;
    if (a === b || b === c || c === a) return [];
    return [[a + b + c, b + c + a, c + a + b].sort()[0]!];
  }).sort();
}

const fixtures = [
  ['tn-lantern-narrow-v1', '7', 'c521d46f'],
  ['tn-west-heiman-e2-study-v1', '4', 'b0b55ce9'],
  ['tn-west-heiman-f2-study-v1', '5', '55f08974'],
] as const;

describe.each(fixtures)('mirrored finish axes on %s', (id, version, fingerprint) => {
  it.each([false, true])('keeps the authored courses upright on a rotated lot (lite %s)', lite => {
    const h = findAuthoredHome(id, version)!;
    const kit = new Kit('house', 'Lot 1', id);
    kit.lite = lite;
    const source = drawHome(kit, h, undefined, h.attached ? ['left', 'right'] : []);
    const ordinary = placedArchitecture(h, 'house', 'Lot 1', [0, 0], [1, 0], lite, [])!;
    const mirrored = placedArchitecture(h, 'house', 'Lot 1', [12, 7], [12, 8], lite, [], 'left-right')!;
    expect(authoredHomeModelFingerprint(h)).toBe(fingerprint);
    expect(ordinary.flats).toEqual(source.flats);
    expect(mirrored.flats).toHaveLength(ordinary.flats.length);
    const [left, , width] = designBounds(h);
    const reflect = ([x = 0, y = 0, z = 0]: number[]) => [12 - y, 7 + ((2 * left + width) * FT - x), z];
    let finishes = 0, closed = 0;
    for (const [i, face] of ordinary.flats.entries()) {
      const reflected = face.polygon.map(reflect);
      const next = mirrored.flats[i]!;
      if (!face.surface?.startsWith('residential-') && !['shingle', 'siding', 'shake-cladding'].includes(face.surface ?? '')) continue;
      finishes++;
      expect(next.surface).toBe(face.surface);
      expect(next.color).toEqual(face.color);
      // The first edge sets U. Reverse it so V still runs up from the eave.
      expect(next.polygon.slice(0, 2)).toEqual([reflected[1], reflected[0]]);
      expect(triangles(next.polygon)).toEqual(triangles(reflected.slice().reverse()));
      if (reflected.length === 4 && reflected[0]!.every((v, j) => v === reflected[3]![j])) {
        closed++;
        expect(next.polygon[3]).toEqual(next.polygon[0]);
        expect(next.polygon[3]).not.toBe(next.polygon[0]);
        expect(triangles(next.polygon.slice(0, 3))).toHaveLength(1);
      }
    }
    expect(finishes).toBeGreaterThan(0);
    if (id === 'tn-west-heiman-f2-study-v1') expect(closed).toBe(2);
  });
});
