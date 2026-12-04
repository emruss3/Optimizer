import { describe, expect, it } from 'vitest';
import { claddingTexel, RESIDENTIAL_CLADDING, type ResidentialCladding } from './residentialCladding';
import { HOME_DESIGNS } from '../housing/originalDesigns';
import { drawHome } from '../housing/architecture';
import { designBounds, doorAnchors, program, roofHeight } from '../housing/drawings';
import { authoredHomeModelFingerprint, authoredHomeRevision, findAuthoredHome } from '../scene/homeRenderIdentity';
import { Kit } from '../ui/architecture/kit';

const profiles = Object.keys(RESIDENTIAL_CLADDING) as ResidentialCladding[];
const homes = HOME_DESIGNS.filter(h => h.exteriorDetail?.materialRelief);
describe('dimensioned finish profiles', () => {
  it.each(profiles)('%s repeats in metres and has real relief instead of only a color stripe', kind => {
    const a = claddingTexel(kind, .217, .353);
    const b = claddingTexel(kind, 2.217, -1.647);
    expect(a.shade).toBeCloseTo(b.shade, 7);
    expect(a.height).toBeCloseTo(b.height, 7);
    const samples = Array.from({length:101}, (_, i) => claddingTexel(kind, i/101, (i * 17 % 101)/101));
    const depths = samples.map(s => s.height);
    expect(Math.max(...depths) - Math.min(...depths)).toBeGreaterThan(.008);
    expect(Math.max(...depths)).toBeLessThan(.025);
    expect(samples.every(s => s.shade >= 190 && s.shade <= 270)).toBe(true);
  });

  it('uses a 6 in siding reveal and a staggered masonry bed joint', () => {
    expect(RESIDENTIAL_CLADDING['residential-lap'].tile[1] / 8).toBeCloseTo(.1524, 5);
    const brick = (u: number, v: number) => claddingTexel('residential-brick',u,v).height;
    expect(brick(0, .03125)).toBeLessThan(.003);
    expect(brick(0, .09375)).toBeGreaterThan(.008);
    expect(brick(.05, .03125)).toBeGreaterThan(.008);
    expect(brick(.05, .09375)).toBeLessThan(.003);
  });

  it('leaves all eight Lanes model records unchanged', () => {
    expect(HOME_DESIGNS.filter(h => h.id.startsWith('tn-west-heiman'))).toHaveLength(8);
    expect(homes.every(h => !h.id.startsWith('tn-west-heiman'))).toBe(true);
  });

  it.each(homes)('keeps $name geometry unchanged at the material-relief upgrade', current => {
    // This compares the material-only upgrade, before Oakview's separate geometry revision.
    const h = current.id === 'tn-oakview-mews-v1' ? findAuthoredHome(current.id, '6')! : current;
    const old = findAuthoredHome(h.id, String(Number(authoredHomeRevision(h)) - 1))!;
    expect(old.exteriorDetail?.materialRelief).toBeUndefined();
    expect(authoredHomeModelFingerprint(old)).not.toBe(authoredHomeModelFingerprint(h));
    expect([program(h), designBounds(h), doorAnchors(h), roofHeight(h), h.volumes])
      .toEqual([program(old), designBounds(old), doorAnchors(old), roofHeight(old), old.volumes]);
    const oldMesh = drawHome(new Kit(old.id, old.name), old), mesh = drawHome(new Kit(h.id, h.name), h);
    expect(mesh.slabs.map(s => [s.polygon,s.elevation,s.approach])).toEqual(oldMesh.slabs.map(s => [s.polygon,s.elevation,s.approach]));
    expect(mesh.flats.map(s => s.polygon)).toEqual(oldMesh.flats.map(s => s.polygon));
    expect(mesh.glass.map(p => p.polygon)).toEqual(oldMesh.glass.map(p => p.polygon));
    expect(mesh.glass.some(p => p.clear && p.residentialGlass)).toBe(true);
    expect(oldMesh.glass.some(p => p.residentialGlass)).toBe(false);
    const lite = new Kit(h.id, h.name);
    lite.lite = true;
    expect(drawHome(lite,h).glass.some(p => p.clear && p.residentialGlass)).toBe(true);
  });
});
