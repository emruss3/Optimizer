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
import { EASE_M, SLOPE_AWAY_M } from './terrain';
import type { GroundLine, GroundRegion } from './groundMesh';
import { CURB_BACK_M, curbJoins, curbStrip, GUTTER_M } from './curbLines';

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
  /** The plan's curb lines (curbLines.ts), each with the paving it edges (its gutter stays on that paving). The curb's
   *  top and back are cut out (the swept curb draws them); its gutter is a concrete finish of the paving. */
  curbs: Array<{ owner: string; path: number[][]; paving: ClipPolygon[] }>;
  curb: { slot: string; color: readonly number[] };
  /** what a retaining wall's face and a pad's edge are drawn in */
  wall: { slot: string; color: readonly number[] };
  plinth: { slot: string; color: readonly number[] };
  /** cut the mesh on the bends round each pad (the walk's edge, the end of the 10 ft slope away) */
  padBends?: boolean;
}

/** The order finishes are drawn in. It never sets a height. */
export const GROUND_PRIORITY = {
  inferredStreet: 2, neighbour: 5, parcel: 10, lot: 20, planted: 25, walk: 40, walkRibbon: 42, walkStrip: 43, driveway: 50,
  paving: 60, street: 70, gutter: 72, curb: 75, cutOut: 80,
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
  // A curb: its gutter, 24 in of concrete inside the line, is the paving's own ground in another finish, at the paving's
  // height (it lay 5/8 in over the paving as part of the swept curb, and flickered against it). Its top and back, 7 in
  // behind the line, are cut out: the curb's own section (streetDetails curbOnGround) closes them, standing 6 in over
  // the paving where the plan has no step there (a court, a townhome drive) and as high as the plan's own step where
  // it has one (a designed street's curb). The line itself is the edge of the paving already.
  // (where one curb line runs on from another, at a court corner, each end is mitred with the next: the two lines'
  // strips meet in one line, with no sliver between them; siteScene builds the curbs on the same joins)
  const joins = curbJoins(plan.curbs.map(c => c.path));
  for (const [ci, c] of plan.curbs.entries()) {
    let gutter = curbStrip(c.path, -GUTTER_M, 0, joins[ci]) as ClipPolygon[];
    if (c.paving.length) {
      try { gutter = gutter.flatMap(g => polygonClipping.intersection(g, ...c.paving)); } catch { /* the strip as drawn */ }
    }
    for (const g of gutter) if ((g[0]?.length ?? 0) >= 4) hard({ owner: c.owner, slot: plan.curb.slot, color: plan.curb.color }, GROUND_PRIORITY.gutter, xy(g));
    for (const band of curbStrip(c.path, 0, CURB_BACK_M, joins[ci])) regions.push({ owner: c.owner, slot: plan.curb.slot, color: plan.curb.color, priority: GROUND_PRIORITY.curb, rings: xy(band), heightClass: shade++, paved: true, emit: false });
  }
  for (const c of plan.cutOut) regions.push({ owner: c.owner, slot: 'plain|flat', color: [255, 255, 255, 255], priority: GROUND_PRIORITY.cutOut, rings: xy(c.polygon), heightClass: shade++, paved: true, emit: false });

  // The ring each pad was levelled on is where the plan bends from level to the slope that ties it in: the ground is cut
  // on it, so that bend is an edge of the mesh and not a ramp across a 3.3 ft cell. A pad is not a finish of its own
  // here: the lawn, the yard or the paving that lies on it is what is drawn, at the pad's level because the plan holds it.
  // The plan can also step on that ring (a pad 4 in over the driveway at its garage, 2400 W Heiman St), so each side is
  // read on its own side: where it steps a face is drawn, where it only bends the two sides meet at one height. Read as
  // one height at the ring, the step was drawn as a ramp under an inch wide, which is no face and no ground.
  const lines: GroundLine[] = [];
  // Where it steps, the face is the pad's edge, drawn as the pad's.
  for (const [id, ring] of grade.padRings ?? []) if (ring.length >= 3) lines.push({ kind: 'edge', path: [...ring, ring[0]!].map(p => [p[0], p[1]]), owner: `plinth:${id}`, ...plan.plinth });
  // (a wall on the edge of a finish, the parcel's line most often, is drawn by that edge: each side of it is read on its
  // own side already, and a second line an inch or two beside it cut slivers that read the wrong side of the step)
  // (built only when the plan has walls: it indexes every outline of the ground, the far ground's too)
  let outline: ReturnType<typeof nearPaths> | null = null;
  const outlines = () => (outline ??= nearPaths(regions.flatMap(r => r.rings), WALL_ON_EDGE_M));
  const onOutline = Object.assign((x: number, y: number): boolean => outlines()(x, y), { nearest: (x: number, y: number) => outlines().nearest(x, y) });
  lines.push(...wallLines(grade, plan.wall, onOutline));
  // Round each pad the plan holds the walk level, then falls at 5% for 10 ft, then ties in: it bends at both, on the
  // rings that far off the ring the pad was levelled on. Cut on them, the bends are lines of the mesh and not cut across
  // by cells that straddle them.
  // (not within 2 in of a wall: a crease beside the wall's line cut a sliver between them whose tops stood on end, 1 ft
  // high at 2400 W Heiman St; the wall is the bend there)
  if (plan.padBends) {
    const nearWall = nearPaths(lines.filter(l => l.kind === 'wall').map(l => l.path), WALL_SAME_M);
    for (const [id, ring] of grade.padRings ?? []) {
      const apron = grade.padAprons?.get(id) ?? 0;
      for (const d of apron > 0.05 ? [apron, apron + SLOPE_AWAY_M] : [SLOPE_AWAY_M]) {
        const r = offsetRing(ring, d);
        if (r.length < 3) continue;
        // the points every 10 in round the ring, each with the way out across it
        const P: number[] = [];
        const closed = [...r, r[0]!];
        for (let i = 0; i < closed.length; i++) {
          const a = closed[i]!, b = closed[i + 1];
          const len = b ? Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!) : 0, n = b ? Math.max(1, Math.ceil(len / 0.25)) : 1;
          for (let k = 0; k < n; k++) {
            const x = b ? a[0]! + (b[0]! - a[0]!) * k / n : a[0]!, y = b ? a[1]! + (b[1]! - a[1]!) * k / n : a[1]!;
            P.push(x, y, b && len > 1e-6 ? (b[1]! - a[1]!) / len : NaN, b && len > 1e-6 ? -(b[0]! - a[0]!) / len : NaN);
          }
        }
        // Where the plan steps by more than 2 in within a foot of the bend (the slope away ends in a drop to ground it
        // could not reach: 31 in at 2400 W Heiman St, a defect of the plan listed in stats.steps), the ring is not the
        // plan's line: cut on it, the drop was drawn up to a foot from where the plan has it, as tops on end (the steep
        // tops at 2400 W Heiman St doubled). There no line is drawn and the drop is as the plan reads.
        const N = P.length / 4, st = new Int8Array(N).fill(-1);
        const stepped = (q: number): boolean => {
          if (st[q]! < 0) {
            const x = P[q * 4]!, y = P[q * 4 + 1]!, ox = P[q * 4 + 2]! * BEND_SEARCH_M, oy = P[q * 4 + 3]! * BEND_SEARCH_M;
            // (two reads first: the plan's fall across 2 ft at the bend is under 2 in nearly everywhere, and the search
            // for the step costs more)
            st[q] = ox === ox && Math.abs(grade.terrain.heightAt(x + ox, y + oy) - grade.terrain.heightAt(x - ox, y - oy)) > BEND_STEP_M
              && planStep(grade.terrain, x - ox, y - oy, x + ox, y + oy, BEND_HALVINGS).jump > BEND_STEP_M ? 1 : 0;
          }
          return st[q] === 1;
        };
        // (looked for every 3 ft 4 in, and between only where two of those differ: a drop runs for yards, and the
        // search at every point cost 0.35 s at 4701 Bowfield Dr)
        for (let q = 0; q < N; q += BEND_COARSE) {
          const e = Math.min(q + BEND_COARSE, N - 1);
          if (stepped(q) === stepped(e)) for (let k = q + 1; k < e; k++) st[k] = st[q]!;
        }
        let run: number[][] = [];
        const flush = () => { if (run.length > 1) lines.push({ kind: 'edge', path: run }); run = []; };
        for (let q = 0; q < N; q++) {
          const p = [P[q * 4]!, P[q * 4 + 1]!];
          if (stepped(q) || nearWall(p[0]!, p[1]!)) flush(); else run.push(p);
        }
        flush();
      }
    }
  }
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

