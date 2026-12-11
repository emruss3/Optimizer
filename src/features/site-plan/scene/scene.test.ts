import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Polygon, MultiPolygon } from 'geojson';
import type { Element } from '../../../engine/types';
import { geom2274To4326 } from '../../../utils/tnStatePlane';
import { feature4326To3857 } from '../../../utils/reproject';
import { seedFamilyPlanToElements, type SeedFamilyResponse } from '../api/generateMfPlan';
import { buildMassingData } from '../ui/massingData';
import { METERS_PER_FOOT } from '../../../engine/units';
import {
  buildDrawingScene, buildingHeight, createGroundFrame, frameForRings, interiorPoint, letterTag, placeLabels,
  pointInPolygon, polygonArea, renderSitePlanSheet, sceneEvidence, sceneRevision, selectionFor, LABEL_PRIORITY,
  STORY_ASSUMPTIONS, type Pt,
} from './index';
import { crossings, renderSectionSheet, sectionCut, unitDividers } from './sheetSvg';

// The engine draws in EPSG:2274 (Tennessee state plane, feet): a true ground
// frame. The app reprojects that to EPSG:3857 for the canvas. These tests take
// shapes whose size is known in the engine's frame, send them down the app's
// own reprojection, and require the scene to give the same feet back.
const to3857 = <T extends Polygon | MultiPolygon>(g: T): T => feature4326To3857(geom2274To4326(g as never) as never) as T;
const must = <T,>(v: T | undefined | null): T => {
  if (v == null) throw new Error('expected a value');
  return v;
};
const ringOf = (g: Polygon): number[][] => must(g.coordinates[0]);
const len = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(must(b[0]) - must(a[0]), must(b[1]) - must(a[1]));
const edges = (ring: ArrayLike<ArrayLike<number>>) => Array.from({ length: ring.length - 1 }, (_, i) => len(must(ring[i]), must(ring[i + 1])));

const store = JSON.parse(readFileSync(resolve(__dirname, '../../../../scripts/visual-battery/fixtures/mock_store.json'), 'utf8'));
const meharry = store['rpc:fn_generate_mf_site_plan_v2:488278:multifamily'] as SeedFamilyResponse;
const meharryParcel = (() => {
  const row = store['rpc:get_parcel_by_id:488278:'];
  const g = (Array.isArray(row) ? row[0] : row)?.geometry;
  return g ? (feature4326To3857(g) as Polygon | MultiPolygon) : null;
})();

// a point of the fixture, so synthetic shapes sit at a real Nashville position
const X0 = 1731047.065, Y0 = 669334.005;
const rect2274 = (w: number, d: number, deg: number, x0 = X0, y0 = Y0): Polygon => {
  const a = (deg * Math.PI) / 180;
  const pt = (u: number, v: number) => [x0 + u * Math.cos(a) - v * Math.sin(a), y0 + u * Math.sin(a) + v * Math.cos(a)];
  return { type: 'Polygon', coordinates: [[pt(0, 0), pt(w, 0), pt(w, d), pt(0, d), pt(0, 0)]] };
};
const el = (id: string, type: Element['type'], geometry: Polygon, properties: Record<string, unknown> = {}, name = id): Element => ({
  id, type, name, geometry, properties: properties as Element['properties'],
  metadata: { createdAt: '', updatedAt: '', source: 'ai-generated' },
});

describe('ground frame', () => {
  it('returns the engine’s own edge lengths for the 1710 Meharry Blvd building', () => {
    const native = must(meharry.buildings?.[0]).geom_2274 as Polygon;
    const ring3857 = ringOf(to3857(native));
    const frame = frameForRings([ring3857])!;
    const got = edges(ring3857.map(p => frame.toFeet(p)));
    const want = edges(ringOf(native));
    // the long side is the bar: 201.5 ft in the engine's frame, "bar_len_ft: 202"
    expect(Math.max(...want)).toBeCloseTo(201.5, 0);
    want.forEach((w, i) => expect(Math.abs(must(got[i]) - w)).toBeLessThan(Math.max(0.05, w * 0.0005)));
    // raw EPSG:3857 metres read as ground metres would call that bar about 250 ft
    const raw = Math.max(...edges(ring3857)) / METERS_PER_FOOT;
    expect(raw).toBeGreaterThan(245);
  });

  it('keeps the size and the bearing of a lot turned 30 degrees', () => {
    const ring3857 = ringOf(to3857(rect2274(100, 60, 30)));
    const frame = frameForRings([ring3857])!;
    const local = ring3857.map(p => frame.toFeet(p));
    const [p0, p1, p2] = [must(local[0]), must(local[1]), must(local[2])];
    const e = edges(local);
    const [e0, e1] = [must(e[0]), must(e[1])];
    expect(e0).toBeCloseTo(100, 1);
    expect(e1).toBeCloseTo(60, 1);
    // state plane grid north is within a degree of true north here
    const bearing = (Math.atan2(p1[1] - p0[1], p1[0] - p0[0]) * 180) / Math.PI;
    expect(Math.abs(bearing - 30)).toBeLessThan(1);
    // the corner stays square
    const dot = (p1[0] - p0[0]) * (p2[0] - p1[0]) + (p1[1] - p0[1]) * (p2[1] - p1[1]);
    expect(Math.abs(dot) / (e0 * e1)).toBeLessThan(0.002);
  });

  it('measures the same length east-west and north-south', () => {
    const frame = createGroundFrame(-9662000, 4325000);
    expect(frame.kx).not.toBeCloseTo(frame.ky, 4);
    const ew = ringOf(to3857(rect2274(300, 1, 0)));
    const ns = ringOf(to3857(rect2274(1, 300, 0)));
    const eastWest = frame.distanceFt(must(ew[0]), must(ew[1]));
    const northSouth = frame.distanceFt(must(ns[1]), must(ns[2]));
    expect(Math.abs(eastWest - 300)).toBeLessThan(0.15);
    expect(Math.abs(northSouth - 300)).toBeLessThan(0.15);
  });

  it('keeps the holes and the parts of a parcel', () => {
    const outer = ringOf(rect2274(400, 300, 12));
    const hole = ringOf(rect2274(80, 60, 12, X0 + 120, Y0 + 140));
    const island = ringOf(rect2274(50, 50, 0, X0 + 900, Y0));
    const parcel = to3857({ type: 'MultiPolygon', coordinates: [[outer, hole], [island]] } as MultiPolygon);
    const scene = buildDrawingScene({ parcelId: 1, schemeId: 's', elements: [], parcelGeometry: parcel })!;
    const parts = must(scene.parcel).polygons;
    expect(parts).toHaveLength(2);
    const [main, isle] = [must(parts[0]), must(parts[1])];
    expect(main).toHaveLength(2);
    expect(isle).toHaveLength(1);
    expect(Math.abs(polygonArea(main) / (400 * 300 - 80 * 60) - 1)).toBeLessThan(0.001);
    expect(Math.abs(polygonArea(isle) / 2500 - 1)).toBeLessThan(0.001);
  });

  it('puts a courtyard building’s label on the building, not in the court', () => {
    const ring: Pt[] = [[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]];
    const court: Pt[] = [[25, 25], [75, 25], [75, 75], [25, 75], [25, 25]];
    const p = interiorPoint([ring, court])!;
    expect(pointInPolygon(p[0], p[1], [ring, court])).toBe(true);
    expect(pointInPolygon(50, 50, [ring, court])).toBe(false);
  });
});

