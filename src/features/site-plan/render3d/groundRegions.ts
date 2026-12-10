// What the single ground mesh (groundMesh.ts) is cut from: every finish of the ground as a region, in the order that
// decides which one a point is drawn in, the lines the plan bends on, and the square of ground to draw (owner, 12-10:
// "the grading plane and the 3d model need ot match").
//
// A region decides only what a piece looks like. Its height is the grading plan's reading there, whatever the region
// is: no region here carries a height of its own, so nothing can be drawn off the plan by being listed in the wrong
// order. The order is the one the scene drew in until now, where a lift or a cut decided it: far ground under the
// streets laid between parcels, under the neighbours' lawns, under the parcel's lawn, under each yard, under planted
// ground, under walks, under driveways, under drives and courts, under streets. A graded walk, a basin, a stoop walk, a
// garage apron and a pool are drawn by their own code, so here they are only cut out (`emit: false`): the ground stops
// at their outline and whoever stands on them still gets a height.
import polygonClipping, { type Polygon as ClipPolygon } from 'polygon-clipping';
import type { MassingData } from '../ui/massingData';
import type { Grade } from './terrain';
import { EASE_M } from './terrain';
import type { GroundLine, GroundRegion } from './groundMesh';

type Polygon = MassingData['polygons'][number];
export interface GroundFinish { owner: string; slot: string; color: readonly number[] }

/** What the scene has already worked out and the looks it draws in. The colours and material slots are the scene's:
 *  this module does not choose what a finish looks like either. */
export interface GroundPlan {
  /** ground no region covers: the far plate */
  open: GroundFinish;
  /** streets laid across the gaps between parcels, where the scene draws them */
  inferredStreets: { slot: string; color: readonly number[]; polygons: ClipPolygon[] } | null;
  /** the neighbours' parcels as lawn, where the scene draws them */
  neighbourLawn: readonly number[] | null;
  parcelLawn: readonly number[];
  /** each yard its own shade, where yards are drawn */
  lotLawn: ((index: number) => readonly number[]) | null;
  /** A plan polygon's finish: the scene's own table. null: the scene draws it some other way (a hazard hatch, a
   *  frontage apron, a ramp) or not at all, and the ground under it is whatever else is there. */
  polygon: (p: Polygon) => (GroundFinish & { grass: boolean }) | null;
  /** the paved court as one surface, and the plan polygons it was joined from (not drawn one by one) */
  court: { slot: string; color: readonly number[]; outlines: ClipPolygon[]; pieces: ReadonlySet<Polygon> };
  /** walk ribbons the scene lays (plan walks not replaced by a graded walk) */
  walks: Array<{ owner: string; path: number[][]; widthM: number; strip: boolean }>;
  walk: { concrete: readonly number[]; strip: readonly number[] };
  /** Outlines the scene paints over the ground (a hazard hatch): the mesh is cut on them, so the paint can be the mesh's
   *  own triangles inside the outline and lie on the ground everywhere. */
  painted: number[][][][];
  /** drawn by their own code, so only cut out of the ground: graded walks, basins, stoop walks, aprons, pools */
  cutOut: Array<{ owner: string; polygon: ClipPolygon }>;
}

/** The order finishes are drawn in. It never sets a height. */
export const GROUND_PRIORITY = {
  inferredStreet: 2, neighbour: 5, parcel: 10, lot: 20, planted: 25, walk: 40, walkRibbon: 42, walkStrip: 43, driveway: 50,
  paving: 60, street: 70, cutOut: 80,
} as const;

const pavingPriority = (kind: string | undefined): number =>
  kind === 'walk' ? GROUND_PRIORITY.walk : kind === 'driveway' ? GROUND_PRIORITY.driveway : kind === 'street' ? GROUND_PRIORITY.street : GROUND_PRIORITY.paving;

const xy = (rings: ReadonlyArray<ReadonlyArray<ReadonlyArray<number>>>): number[][][] => rings.map(r => r.map(p => [p[0] ?? 0, p[1] ?? 0]));
const inRing = (x: number, y: number, r: number[][]): boolean => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const xi = r[i]![0]!, yi = r[i]![1]!, xj = r[j]![0]!, yj = r[j]![1]!;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};