/** how far to each side of a pad's bend the plan's step is looked for: 1 ft; and the least step that is one: 2 in */
const BEND_SEARCH_M = 0.3;
const BEND_STEP_M = 0.05;
/** that search halves the 2 ft seven times, to 3/16 in, where a 3:1 slope makes 1/16 in: enough to tell a 2 in step */
const BEND_HALVINGS = 7;
/** and is made at every fourth point round the ring (3 ft 4 in), and between two of those only where they differ */
const BEND_COARSE = 4;
/** how far to each side of a wall's line the plan's own step is looked for: half a metre (20 in), where the grading's
 *  wall scan read the two grades it found the wall between */
const WALL_SEARCH_M = 0.5;
/** a stretch of wall line this near one drawn before is that line: 2 in */
const WALL_SAME_M = 0.05;
/** a wall's step this near the edge of a finish is that edge's: 2 in */
const WALL_ON_EDGE_M = 0.0127;

/**
 * The lines the mesh is cut on for the plan's retaining walls, each on the plan's own step. A wall piece from the
 * grading lies on the edge between two 1 m squares whose middles differ by more than a 3:1 slope allows, so the plan's
 * step (the edge of a lot's grade, a drive's ramp, a tie-in's reach) is anywhere from the line to 20 in off it: 10 in
 * off it at the median at 4701 Bowfield Dr and 2400 W Heiman St. Cut on the piece's own line, the ground between the
 * line and the step was drawn at the far side's grade, up to 13 ft off the plan. So the step is found on the plan
 * itself, across each end of the piece and every 10 in along it, and the line runs there; the face between the two sides is the
 * wall's (`retaining:<n>`). Ends of pieces that met at a corner are joined, so the step is a line without gaps. A piece
 * across which the plan does not step at all (a slope, not a step: the grading's scan reads the plan only at the middles
 * of the squares) is no line: the 3D draws the plan's ground, and such pieces are listed in `unstepped`. A wall the scene does not draw (under 8 in) is no
 * line either.
 */
