import { expect, it, vi } from 'vitest';
import phase1 from '../../../../qa/sites/the-lanes/phase1-envelopes.json';
import { authoredHomeModelFingerprint, findAuthoredHome, resolveHomeRender } from '../scene/homeRenderIdentity';
import { Kit } from '../ui/architecture/kit';
import { drawHome } from './architecture';
import { designBounds, doorAnchors, floorBase, roofHeight } from './drawings';
import { findHome } from './originalDesigns';
import { buildLanesBlock, type LanesBlockData } from './theLanesBlock';
import { WEST_HEIMAN_TYPE_IDS } from './westHeimanDesigns';

it.each(['A', 'G'] as const)('models the Type %s photo frontage with a real balcony, windows and rear garage', type => {
  const home = findHome(WEST_HEIMAN_TYPE_IDS[type])!;
  expect(home.lanesPhotoFacade).toBe(type);
  const kit = new Kit(home.id, home.name);
  const rail = vi.spyOn(kit, 'rail');
  const { slabs, flats, glass } = drawHome(kit, home);
  expect(rail.mock.calls.map(c => c[4])).toEqual([floorBase(home, 1) * 0.3048]);
  const garage = doorAnchors(home).find(a => a.kind === 'garage');
  expect(garage).toMatchObject({ face: 'back', width: 16 });
  expect(glass.filter(g => g.photoGlass).length).toBeGreaterThanOrEqual(7);
  const top = Math.max(...slabs.map(s => s.polygon[0]![0]![2]! + s.elevation), ...flats.flatMap(p => p.polygon.map(v => v[2]!)));
  expect(top).toBeLessThanOrEqual(roofHeight(home) * 0.3048 + 1e-6);
  if (type === 'A') expect(slabs.some(s => s.part === 'body' && s.surface === 'ashlar' && s.elevation > 3)).toBe(true);
  else expect(slabs.some(s => s.part === 'body' && s.surface === 'batten')).toBe(true);
});

it('places the recorded adjacent A (reversed) and G (standard) with the correct catalog model', () => {
  const block = buildLanesBlock(phase1 as unknown as LanesBlockData);
  for (const [index, type, mirror] of [[56, 'A', 'left-right'], [55, 'G', 'none'], [46, 'G', 'left-right']] as const) {
    const house = block.elements.find(e => e.id === `lanes-house-${index}`)!;
    expect(resolveHomeRender(house.properties)).toMatchObject({
      status: 'plan-model', revision: '3', mirror, modelFingerprint: authoredHomeModelFingerprint(findHome(WEST_HEIMAN_TYPE_IDS[type])!),
    });
    expect(house.properties.housingPlacementStatus).toBe('schematic');
  }
});

it.each([[ 'A', '85ab1307' ], [ 'G', '7e48ced5' ]] as const)('keeps revision 2 of Type %s stable while adding modeled detail', (type, hash) => {
  const id = WEST_HEIMAN_TYPE_IDS[type];
  const previous = findAuthoredHome(id, '2')!;
  const latest = findAuthoredHome(id, '3')!;
  expect(authoredHomeModelFingerprint(previous)).toBe(hash);
  expect(designBounds(latest)).toEqual(designBounds(previous));
  expect(doorAnchors(latest)).toEqual(doorAnchors(previous));
  const run = (home: typeof latest, lite = false) => {
    const kit = new Kit(home.id,home.name);
    kit.lite = lite;
    return drawHome(kit,home);
  };
  const old = run(previous);
  const current = run(latest);
  expect(current.flats.filter(p => p.surface === 'interior-light')).toHaveLength(2);
  expect(run(latest,true).flats.filter(p => p.surface === 'interior-light')).toHaveLength(0);
  expect(current.glass).toHaveLength(old.glass.length);
  if (type === 'A') expect(current.flats.length - old.flats.length).toBeGreaterThan(500);
  else {
    const y = latest.volumes[1]!.rect[1]*0.3048;
    const gabledHood = current.flats.filter(p => p.surface === 'shingle' && p.polygon.some(v => v[1]! < y-0.40));
    expect(gabledHood).toHaveLength(3);
  }
});
