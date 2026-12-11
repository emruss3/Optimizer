/**
 * Curbs and gutters (owner, 12-10: "The streets need to have curbs/gutters"). The audit of that day found none in the
 * Review look, none on a parking lot's edges or a townhome drive, a curb 12.7 in above the street at 2400 W Heiman, a
 * gutter within 1/4 in of the court's paving, and 0 ft of curb priced on apartment plans.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { LineString, MultiPolygon, Polygon } from 'geojson';
import type { BufferGeometry } from 'three';
import type { Element } from '../../../engine/types';
import { feature4326To3857 } from '../../../utils/reproject';
import capture from './__fixtures__/mt-view-dec08-court.json';
import meharry from './__fixtures__/meharry-dec08-frontage.json';
import meharrySite from '../code/__fixtures__/meharry-option20-site.json';
import type { ParcelTopo } from '../api/parcelTopo';
import { mfPlanToElements, seedFamilyPlanToElements, type MfPlanResponse, type SeedFamilyResponse } from '../api/generateMfPlan';
import { createGroundFrame } from '../scene/frame';
import { buildMassingData } from '../ui/massingData';
import { ringIn3857 } from '../ui/parcelRing';
import { CURB_BACK_M, curbJoins, curbLength, curbStrip, GUTTER_M, planCurbLines } from './curbLines';
import { buildGroundMesh, type GroundRegion } from './groundMesh';
import { openTopEdges } from './groundMeshEdges';
import polygonClipping from 'polygon-clipping';
import { buildSiteModel, INFERRED_STREET_CURBS, type SiteModel } from './siteScene';
import { planUtilities, siteTakeoff } from './siteTakeoff';
import { curbAndGutter, curbSeat } from './streetDetails';
import { gradeMassingSite } from './terrain';

// the textures draw on a 2D canvas, which the test DOM lacks: a stand-in that accepts every call
beforeAll(() => {
  const image = (w = 1, h = 1) => ({ width: w, height: h, data: new Uint8ClampedArray(Math.max(1, w * h) * 4) });
  const ctx: object = new Proxy({}, {
    get: (_t, k) => k === 'createImageData' || k === 'getImageData' ? (a: number, b: number, c?: number, d?: number) => image(c ?? a, d ?? b)
      : k === 'measureText' ? () => ({ width: 1 })
      : k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern' ? () => ({ addColorStop: () => {} })
      : k === 'canvas' ? undefined : () => {},
    set: () => true,
  });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as unknown as HTMLCanvasElement['getContext'];
});

const IN = 0.0254, FT = 0.3048;
const rect = (x: number, y: number, w: number, d: number) => [[[x, y], [x + w, y], [x + w, y + d], [x, y + d], [x, y]]];
const near = (lines: ReturnType<typeof planCurbLines>, x: number, y: number, within = 0.2) => lines.some(l => l.path.slice(1).some((b, i) => {
  const a = l.path[i]!, dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy) < within;
}));

describe('the plan\'s curb lines', () => {
  // a court of two bays on an aisle (y 0 to 18), an island in the aisle, and a drive in from the south
  const court = [
    { id: 'bay-n', kind: 'parking-bay', polygon: rect(0, 12, 40, 6) },
    { id: 'aisle', kind: 'drive', polygon: [...rect(0, 6, 40, 6), [[18, 8], [22, 8], [22, 10], [18, 10], [18, 8]]] },
    { id: 'bay-s', kind: 'parking-bay', polygon: rect(0, 0, 40, 6) },
    { id: 'entry', kind: 'drive', polygon: rect(10, -15, 7, 15) },
  ];

  it('follow a parking court\'s free edge and its island, with no curb between its pieces or across the drive mouth', () => {
    const lines = planCurbLines({ polygons: court });
    // the court's outer edge
    for (const [x, y] of [[20, 18], [0, 9], [40, 9], [30, 0], [5, 0]]) expect(near(lines, x!, y!), `${x},${y}`).toBe(true);
    // the island in the aisle
    for (const [x, y] of [[20, 8], [20, 10], [18, 9], [22, 9]]) expect(near(lines, x!, y!), `${x},${y}`).toBe(true);
    // none along the lines the bays share with the aisle, none across the mouth where the drive enters
    for (const [x, y] of [[30, 6], [30, 12], [5, 12], [13.5, 0], [11, 0], [16, 0]]) expect(near(lines, x!, y!), `${x},${y}`).toBe(false);
    // the drive itself is curbed down both sides
    expect(near(lines, 10, -8)).toBe(true);
    expect(near(lines, 17, -8)).toBe(true);
    // outline 116 m less the 7 m mouth, the island 12 m, the drive's two sides and end 37 m
    expect(curbLength(lines)).toBeCloseTo(116 - 7 + 12 + 37, 0);
    // each line keeps its paving on the left
    for (const l of lines) {
      const [a, b] = l.path as [[number, number], [number, number]];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]), mx = (a[0] + b[0]) / 2 - ((b[1] - a[1]) / len) * 0.3, my = (a[1] + b[1]) / 2 + ((b[0] - a[0]) / len) * 0.3;
      expect(court.some(p => mx >= Math.min(...p.polygon[0]!.map(q => q[0]!)) && mx <= Math.max(...p.polygon[0]!.map(q => q[0]!)) && my >= Math.min(...p.polygon[0]!.map(q => q[1]!)) && my <= Math.max(...p.polygon[0]!.map(q => q[1]!))), l.id).toBe(true);
    }
  });

  it('are dropped at a driveway, a garage apron, a walk that meets the paving, a building and the property line', () => {
    const street = { id: 'street', kind: 'street', polygon: rect(0, 0, 60, 8) };
    const lines = planCurbLines({
      polygons: [street,
        { id: 'driveway', kind: 'driveway', polygon: rect(10, 8, 5, 9) },
        { id: 'walk', kind: 'walk', polygon: rect(24, 8, 1.2, 6) },
        { id: 'shop', kind: 'building', building: true, polygon: rect(40, 8, 8, 8) }],
      approaches: [{ start: [32, 14], end: [32, 8], width: 4.9 }],
      site: [[-5, -5], [60, -5], [60, 30], [-5, 30]],
    });
    for (const x of [12.5, 24.6, 32, 44]) expect(near(lines, x, 8), `x ${x}`).toBe(false);
    for (const x of [5, 20, 28, 37, 55]) expect(near(lines, x, 8), `x ${x}`).toBe(true);
    // the street runs out through the property line at its east end, and is closed at the west end inside the site
    expect(near(lines, 60, 4)).toBe(false);
    expect(near(lines, 0, 4)).toBe(true);
    // each opening is as wide as what crosses it, to the inch
    const runs = lines.map(l => l.path.filter(p => Math.abs(p[1] - 8) < 1e-6).map(p => p[0])).filter(xs => xs.length >= 2)
      .map(xs => [Math.min(...xs), Math.max(...xs)]).sort((a, b) => a[0]! - b[0]!);
    expect(runs.map(g => g.map(v => Math.round(v * 20) / 20))).toEqual([[0, 10], [15, 24], [25.2, 29.55], [34.45, 40], [48, 60]]);
  });

  it('leave a house\'s driveway, a mapped road and a garage inside a structure without a curb of their own', () => {
    const polygons = [
      { id: 'd', kind: 'driveway', polygon: rect(0, 0, 4, 9) },
      { id: 'mapped', kind: 'street', polygon: rect(10, 0, 30, 7) },
      { id: 'garage', kind: 'parking', polygon: rect(50, 0, 30, 30) },
      { id: 'lane', kind: 'street', privateDrive: true, polygon: rect(90, 0, 4, 30) },
    ];
    expect(planCurbLines({ polygons, uncurbed: new Set(['mapped', 'garage']) })).toEqual([]);
  });
});

const frame = createGroundFrame(-9662400, 4317000);
const el = (id: string, name: string, type: Element['type'], x: number, y: number, w: number, d: number, properties: Element['properties'] = {}): Element => ({
  id, name, type, properties,
  geometry: { type: 'Polygon', coordinates: [[[x, y], [x + w, y], [x + w, y + d], [x, y + d], [x, y]].map(p => frame.fromFeet(p as [number, number]))] },
} as unknown as Element);

/** The highest point of the parts an owner test picks, within `r` metres of a point. */
const topNear = (model: SiteModel, owners: (owner: string) => boolean, x: number, y: number, r: number) => {
  let top = -Infinity;
  for (const p of model.parts) {
    if (!owners(p.owner)) continue;
    const a = p.geometry.getAttribute('position');
    for (let i = 0; i < a.count; i++) if (Math.hypot(a.getX(i) - x, a.getY(i) - y) < r) top = Math.max(top, a.getZ(i));
  }
  return top;
};
/** The highest face of the geometries over a point, or -Infinity where none lies over it. */
const surfaceAt = (geometries: BufferGeometry[], x: number, y: number) => {
  let top = -Infinity;
  for (const g of geometries) {
    const a = g.getAttribute('position');
    for (let i = 0; i + 2 < a.count; i += 3) {
      const [x0, y0, x1, y1, x2, y2] = [a.getX(i), a.getY(i), a.getX(i + 1), a.getY(i + 1), a.getX(i + 2), a.getY(i + 2)];
      const d = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2);
      if (Math.abs(d) < 1e-12) continue;
      const u = ((y1 - y2) * (x - x2) + (x2 - x1) * (y - y2)) / d, v = ((y2 - y0) * (x - x2) + (x0 - x2) * (y - y2)) / d;
      if (u < 0 || v < 0 || u + v > 1) continue;
      top = Math.max(top, u * a.getZ(i) + v * a.getZ(i + 1) + (1 - u - v) * a.getZ(i + 2));
    }
  }
  return top;
};
/** Every gap between the gutter pan (the curb's faces that lie nearly flat and low) and the paving under it. */
const panClearances = (model: SiteModel, paving: (x: number, y: number) => number) => {
  const out: number[] = [];
  for (const p of model.parts.filter(q => q.owner.startsWith('curb:'))) {
    const a = p.geometry.getAttribute('position');
    for (let i = 0; i + 2 < a.count; i += 3) {
      const zs = [0, 1, 2].map(k => a.getZ(i + k) - paving(a.getX(i + k), a.getY(i + k)));
      if (Math.max(...zs) < 2 * IN) out.push(...zs);
    }
  }
  return out;
};