export function wallLines(grade: Pick<Grade, 'walls' | 'terrain'>, look: { slot: string; color: readonly number[] },
  onEdge?: ((x: number, y: number) => boolean) & { nearest?: (x: number, y: number) => number[] | null }): GroundLine[] & { unstepped: string[]; traced: number } {
  const stepOn = (ax: number, ay: number, bx: number, by: number) => planStep(grade.terrain, ax, ay, bx, by);
  const out: GroundLine[] = [], outOwn: number[] = [], unstepped: string[] = [];
  // A step that runs aslant crosses the grading's square grid as a staircase of pieces, and the pieces across it and
  // along it find the same step from two sides, an inch or less apart: two lines a sliver apart, whose sliver read the
  // wrong side of the step. A point found within 1 1/4 in of one found before is that point, and a stretch of line
  // drawn once is not drawn again.
  const SNAP = 0.03, kept = new Map<string, number[][]>();
  const snap = (p: number[]): number[] => {
    const i = Math.floor(p[0]! / SNAP), j = Math.floor(p[1]! / SNAP);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (const q of kept.get(`${i + di},${j + dj}`) ?? []) {
      if (Math.hypot(q[0]! - p[0]!, q[1]! - p[1]!) < SNAP) return q;
    }
    const k = `${i},${j}`, list = kept.get(k) ?? [];
    if (!list.length) kept.set(k, list);
    list.push(p);
    return p;
  };
  // The same step found by two pieces runs as two lines with different points, a fraction of an inch apart where the
  // step is ragged: the sliver between them was read on the wrong side and drawn as tops 3 ft steep with slits beside
  // them (54 in at 4701 Bowfield Dr). So the stretch of a new line that lies within 2 in of a line drawn before is that
  // line and is not drawn again, and where the new line leaves it, it starts from the old line's nearest point.
  const drawnLines: Array<[number[], number[], number]> = [], drawnLinesAt = new Map<string, number[]>();
  /** the line drawn before (not by path `own`) within 2 in of a point, or -1 */
  const lineNear = (x: number, y: number, own: number): number => {
    for (const k of drawnLinesAt.get(`${Math.floor(x)},${Math.floor(y)}`) ?? []) {
      const [q, p, by] = drawnLines[k]!;
      if (by === own) continue;
      const ax = q[0]!, ay = q[1]!, dx = p[0]! - ax, dy = p[1]! - ay, l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
      if (Math.hypot(x - ax - dx * t, y - ay - dy * t) < WALL_SAME_M) return k;
    }
    return -1;
  };
  const keep = (q: number[], p: number[], by: number) => {
    const k = drawnLines.length;
    drawnLines.push([q, p, by]);
    const m = WALL_SAME_M;
    for (let gx = Math.floor(Math.min(q[0]!, p[0]!) - m); gx <= Math.floor(Math.max(q[0]!, p[0]!) + m); gx++)
      for (let gy = Math.floor(Math.min(q[1]!, p[1]!) - m); gy <= Math.floor(Math.max(q[1]!, p[1]!) + m); gy++) {
        const key = `${gx},${gy}`, list = drawnLinesAt.get(key);
        if (list) list.push(k); else drawnLinesAt.set(key, [k]);
      }
  };
  /** where a new line leaves (or meets) an old one at `x, y`: that line's nearer end within 4 1/2 in (the new line is
   *  clear of the old one 2 in past its end), else the point */
  const meet = (x: number, y: number, k: number): number[] => {
    if (k < 0) return [x, y];
    const [q, p] = drawnLines[k]!, dq = Math.hypot(q[0]! - x, q[1]! - y), dp = Math.hypot(p[0]! - x, p[1]! - y);
    return Math.min(dq, dp) < 2 * WALL_SAME_M + 0.01 ? (dq < dp ? q : p) : [x, y];
  };
  let paths = 0;
  const push = (path: number[][], owner: string) => {
    const own = paths++;
    let run: number[][] = [];
    const flush = () => { if (run.length > 1) { out.push({ kind: 'wall', path: run, owner, ...look }); outOwn.push(own); } run = []; };
    const add: Array<[number[], number[]]> = [];
    for (let k = 1; k < path.length; k++) {
      const q = path[k - 1]!, p = path[k]!;
      if (q === p) continue;
      const len = Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!), n = Math.max(1, Math.ceil(len / 0.02));
      // (a short join between the ends of two pieces' lines lies near both all along: it is drawn whole, once)
      if (len < 2 * WALL_SAME_M + 0.01) {
        const twice = (drawnLinesAt.get(`${Math.floor(q[0]!)},${Math.floor(q[1]!)}`) ?? []).some(k => { const [a, b] = drawnLines[k]!; return (a === q && b === p) || (a === p && b === q); });
        if (!twice) { if (!run.length || run[run.length - 1] !== q) { flush(); run = [q]; } run.push(p); add.push([q, p]); }
        continue;
      }
      const at = (t: number) => [q[0]! + (p[0]! - q[0]!) * t, q[1]! + (p[1]! - q[1]!) * t];
      // the stretches of q to p clear of lines drawn before and of the outlines of finishes (where the outline carries
      // the step: a join between two pieces' ends ran as a chord along an open space's edge 2 in off it, at 4701
      // Bowfield Dr, and the sliver between read the wrong side), 3/4 in a step
      let from = -1, fromK = -1, lastK = -1;
      for (let i = 0; i <= n; i++) {
        const t = i / n, [x, y] = at(t);
        let near = lineNear(x!, y!, own);
        if (near < 0 && onEdge?.(x!, y!)) near = -2;
        const clear = near === -1;
        if (clear && from < 0) { from = t; fromK = lastK; }
        if ((!clear || i === n) && from >= 0) {
          const to = !clear ? (i - 1) / n : 1;
          const a = from === 0 ? q : meet(at(from)[0]!, at(from)[1]!, fromK), b = to === 1 && clear ? p : meet(at(to)[0]!, at(to)[1]!, near);
          if (Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!) > 0.02) {
            if (!run.length || run[run.length - 1] !== a) { flush(); run = [a]; }
            run.push(b); add.push([a, b]);
          }
          from = -1;
        }
        lastK = near;
      }
    }
    flush();
    for (const [a, b] of add) keep(a, b, own);
  };
  const ends = new Map<string, Array<{ p: number[]; owner: string }>>();
  (grade.walls ?? []).forEach((w, i) => {
    if (w.path.length < 2 || w.topM - w.bottomM < 0.2) return;
    const owner = `retaining:${i}`, min = 0.5 * (w.topM - w.bottomM);
    for (let s = 1; s < w.path.length; s++) {
      const a = w.path[s - 1]!, b = w.path[s]!, len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1e-3) continue;
      const nx = -(b[1] - a[1]) / len * WALL_SEARCH_M, ny = (b[0] - a[0]) / len * WALL_SEARCH_M;
      let stepped = false;
      /** the step across the piece at `t`: its point, 'edge' where it lies on the outline of a finish, null where none */
      const across = (t: number): number[] | 'edge' | null => {
        const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, f = stepOn(x - nx, y - ny, x + nx, y + ny);
        if (f.jump < min) return null;
        stepped = true;
        return onEdge?.(f.x, f.y) ? 'edge' : snap([f.x, f.y]);
      };
      // each end, or a little inside it where the step turns away at the end; and every 10 in between, where it bends
      const found = [across(0) ?? across(0.1), across(0.25), across(0.5), across(0.75), across(1) ?? across(0.9)];
      if (!found.some(f => Array.isArray(f))) { if (!stepped) unstepped.push(owner); continue; }
      // Where the step lies on an outline the outline carries it, and the line breaks there: joined across it, the line
      // ran as a chord across the outline's own turns, and the ground between them was drawn on the wrong side of the
      // step (60 in off the plan at 4701 Bowfield Dr, where a wall runs along the open space's edge). The ends of the
      // runs are run on to the outline below. A step found at one place only crosses the piece (it turns there): that
      // point is joined to the pieces on each side, which carry the step on.
      // Between two points found on the step the line runs straight, and the step can bow away from that chord by
      // inches (4 in, 5 in off a wall at 4701 Bowfield Dr: the ground between was drawn at the far side's grade). So the
      // step is looked for again square to the middle of each chord, 6 in each way, and where it lies more than 1/2 in
      // off the chord that point is put in, down to chords of 2 1/2 in.
      const bow = (p: number[], q: number[], into: number[][], depth: number): void => {
        const dx = q[0]! - p[0]!, dy = q[1]! - p[1]!, len = Math.hypot(dx, dy);
        if (depth < BOW_DEPTH && len > 2 * BOW_MIN_M) {
          const mx = (p[0]! + q[0]!) / 2, my = (p[1]! + q[1]!) / 2, ux = -dy / len * BOW_SEARCH_M, uy = dx / len * BOW_SEARCH_M;
          const f = stepOn(mx - ux, my - uy, mx + ux, my + uy);
          if (f.jump >= min && Math.abs((f.x - mx) * dy - (f.y - my) * dx) / len > BOW_OFF_M && !onEdge?.(f.x, f.y)) {
            const m = snap([f.x, f.y]);
            bow(p, m, into, depth + 1); into.push(m); bow(m, q, into, depth + 1);
          }
        }
      };
      let run: number[][] = [];
      for (const f of [...found, 'edge' as const]) {
        if (Array.isArray(f)) { if (run.length) bow(run[run.length - 1]!, f, run, 0); run.push(f); }
        else if (f === 'edge') { if (run.length > 1) push(run, owner); run = []; }
      }
      const first = found[0], last = found[found.length - 1];
      const pts = found.filter((f): f is number[] => Array.isArray(f));
      for (const [p, q, edge] of [[a, pts[0]!, first === 'edge'], [b, pts[pts.length - 1]!, last === 'edge']] as const) {
        if (edge) continue;
        const k = `${Math.round(p[0] * 1000)},${Math.round(p[1] * 1000)}`;
        const list = ends.get(k) ?? [];
        if (!list.length) ends.set(k, list);
        list.push({ p: q, owner });
      }
    }
  });
  // pieces that met at one point and found the step in different places (a corner) are joined there
  for (const list of ends.values()) for (let k = 1; k < list.length; k++) {
    const p = list[k - 1]!.p, q = list[k]!.p;
    if (p !== q) push([p, q], list[k - 1]!.owner);
  }
  // A line's end where the plan still steps is run on along the step, every 10 in, until the step falls under 4 in, meets
  // another wall's line, or meets the outline of a finish (where that outline carries the step on: the line ends on the
  // outline, at a point the outline has). The grading's pieces lie on a 1 m grid, and where the step runs aslant two
  // pieces can miss each other by a square, with no piece across the corner (4701 Bowfield Dr at 56 ft, -22 ft): there
  // the step was drawn by no line, as tops on end with nothing under them. A line also stopped 2 in short of an outline
  // the step runs on along, leaving the plan's step between them drawn as a ramp.
  const key = (p: number[]): string => `${Math.round(p[0]! * 200)},${Math.round(p[1]! * 200)}`;
  const endCount = new Map<string, number>();
  for (const l of out) for (const p of [l.path[0]!, l.path[l.path.length - 1]!]) endCount.set(key(p), (endCount.get(key(p)) ?? 0) + 1);
  let traced = 0;
  const lines = [...out];
  for (const [li, l] of lines.entries()) for (const atStart of [true, false]) {
    const path = l.path, end = atStart ? path[0]! : path[path.length - 1]!, prev = atStart ? path[1]! : path[path.length - 2]!;
    // (an end on another line, or 2 in from one, already meets it)
    if ((endCount.get(key(end)) ?? 0) > 1 || lineNear(end[0]!, end[1]!, outOwn[li]!) >= 0) continue;
    const ext: number[][] = [];
    let at = end, dx = end[0]! - prev[0]!, dy = end[1]! - prev[1]!;
    let len = Math.hypot(dx, dy) || 1;
    dx /= len; dy /= len;
    const own = paths++;
    for (let k = 0; k < TRACE_MAX; k++) {
      const x = at[0]! + dx * TRACE_STEP_M, y = at[1]! + dy * TRACE_STEP_M, nx = -dy * WALL_SEARCH_M, ny = dx * WALL_SEARCH_M;
      const f = stepOn(x - nx, y - ny, x + nx, y + ny);
      if (f.jump < TRACE_MIN_M) break;
      let q = [f.x, f.y];
      const ahead = (q[0]! - at[0]!) * dx + (q[1]! - at[1]!) * dy;
      if (ahead < TRACE_STEP_M / 3 || Math.hypot(q[0]! - at[0]!, q[1]! - at[1]!) > 2 * TRACE_STEP_M) break;
      // (another wall's line here: the line runs to its nearest point and stops)
      const other = lineNear(q[0]!, q[1]!, own);
      if (other >= 0) {
        const [a, b] = drawnLines[other]!, ex = b[0]! - a[0]!, ey = b[1]! - a[1]!, l2 = ex * ex + ey * ey || 1;
        const t = Math.max(0, Math.min(1, ((q[0]! - a[0]!) * ex + (q[1]! - a[1]!) * ey) / l2));
        q = t * Math.sqrt(l2) < 0.06 ? a : (1 - t) * Math.sqrt(l2) < 0.06 ? b : [a[0]! + ex * t, a[1]! + ey * t];
        ext.push(q);
        break;
      }
      if (onEdge?.(q[0]!, q[1]!)) {
        const o = onEdge.nearest?.(q[0]!, q[1]!);
        if (o) ext.push(o);
        break;
      }
      ext.push(q);
      len = Math.hypot(q[0]! - at[0]!, q[1]! - at[1]!) || 1;
      dx = (q[0]! - at[0]!) / len; dy = (q[1]! - at[1]!) / len;
      at = q;
    }
    if (!ext.length) continue;
    traced++;
    const run = [end, ...ext];
    for (let k = 1; k < run.length; k++) keep(run[k - 1]!, run[k]!, own);
    out.push({ ...l, path: atStart ? run.reverse() : run });
  }
  return Object.assign(out, { unstepped, traced });
}