/** A walk ribbon's outline: the scene draws it as a strip to each stretch of its line and a disc at each joint. */
function ribbonOutline(path: number[][], width: number): ClipPolygon[] {
  const hw = width / 2, pieces: ClipPolygon[] = [];
  for (let i = 0; i + 1 < path.length; i++) {
    const ax = path[i]![0] ?? 0, ay = path[i]![1] ?? 0, bx = path[i + 1]![0] ?? 0, by = path[i + 1]![1] ?? 0, len = Math.hypot(bx - ax, by - ay);
    if (len < 1e-4) continue;
    const nx = (-(by - ay) / len) * hw, ny = ((bx - ax) / len) * hw;
    pieces.push([[[ax + nx, ay + ny], [ax - nx, ay - ny], [bx - nx, by - ny], [bx + nx, by + ny], [ax + nx, ay + ny]]]);
    const disc: Array<[number, number]> = [];
    for (let k = 0; k <= 10; k++) disc.push([bx + Math.cos((k % 10) * Math.PI / 5) * hw, by + Math.sin((k % 10) * Math.PI / 5) * hw]);
    pieces.push([disc]);
  }
  if (pieces.length < 2) return pieces;
  // one outline, so the ground is not cut along every joint inside the walk; where the pieces will not join they are
  // given as they are, which draws the same walk with more edges in it
  try { return polygonClipping.union(pieces[0]!, ...pieces.slice(1)); } catch { return pieces; }
}

export interface GroundRegions {
  regions: GroundRegion[];
  lines: GroundLine[];
  /** the square of ground the mesh draws: the site and the land round it, out to where the survey has eased level */
  window: [number, number, number, number];
  /** on the property (the parcel and 33 ft round it): where the mesh holds the plan to 1/2 in */
  fine: (x: number, y: number) => boolean;
  /** the plan polygons that are regions: the scene draws no solid for them */
  drawn: Set<Polygon>;
}