describe('curb and gutter in the 3D', () => {
  // a subdivision street with a driveway off it; a parking court on a drive
  const elements = [
    el('lot-1', 'Lot 1', 'other', 0, 0, 55, 110),
    el('street-1', 'Street', 'circulation', -10, -30, 200, 26),
    el('pad-1', 'House 1 · provisional pad', 'building', 12, 25, 34, 40, { house: true, floors: 2, lotId: 'lot-1' }),
    el('drive-1', 'Driveway', 'circulation', 30, -4, 12, 29, { kind: 'driveway', lotId: 'lot-1' }),
    el('bay-1', 'Parking', 'parking-bay', 100, 30, 90, 18, { parkingSpaces: 10 }),
    el('aisle-1', 'Drive aisle', 'circulation', 100, 6, 90, 24),
    el('stub-1', 'Drive', 'circulation', 130, -4, 24, 10),
  ];
  const data = { ...buildMassingData(elements, {}), trees: [] };
  // local metres of a point given in the plan's feet
  const at = (x: number, y: number) => data.toLocal(frame.fromFeet([x, y])) as [number, number];

  it('the plan carries the lines: the street, open at the driveway; the court, open where the stub joins it', () => {
    expect(data.curbs.map(c => c.kind).sort()).toEqual(expect.arrayContaining(['drive', 'parking-bay', 'street']));
    expect(near(data.curbs, ...at(36, -4))).toBe(false);   // the driveway's mouth on the street
    expect(near(data.curbs, ...at(80, -4))).toBe(true);    // the street's edge
    expect(near(data.curbs, ...at(142, 6))).toBe(false);   // the stub's mouth on the court
    expect(near(data.curbs, ...at(110, 48))).toBe(true);   // the back of the bay
    expect(near(data.curbs, ...at(160, 30))).toBe(false);  // the line the bay shares with its aisle
  });

  for (const look of ['Review', 'Rendering'] as const) {
    it(`${look}: a curb stands on every line, 6 in above the paving beside it, with its gutter clear of that paving`, () => {
      // another lot on the plan carries a catalogue home: in the rendering the plan's streets are drawn at the house paving height
      const model = buildSiteModel({ ...data, authoredHomes: ['pad-9'] }, { keepParts: true, light: true, noContext: true, ...(look === 'Review' ? { review: true } : {}) });
      try {
        const curbs = model.parts.filter(p => p.owner.startsWith('curb:'));
        expect(curbs.map(p => p.owner).sort()).toEqual(data.curbs.map(c => `curb:${c.id}`).sort());
        expect(curbs.every(p => p.slot === 'concrete')).toBe(true);
        const paving = (id: string) => (o: string) => o === `pavement:${id}`;
        for (const [id, x, y] of [['street-1', 80, -4], ['street-1', 5, -30], ['bay-1', 110, 48], ['aisle-1', 100, 20], ['stub-1', 130, 1]] as const) {
          const [mx, my] = at(x, y);
          const rise = topNear(model, o => o.startsWith('curb:'), mx, my, 1) - topNear(model, paving(id), mx, my, 60);
          expect(Math.abs(rise / IN - 6), `${id} ${(rise / IN).toFixed(2)} in`).toBeLessThan(0.5);
        }
        // nothing stands across the driveway's mouth or the stub's
        expect(topNear(model, o => o.startsWith('curb:'), ...at(36, -4), 0.6)).toBe(-Infinity);
        expect(topNear(model, o => o.startsWith('curb:'), ...at(142, 6), 0.6)).toBe(-Infinity);
        // the gutter pan is never within 1/4 in of the paving it lies on (flat ground: each paving's top is one height)
        const street = topNear(model, paving('street-1'), 0, 0, 1e6), lot = topNear(model, paving('bay-1'), 0, 0, 1e6);
        const streetRing = data.polygons.find(p => p.id === 'street-1')!.polygon[0]!;
        const onStreet = (x: number, y: number) => y < Math.max(...streetRing.map(q => q[1]!)) + 0.3;
        const gaps = panClearances(model, (x, y) => onStreet(x, y) ? street : lot);
        expect(gaps.length).toBeGreaterThan(100);
        expect(Math.min(...gaps)).toBeGreaterThan(0.25 * IN);
        expect(Math.max(...gaps)).toBeLessThan(1 * IN);
      } finally { model.dispose(); }
    });
  }
});