/** a chord of a wall's line is checked against the step at its middle: 6 in each way, while the chord is over 2 1/2 in
 *  long, three times over, and a step found more than 1/2 in off the chord is put in */
const BOW_SEARCH_M = 0.15;
const BOW_MIN_M = 0.03;
const BOW_DEPTH = 3;
const BOW_OFF_M = 0.0127;
/** a wall's line is run on along the plan's step this far at a time: 10 in */
const TRACE_STEP_M = 0.25;
/** and at most this many times (25 ft) */
const TRACE_MAX = 30;
/** while the plan steps at least this much: 4 in */
const TRACE_MIN_M = 0.1;

/** The plan's step on the segment a to b, to 1/100 in: halved twelve times toward the larger difference. The two ends
 *  are taken in one order, so two searches of the same segment find the same point. `halvings` fewer for a coarser answer. */
function planStep(terrain: Pick<Grade['terrain'], 'heightAt'>, ax: number, ay: number, bx: number, by: number, halvings = 12): { x: number; y: number; jump: number } {
  if (ax > bx || (ax === bx && ay > by)) [ax, ay, bx, by] = [bx, by, ax, ay];
  let lo = 0, hi = 1, zl = terrain.heightAt(ax, ay), zh = terrain.heightAt(bx, by);
  for (let k = 0; k < halvings; k++) {
    const m = (lo + hi) / 2, zm = terrain.heightAt(ax + (bx - ax) * m, ay + (by - ay) * m);
    if (Math.abs(zm - zl) > Math.abs(zh - zm)) { hi = m; zh = zm; } else { lo = m; zl = zm; }
  }
  const t = (lo + hi) / 2;
  return { x: ax + (bx - ax) * t, y: ay + (by - ay) * t, jump: Math.abs(zh - zl) };
}

