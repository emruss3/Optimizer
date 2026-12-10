import { describe, expect, it } from 'vitest';
import { commitConcept } from '../../src/features/site-plan/housing/carry';
import { drawHome } from '../../src/features/site-plan/housing/architecture';
import { designBounds, doorAnchors, program, roofHeight, wallsFor } from '../../src/features/site-plan/housing/drawings';
import { COMPACT_LOT_DESIGNS } from '../../src/features/site-plan/housing/compactLotDesigns';
import { HOME_DESIGNS } from '../../src/features/site-plan/housing/originalDesigns';
import { RESIDENTIAL_ROOF_SLOT, ROOF_TILE_M, shingleTexel } from '../../src/features/site-plan/render3d/residentialRoofFinish';
import { authoredHomeModelFingerprint, authoredHomeRevision, findAuthoredHome, resolveHomeRender } from '../../src/features/site-plan/scene/homeRenderIdentity';
import { Kit } from '../../src/features/site-plan/ui/architecture/kit';
import { buildMassingData } from '../../src/features/site-plan/ui/massingData';
import { envelopeFixture } from './envelopeFixture';

const homes = HOME_DESIGNS.filter(home => home.exteriorDetail?.envelopeFinish);
const compactIds = new Set(COMPACT_LOT_DESIGNS.map(home => home.id));
// These are the original retrofit cohort with saved pre-finish drawings.
const retrofitIds = [
  'tn-court-cottage-v1', 'tn-pocket-cottage-v1', 'tn-lantern-narrow-v1',
  'tn-meadow-ranch-v1', 'tn-crossfield-v1', 'tn-alley-row-v1',
  'tn-corner-porch-v1', 'tn-garden-infill-v1', 'tn-motor-court-v1',
  'tn-lockeland-cottage-v1', 'tn-waverly-lane-v1', 'tn-harpeth-ranch-v1',
  'tn-stonegate-two-story-v1', 'tn-willowbend-ranch-v1',
];
const retrofitHomes = homes.filter(home => retrofitIds.includes(home.id));
describe('non-Lanes exterior rollout', () => {
  it('keeps the 14 retrofits and the new compact designs separate from the Lanes set', () => {
    expect(retrofitHomes.map(h => h.id).sort()).toEqual([...retrofitIds].sort());
    expect(homes.map(h => h.id)).toEqual(expect.arrayContaining([...compactIds]));
    expect(homes.every(home => !home.id.startsWith('tn-west-heiman'))).toBe(true);
    expect(ROOF_TILE_M[0]).toBeGreaterThan(10);
    expect(shingleTexel(.27, .41).shade).toBeCloseTo(shingleTexel(1.27, 2.41).shade);
    expect(shingleTexel(.27, .41).relief).toBeCloseTo(shingleTexel(1.27, 2.41).relief);
    const shade = Array.from({ length:32 }, (_, i) => shingleTexel(i / 32 + .0001, .13).shade);
    expect(new Set(shade).size).toBeGreaterThan(18);
    expect(Math.max(...shade) - Math.min(...shade)).toBeLessThan(65);
  });

  // New designs were introduced with these finishes, not retrofitted
  // onto the older revision families. Their placement and current finish are
  // covered above and below.
  it.each(retrofitHomes)('retains $name geometry, glazing openings and the old pinned model', (home) => {
    const old = findAuthoredHome(home.id, home.exteriorDetail?.pilot ? '4' : '3')!;
    const previous = findAuthoredHome(home.id, home.exteriorDetail?.pilot ? '5' : '4')!;
    expect(previous.exteriorDetail?.envelopeFinish).toBe(true);
    expect(previous.exteriorDetail?.depthFinish).toBeUndefined();
    const a = drawHome(new Kit(home.id,home.name), previous);
    const b = drawHome(new Kit(home.id,home.name), home);
    if (home.porches.length && home.exteriorDetail?.porches?.length) expect(b.slabs.length).toBeGreaterThan(a.slabs.length);
    expect(old.exteriorDetail?.envelopeFinish).toBeUndefined();
    expect(authoredHomeRevision(old)).not.toBe(authoredHomeRevision(home));
    expect(authoredHomeModelFingerprint(old)).not.toBe(authoredHomeModelFingerprint(home));
    expect([program(home), designBounds(home), roofHeight(home), doorAnchors(home), home.volumes])
      .toEqual([program(old), designBounds(old), roofHeight(old), doorAnchors(old), old.volumes]);
    expect(resolveHomeRender({ housingDesignId:home.id, housingAssetVersion:authoredHomeRevision(old), homeOrigin:[0,0], homeAxis:[1,0] }))
      .toMatchObject({status:'plan-model',modelFingerprint:authoredHomeModelFingerprint(old)});
    const model = drawHome(new Kit(home.id,home.name), home);
    const oldModel = drawHome(new Kit(home.id,home.name), old);
    expect(home.levels.map((_,i) => wallsFor(home,i))).toEqual(old.levels.map((_,i) => wallsFor(old,i)));
    expect(model.glass.filter(g => g.photoGlass)).toHaveLength(oldModel.glass.filter(g => g.photoGlass).length);
    expect(model.flats.some(s => s.surface === RESIDENTIAL_ROOF_SLOT))
      .toBe(home.roof !== 'metal' && home.volumes.some(v => v.ridge !== 'flat'));
    expect(oldModel.flats.some(s => s.surface === RESIDENTIAL_ROOF_SLOT)).toBe(false);
  });

  it.each(homes.filter(h => !h.exteriorDetail?.pilot))('fits and reopens $name through the placement pipeline', (home) => {
    const { site, targetId, elements, base } = envelopeFixture(home.id);
    const saved = JSON.parse(JSON.stringify(elements)) as typeof elements;
    const house = saved.find(e => e.id === targetId)!;
    const identity = resolveHomeRender(house.properties);
    expect(identity).toMatchObject({status:'plan-model', modelFingerprint:authoredHomeModelFingerprint(home)});
    const planOptions = { parcelRing:site.coordinates[0] as number[][] };
    const activePlanner = buildMassingData(saved,planOptions);
    expect(activePlanner.authoredHomes).not.toContain(targetId);
    expect(activePlanner.slabs.some(s => s.id === targetId && s.homeFootprint)).toBe(true);
    const massing = buildMassingData(saved,{ ...planOptions, reviewHomeIds:new Set([home.id]) });
    expect(massing.authoredHomes).toContain(targetId);
    if (home.parking === 'rear')
      expect(commitConcept(home.id,targetId,base.filter(e => e.id !== 'link'),site))
        .toMatchObject({ok:false,reason:expect.stringMatching(/alley/)});
    if (home.parking === 'pad') expect(elements.some(e => e.name?.startsWith('Parking pad'))).toBe(true);
    else expect(massing.slabs.some(s => s.id === targetId && s.approach?.kind === 'apron')).toBe(true);
  });
});
