import { describe, expect, it } from 'vitest';
import { ORIGINAL_BUILDER_COLLECTION } from '../../src/features/site-plan/housing/originalBuilderCollection';
import { findHome } from '../../src/features/site-plan/housing/originalDesigns';
import { designBounds, doorAnchors, program, wallsFor } from '../../src/features/site-plan/housing/drawings';
import { resolveHomeRender } from '../../src/features/site-plan/scene/homeRenderIdentity';
import { isAuthoredDesignExactReady } from '../../src/features/site-plan/housing/catalogEvidence';
import { commitConcept } from '../../src/features/site-plan/housing/carry';
import { buildMassingData } from '../../src/features/site-plan/ui/massingData';
import { envelopeFixture } from './envelopeFixture';

const cases = [[36, 44, 3, 2, 'pad'], [52, 51, 3, 2.5, 'front'], [22, 58, 3, 2.5, 'rear']] as const;
const key = (a: string, b: string) => [a,b].sort().join('|');

describe.each(ORIGINAL_BUILDER_COLLECTION.map((h, i) => [h.name, h.id, cases[i]!] as const))('%s original design', (_name, id, [width, depth, beds, baths, load]) => {
  it('has build-scale room geometry, real wall openings, and closed circulation', () => {
    const home = findHome(id)!;
    expect(designBounds(home).slice(2)).toEqual([width,depth]);
    expect(program(home)).toMatchObject({ beds, baths });
    expect(home.parking).toBe(load);
    expect(isAuthoredDesignExactReady(id)).toBe(false);
    const anchors = doorAnchors(home);
    expect(anchors).toHaveLength(home.doors.length);
    if (load !== 'pad') expect(anchors.find(d => d.kind === 'garage')?.face).toBe(load === 'rear' ? 'back' : 'front');
    for (const [i, level] of home.levels.entries()) {
      const sum = level.rooms.reduce((a, r) => a + r.rect[2]*r.rect[3], 0);
      const envelope = home.volumes.filter(v => i >= v.first && i < v.first+v.count)
        .reduce((a, v) => a + v.rect[2]*v.rect[3], 0);
      expect(sum, 'complete floor coverage').toBe(envelope);
      for (const [j, a] of level.rooms.entries()) for (const b of level.rooms.slice(j+1)) {
        const [x,y,w,d] = a.rect, [X,Y,W,D] = b.rect;
        expect(Math.min(x+w,X+W) > Math.max(x,X) && Math.min(y+d,Y+D) > Math.max(y,Y)).toBe(false);
      }
      const walls = wallsFor(home,i);
      const actual = new Set(walls.flatMap(w => w.other && w.cuts.some(c => c.width >= 2) ? [key(w.room,w.other)] : []));
      for (const connection of level.links) {
        const [a,b] = connection.split(/[|~]/);
        expect(actual.has(key(a!,b!)), connection).toBe(true);
      }
      const reached = new Set([level.rooms[0]!.name]);
      for (let j = 0; j < level.rooms.length; ++j) for (const connection of actual) {
        const [a,b] = connection.split('|');
        if (reached.has(a!) || reached.has(b!)) { reached.add(a!); reached.add(b!); }
      }
      expect(reached.size).toBe(level.rooms.length);
    }
  });

  it('draws and reopens through the normal placement pipeline and respects vehicle access', () => {
    const {site, targetId, base, elements} = envelopeFixture(id);
    const reopened = JSON.parse(JSON.stringify(elements)) as typeof elements;
    const placed = reopened.find(el => el.id === targetId)!;
    expect(resolveHomeRender(placed.properties)).toMatchObject({status:'plan-model', design:{id}});
    expect(buildMassingData(reopened,{parcelRing:site.coordinates[0] as number[][],reviewHomeIds:new Set([id])}).authoredHomes).toContain(targetId);
    if (load === 'rear') expect(commitConcept(id,targetId,base.filter(e => e.id !== 'back' && e.id !== 'link'),site))
      .toMatchObject({ok:false,reason:expect.stringMatching(/alley/i)});
    if (load === 'pad') expect(elements.some(e => e.name?.startsWith('Parking pad'))).toBe(true);
  });
});