/** A convex ring grown by `d` metres, its corners rounded (every 15 degrees at most): the line `d` off it. */
export function offsetRing(ring: ReadonlyArray<readonly number[]>, d: number): number[][] {
  const pts = ring.map(p => [p[0]!, p[1]!]).filter((p, i, all) => !i || Math.hypot(p[0]! - all[i - 1]![0]!, p[1]! - all[i - 1]![1]!) > 1e-4);
  if (pts.length > 1 && Math.hypot(pts[0]![0]! - pts[pts.length - 1]![0]!, pts[0]![1]! - pts[pts.length - 1]![1]!) < 1e-4) pts.pop();
  const n = pts.length;
  if (n < 3) return [];
  let area = 0;
  for (let i = 0; i < n; i++) { const a = pts[i]!, b = pts[(i + 1) % n]!; area += a[0]! * b[1]! - b[0]! * a[1]!; }
  const sgn = area > 0 ? 1 : -1;
  const normal = (i: number): [number, number] => {
    const a = pts[i]!, b = pts[(i + 1) % n]!, l = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!) || 1;
    return [sgn * (b[1]! - a[1]!) / l, -sgn * (b[0]! - a[0]!) / l];
  };
  const out: number[][] = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i]!, a = normal((i + n - 1) % n), b = normal(i);
    let t0 = Math.atan2(a[1], a[0]), t1 = Math.atan2(b[1], b[0]);
    // outward round a convex corner: the turn from one edge's normal to the next is the ring's own way round
    if (sgn > 0) { while (t1 < t0) t1 += 2 * Math.PI; } else { while (t1 > t0) t1 -= 2 * Math.PI; }
    const k = Math.max(1, Math.ceil(Math.abs(t1 - t0) / (Math.PI / 12)));
    for (let j = 0; j <= k; j++) { const t = t0 + (t1 - t0) * j / k; out.push([p[0]! + d * Math.cos(t), p[1]! + d * Math.sin(t)]); }
  }
  return out.filter((p, i, all) => !i || Math.hypot(p[0]! - all[i - 1]![0]!, p[1]! - all[i - 1]![1]!) > 1e-3);
}

