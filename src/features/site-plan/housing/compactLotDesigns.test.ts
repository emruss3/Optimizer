import { OAKVIEW_ID } from './guidedSmallLotDesigns';
import { describe, expect, it } from 'vitest';
import type { Element } from '../../../engine/types';
import { createGroundFrame } from '../scene/frame';
import { buildMassingData } from '../ui/massingData';
import { designBounds, program } from './drawings';
import { findHome, SELECTABLE_HOME_DESIGNS } from './originalDesigns';
import { placeHome } from './placement';
import { previewStarterHomesInBackground } from './starterHomes';

const frame = createGroundFrame(-9679825, 4334090);
function element(id: string, name: string, type: Element['type'], x: number, y: number, w: number, d: number, properties: Element['properties'] = {}): Element {
  const feet: [number, number][] = [[x,y],[x+w,y],[x+w,y+d],[x,y+d],[x,y]];
  return { id, name, type, properties,
    geometry: { type: 'Polygon', coordinates: [feet.map(p => frame.fromFeet(p))] },
    metadata: { source: 'ai-generated', createdAt: '', updatedAt: '' } };
}

function lotFixture(w: number, d: number, engineDesignId?: string) {
  const lot = element('compact-lot-1', 'Lot 1', 'other', 0, 0, w, d, {
    homeSetbacksFt: { front: 15, side: 5, rear: 10 },
    homeFrontage3857: [frame.fromFeet([0, 0]), frame.fromFeet([w, 0])],
  });
  const house = element('compact-house', 'House pad', 'building', 5, 15, w-10, d-25,
    { house: true, lotId: lot.id, ...(engineDesignId ? { engineDesignId } : {}) });
  const road = element('street', 'Front street', 'road', -20, -23, w+40, 23);
  const walk = element('walk', 'Sidewalk', 'circulation', 0, 0, w, 4, { kind: 'walk' });
  const site = element('site', 'Site', 'other', -5, -10, w+10, d+15).geometry;
  return { house, base: [lot, road, walk, house], site };
}

describe('compact two-story catalog homes', () => {
  it.each([
    { id: OAKVIEW_ID, lot: [38, 72], bounds: [25, 42], beds: 3, cars: 1, narrow: 33 },
    { id: 'tn-linden-infill-v1', lot: [35, 65], bounds: [22, 34], beds: 2, cars: 1, narrow: 30 },
    { id: 'tn-briar-court-v1', lot: [40, 70], bounds: [26, 38], beds: 3, cars: 1, narrow: 34 },
    { id: 'tn-elm-bend-v1', lot: [50, 63], bounds: [37, 34], beds: 3, cars: 2, narrow: 45 },
  ])('screens $id at full size and refuses too-small lots', ({ id, lot: [w, d], bounds, beds, cars, narrow }) => {
    const design = findHome(id)!;
    expect(designBounds(design).slice(2)).toEqual(bounds);
    expect(program(design)).toMatchObject({ beds, baths: 2.5 });
    expect(design.cars).toBe(cars);
    const { base, house, site } = lotFixture(w!, d!);
    const result = placeHome(design, house, base, site, 30);
    expect(result.reason).toBeUndefined();
    const placed = result.placement!;
    const model = buildMassingData(placed.elements);
    expect(model.authoredHomes).toContain(house.id);
    const approaches = model.slabs.filter(s => s.id === house.id && s.approach && !s.approach.privateLanding).map(s => s.approach!.kind);
    expect(approaches.sort()).toEqual(['apron', 'walk']);
    expect(placed.elements.find(e => e.id === house.id)?.properties.homeEntry3857)
      .not.toEqual(placed.elements.find(e => e.id === house.id)?.properties.homeVehicle3857);
    const small = lotFixture(narrow, d!);
    expect(placeHome(design, small.house, small.base, small.site, 30).placement).toBeUndefined();
    const shallow = lotFixture(w!, bounds[1]! + 22);
    expect(placeHome(design, shallow.house, shallow.base, shallow.site, 30).placement).toBeUndefined();
    expect(placeHome(design, house, base.filter(e => e.type !== 'road'), site, 30).placement).toBeUndefined();
    expect(placeHome(design, house, base, site, 20).placement).toBeUndefined();
  });

  it('uses Oakview in lot previews without adding a saved assignment', async () => {
    const { base, house, site } = lotFixture(38, 72, OAKVIEW_ID);
    const result = await previewStarterHomesInBackground(base, site, null, () => true);
    expect(result?.report).toContainEqual(expect.objectContaining({ houseId: house.id, placed: 'Oakview Mews' }));
    expect(result?.elements.find(e => e.id === house.id)?.properties.housingAssignmentIntent).toBe('study');
    expect(buildMassingData(result!.elements).authoredHomes).toContain(house.id);
    expect(house.properties.housingDesignId).toBeUndefined();
  });

  it('preserves retired geometry but no longer suggests it, even as an engine match', async () => {
    const id = 'tn-linden-infill-v1';
    const { base, house, site } = lotFixture(35, 65, id);
    const result = await previewStarterHomesInBackground(base, site, null, () => true);
    expect(findHome(id)).toBeDefined();
    expect(SELECTABLE_HOME_DESIGNS.some(d => d.id === id)).toBe(false);
    expect(result?.report).not.toContainEqual(expect.objectContaining({ houseId: house.id, placed: 'Linden Infill' }));
    expect(result?.elements.find(e => e.id === house.id)?.properties.housingDesignId).not.toBe(id);
    expect(house.properties.housingDesignId).toBeUndefined();
  });
});