describe('a curb beside ground that is not its paving\'s', () => {
  it('reads the paving at its edge for its face, top and back, and the paving under it for its gutter', () => {
    // paving north of the line and west of its turn, falling 4% to the first edge; a bank 1 m up beside it
    const ground = (x: number, y: number) => x <= 20 && y >= 0 ? 10 + 0.04 * y : 11;
    const seat = curbSeat([[0, 0], [20, 0], [20, 20]], ground);
    for (const d of [0, 0.045, 0.15, 0.175]) expect(seat(8, -d), `${(d / IN).toFixed(1)} in outside the first edge`).toBeCloseTo(10, 2);
    for (const d of [0.045, 0.175]) expect(seat(20 + d, 8), `${(d / IN).toFixed(1)} in outside the second edge`).toBeCloseTo(10 + 0.04 * 8, 2);
    expect(seat(20.15, -0.15), 'the corner\'s mitre').toBeCloseTo(10, 2);
    expect(seat(-0.2, -0.1), 'past the line\'s end').toBeCloseTo(10, 2);
    expect(seat(8, 0.61)).toBe(ground(8, 0.61));
    expect(seat(19.39, 0.61)).toBe(ground(19.39, 0.61));
  });

  it('keeps its section down both sides of a wedge island, whose point is too sharp to mitre', () => {
    // an island 12 m long that narrows from 1.5 m to a point (451 Ponder Pl), the paving round it
    const wedge = [[0, 0], [0, 12], [1.5, 0], [0, 0]];
    const g = curbAndGutter(wedge, { road: 0.3, back: 0.1 })!;
    try {
      // 4 in behind each long side's line, halfway along it: the curb's top, 6 in above the paving
      expect(surfaceAt([g], 0.1, 6)).toBeCloseTo(0.3 + 6 * IN, 3);
      expect(surfaceAt([g], 0.75 - 0.1 * (12 / Math.hypot(12, 1.5)), 6 - 0.1 * (1.5 / Math.hypot(12, 1.5)))).toBeCloseTo(0.3 + 6 * IN, 3);
      // and none of it thrown out over the paving beside the island
      expect(surfaceAt([g], -0.3, 6)).toBeLessThan(0.3 + 1 * IN);
    } finally { g.dispose(); }
  });

  it('stands 6 in above a drive cut into a hill, not on the bank, the wall or the building\'s apron beside it', () => {
    // the Dec 8 Meharry capture: one drive, laid on the exact graded ground because it meets the mapped street; the curb
    // took the ground under its own top and stood up to 51 in over the drive along the building, 15 in under it downhill
    const { elements } = mfPlanToElements(meharry.plan as unknown as MfPlanResponse);
    const data = buildMassingData(elements, { topo: meharry.topo as ParcelTopo,
      contextRoads: meharry.roads.map(r => ({ line: feature4326To3857(r.geom as LineString) as LineString })),
      parcelRing: meharrySite.parcel3857[0]! });
    expect(curbLength(data.curbs) / FT).toBeGreaterThan(1000);
    // on the single ground mesh (this plan's default) and on the ground it had before
    for (const groundMesh of [undefined, false]) {
      const model = buildSiteModel({ ...data, trees: [] }, { keepParts: true, light: true, noContext: true, review: true, ...(groundMesh === false ? { groundMesh } : {}) });
      try {
        expect(!!model.groundMesh).toBe(groundMesh !== false);
        const curbs = model.parts.filter(p => p.owner.startsWith('curb:') && p.slot === 'concrete').map(p => p.geometry);
        const paving = model.parts.filter(p => p.owner.startsWith('pavement:') || p.owner.startsWith('court-pavement:')).map(p => p.geometry);
        const rises: number[] = [];
        for (const line of data.curbs) for (let i = 1; i < line.path.length; i++) {
          const a = line.path[i - 1]!, b = line.path[i]!, length = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (length < 0.5) continue;
          const ux = (b[0] - a[0]) / length, uy = (b[1] - a[1]) / length;
          for (let s = Math.min(0.75, length / 2); s < length - 0.2; s += 1.5) {
            const x = a[0] + ux * s, y = a[1] + uy * s;
            // the curb's top 3 in behind the line, the paving 1.5 in inside it
            // (on the mesh the paving is the mesh's own top)
            const top = surfaceAt(curbs, x + uy * 0.08, y - ux * 0.08), beside = model.groundMesh ? model.groundMesh.mesh.heightAt(x - uy * 0.04, y + ux * 0.04) : surfaceAt(paving, x - uy * 0.04, y + ux * 0.04);
            if (Number.isFinite(top) && Number.isFinite(beside)) rises.push((top - beside) / IN);
          }
        }
        expect(rises.length).toBeGreaterThan(200);
        rises.sort((p, q) => p - q);
        expect(rises[Math.floor(rises.length / 2)]!).toBeCloseTo(6, 0);
        // the rest is the drive's own edge, which still takes the ground beside it at a wall (scope item GRD-1)
        expect(rises.filter(r => Math.abs(r - 6) < 0.5).length / rises.length).toBeGreaterThan(0.7);
      } finally { model.dispose(); }
    }
  });
});

