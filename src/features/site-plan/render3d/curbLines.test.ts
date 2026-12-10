/**
 * Curbs and gutters (owner, 12-10: "The streets need to have curbs/gutters"). The audit of that day found none in the
 * Review look, none on a parking lot's edges or a townhome drive, a curb 12.7 in above the street at 2400 W Heiman, a
 * gutter within 1/4 in of the court's paving, and 0 ft of curb priced on apartment plans.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { MultiPolygon, Polygon } from 'geojson';
import type { Element } from '../../../engine/types';
import capture from './__fixtures__/mt-view-dec08-court.json';
import type { ParcelTopo } from '../api/parcelTopo';
import { seedFamilyPlanToElements, type SeedFamilyResponse } from '../api/generateMfPlan';
import { createGroundFrame } from '../scene/frame';
import { buildMassingData } from '../ui/massingData';
import { ringIn3857 } from '../ui/parcelRing';
import { curbLength, planCurbLines } from './curbLines';
import { buildSiteModel, type SiteModel } from './siteScene';
import { planUtilities, siteTakeoff } from './siteTakeoff';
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
    for (const review of [true, false]) {
      const model = buildSiteModel(data, { keepParts: true, light: true, noContext: true, review });
      try {
        // the length drawn: each curb's top is a strip 0.105 m wide, 6 in above its paving; its area over that width
        let top = 0;
        for (const p of model.parts.filter(q => q.owner.startsWith('curb:'))) {
          const a = p.geometry.getAttribute('position');
          for (let i = 0; i + 2 < a.count; i += 3) {
            const [x0, y0, z0, x1, y1, z1, x2, y2, z2] = [0, 1, 2].flatMap(k => [a.getX(i + k), a.getY(i + k), a.getZ(i + k)]) as [number, number, number, number, number, number, number, number, number];
            const paving = model.grade!.pavementHeightAt!;
            if (![[x0, y0, z0], [x1, y1, z1], [x2, y2, z2]].every(([x, y, z]) => Math.abs(z! - paving(x!, y!) - 6 * IN) < 0.002)) continue;
            top += Math.abs((x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)) / 2;
          }
        }
        const drawnFt = top / 0.105 / FT;
        expect(Math.abs(drawnFt - takeoff.curb_lf) / takeoff.curb_lf, `${review ? 'Review' : 'Rendering'}: drawn ${drawnFt.toFixed(0)} ft, priced ${takeoff.curb_lf} ft`).toBeLessThan(0.02);
      } finally { model.dispose(); }
    }
  });
});