/** Whether a point lies within `d` metres of any of the paths; `nearest` gives the nearest point of them within `d`. */
function nearPaths(paths: ReadonlyArray<ReadonlyArray<readonly number[]>>, d: number): ((x: number, y: number) => boolean) & { nearest: (x: number, y: number) => number[] | null } {
  const segs: number[] = [], at = new Map<string, number[]>();
  for (const path of paths) for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!, k = segs.length;
    segs.push(a[0]!, a[1]!, b[0]!, b[1]!);
    // the 1 m squares within reach of the segment, found along it (a long slanting outline's box holds thousands)
    const n = Math.max(1, Math.ceil(Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!) / 0.5)), r = d + 0.25, seen = new Set<string>();
    for (let j = 0; j <= n; j++) {
      const x = a[0]! + (b[0]! - a[0]!) * j / n, y = a[1]! + (b[1]! - a[1]!) * j / n;
      for (let gx = Math.floor(x - r); gx <= Math.floor(x + r); gx++) for (let gy = Math.floor(y - r); gy <= Math.floor(y + r); gy++) {
        const key = `${gx},${gy}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const list = at.get(key);
        if (list) list.push(k); else at.set(key, [k]);
      }
    }
  }
  const near = (x: number, y: number): boolean => {
    for (const k of at.get(`${Math.floor(x)},${Math.floor(y)}`) ?? []) {
      const ax = segs[k]!, ay = segs[k + 1]!, dx = segs[k + 2]! - ax, dy = segs[k + 3]! - ay, l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
      if (Math.hypot(x - ax - dx * t, y - ay - dy * t) < d) return true;
    }
    return false;
  };
  const nearest = (x: number, y: number): number[] | null => {
    let best: number[] | null = null, bd = d;
    for (const k of at.get(`${Math.floor(x)},${Math.floor(y)}`) ?? []) {
      const ax = segs[k]!, ay = segs[k + 1]!, dx = segs[k + 2]! - ax, dy = segs[k + 3]! - ay, l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)), e = Math.hypot(x - ax - dx * t, y - ay - dy * t);
      // (a corner of the outline within 1/4 in is that corner, so the line meets the outline at a point it has)
      if (e < bd) { bd = e; best = t * Math.sqrt(l2) < 0.006 ? [ax, ay] : (1 - t) * Math.sqrt(l2) < 0.006 ? [ax + dx, ay + dy] : [ax + dx * t, ay + dy * t]; }
    }
    return best;
  };
  return Object.assign(near, { nearest });
}
