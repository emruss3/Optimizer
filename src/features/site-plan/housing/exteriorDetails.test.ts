import { expect, it, vi } from 'vitest';
import { authoredHomeModelFingerprint, authoredHomeRevision, findAuthoredHome } from '../scene/homeRenderIdentity';
import { Kit } from '../ui/architecture/kit';
import { drawHome } from './architecture';
import { designBounds, doorAnchors, program } from './drawings';
import { HOME_DESIGNS } from './originalDesigns';

const updated = HOME_DESIGNS.filter(h => h.exteriorDetail);
it('upgrades the architecture of the 14 original catalog plans', () => {
  expect(updated).toHaveLength(14);
  expect(updated.every(h => !h.lanesPhotoFacade)).toBe(true);
});

it.each(updated.map(h => [h.name, h] as const))('adds real exterior detail to %s without changing program, access or plan footprint', (_, home) => {
  const old = findAuthoredHome(home.id, '1')!;
  expect(old).toBeDefined();
  expect(authoredHomeRevision(home)).toBe(home.exteriorDetail?.joinery ? '3' : '2');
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

it('adds five catalog joinery revisions while retaining the pinned older geometry', () => {
  const improved = updated.filter(h => h.exteriorDetail?.joinery);
  expect(improved).toHaveLength(5);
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
