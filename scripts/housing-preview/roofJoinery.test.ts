import { describe, expect, it } from 'vitest';
import { drawHome } from '../../src/features/site-plan/housing/architecture';
import { designBounds, doorAnchors, program, roofHeight } from '../../src/features/site-plan/housing/drawings';
import { authoredHomeModelFingerprint, findAuthoredHome } from '../../src/features/site-plan/scene/homeRenderIdentity';
import { Frame, Kit, mat } from '../../src/features/site-plan/ui/architecture/kit';

// This test isolates the original soffit change. Later roof or facade
// upgrades belong to their own revision pairs, not to this historical fixture.
const pilots = [
  { id: 'tn-stonegate-two-story-v1', before: '5', after: '6' },
  { id: 'tn-willowbend-ranch-v1', before: '5', after: '6' },
  { id: 'tn-harpeth-ranch-v1', before: '5', after: '6' },
  { id: 'tn-motor-court-v1', before: '6', after: '7' },
] as const;
const bounds = (points: number[][]) => [0, 1, 2].flatMap(i => {
  const values = points.map(p => p[i]);
  return [Math.min(...values), Math.max(...values)];
});

describe('closed roof returns', () => {
  it('limits the first pass to four detached references', () => {
    expect(pilots).toHaveLength(4);
    for (const { id, after } of pilots) {
      expect(findAuthoredHome(id, after)).toMatchObject({ exteriorDetail: { roofJoinery: true } });
      expect(findAuthoredHome(id, after)?.attached).toBeFalsy();
      expect(findAuthoredHome(id, after)?.lanesPhotoFacade).toBeFalsy();
    }
  });

  it.each(pilots)('adds only roof undersides without changing the pinned $id', ({ id, before, after }) => {
    const home = findAuthoredHome(id, after)!;
    const prior = findAuthoredHome(id, before)!;
    expect(home.exteriorDetail?.roofJoinery).toBe(true);
    expect(prior.exteriorDetail?.roofJoinery).toBeUndefined();
    expect(authoredHomeModelFingerprint(prior)).not.toBe(authoredHomeModelFingerprint(home));
    expect([program(home), designBounds(home), doorAnchors(home), roofHeight(home)])
      .toEqual([program(prior), designBounds(prior), doorAnchors(prior), roofHeight(prior)]);
    const oldMesh = drawHome(new Kit(home.id,home.name), prior);
    const newMesh = drawHome(new Kit(home.id,home.name), home);
    expect(newMesh.slabs).toEqual(oldMesh.slabs);
    expect(newMesh.glass).toEqual(oldMesh.glass);
    expect(newMesh.flats.length).toBeGreaterThan(oldMesh.flats.length);
    const existing = new Set(newMesh.flats.map(face => JSON.stringify(face)));
    expect(oldMesh.flats.every(face => existing.has(JSON.stringify(face)))).toBe(true);
    expect(bounds(newMesh.flats.flatMap(face => face.polygon)))
      .toEqual(bounds(oldMesh.flats.flatMap(face => face.polygon)));
  });

  it.each(['d', 's'] as const)('joins the fascia without adding a suppressed rake in the %s orientation', ridge => {
    const kit = new Kit('roof', 'roof');
    const f = new Frame({a:[0,0], t:[1,0], n:[0,-1], len:6});
    const roof = mat(20,20,20), soffit = mat(180,165,150);
    kit.gable(f, 0, 6, 0, 8, 3, .5, ridge, { over:[.4,.2], roof, fascia:roof, soffit, ends:[false,true] });
    const strips = kit.flats.filter(face => face.color === soffit.color);
    expect(strips).toHaveLength(4);
    const along = ridge === 'd' ? 1 : 0;
    expect(Math.min(...strips.flatMap(face => face.polygon.map(p => p[along])))).toBe(0);
    expect(Math.max(...strips.flatMap(face => face.polygon.map(p => p[along])))).toBe((ridge === 'd' ? 8 : 6) + .2);
    expect(Math.min(...strips.flatMap(face => face.polygon.map(p => p[2])))).toBeCloseTo(2.6);
  });
});