describe('the curb the takeoff prices', () => {
  it('on an apartment plan is the curb the 3D draws: above 0 ft, and the same length within 2%', () => {
    const parcelRing = ringIn3857(capture.parcelGeometry as Polygon | MultiPolygon);
    const { elements } = seedFamilyPlanToElements(capture.plan as unknown as SeedFamilyResponse, { parcelRing });
    const data = buildMassingData(elements, { topo: capture.topo as ParcelTopo, parcelRing, contextRoads: [] });
    data.trees = [];
    expect(data.streetLines ?? []).toHaveLength(0);   // no street centre line: the old count gave 0 ft
    const grade = gradeMassingSite(data)!;
    // the property line stands for the public street the building's services reach, as the workspace gives it
    const frontage = [data.parcelRing!.map(p => [p[0]!, p[1]!] as [number, number])];
    const takeoff = siteTakeoff(data, grade, planUtilities(data, grade, undefined, frontage))!;
    expect(takeoff.curb_lf).toBeGreaterThan(200);
    expect(takeoff.curb_lf).toBe(Math.round(curbLength(data.curbs) / FT));
    // in both looks, on the single ground mesh (this plan's default) and on the ground it had before
    for (const review of [true, false]) for (const groundMesh of [undefined, false]) {
      const model = buildSiteModel(data, { keepParts: true, light: true, noContext: true, review, ...(groundMesh === false ? { groundMesh } : {}) });
      try {
        expect(!!model.groundMesh).toBe(groundMesh !== false);
        // the length drawn: each curb's top is a strip 0.105 m wide, 6 in above its paving's edge; its area over that width
        // (on the mesh the curb's top is set from the plan's own paving at its line, which the mesh holds to 1/2 in
        // between its points)
        let top = 0;
        for (const line of data.curbs) {
          const plan = model.grade!.terrain;
          const paving = curbSeat(line.path, model.groundMesh ? (x, y) => plan.heightAt(x, y) : model.grade!.pavementHeightAt!);
          for (const p of model.parts.filter(q => q.owner === `curb:${line.id}`)) {
            const a = p.geometry.getAttribute('position');
            for (let i = 0; i + 2 < a.count; i += 3) {
              const [x0, y0, z0, x1, y1, z1, x2, y2, z2] = [0, 1, 2].flatMap(k => [a.getX(i + k), a.getY(i + k), a.getZ(i + k)]) as [number, number, number, number, number, number, number, number, number];
              if (![[x0, y0, z0], [x1, y1, z1], [x2, y2, z2]].every(([x, y, z]) => Math.abs(z! - paving(x!, y!) - 6 * IN) < 0.002)) continue;
              top += Math.abs((x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)) / 2;
            }
          }
        }
        const drawnFt = top / 0.105 / FT;
        expect(Math.abs(drawnFt - takeoff.curb_lf) / takeoff.curb_lf, `${review ? 'Review' : 'Rendering'}${groundMesh === false ? ', old ground' : ''}: drawn ${drawnFt.toFixed(0)} ft, priced ${takeoff.curb_lf} ft`).toBeLessThan(0.02);
      } finally { model.dispose(); }
    }
  });
});