describe('heights', () => {
  it('estimates from a story count and says so', () => {
    const h = buildingHeight('apartments', 4);
    expect(h.aboveGradeFt).toBe(44);
    expect(h.basis).toBe('estimated');
    expect(h.label).toBe('Estimated height');
    expect(h.levelsFt).toEqual([14, 24, 34, 44]);
    expect(h.note).toMatch(/Not a measured or controlling height/);
    expect(h.assumption).toMatchObject(STORY_ASSUMPTIONS.apartments);
  });

  it('uses a reported height when the plan carries one', () => {
    const h = buildingHeight('apartments', 4, 52);
    expect(h).toMatchObject({ aboveGradeFt: 52, basis: 'reported', label: 'Height', assumption: null });
    expect(h.levelsFt[3]).toBe(52);
  });

  it('is specific to the use and safe on a bad count', () => {
    expect(buildingHeight('house', 2).aboveGradeFt).toBe(20);
    expect(buildingHeight('townhome', 3).aboveGradeFt).toBe(30);
    expect(buildingHeight('apartments', Number.NaN).aboveGradeFt).toBe(14);
    expect(buildingHeight('apartments', 0).levelsFt).toEqual([14]);
  });
});

describe('scene from the saved multifamily plan (488278, 1710 Meharry Blvd)', () => {
  const { elements } = seedFamilyPlanToElements(meharry);
  const scene = buildDrawingScene({
    parcelId: 488278, schemeId: 'mf:test', elements, parcelGeometry: meharryParcel,
    schedule: { units: meharry.metrics?.units as number, stalls: meharry.metrics?.stalls as number },
  })!;

  it('A-04: the designed street profiles and the earthwork of the 3D grading, on the set\'s own page', async () => {
    const { renderProfileSheet, PROFILES_PER_SHEET } = await import('./profileSheet');
    const { gradeDesigned } = await import('../render3d/terrain');
    const { designedStreetReports } = await import('../render3d/streetProfileReport');
    const hills = { heightAt: (x: number) => 0.06 * x + Math.sin(x / 20), outside: () => 0, zeroFt: 440, elevationFt: () => 440, source: 'test', samples: 1, rangeFt: [430, 470] as [number, number] };
    const lines = Array.from({ length: 6 }, (_, i) => ({ id: `st:cl${i}`, line: [[0, i * 60], [120 + i * 30, i * 60]] as Array<[number, number]> }));
    const reports = designedStreetReports(gradeDesigned(hills, [], [], [], lines).profiles!, 440, () => 'Street');
    const ew = { cutCy: 1200, fillCy: 1500, netCy: 300, streetCutCy: 700, streetFillCy: 900, disturbedAcres: 2.1, cellFt: 7 };
    const sheet = renderProfileSheet(scene, { project: '1710 MEHARRY BLVD', subtitle: 'RM20', date: '2026-11-30', notes: [] }, 'slide', reports, ew, 'abc12345');
    expect(sheet.svg).toContain('data-sheet="A-04"');
    expect(sheet.drawn).toBe(PROFILES_PER_SHEET);
    expect(sheet.omitted).toBe(6 - PROFILES_PER_SHEET);
    expect((sheet.svg.match(/data-role="street-profile"/g) ?? []).length).toBe(PROFILES_PER_SHEET);
    expect((sheet.svg.match(/data-role="designed"/g) ?? []).length).toBe(PROFILES_PER_SHEET);
    expect(sheet.svg).toMatch(/cut 1,200 cy · fill 1,500 cy · net 300 cy import/);
    expect(sheet.svg).toMatch(/2 shorter streets in the app&#39;s Profile tab|2 shorter streets in the app's Profile tab/);
    expect(sheet.svg).toMatch(/not a construction drawing/);
    expect(sheet.svg).toMatch(/rev abc12345/);
  });

  it('cuts a section through the building: its stories at the scene heights, between the property lines', () => {
    const sheet = renderSectionSheet(scene, { project: '1710 MEHARRY BLVD', subtitle: 'RM20', date: '2026-11-12', notes: [] }, 'slide');
    expect(sheet.drawn).toBe(1);
    expect(sheet.svg).toContain('data-sheet="A-03"');
    // four levels, the scene's estimated height, and both property lines
    expect((sheet.svg.match(/data-level="/g) ?? []).length).toBe(4);
    expect(sheet.svg).toContain('est. 44 ft');
    expect((sheet.svg.match(/data-role="property-line"/g) ?? []).length).toBe(2);
    // a section states no horizontal distance: only the graphic scale carries feet across
    expect(sheet.svg).toContain('data-role="scale-bar"');
    expect(sheet.svg).toContain('Heights are estimated from story counts');
    expect(sheet.svg).toContain(`rev ${scene.identity.planRevision}`);
  });

  it('draws the zoning height control on the section and says when the building is above it', () => {
    const title = { project: '1710 MEHARRY BLVD', subtitle: 'RM20', date: '2026-11-12', notes: [] };
    // no record of a limit: no line, no finding
    const bare = renderSectionSheet(scene, title, 'slide');
    expect(bare.overLimit).toBe(false);
    expect(bare.svg).not.toContain('data-role="height-limit"');
    // the record's single figure: a 44 ft estimate is above 30 ft
    const flat = renderSectionSheet(scene, title, 'slide', { maxHeightFt: 30 });
    expect(flat.svg).toContain('Screening height 30 ft');
    expect(flat.overLimit).toBe(true);
    expect(flat.svg).toContain('estimated at 44 ft. Screening height at this cut is 30 ft. Verify the applicable height control.');
    // a limit the building is under: the line, and nothing to verify
    const roomy = renderSectionSheet(scene, title, 'slide', { maxHeightFt: 60 });
    expect(roomy.overLimit).toBe(false);
    expect(roomy.svg).not.toContain('data-role="height-finding"');
    // the ordinance's plane, where the record states one, is drawn as a plane
    const plane = renderSectionSheet(scene, title, 'slide', { maxHeightFt: 30, plane: { heightAtSetbackFt: 30, slopeHorizontal: 1, slopeVertical: 1.5 } });
    expect(plane.svg).toContain('data-role="height-plane"');
    expect(plane.svg).toContain('30 ft at the setback line, then 1H:1.5V');
    expect(plane.svg).not.toContain('data-role="height-limit"');
  });

  it('draws distinct terrain lines and seats the floors on the model pad', () => {
    const building = scene.buildings[0]!;
    const sheet = renderSectionSheet(scene, { project: 'Meharry', subtitle: 'RM20', date: '2026-11-16', notes: [] }, 'slide', null, {
      at: ([x, y]) => ({ existing: (x + y) / 17, assumed: 3 }),
      padsFt: new Map([[building.id, 3]]),
      source: 'USGS 3DEP',
      grading: { deepest_cut_ft: 7.1, deepest_fill_ft: 5.6 },
    });
    const existing = sheet.svg.match(/data-role="existing-grade" d="([^"]+)"/)?.[1];
    const assumed = sheet.svg.match(/data-role="assumed-grade" d="([^"]+)"/)?.[1];
    expect(existing).toBeTruthy();
    expect(assumed).toBeTruthy();
    expect(existing).not.toBe(assumed);
    expect(sheet.svg).toContain('site cut 7.1 ft · fill 5.6 ft');
    const gradeY = assumed?.match(/M[^ ]+ ([^ ]+)/)?.[1];
    expect(sheet.svg).toContain(`y1="${gradeY}"`);
    expect(sheet.svg).toContain('est. 44 ft');
  });

  it('finds where a line crosses a ring', () => {
    const square = [[0, 0], [10, 0], [10, 10], [0, 10]];
    expect(crossings(square, [5, 5], [1, 0])).toEqual([-5, 5]);
    expect(crossings(square, [5, 5], [0, 1])).toEqual([-5, 5]);
    expect(crossings(square, [50, 5], [0, 1])).toEqual([]);
  });

  it('carries one building with the plan’s id, stories and footprint', () => {
    expect(scene.buildings).toHaveLength(1);
    const b = must(scene.buildings[0]);
    const source = elements.find(e => e.type === 'building')!;
    expect(b.id).toBe(source.id);
    expect(b.tag).toBe('A');
    expect(b.floors).toEqual({ value: 4, authority: 'engine' });
    expect(b.footprintSqFt).toEqual({ value: 13561, authority: 'engine' });
    expect(b.grossSqFt).toEqual({ value: 54244, authority: 'derived' });
    expect(b.height).toMatchObject({ aboveGradeFt: 44, basis: 'estimated', label: 'Estimated height' });
    expect(b.display.oneLine).toBe(`A · ${source.id} · Apartments · 4 stories · 13,561 sf footprint · estimated height 44 ft`);
  });

  it('checks its frame against the engine’s footprint', () => {
    expect(scene.frameCheck.status).toBe('verified');
    expect(scene.frameCheck.worstPct!).toBeLessThan(0.2);
  });

  it('adds no feature and changes no count', () => {
    expect(scene.features).toHaveLength(elements.length);
    expect(scene.features.map(f => f.id)).toEqual(elements.map(e => e.id));
    expect(scene.schedule).toMatchObject({ units: 30, stalls: 52, buildingUnits: 30, featureStalls: 52, consistent: true });
  });

  it('says when the drawn features do not add up to the schedule', () => {
    const off = buildDrawingScene({ parcelId: 488278, schemeId: 'mf:test', elements, schedule: { units: 31, stalls: 52 } })!;
    expect(off.schedule.consistent).toBe(false);
  });

  it('gives the 3D model the same building, footprint and height', () => {
    const b = must(scene.buildings[0]);
    const massing = buildMassingData(elements);
    const solid = massing.polygons.find(p => p.id === b.id)!;
    expect(solid.elevation).toBeCloseTo(b.height.aboveGradeFt * METERS_PER_FOOT, 6);
    // same footprint: the model's ring, in metres, has the engine's area
    const areaSf = polygonArea(solid.polygon) / (METERS_PER_FOOT * METERS_PER_FOOT);
    expect(Math.abs(areaSf / b.footprintSqFt!.value - 1)).toBeLessThan(0.002);
    // floor lines sit on the scene's levels
    const tops = [...new Set(massing.floorLines.map(l => Math.round((must(must(l.path[0])[2]) / METERS_PER_FOOT) * 100) / 100))];
    expect(tops).toEqual(b.height.levelsFt);
  });

  it('prints the same values on sheet A-01', () => {
    const b = must(scene.buildings[0]);
    const sheet = renderSitePlanSheet(scene, { project: '1710 MEHARRY BLVD', subtitle: 'RM20 · 1.77 ac', date: '2026-11-11' }, 'tabloid');
    expect(sheet.schedule).toEqual([{ tag: 'A', id: b.id, use: 'Apartments', floors: '4 stories', footprint: '13,561 sf', gross: '54,244 sf', height: 'Estimated height 44 ft' }]);
    const doc = new DOMParser().parseFromString(sheet.svg, 'image/svg+xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    const row = doc.querySelector(`[data-schedule-row="${b.id}"]`)!;
    const cells = [...row.querySelectorAll('text')].map(t => t.textContent);
    expect(cells).toEqual(['A', 'Apartments', '4', b.display.footprint, b.display.heightShort]);
    expect(doc.querySelector(`[data-label="building-tag"][data-feature-id="${b.id}"] text`)!.textContent).toBe('A');
    expect(doc.querySelector(`path[data-role="building"][data-feature-id="${b.id}"]`)).not.toBeNull();
    expect(sheet.svg).toContain('Heights are estimated from story counts');
    // every drawn feature is a scene feature
    const ids = [...doc.querySelectorAll('path[data-feature-id]')].map(n => n.getAttribute('data-feature-id'));
    expect(ids.sort()).toEqual(scene.features.map(f => f.id).sort());
  });

  it('states a numeric scale only on a verified frame, and one that fits the page', () => {
    const tabloid = renderSitePlanSheet(scene, { project: 'P', date: 'd' }, 'tabloid');
    const letter = renderSitePlanSheet(scene, { project: 'P', date: 'd' }, 'letter');
    expect(tabloid.numericScale).toBe(`1" = ${tabloid.ftPerInch}'`);
    expect(tabloid.svg).toMatch(/width="17in" height="11in"/);
    expect(letter.svg).toMatch(/width="11in" height="8.5in"/);
    expect(letter.ftPerInch).toBeGreaterThanOrEqual(tabloid.ftPerInch);
    const e = scene.extentFt;
    expect((e.maxX - e.minX) / tabloid.ftPerInch).toBeLessThan(17);
    // a lot with the engine's area verifies the frame as a footprint does
    const lot = buildDrawingScene({ parcelId: 1, schemeId: 's', elements: [el('l1', 'other', to3857(rect2274(100, 60, 0)), { areaSqFt: 6000 }, 'Lot 1')] })!;
    expect(lot.frameCheck.status).toBe('verified');
    const wrong = buildDrawingScene({ parcelId: 1, schemeId: 's', elements: [el('l1', 'other', to3857(rect2274(100, 60, 0)), { areaSqFt: 7000 }, 'Lot 1')] })!;
    expect(wrong.frameCheck.status).toBe('mismatch');
    expect(renderSitePlanSheet(wrong, { project: 'P', date: 'd' }).numericScale).toBeNull();
    const bare = buildDrawingScene({ parcelId: 1, schemeId: 's', elements: [el('lot', 'other', to3857(rect2274(100, 60, 0)))] })!;
    expect(bare.frameCheck.status).toBe('unverified');
    const sheet = renderSitePlanSheet(bare, { project: 'P', date: 'd' });
    expect(sheet.numericScale).toBeNull();
    expect(sheet.svg).toContain('Graphic scale only');
  });

  it('reports itself for the evidence record', () => {
    const ev = sceneEvidence(scene)!;
    expect(ev.identity.key).toBe('488278|mf:test');
    expect(ev.buildings[0]).toMatchObject({ tag: 'A', floors: 4, footprintSqFt: 13561, heightFt: 44, heightBasis: 'estimated' });
  });
});

describe('identity, tags and selection', () => {
  const a = el('b-1', 'building', to3857(rect2274(120, 60, 0)), { floors: 3, areaSqFt: 7200 });
  const b = el('b-2', 'building', to3857(rect2274(120, 60, 0, X0 + 200)), { floors: 3, areaSqFt: 7200 });
  const club = el('club', 'building', to3857(rect2274(40, 40, 0, X0 + 400)), { floors: 1, use: 'amenity', areaSqFt: 1600 });
  const house = el('h', 'building', to3857(rect2274(40, 30, 0, X0, Y0 + 300)), { floors: 2, house: true });
  const scene = buildDrawingScene({ parcelId: 7, schemeId: 'cand-1', elements: [a, b, club, house] })!;

  it('uses the same section cut on the site plan and through both apartment buildings', () => {
    const pair = buildDrawingScene({ parcelId: '660125', schemeId: 'hillside', elements: [a, b],
      parcelGeometry: to3857(rect2274(520, 200, 0, X0 + 100)) })!;
    const cut = must(sectionCut(pair));
    for (const building of pair.buildings) expect(crossings(building.polygons[0]![0]!, cut.at, cut.dir)).toHaveLength(2);
    const section = renderSectionSheet(pair, { project: 'Two buildings', date: '2026-12-08' }, 'slide');
    expect(section.drawn).toBe(2);
    expect(renderSitePlanSheet(pair, { project: 'Two buildings', date: '2026-12-08' }).svg)
      .toContain('data-role="section-cut"');
    const graded = renderSectionSheet(pair, { project: 'Two buildings', date: '2026-12-08' }, 'slide', { maxHeightFt: 35 }, {
      at: ([x]) => ({ existing: x / 20, assumed: x / 20 }),
      padsFt: new Map([['b-1', 0], ['b-2', 12]]), source: 'test DEM', grading: null,
    });
    expect(graded.svg).toContain('data-role="height-limit-by-pad"');
    expect(graded.svg).toContain('Screening height 35 ft above each concept pad');
    expect(graded.overLimit).toBe(false);
  });

  it('letters the buildings in plan order and leaves houses to their lots', () => {
    expect(scene.buildings.map(x => [x.id, x.tag, x.tagOnPlan])).toEqual([['b-1', 'A', true], ['b-2', 'B', true], ['club', 'C', true], ['h', 'H1', false]]);
    expect(letterTag(25)).toBe('Z');
    expect(letterTag(26)).toBe('AA');
    expect(must(scene.buildings[3]).footprintSqFt).toBeNull();
    expect(must(scene.buildings[3]).display.footprint).toBe('not reported');
    expect(must(scene.buildings[2]).units).toBeNull();
  });

  it('changes revision with the plan and not with anything else', () => {
    expect(sceneRevision([a, b])).toBe(sceneRevision([{ ...a, name: 'renamed' }, b]));
    expect(sceneRevision([a, b])).not.toBe(sceneRevision([{ ...a, properties: { ...a.properties, floors: 4 } }, b]));
    expect(sceneRevision([a, b])).not.toBe(sceneRevision([a]));
  });

  it('remembers a selection for its parcel and scheme only', () => {
    expect(selectionFor(scene, { key: '7|cand-1', ids: ['b-2'] })).toEqual(['b-2']);
    expect(selectionFor(scene, { key: '7|cand-2', ids: ['b-2'] })).toEqual([]);
    expect(selectionFor(scene, { key: '8|cand-1', ids: ['b-2'] })).toEqual([]);
    expect(selectionFor(scene, { key: '7|cand-1', ids: ['gone', 'b-1'] })).toEqual(['b-1']);
    expect(selectionFor(null, { key: '7|cand-1', ids: ['b-1'] })).toEqual([]);
  });

  it('escapes what it prints', () => {
    const sheet = renderSitePlanSheet(scene, { project: 'A & B <LLC>', date: 'd' }, 'letter');
    expect(sheet.svg).toContain('A &amp; B &lt;LLC&gt;');
    expect(new DOMParser().parseFromString(sheet.svg, 'image/svg+xml').querySelector('parsererror')).toBeNull();
  });
});

describe('label placement', () => {
  const box = (id: string, priority: number, x: number, y: number, extra = {}) => ({ id, priority, x, y, w: 20, h: 10, ...extra });

  it('places by priority, whatever the input order', () => {
    const out = placeLabels([box('street', LABEL_PRIORITY.streetName, 5, 0), box('tag', LABEL_PRIORITY.buildingTag, 0, 0), box('stalls', LABEL_PRIORITY.parkingCount, 60, 0)]);
    expect(out.map(l => [l.id, l.placed])).toEqual([['street', false], ['tag', true], ['stalls', true]]);
  });

  it('moves a label to an alternate before dropping it', () => {
    const out = placeLabels([box('tag', 1, 0, 0), box('cap', 2, 0, 4, { alternates: [[0, 30]] })]);
    expect(out[1]).toMatchObject({ placed: true, x: 0, y: 30 });
  });

  it('always places a required label and reports the overlap', () => {
    const out = placeLabels([box('a', 1, 0, 0, { required: true }), box('b', 1, 2, 0, { required: true })]);
    expect(out.map(l => [l.placed, l.overlapped])).toEqual([[true, false], [true, true]]);
  });

  it('keeps labels inside the drawing', () => {
    const out = placeLabels([box('edge', 1, 95, 0, { alternates: [[80, 0]] })], { bounds: { minX: 0, minY: -50, maxX: 100, maxY: 50 } });
    expect(out[0]).toMatchObject({ placed: true, x: 80 });
  });
});

describe('what the plan says about parking structures and small homes', () => {
  const apt = el('apt', 'building', to3857(rect2274(200, 70, 0)), { floors: 4, areaSqFt: 14000, units: 80 });
  const garage = el('g', 'parking', to3857(rect2274(120, 90, 0, X0 + 300)), { structured: true, stalls: 240 });
  const lot = el('p', 'parking', to3857(rect2274(120, 60, 0, X0 + 300, Y0 + 200)), { stalls: 20 });
  const row = el('th', 'building', to3857(rect2274(100, 40, 0, X0, Y0 + 300)), { floors: 3, townhome: true, units: 5 });
  const house = el('h', 'building', to3857(rect2274(40, 30, 0, X0 + 200, Y0 + 300)), { floors: 2, house: true });

  it('draws a garage apart from a surface lot and names it', () => {
    const scene = buildDrawingScene({ parcelId: 7, schemeId: 's', elements: [apt, garage, lot] })!;
    expect(scene.features.find(f => f.id === 'g')?.styleRole).toBe('garage');
    expect(scene.features.find(f => f.id === 'p')?.styleRole).toBe('parking');
    const sheet = renderSitePlanSheet(scene, { project: 'T', date: 'd' });
    expect(sheet.svg).toContain('Garage · 240 stalls');
    expect(sheet.svg).toContain('data-legend="garage"');
  });

  it('captions houses and townhome rows when there are no lots to read them by', () => {
    const scene = buildDrawingScene({ parcelId: 7, schemeId: 's', elements: [row, house] })!;
    const sheet = renderSitePlanSheet(scene, { project: 'T', date: 'd' });
    expect(sheet.svg).toContain('Townhome · 5 units');
    expect(sheet.svg).toContain('data-label="home"');
    const lotted = buildDrawingScene({ parcelId: 7, schemeId: 's', elements: [house, el('l1', 'other', to3857(rect2274(60, 100, 0, X0 + 200, Y0 + 300)), {}, 'Lot 1')] })!;
    expect(renderSitePlanSheet(lotted, { project: 'T', date: 'd' }).svg).not.toContain('data-label="home"');
  });
});

describe('party walls in a row of homes', () => {
  it('cuts a townhome row into the homes it reports and leaves a single home whole', () => {
    const row = el('th', 'building', to3857(rect2274(100, 40, 0)), { floors: 3, townhome: true, units: 5 });
    const one = el('h', 'building', to3857(rect2274(40, 30, 0, X0 + 200)), { floors: 2, house: true });
    const apt = el('apt', 'building', to3857(rect2274(200, 70, 0, X0, Y0 + 300)), { floors: 4, units: 80 });
    const sheet = renderSitePlanSheet(buildDrawingScene({ parcelId: 7, schemeId: 's', elements: [row, one, apt] })!, { project: 'T', date: 'd' });
    expect(sheet.divided).toEqual([{ id: 'th', units: 5 }]);
    expect(sheet.svg).toContain('data-role="unit-walls" data-for="th"');
    const walls = must(unitDividers([[0, 0], [100, 0], [100, 40], [0, 40], [0, 0]], 5));
    expect(walls).toHaveLength(4);
    expect(must(walls[0])[0]).toEqual([20, 0]);
    expect(unitDividers([[0, 0], [100, 0], [100, 40], [50, 60], [0, 40], [0, 0]], 5)).toBeNull();
  });
});

describe('cars and the floor plate', () => {
  it('parks a car in each lined stall and says cars are illustration', () => {
    const bay = el('p', 'parking', to3857(rect2274(90, 18, 0)), { stalls: 10 });
    const apt = el('apt', 'building', to3857(rect2274(200, 70, 0, X0, Y0 + 200)), { floors: 4, units: 80 });
    const sheet = renderSitePlanSheet(buildDrawingScene({ parcelId: 7, schemeId: 's', elements: [bay, apt] })!, { project: 'T', date: 'd' });
    expect(sheet.striped).toEqual([{ id: 'p', stalls: 10 }]);
    const cars = must(/data-role="cars"[^>]*>/.exec(sheet.svg.replace(/\n/g, ' ')));
    expect(cars[0]).toContain('data-illustration="true"');
    const d = must(/<path d="([^"]+)"[^>]*data-role="cars"/.exec(sheet.svg))[1] ?? '';
    expect(d.split('Z').length - 1).toBe(10);
    expect(sheet.svg).toContain('cars and shadows are illustration');
    // no mix on the building, so no floor plate is invented for it
    expect(sheet.plated).toEqual([]);
  });

  it('draws units and a corridor in an apartment building that carries a unit mix', () => {
    const mix = [{ type: '1br', count: 60, avgSqft: 700 }, { type: '2br', count: 20, avgSqft: 1100 }];
    const apt = el('apt', 'building', to3857(rect2274(240, 65, 0)), { floors: 4, units: 80, unitMix: mix, areaSqFt: 15600 });
    const sheet = renderSitePlanSheet(buildDrawingScene({ parcelId: 7, schemeId: 's', elements: [apt] })!, { project: 'T', date: 'd' });
    expect(sheet.plated).toHaveLength(1);
    expect(must(sheet.plated[0]).corridors).toBe(1);
    expect(must(sheet.plated[0]).units).toBeGreaterThan(4);
    expect(sheet.svg).toContain('data-role="floor-plate"');
  });

  it('draws the saved Meharry plan with whatever plate its buildings carry', () => {
    const { elements } = seedFamilyPlanToElements(meharry);
    const scene = buildDrawingScene({ parcelId: 488278, schemeId: 'mf:test', elements, parcelGeometry: meharryParcel })!;
    const sheet = renderSitePlanSheet(scene, { project: '1710 MEHARRY BLVD', date: 'd' });
    const withMix = scene.buildings.filter(b => b.use === 'apartments' && b.unitMix?.length).length;
    expect(sheet.plated.length).toBeLessThanOrEqual(withMix);
    if (withMix) expect(sheet.plated.length).toBeGreaterThan(0);
  });
});

describe('walks and an element\'s own label', () => {
  it('draws a walk as a walk and prints the label a drive or an open space carries', () => {
    const walkEl = el('w', 'circulation', to3857(rect2274(120, 5, 0)), {}, 'Walk');
    const entry = el('d', 'circulation', to3857(rect2274(60, 24, 0, X0, Y0 + 100)), { label: 'Garage entry' }, 'Drive');
    const court = el('c', 'greenspace', to3857(rect2274(80, 60, 0, X0, Y0 + 200)), { label: 'Pool courtyard' }, 'Open space');
    const pool = el('pool', 'building', to3857(rect2274(40, 20, 0, X0 + 200, Y0 + 200)), { floors: 1, use: 'amenity', label: 'Pool' });
    const scene = buildDrawingScene({ parcelId: 7, schemeId: 's', elements: [walkEl, entry, court, pool] })!;
    expect(scene.features.find(f => f.id === 'w')?.styleRole).toBe('walk');
    expect(scene.features.find(f => f.id === 'd')?.styleRole).toBe('drive');
    expect(must(scene.buildings[0]).display.use).toBe('Pool');
    const sheet = renderSitePlanSheet(scene, { project: 'T', date: 'd' });
    expect(sheet.svg).toContain('data-role="walk" data-feature-id="w"');
    expect(sheet.svg).toContain('>Garage entry<');
    expect(sheet.svg).toContain('>Pool courtyard<');
    expect(sheet.svg).toContain('data-legend="walk"');
  });
});

// ── the wrap in section: a floor that needs a use (535 Main St, layout review 2026-11-23) ──
import { sectionCut } from './sheetSvg';

describe('section through a wrap (469303, 535 Main St)', () => {
  const main = (() => { const v = store['rpc:fn_generate_mf_site_plan_v2:469303:multifamily']; return (Array.isArray(v) ? v[0] : v) as SeedFamilyResponse; })();
  const mainParcel = (() => {
    const v = store['rpc:get_parcel_by_id:469303:']; const row = Array.isArray(v) ? v[0] : v;
    const g = (row.geometry ?? row.geom) as Polygon | MultiPolygon;
    const c = (g.type === 'Polygon' ? g.coordinates[0] : g.coordinates[0]?.[0]) ?? [];
    return (Math.abs(c[0]?.[0] ?? 0) > 1000 ? g : feature4326To3857(g)) as Polygon | MultiPolygon;
  })();
  const { elements } = seedFamilyPlanToElements(main);
  const scene = buildDrawingScene({ parcelId: 469303, schemeId: 'mf:wrap_v1', elements, parcelGeometry: mainParcel, schedule: { units: 131, stalls: 238 } })!;
  const title = { project: '535 MAIN ST', subtitle: 'MUG-A', date: '2026-11-23', notes: [] };

  it('knows which buildings stand over the garage, and how many of their levels are parking', () => {
    const byName = Object.fromEntries(scene.buildings.map(b => [b.name.split(' · ')[0], b.parkingLevels]));
    expect(byName['Frontage bar']).toBe(0);
    expect(byName['Rear bar']).toBe(2);
    expect(byName['Side bar']).toBe(2);
  });

  it('labels parking levels as parking and homes as residential, and draws the garage with the court on its deck', () => {
    const doc = new DOMParser().parseFromString(renderSectionSheet(scene, title, 'tabloid').svg, 'image/svg+xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    const text = doc.documentElement.textContent ?? '';
    expect(doc.querySelectorAll('[data-level-use="parking"]').length).toBe(2);
    expect(text).toMatch(/Level 1 · Parking P1 · 14 ft/);
    expect(text).toMatch(/Level 2 · Parking P2 · 10 ft/);
    expect(text).toMatch(/Level 3 · Residential · 10 ft/);
    // the liner bar on the street is homes from the ground up
    expect(text).toMatch(/Level 1 · Residential · 14 ft/);
    expect(doc.querySelector('[data-role="section-garage"]')).not.toBeNull();
    expect(doc.querySelector('[data-role="section-ramp"]')).not.toBeNull();
    expect(doc.querySelector('[data-role="section-ramp"]')?.textContent).toMatch(/Ramp/);
    expect(doc.querySelector('[data-role="section-court"]')?.textContent).toBe('Court on the garage deck · est. 24 ft above grade');
    expect(doc.querySelector('[data-role="section-garage-label"]')?.textContent).toBe('Garage · 2 parking levels · 238 stalls');
  });

  it('draws the parking level below grade that Building stack lists (audit 12-10, 1023 21st Ave N)', () => {
    const withBelow = elements.map(e => e.type === 'parking' && e.properties?.structured === true
      ? { ...e, properties: { ...e.properties, belowGradeLevels: 1 } } : e);
    const below = buildDrawingScene({ parcelId: 469303, schemeId: 'mf:wrap_v1', elements: withBelow, parcelGeometry: mainParcel, schedule: { units: 131, stalls: 238 } })!;
    const doc = new DOMParser().parseFromString(renderSectionSheet(below, title, 'tabloid').svg, 'image/svg+xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelectorAll('[data-role="section-garage-below"]').length).toBe(1);
    expect(doc.querySelector('[data-role="section-garage-below"]')?.getAttribute('data-level')).toBe('B1');
    expect(doc.querySelector('[data-role="section-garage-label"]')?.textContent).toBe('Garage · 3 parking levels (1 below grade) · 238 stalls');
    // and none is drawn where the plan has none
    const plain = new DOMParser().parseFromString(renderSectionSheet(scene, title, 'tabloid').svg, 'image/svg+xml');
    expect(plain.querySelector('[data-role="section-garage-below"]')).toBeNull();
  });

  it('marks the same cut on the site plan that the section draws', () => {
    expect(sectionCut(scene)).not.toBeNull();
    const doc = new DOMParser().parseFromString(renderSitePlanSheet(scene, title, 'tabloid').svg, 'image/svg+xml');
    const cut = doc.querySelector('[data-role="section-cut"]');
    expect(cut?.querySelectorAll('circle').length).toBe(2);
    expect(cut?.textContent).toBe('AA');
  });
});

describe('a plan with no garage keeps its section as it was', () => {
  it('labels levels without a use, since nothing on the plan says otherwise', () => {
    const { elements } = seedFamilyPlanToElements(meharry);
    const scene = buildDrawingScene({ parcelId: 488278, schemeId: 'mf:test', elements, parcelGeometry: meharryParcel, schedule: { units: 30, stalls: 52 } })!;
    const text = new DOMParser().parseFromString(renderSectionSheet(scene, { project: 'P', date: 'd', notes: [] }, 'slide').svg, 'image/svg+xml').documentElement.textContent ?? '';
    expect(text).toMatch(/Level 1 · 14 ft/);
    expect(text).not.toMatch(/Parking P1|Residential/);
  });
});

describe('garage entries on the site plan sheet', () => {
  it('draws a marker and a name at each entry it is given, and none otherwise', () => {
    const { elements } = seedFamilyPlanToElements(meharry);
    const scene = buildDrawingScene({ parcelId: 488278, schemeId: 'mf:test', elements, parcelGeometry: meharryParcel, schedule: { units: 30, stalls: 52 } })!;
    const title = { project: 'P', date: 'd', notes: [] };
    const none = new DOMParser().parseFromString(renderSitePlanSheet(scene, title, 'tabloid').svg, 'image/svg+xml');
    expect(none.querySelectorAll('[data-role="garage-entry"]').length).toBe(0);
    const some = new DOMParser().parseFromString(renderSitePlanSheet(scene, { ...title, garageEntries: [[10, 10], [60, 40]] }, 'tabloid').svg, 'image/svg+xml');
    expect(some.querySelector('parsererror')).toBeNull();
    const marks = some.querySelectorAll('[data-role="garage-entry"]');
    expect(marks.length).toBe(2);
    expect(marks[0]?.textContent).toBe('Garage entry');
  });
});

describe('plan revision: geometry and quantities (audit 51faeab)', () => {
  it('keeps the geometry key for a quantity change, and changes the plan revision', async () => {
    const { sceneRevision, planRevision } = await import('./buildScene');
    const el = (props: Record<string, unknown>, x = 0) => ({ id: 'b1', type: 'building', name: 'B', properties: props, geometry: { type: 'Polygon', coordinates: [[[x, 0], [x + 10, 0], [x + 10, 10], [x, 10], [x, 0]]] } }) as never;
    const base = [el({ units: 30, parkingSpaces: 40, floors: 4 })];
    const moreUnits = [el({ units: 32, parkingSpaces: 40, floors: 4 })];
    const fewerStalls = [el({ units: 30, parkingSpaces: 35, floors: 4 })];
    const homeChosen = [el({ units: 30, parkingSpaces: 40, floors: 4, housingDesignId: 'abhp:1754-00010' })];
    const moved = [el({ units: 30, parkingSpaces: 40, floors: 4 }, 5)];
    for (const changed of [moreUnits, fewerStalls, homeChosen]) {
      expect(sceneRevision(changed)).toBe(sceneRevision(base));
      expect(planRevision(changed)).not.toBe(planRevision(base));
    }
    expect(sceneRevision(moved)).not.toBe(sceneRevision(base));
    expect(planRevision(moved)).not.toBe(planRevision(base));
    expect(planRevision([el({ units: 30, parkingSpaces: 40, floors: 4 })])).toBe(planRevision(base));
  });
});

describe('plan and appearance identity (audit 22f25e7)', () => {
  const el = (props: Record<string, unknown>) => ({ id: 'h1', type: 'building', name: 'H', properties: props, geometry: { type: 'Polygon', coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]] } }) as never;
  it('a schedule-only change is a new plan revision on the same geometry', async () => {
    const { sceneRevision, planRevision } = await import('./buildScene');
    const els = [el({ floors: 4 })];
    const a = planRevision(els, { units: 30, stalls: 47 });
    const b = planRevision(els, { units: 35, stalls: 65 });
    expect(b).not.toBe(a);
    expect(planRevision(els, { units: 30, stalls: 47, status: 'needs_verification' })).not.toBe(planRevision(els, { units: 30, stalls: 47, status: 'verified' }));
    expect(planRevision(els, { units: 30, stalls: 47 })).toBe(a);
    expect(sceneRevision(els)).toBe(sceneRevision([el({ floors: 4 })]));
  });
  it('an asset-version or mirror change is a new appearance revision, and the geometry key holds', async () => {
    const { sceneRevision, planRevision, appearanceRevision } = await import('./buildScene');
    const v1 = [el({ floors: 2, housingDesignId: 'abhp:1754-00010', housingAssetVersion: '1' })];
    const v2 = [el({ floors: 2, housingDesignId: 'abhp:1754-00010', housingAssetVersion: '2' })];
    const mirrored = [el({ floors: 2, housingDesignId: 'abhp:1754-00010', housingAssetVersion: '1', homeMirror: 'x' })];
    expect(appearanceRevision(v2)).not.toBe(appearanceRevision(v1));
    expect(appearanceRevision(mirrored)).not.toBe(appearanceRevision(v1));
    expect(sceneRevision(v2)).toBe(sceneRevision(v1));
    expect(appearanceRevision(v1, 'abhp:a')).not.toBe(appearanceRevision(v1, 'abhp:b'));
    expect(appearanceRevision([el({ floors: 2, housingDesignId: 'abhp:1754-00010', housingAssetVersion: '1' })])).toBe(appearanceRevision(v1));
    void planRevision;
  });
  it('a saved plan reopened with the same elements and schedule matches the scene', async () => {
    const { buildDrawingScene, planRevision } = await import('./buildScene');
    const elements = [el({ floors: 4, units: 30 })];
    const schedule = { units: 30, stalls: 52, status: 'verified' };
    const scene = buildDrawingScene({ parcelId: '488278', schemeId: 'plan', elements, schedule });
    const saved = JSON.parse(JSON.stringify({ elements, metrics: { totalUnits: 30, stallsDrawn: 52, parkingStatus: 'verified' } }));
    const reopened = planRevision(saved.elements, { units: saved.metrics.totalUnits, stalls: saved.metrics.stallsDrawn, status: saved.metrics.parkingStatus });
    expect(reopened).toBe(scene!.identity.planRevision);
    expect(planRevision(saved.elements, { units: 30, stalls: 61, status: 'verified' })).not.toBe(scene!.identity.planRevision);
  });
});
