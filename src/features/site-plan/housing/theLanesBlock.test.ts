import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildLanesBlock, type LanesBlockData } from './theLanesBlock';

import { createGroundFrame } from '../scene/frame';
import { buildMassingData } from '../ui/massingData';
const data = JSON.parse(readFileSync(resolve(__dirname, '../../../../qa/sites/the-lanes/phase1-envelopes.json'), 'utf8')) as LanesBlockData;

describe('The Lanes Phase 1 reference block, placed through the product (commitConcept)', () => {
  const block = buildLanesBlock(data);
  it('places all 20 homes on their recorded envelopes, each type as its own architect design (11-30: no stand-ins)', () => {
    expect(block.homes.filter(h => !h.placed)).toEqual([]);
    expect(block.homes.filter(h => h.standIn)).toEqual([]);
    expect(block.homes.filter(h => !h.schematicPlan).map(h => h.type).sort()).toEqual(['B', 'B', 'E', 'E', 'F', 'F', 'F', 'F']);
    expect([...new Set(block.homes.filter(h => h.schematicPlan).map(h => h.type))].sort()).toEqual(['A', 'C', 'D', 'G', 'H']);
    // each type its own design: no two types share a design
    const byType = new Map(block.homes.map(h => [h.type, h.designId]));
    expect(new Set(byType.values()).size).toBe(byType.size);
  });

  it('turns every garage to the alley and every front walk to the home\'s own street (rear-load, as recorded)', () => {
    type G = { coordinates: number[][][] };
    const centre = (e: { geometry: unknown }) => {
      const r = (e.geometry as G).coordinates[0]!.slice(0, -1);
      return [r.reduce((a, p) => a + p[0]!, 0) / r.length, r.reduce((a, p) => a + p[1]!, 0) / r.length] as const;
    };
    const near = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!);
    const houses = block.elements.filter(e => e.type === 'building' && (e.properties as { house?: boolean }).house);
    const drives = block.elements.filter(e => (e.properties as { kind?: string }).kind === 'driveway');
    const walks = block.elements.filter(e => (e.properties as { kind?: string }).kind === 'walk');
    expect(houses).toHaveLength(20);
    expect(drives).toHaveLength(20);
    for (const h of houses) {
      const c = centre(h), south = ((h.properties as { unitIndex: number }).unitIndex) <= 48;
      const drive = drives.reduce((a, d) => (near(centre(d), c) < near(centre(a), c) ? d : a));
      // the alley is between the rows: north of the Edith Circle row, south of the Hudson Way row
      expect(south ? centre(drive)[1] > c[1] : centre(drive)[1] < c[1]).toBe(true);
      // its own walks: within about 15 m (EPSG:3857 units here run about 1.24 to the metre), short of the other row
      const mine = walks.filter(w => near(centre(w), c) < 18);
      expect(mine.length).toBeGreaterThan(0);
      expect(mine.every(w => (south ? centre(w)[1] < c[1] : centre(w)[1] > c[1]))).toBe(true);
    }
  });
});

it('renders the selected authored B2 and E2 at the as-recorded study lots without marking them verified', () => {
  const block = buildLanesBlock(data);
  const model = buildMassingData(block.elements, { parcelRing: (block.site.coordinates as number[][][])[0]! });
  const pilots = block.homes.filter(h => h.type === 'B' || h.type === 'E');
  expect(pilots).toHaveLength(4);
  for (const pilot of pilots) {
    const id = `lanes-house-${pilot.index}`;
    const house = block.elements.find(e => e.id === id)!;
    expect(house.properties.housingPlacementStatus).toBe('schematic');
    expect(model.authoredHomes).toContain(id);
    if (pilot.index === 45) {
      expect(house.properties.housingMirror).toBe('left-right');
      expect(model.homeModelIssues?.find(i => i.id === id)?.reason).not.toContain('reversed handing is not reflected');
      const origin = house.properties.homeOrigin as [number, number];
      const axis = house.properties.homeAxis as [number, number];
      const entry = house.properties.homeEntry3857 as [number, number];
      const toFt = createGroundFrame(...origin).toFeet;
      const [dx, dy] = toFt(axis);
      const [ex, ey] = toFt(entry);
      expect((ex * dx + ey * dy) / Math.hypot(dx, dy)).toBeCloseTo(13.0208, 3);
    }
    expect(model.homeModelIssues).toContainEqual({
      id, kind: 'study', reason: expect.stringContaining('not verified'), designId: expect.any(String),
    });
  }
});

it('applies recorded F handing to the model and entry together', () => {
  const block = buildLanesBlock(data);
  const model = buildMassingData(block.elements, { parcelRing: (block.site.coordinates as number[][][])[0]! });
  const standard = block.elements.find(e => e.id === 'lanes-house-39')!;
  const mirror = block.elements.find(e => e.id === 'lanes-house-43')!;
  expect(standard.properties.housingMirror).toBe('none');
  expect(mirror.properties.housingMirror).toBe('left-right');
  expect(mirror.properties.housingPlacementStatus).toBe('schematic');
  expect(model.authoredHomes).toContain(mirror.id);
  expect(model.homeModelIssues?.find(i => i.id === mirror.id)?.reason).not.toContain('reversed handing is not reflected');
  const lateralEntryFt = (e: typeof mirror) => {
    const origin = e.properties.homeOrigin as [number, number];
    const axis = e.properties.homeAxis as [number, number];
    const entry = e.properties.homeEntry3857 as [number, number];
    const toFt = createGroundFrame(...origin).toFeet;
    const [dx, dy] = toFt(axis), [ex, ey] = toFt(entry);
    return (ex * dx + ey * dy) / Math.hypot(dx, dy);
  };
  expect(lateralEntryFt(standard)).toBeCloseTo(13.0208, 3);
  expect(lateralEntryFt(mirror)).toBeCloseTo(6.75, 3);
});