describe('curb and gutter on the single ground mesh', () => {
  // the same plan: a subdivision street with a driveway off it; a parking court on a drive
  const elements = [
    el('lot-1', 'Lot 1', 'other', 0, 0, 55, 110),
    el('street-1', 'Street', 'circulation', -10, -30, 200, 26),
    el('pad-1', 'House 1 · provisional pad', 'building', 12, 25, 34, 40, { house: true, floors: 2, lotId: 'lot-1' }),
    el('drive-1', 'Driveway', 'circulation', 30, -4, 12, 29, { kind: 'driveway', lotId: 'lot-1' }),
    el('bay-1', 'Parking', 'parking-bay', 100, 30, 90, 18, { parkingSpaces: 10 }),
    el('aisle-1', 'Drive aisle', 'circulation', 100, 6, 90, 24),
    el('stub-1', 'Drive', 'circulation', 130, -4, 24, 10),
  ];
  // a survey that falls 3% toward the street, so the plan is graded and the mesh is used
  const slope = (_x: number, y: number) => 0.03 * y;
  const terrain = { heightAt: slope, outside: () => 0, zeroFt: 500, elevationFt: (x: number, y: number) => 500 + slope(x, y) / FT, source: 'test', samples: 1, rangeFt: [0, 1] as [number, number] };
  const data = { ...buildMassingData(elements, {}), trees: [], terrain };

  it('is how this court plan is drawn with no switch set, and with the street\'s centre line in the plan (designed streets) too; groundMesh: false keeps the ground it had', () => {
    const court = buildSiteModel(data, { keepParts: true, light: true, noContext: true });
    const street = { ...data, streetLines: [{ id: 'street-1:cl0', path: [[-10, -17], [190, -17]] }] };
    const designed = buildSiteModel(street, { keepParts: true, light: true, noContext: true });
    const off = buildSiteModel(street, { keepParts: true, light: true, noContext: true, groundMesh: false });
    try {
      expect(court.grade!.gradedBy).toBe('site');
      expect(court.groundMesh).toBeTruthy();
      expect(designed.grade!.gradedBy).toBe('designed');
      expect(designed.groundMesh).toBeTruthy();
      expect(off.groundMesh).toBeNull();
    } finally { court.dispose(); designed.dispose(); off.dispose(); }
  });

  for (const look of ['Review', 'Rendering'] as const) {
    it(`${look}: the curb's top stands 6 in over its paving's edge at every station, and its gutter is the paving's own ground`, () => {
      const model = buildSiteModel(data, { keepParts: true, light: true, noContext: true, groundMesh: true, ...(look === 'Review' ? { review: true } : {}) });
      try {
        const mesh = model.groundMesh!.mesh, plan = model.grade!.terrain;
        expect(mesh).toBeTruthy();
        const solids = model.parts.filter(p => p.owner.startsWith('curb:')).map(p => p.geometry);
        const rises: number[] = [];
        for (const line of data.curbs) for (let i = 1; i < line.path.length; i++) {
          const a = line.path[i - 1]!, b = line.path[i]!, length = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (length < 1) continue;
          const ux = (b[0] - a[0]) / length, uy = (b[1] - a[1]) / length;
          // every station of the curb (0.5 m apart), short of the line's corners where the top turns
          for (let s = 0.5; s < length - 0.4; s += 0.5) {
            const x = a[0] + ux * s, y = a[1] + uy * s;
            // the top 3 1/2 in behind the line; the paving's edge as the mesh draws it, 3/4 in inside
            const top = surfaceAt(solids, x + uy * 0.09, y - ux * 0.09), edge = mesh.heightAt(x - uy * 0.02, y + ux * 0.02);
            const step = plan.heightAt(x + uy * 0.02, y - ux * 0.02) - plan.heightAt(x - uy * 0.02, y + ux * 0.02);
            // where the plan steps at the line by about a curb's height, the curb is that step; elsewhere 6 in
            const want = step > 5.5 * IN && step < 8 * IN ? step : 6 * IN;
            rises.push((top - edge - want) / IN);
          }
        }
        expect(rises.length).toBeGreaterThan(300);
        expect(Math.max(...rises.map(Math.abs)), 'curb top less its height over the paving edge, in').toBeLessThan(1 / 16);
        // the gutter: a concrete finish of the mesh on every line, at the plan's own height (it lay 5/8 in over the paving)
        const gutters = mesh.groups.filter(g => !g.face && g.owner.startsWith('curb:'));
        expect(new Set(gutters.map(g => g.owner))).toEqual(new Set(data.curbs.map(c => `curb:${c.id}`)));
        for (const g of gutters) for (let k = 0; k < g.position.length; k += 3) {
          expect(Math.abs(g.position[k + 2]! - plan.heightAt(g.position[k]!, g.position[k + 1]!)) / IN).toBeLessThan(1 / 16);
        }
        // and no curb face lies within 1/4 in over the ground beside it, where it would flicker
        let close = 0;
        for (const g of solids) {
          const p = g.getAttribute('position');
          for (let i = 0; i + 2 < p.count; i += 3) {
            const zs = [0, 1, 2].map(k => p.getZ(i + k) - mesh.heightAt(p.getX(i + k), p.getY(i + k)));
            if (zs.every(z => z > 0.002 && z < 0.25 * IN)) close++;
          }
        }
        expect(close).toBe(0);
      } finally { model.dispose(); }
    });
  }
});