export function groundRegions(data: MassingData, grade: Grade, plan: GroundPlan): GroundRegions {
  const regions: GroundRegion[] = [];
  const drawn = new Set<Polygon>();
  let shade = 1;       // paving shades as its own surface; every lawn-like finish shades as one (class 0)
  const lawn = (f: GroundFinish, priority: number, rings: number[][][]) => regions.push({ ...f, priority, rings, heightClass: 0 });
  const hard = (f: GroundFinish, priority: number, rings: number[][][], cls = shade++) => regions.push({ ...f, priority, rings, heightClass: cls, paved: true });

  if (plan.inferredStreets) for (const p of plan.inferredStreets.polygons) hard({ owner: 'streets', slot: plan.inferredStreets.slot, color: plan.inferredStreets.color }, GROUND_PRIORITY.inferredStreet, xy(p));
  if (plan.neighbourLawn) for (const c of data.contextPolygons) {
    if (c.elevation < 1 && (c.polygon[0]?.length ?? 0) >= 3) lawn({ owner: 'context-parcels', slot: 'grass|flat', color: plan.neighbourLawn }, GROUND_PRIORITY.neighbour, xy([c.polygon[0]!]));
  }
  for (const l of data.lawn) if ((l.polygon[0]?.length ?? 0) >= 3) lawn({ owner: 'site', slot: 'grass|flat', color: plan.parcelLawn }, GROUND_PRIORITY.parcel, xy([l.polygon[0]!]));
  if (plan.lotLawn) data.lots.forEach((lot, i) => { if (lot.length >= 3) lawn({ owner: `lot:${i + 1}`, slot: 'grass|flat', color: plan.lotLawn!(i) }, GROUND_PRIORITY.lot, xy([lot])); });
  for (const p of data.polygons) {
    if (p.building || plan.court.pieces.has(p) || (p.polygon[0]?.length ?? 0) < 3) continue;
    const f = plan.polygon(p);
    if (!f) continue;
    drawn.add(p);
    if (f.grass) lawn(f, GROUND_PRIORITY.planted, xy(p.polygon));
    else hard(f, pavingPriority(p.kind), xy(p.polygon));
  }
  for (const w of plan.walks) {
    for (const outline of ribbonOutline(w.path, w.widthM)) hard({ owner: w.owner, slot: 'concrete|flat', color: plan.walk.concrete }, GROUND_PRIORITY.walkRibbon, xy(outline));
    if (w.strip) for (const outline of ribbonOutline(w.path, w.widthM / 2)) lawn({ owner: w.owner, slot: 'grass|flat', color: plan.walk.strip }, GROUND_PRIORITY.walkStrip, xy(outline));
  }
  const courtShade = shade++;
  plan.court.outlines.forEach((outline, i) => hard({ owner: `court-pavement:${i}`, slot: plan.court.slot, color: plan.court.color }, GROUND_PRIORITY.paving, xy(outline), courtShade));
  for (const c of plan.cutOut) regions.push({ owner: c.owner, slot: 'plain|flat', color: [255, 255, 255, 255], priority: GROUND_PRIORITY.cutOut, rings: xy(c.polygon), heightClass: shade++, paved: true, emit: false });

  // The ring each pad was levelled on is where the plan bends from level to the slope that ties it in: the ground is cut
  // on it, so that bend is an edge of the mesh and not a ramp across a 3.3 ft cell. A pad is not a finish of its own
  // here: the lawn, the yard or the paving that lies on it is what is drawn, at the pad's level because the plan holds it.
  // The plan can also step on that ring (a pad 4 in over the driveway at its garage, 2400 W Heiman St), so each side is
  // read on its own side: where it steps a face is drawn, where it only bends the two sides meet at one height. Read as
  // one height at the ring, the step was drawn as a ramp under an inch wide, which is no face and no ground.
  const lines: GroundLine[] = [];
  for (const ring of grade.padRings?.values() ?? []) if (ring.length >= 3) lines.push({ kind: 'edge', path: [...ring, ring[0]!].map(p => [p[0], p[1]]) });
  // A street's crown runs along its centre line, the line the plan profiles it on: the ground is cut on it, so the
  // crown is a ridge of the mesh and not shaved off by cells that straddle it (0.4 in low along 2400 W Heiman St's
  // street without it, and its running grade out by up to 2.3%).
  for (const l of data.streetLines ?? []) if (l.path.length >= 2) lines.push({ kind: 'crease', path: l.path.map(p => [p[0] ?? 0, p[1] ?? 0]) });
  // (a painted outline is no bend of the plan; as a line of this kind it is only an edge, at the plan's height)
  for (const outline of plan.painted) for (const ring of outline) if (ring.length >= 3) lines.push({ kind: 'crease', path: [...ring, ring[0]!].map(p => [p[0] ?? 0, p[1] ?? 0]) });

  // ---- the window: everything the plan draws, grown side by side until the survey has eased to one level all along
  // that side (it does so 200 ft past its own grid). There the mesh's border is level and meets the plate that runs on
  // to the horizon without a seam. A survey that reaches further than a quarter mile past the site is not followed.
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of [...data.polygons, ...data.lawn]) for (const r of p.polygon) for (const v of r) {
    x0 = Math.min(x0, v[0] ?? 0); x1 = Math.max(x1, v[0] ?? 0); y0 = Math.min(y0, v[1] ?? 0); y1 = Math.max(y1, v[1] ?? 0);
  }
  if (!(x1 > x0 && y1 > y0)) { x0 = -data.extent / 2; x1 = data.extent / 2; y0 = -data.extent / 2; y1 = data.extent / 2; }
  const step = 8, reach = 400;
  const level = (ax: number, ay: number, bx: number, by: number): boolean => {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let k = 0; k <= n; k++) if (grade.terrain.outside(ax + (bx - ax) * k / n, ay + (by - ay) * k / n) < EASE_M) return false;
    return true;
  };
  const w: [number, number, number, number] = [x0 - 20, x1 + 20, y0 - 20, y1 + 20];
  for (let grown = true, turns = 0; grown && turns < 200; turns++) {
    grown = false;
    if (w[0] > x0 - reach && !level(w[0], w[2], w[0], w[3])) { w[0] -= step; grown = true; }
    if (w[1] < x1 + reach && !level(w[1], w[2], w[1], w[3])) { w[1] += step; grown = true; }
    if (w[2] > y0 - reach && !level(w[0], w[2], w[1], w[2])) { w[2] -= step; grown = true; }
    if (w[3] < y1 + reach && !level(w[0], w[3], w[1], w[3])) { w[3] += step; grown = true; }
  }

  const parcel = xy([data.lawn[0]?.polygon[0] ?? []])[0]!;
  const margin = 10;
  let px0 = Infinity, px1 = -Infinity, py0 = Infinity, py1 = -Infinity;
  for (const p of parcel) { px0 = Math.min(px0, p[0]!); px1 = Math.max(px1, p[0]!); py0 = Math.min(py0, p[1]!); py1 = Math.max(py1, p[1]!); }
  const fine = (x: number, y: number): boolean => {
    if (parcel.length < 3) return true;
    if (x < px0 - margin || x > px1 + margin || y < py0 - margin || y > py1 + margin) return false;
    if (inRing(x, y, parcel)) return true;
    for (let i = 0, j = parcel.length - 1; i < parcel.length; j = i++) {
      const ax = parcel[j]![0]!, ay = parcel[j]![1]!, dx = parcel[i]![0]! - ax, dy = parcel[i]![1]! - ay, l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
      if (Math.hypot(x - ax - dx * t, y - ay - dy * t) < margin) return true;
    }
    return false;
  };
  return { regions, lines, window: w, fine, drawn };
}
