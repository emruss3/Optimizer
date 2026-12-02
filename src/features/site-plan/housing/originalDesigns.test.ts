import { it, expect, vi } from 'vitest';
import polygonClipping from 'polygon-clipping';
import { polygonArea } from '../scene/frame';
import { readFileSync } from 'node:fs';
import { HOME_DESIGNS } from './originalDesigns';
import { wallsFor, doorAnchors, floorArea, floorBase, program, roofHeight, roomProgram } from './drawings';
import { drawHome } from './architecture';
import { Kit } from '../ui/architecture/kit';
import { placeHome, residentialHomes } from './placement';
import { sfV1ToElements } from '../api/sfV1Plan';
import fixture from '../api/__fixtures__/delk-675423.json';
import type { SfV1Response } from '../api/sfV1Plan';
import { buildDrawingScene } from '../scene/buildScene';
import { buildMassingData } from '../ui/massingData';

it('draws the E2 rear garage with the solid recessed sectional leaf from its elevation', () => {
  const home = HOME_DESIGNS.find(h => h.id === 'tn-west-heiman-e2-study-v1')!;
  const kit = new Kit(home.id, home.name);
  const garage = vi.spyOn(kit, 'garage');
  drawHome(kit, home);
  expect(garage).toHaveBeenCalledOnce();
  const [, start, end, , , finish, recess] = garage.mock.calls[0]!;
  expect((end - start) / 0.3048).toBeCloseTo(16, 4);
  expect(finish).toMatchObject({ lites: false, rows: 4 });
  expect(recess).toBeLessThan(0);
});

it('keeps West Heiman exterior wall volumes disjoint at facade corners', () => {
  for (const home of HOME_DESIGNS.filter(h => h.id.startsWith('tn-west-heiman-'))) {
    const { slabs } = drawHome(new Kit(home.id, home.name), home);
    const walls = slabs.filter(s => s.part === 'body' && (s.surface === 'brick' || s.surface === 'siding'));
    expect(walls.length).toBeGreaterThan(10);
    for (let i = 0; i < walls.length; i++) {
      const a = walls[i]!;
      const z = a.polygon[0]![0]![2]!;
      const ring = (s: typeof a) => s.polygon.map(r => r.map(q => [q[0]!, q[1]!] as [number, number]));
      for (const b of walls.slice(i + 1)) {
        const other = b.polygon[0]![0]![2]!;
        if (Math.min(z + a.elevation, other + b.elevation) - Math.max(z, other) < 1e-6) continue;
        const area = polygonClipping.intersection(ring(a), ring(b)).reduce((sum, p) => sum + polygonArea(p), 0);
        expect(area, home.name).toBeLessThan(1e-7);
      }
    }
  }
});

it('recesses Stonegate upper floor rims behind unchanged exterior walls', () => {
  const home = HOME_DESIGNS.find(h => h.id === 'tn-stonegate-two-story-v1')!;
  const { slabs } = drawHome(new Kit(home.id, home.name), home);
  const rimHeight = floorBase(home, 1) * 0.3048 - 0.11;
  const rims = slabs.filter(s => s.part === 'base' && Math.abs(s.polygon[0]![0]![2]! - rimHeight) < 1e-6);
  expect(rims).toHaveLength(home.levels[1]!.rooms.length);
  const absFront = (polygon: number[][][]) => Math.min(...polygon[0]!.map(p => Math.abs(p[1]!)));
  expect(Math.min(...rims.map(s => absFront(s.polygon)))).toBeCloseTo(0.03, 5);
  const facade = slabs.filter(s => s.part === 'body' && s.surface === 'siding');
  expect(Math.min(...facade.map(s => absFront(s.polygon)))).toBeCloseTo(0, 5);
});

it('keeps circulation out of bedroom and bathroom counts', () => {
  expect(roomProgram({ name: 'Bedroom hall' })).not.toBe('bedroom');
  expect(roomProgram({ name: 'Bedroom passage' })).not.toBe('bedroom');
  expect(roomProgram({ name: 'Bathroom access' })).not.toBe('full-bath');
  expect(roomProgram({ name: 'Primary bedroom' })).toBe('bedroom');
  expect(roomProgram({ name: 'Guest room' })).toBe('bedroom');
  expect(roomProgram({ name: 'Powder Room' })).toBe('half-bath');
  expect(roomProgram({ name: 'Main suite', program: 'bedroom' })).toBe('bedroom');
});

it('uses the documented West Heiman program instead of proxy drawing labels', () => {
  const westHeiman = HOME_DESIGNS.filter(h => h.id.startsWith('tn-west-heiman-'));
  expect(Object.fromEntries(westHeiman.map(h => [h.name.replace('West Heiman ', ''), program(h).beds])))
    .toEqual({ A: 3, B2: 3, C: 3, D: 3, E2: 3, F2: 3, G: 4, H: 4 });
  expect(program(westHeiman.find(h => h.name === 'West Heiman G')!).baths).toBe(3.5);
  expect(program(westHeiman.find(h => h.name === 'West Heiman H')!).baths).toBe(4);
});