describe('a curb on a street laid between parcels, on the single ground mesh', () => {
  // the court plan above with its parcel and a neighbour's across a 40 ft gap to the south: the scene lays a street in
  // the gap and a curb along each of its edges (Illustrated look). The survey rises to a ridge 1 ft inside the street,
  // along the parcel's edge, under the curb's gutter: the mesh bends there, as a plan bends at a pad's edge or a tie-in.
  const elements = [
    el('bay-1', 'Parking', 'parking-bay', 20, 40, 90, 18, { parkingSpaces: 10 }),
    el('aisle-1', 'Drive aisle', 'circulation', 20, 16, 90, 24),
  ];
  const ring = (x0: number, y0: number, x1: number, y1: number) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]].map(p => frame.fromFeet(p as [number, number]) as number[]);
  const data0 = buildMassingData(elements, { parcelRing: ring(0, 0, 130, 80), contextParcels: [{ coordinates: [ring(0, -140, 130, -40)] }] });
  const edge = Math.min(...data0.lawn[0]!.polygon[0]!.map(p => p[1]!)), ridge = edge - 1 * FT;
  const hill = (_x: number, y: number) => -0.06 * Math.abs(y - ridge);
  const terrain = { heightAt: hill, outside: () => 0, zeroFt: 500, elevationFt: (x: number, y: number) => 500 + hill(x, y) / FT, source: 'test', samples: 1, rangeFt: [0, 1] as [number, number] };
  const data = { ...data0, trees: [], terrain };

  it.skipIf(!INFERRED_STREET_CURBS)('is a line of the mesh: its gutter the mesh\'s own ground, and no top of the curb within 1/4 in of the ground under it, where it would flicker', () => {
    const model = buildSiteModel(data, { keepParts: true, light: true });
    try {
      const mesh = model.groundMesh!.mesh;
      // (ground mesh step 8: the gutter is a finish of the street, at the mesh's heights, and the curb's top and back
      // are cut out of the ground; laid over the ground, its gutter sank to the lawn between its points and flickered)
      const gutter = model.groundMesh!.regions.find(r => /^streets:.*:curb$/.test(r.owner) && r.emit !== false);
      expect(gutter).toBeTruthy();
      expect(model.groundMesh!.regions.some(r => /^streets:.*:curb$/.test(r.owner) && r.emit === false)).toBe(true);
      const meshParts = new Set(mesh.groups.map(g => g.owner));
      expect(meshParts.has(gutter!.owner)).toBe(true);
      const curbs = model.parts.filter(p => /^streets:.*:curb$/.test(p.owner));
      expect(curbs.length).toBeGreaterThan(0);
      let tops = 0, close = 0;
      for (const { geometry } of curbs) {
        const a = geometry.getAttribute('position');
        for (let i = 0; i + 2 < a.count; i += 3) {
          const v = [0, 1, 2].map(k => [a.getX(i + k), a.getY(i + k), a.getZ(i + k)] as const);
          // an up-facing top (a face standing on the ground meets it, and cannot flicker against it)
          const u = [0, 1, 2].map(k => v[1]![k]! - v[0]![k]!), w = [0, 1, 2].map(k => v[2]![k]! - v[0]![k]!);
          const n = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!];
          if (Math.abs(n[2]!) < 0.7 * Math.hypot(n[0]!, n[1]!, n[2]!)) continue;
          const cx = (v[0]![0] + v[1]![0] + v[2]![0]) / 3, cy = (v[0]![1] + v[1]![1] + v[2]![1]) / 3, cz = (v[0]![2] + v[1]![2] + v[2]![2]) / 3;
          if (Math.abs(cy - ridge) > 1) continue;
          tops++;
          // (a top lying on the mesh to 1/25 in is the mesh's own gutter)
          const d = Math.abs(cz - mesh.heightAt(cx, cy));
          if (d < 0.001) continue;
          if (d < 0.25 * IN) close++;
        }
      }
      expect(tops).toBeGreaterThan(50);
      expect(close).toBe(0);
    } finally { model.dispose(); }
  });
});

