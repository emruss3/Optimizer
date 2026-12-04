import { OAKVIEW_ID } from './guidedSmallLotDesigns';
import { expect, it, vi } from 'vitest';
import { authoredHomeModelFingerprint, authoredHomeRevision, findAuthoredHome } from '../scene/homeRenderIdentity';
import { Kit } from '../ui/architecture/kit';
import { drawHome } from './architecture';
import { designBounds, doorAnchors, program } from './drawings';
import { HOME_DESIGNS } from './originalDesigns';
import { COMPACT_LOT_DESIGNS } from './compactLotDesigns';

const updated = HOME_DESIGNS.filter(h => h.exteriorDetail);
it('retains the exterior finish pipeline for 17 original models and 4 compact additions', () => {
  expect(updated).toHaveLength(21);
  expect(updated.every(h => !h.lanesPhotoFacade)).toBe(true);
});

it.each(updated.map(h => [h.name, h] as const))('adds real exterior detail to %s without changing program, access or plan footprint', (_, home) => {
  const old = findAuthoredHome(home.id, '1')!;
  expect(old).toBeDefined();
  const previousDepthRevision = home.exteriorDetail?.pilot ? 6 : 5;
  expect(authoredHomeRevision(home)).toBe(String(previousDepthRevision + (home.exteriorDetail?.roofJoinery ? 1 : 0) + (home.exteriorDetail?.materialRelief ? 1 : 0)));
  expect(authoredHomeModelFingerprint(home)).not.toBe(authoredHomeModelFingerprint(old));
  expect(program(home)).toEqual(program(old));
  expect(designBounds(home)).toEqual(designBounds(old));
  expect(doorAnchors(home)).toEqual(doorAnchors(old));
  const kit = new Kit(home.id, home.name);
  const garage = vi.spyOn(kit, 'garage');
  const mesh = drawHome(kit, home);
  expect(mesh.glass.some(p => p.photoGlass)).toBe(true);
  const garageDoors = home.doors.filter(d => d.kind === 'garage');
  expect(garage.mock.calls).toHaveLength(garageDoors.length);
  for (const call of garage.mock.calls) expect(call[6]).toBeLessThan(0);
});

it('gives all 17 original non-Lanes plans frontage joinery without losing pinned revision 2', () => {
  const compact = new Set([OAKVIEW_ID, ...COMPACT_LOT_DESIGNS.map(h => h.id)]);
  const improved = updated.filter(h => h.exteriorDetail?.joinery && !compact.has(h.id));
  expect(improved).toHaveLength(17);
  expect(improved.filter(h => h.exteriorDetail?.frontageFinish)).toHaveLength(12);
  for (const home of improved) {
    const old = findAuthoredHome(home.id, '2')!;
    expect(old.exteriorDetail?.joinery).toBeUndefined();
    expect(authoredHomeModelFingerprint(home)).not.toBe(authoredHomeModelFingerprint(old));
    expect(designBounds(home)).toEqual(designBounds(old));
    expect(doorAnchors(home)).toEqual(doorAnchors(old));
    const mesh = (design: typeof home) => drawHome(new Kit(design.id,design.name),design);
    expect(mesh(home).flats.filter(p => p.surface === 'interior-light').length)
      .toBeGreaterThan(mesh(old).flats.filter(p => p.surface === 'interior-light').length);
  }
});

it('keeps Alley Row trim within its party walls and does not add side glazing', () => {
  const h = findAuthoredHome('tn-alley-row-v1')!;
  const old = findAuthoredHome(h.id, '2')!;
  const make = (design: typeof h) => drawHome(new Kit(h.id,h.name),design);
  const a = make(h), b = make(old);
  expect(a.glass.length).toBe(b.glass.length);
  const width = h.volumes[0]!.rect[2]*.3048;
  const bounds = (mesh: typeof a) => mesh.slabs.flatMap(part => part.polygon.flat()).map(p => p[0]!);
  expect(Math.min(...bounds(a))).toBeGreaterThanOrEqual(Math.min(...bounds(b)) - 1e-6);
  expect(Math.max(...bounds(a))).toBeLessThanOrEqual(Math.max(width,...bounds(b))+1e-6);
});

it.each([
  ['tn-alley-row-v1', '2dc512df'], ['tn-corner-porch-v1', 'b93fc7fd'],
  ['tn-court-cottage-v1', '558f1ea6'], ['tn-crossfield-v1', 'bc5858b1'],
  ['tn-garden-infill-v1', '717bc3ec'], ['tn-lantern-narrow-v1', 'b291ef2e'],
  ['tn-meadow-ranch-v1', '51e09db2'], ['tn-motor-court-v1', 'fcbd2dd4'],
  ['tn-pocket-cottage-v1', 'e48bef2c'],
])('preserves the production revision 2 fingerprint for %s', (id, fingerprint) => {
  const home = findAuthoredHome(id, '2');
  expect(home && authoredHomeModelFingerprint(home)).toBe(fingerprint);
});