for (const h of HOME_DESIGNS)
  it(h.name + ' has connected room drawings, fixed dimensions and matching exterior openings', () => {
    expect(doorAnchors(h)).toHaveLength(h.doors.length);
    expect(h.doors.filter((d) => d.kind === 'entry')).toHaveLength(1);
    expect(program(h).heated).toBeGreaterThanOrEqual(900);
    expect(roofHeight(h)).toBeGreaterThan(h.heights[0]!);
    h.levels.forEach((l, i) => {
      const walls = wallsFor(h, i);
      for (const link of l.links) {
        const [a, b] = link.split(/[~|]/);
        expect(
          walls.some((w) => ((w.room === a && w.other === b) || (w.room === b && w.other === a)) && w.cuts.length),
          link,
        ).toBe(true);
      }
      const remaining = new Set(l.rooms.map((r) => r.name));
      expect(remaining.size, `${h.name} / ${l.name}: room labels used for links must be unique`).toBe(l.rooms.length);
      const visit = (name: string) => {
        if (!remaining.delete(name)) return;
        for (const w of walls)
          if (w.other && w.cuts.length) {
            if (w.room === name) visit(w.other);
            if (w.other === name) visit(w.room);
          }
      };
      visit(i === 0 ? h.doors[0]!.room : 'Stair hall');
      // A detached carriage house is intentionally reached through its exterior door.
      if (h.id === 'tn-garden-infill-v1' && i === 0) remaining.delete('Garage');
      expect([...remaining]).toEqual([]);
      const vol = h.volumes.filter((v) => v.first <= i && i < v.first + v.count);
      expect(floorArea(h, i)).toBeCloseTo(vol.reduce((sum, v) => sum + v.rect[2] * v.rect[3], 0), 6);
      for (const r of l.rooms) {
        for (const q of l.rooms)
          if (q !== r) {
            const [x, y, w, d] = r.rect,
              [x2, y2, w2, d2] = q.rect;
            expect(
              Math.min(x + w, x2 + w2) <= Math.max(x, x2) + 1e-8 || Math.min(y + d, y2 + d2) <= Math.max(y, y2) + 1e-8,
              r.name + ' / ' + q.name,
            ).toBe(true);
          }
      }
      // West Heiman's stairs change runs and landings across levels, as shown on the sheets.
      if (i > 0 && !h.rearLoadPrecedent)
        expect(l.rooms.find((r) => r.name === 'Stair hall')?.rect).toEqual(
          h.levels[0]!.rooms.find((r) => r.name === 'Stair hall')?.rect,
        );
    });
    const built = drawHome(new Kit(h.id, h.name), h);
    expect(built.glass.length).toBeGreaterThan(3);
    expect(built.slabs.some((s) => s.approach?.kind === 'walk')).toBe(true);
    expect(built.slabs.filter((s) => s.approach?.kind === 'apron')).toHaveLength(
      h.doors.filter((d) => d.kind === 'garage').length,
    );
  });
it('places a full-size cottage on the real Delk five-lot layout and keeps the accepted plan intact', () => {
  const elements = sfV1ToElements(fixture.deep as unknown as SfV1Response).elements;
  const homes = residentialHomes(elements);
  const court = HOME_DESIGNS.find((h) => h.id === 'tn-court-cottage-v1')!;
  const pocket = HOME_DESIGNS.find((h) => h.id === 'tn-pocket-cottage-v1')!;
  const lantern = HOME_DESIGNS.find((h) => h.id === 'tn-lantern-narrow-v1')!;
  const fits = homes.map((e) => placeHome(court, e, elements));
  expect(fits.map((f) => Boolean(f.placement))).toEqual([true, true, true, false, false]);
  const cottage = fits[0]!.placement!;
  expect(cottage.elements.some((e) => e.name === 'Parking pad · 9 × 18 ft')).toBe(true);
  expect(cottage.elements.find((e) => e.id === cottage.house)?.properties.houseGarage).toBe(false);
  // Second compact pad cottage also clears lots 1–3 so SF layouts keep ≥2 concept swaps.
  expect(homes.map((el) => Boolean(placeHome(pocket, el, elements).placement))).toEqual([
    true,
    true,
    true,
    false,
    false,
  ]);
  // Narrow 3-story lantern still does not clear the Delk lane lots.
  expect(homes.map((el) => placeHome(lantern, el, elements).placement)).toEqual(Array(5).fill(undefined));
  expect(elements.some((e) => e.properties.housingDesignId)).toBe(false);
}, 30000);

it('places the same three-story Lantern plan, garage and entrance in the Union Hill sheet and 3D model', () => {
  const recordings = JSON.parse(readFileSync('scripts/visual-battery/fixtures/mock_store.json', 'utf8'));
  const elements = sfV1ToElements(recordings['rpc:fn_sf_v1_plan_app:680001:'] as SfV1Response).elements;
  const lantern = HOME_DESIGNS.find((h) => h.name === 'Lantern House')!;
  const lots = residentialHomes(elements);
  expect(lots).toHaveLength(3);
  const fits = lots.map((el) => placeHome(lantern, el, elements));
  expect(fits.every((f) => f.placement)).toBe(true);
  const preview = fits[0]!.placement!;
  const house = preview.elements.find((el) => el.id === preview.house)!;
  const scene = buildDrawingScene({ parcelId: 680001, schemeId: 'test', elements: preview.elements })!;
  const sheet = scene.buildings.find((b) => b.id === house.id)!;
  expect(sheet.floors.value).toBe(lantern.levels.length);
  expect(sheet.housing?.designId).toBe(lantern.id);
  expect(sheet.housing?.vehicleAnchorFt).toEqual(scene.frame.toFeet(house.properties.homeVehicle3857 as number[]));
  expect(sheet.housing?.entryAnchorFt).toEqual(scene.frame.toFeet(house.properties.homeEntry3857 as number[]));
  expect(sheet.housing?.entryAnchorFt).not.toEqual(sheet.housing?.vehicleAnchorFt);
  const model = buildMassingData(preview.elements);
  const doors = model.slabs.filter((s) => s.id === house.id && s.approach);
  expect(doors.map((d) => d.approach?.kind).sort()).toEqual(['apron', 'walk']);
  expect(model.windows.some((w) => w.id === house.id)).toBe(true);
  expect(model.roofs.some((r) => r.id === house.id)).toBe(true);
});