describe('two curbs that meet at a court corner', () => {
  // As the plan gives them at 468 Ponder Pl: a bay's curb runs to the court's corner and on by a 1/32 in stub, and the
  // drive's curb starts at the stub's end and turns the corner. The paving is on the left of each. Behind the curb the
  // ground stands 15 in below the paving.
  const A = [[0, 0], [10, 0], [10.0003, 0.0007]];
  const B = [[10.0003, 0.0007], [10, 10]];
  const area = (polys: number[][][][]) => polys.reduce((t, poly) => t + poly.reduce((u, ring, k) => {
    let a = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j]![0]! * ring[i]![1]! - ring[i]![0]! * ring[j]![1]!;
    return u + (k ? -1 : 1) * Math.abs(a) / 2;
  }, 0), 0);

  it('mitres the two lines\' strips on one line, with no overlap and no wedge between them', () => {
    const [ja, jb] = curbJoins([A, B]);
    expect(ja!.after).toBeTruthy();
    expect(jb!.before).toBeTruthy();
    for (const [from, to] of [[-GUTTER_M, 0], [0, CURB_BACK_M]] as const) {
      const sa = curbStrip(A, from, to, ja), sb = curbStrip(B, from, to, jb);
      const both = polygonClipping.union(sa as never, sb as never) as unknown as number[][][][];
      // no overlap: the two areas add up; no wedge: they are one outline without a hole
      expect(Math.abs(area(both) - area(sa) - area(sb))).toBeLessThan(1e-6);
      expect(both.length).toBe(1);
      expect(both[0]!.length).toBe(1);
      // and the full strip round the corner: as long as the strip of one line bent at that corner
      const one = curbStrip([[0, 0], [10, 0], [10, 10]], from, to);
      expect(Math.abs(area(both) - area(one))).toBeLessThan(1e-4);
    }
  });

  it('cuts the ground mesh with no slit at the corner', () => {
    const plan = (x: number, y: number) => (x > 0 && x < 10 && y > 0 ? 0 : -15 * IN);
    const joins = curbJoins([A, B]);
    const regions: GroundRegion[] = [
      { owner: 'site', slot: 'grass|flat', color: [0, 0, 0, 255], priority: 10, rings: [[[-5, -5], [15, -5], [15, 15], [-5, 15]]], heightClass: 0 },
      { owner: 'court-pavement:0', slot: 'asphalt|flat', color: [0, 0, 0, 255], priority: 60, rings: [[[0, 0], [10, 0], [10, 10], [0, 10]]], heightClass: 1, paved: true },
    ];
    [A, B].forEach((path, i) => {
      for (const g of curbStrip(path, -GUTTER_M, 0, joins[i])) regions.push({ owner: `curb:${i}`, slot: 'concrete|flat', color: [0, 0, 0, 255], priority: 72, rings: g, heightClass: 2 + i, paved: true });
      for (const b of curbStrip(path, 0, CURB_BACK_M, joins[i])) regions.push({ owner: `curb:${i}`, slot: 'concrete|flat', color: [0, 0, 0, 255], priority: 75, rings: b, heightClass: 4 + i, paved: true, emit: false });
    });
    const mesh = buildGroundMesh(plan, regions, [], [-5, 15, -5, 15]);
    expect(mesh.stats.openEdges).toBe(0);
    const e = openTopEdges(mesh, (x, y) => regions[mesh.finishAt(x, y)]?.emit === false);
    expect(e.open, e.examples.join('; ')).toBe(0);
    // the gutter at the corner is the paving's height, not the ground's behind the curb
    expect(Math.abs(mesh.heightAt(9.7, 0.3))).toBeLessThan(0.001);
  });
});
