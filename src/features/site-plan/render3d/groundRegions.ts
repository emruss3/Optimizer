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
import type { GroundLine, GroundMesh, GroundRegion } from './groundMesh';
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
  /** drawn by their own code, so only cut out of the ground: graded walks, basins, stoop walks, aprons, pools. One with
   *  a `fill` is a region of the mesh in that finish, as high as the plan there and drawn (a basin in Review); a look
   *  that draws the place itself leaves the part out (the rendering's rain garden: `fill.hidden`). Either way the mesh
   *  is cut the same, so two looks share it. */
  cutOut: Array<{ owner: string; polygon: ClipPolygon; fill?: GroundFinish & { hidden?: boolean } }>;
  /** The plan's curb lines (curbLines.ts), each with the paving it edges (its gutter stays on that paving). The curb's
   *  top and back are cut out (the swept curb draws them); its gutter is a concrete finish of the paving. */
  curbs: Array<{ owner: string; path: number[][]; paving: ClipPolygon[] }>;
  curb: { slot: string; color: readonly number[] };
  /** what a retaining wall's face and a pad's edge are drawn in */
  wall: { slot: string; color: readonly number[] };
  plinth: { slot: string; color: readonly number[] };
  /** The mapped public streets, as the plan's ground: a 24 ft carriageway (`road.asphalt`), a walk 17 to 22 ft off the
   *  middle each side (`road.walk`) and the verge to 22 ft (`road.verge`), each at the plan's heights. Their curbs are
   *  lines the scene gives in `curbs`. */
  roads?: Array<{ owner: string; path: number[][] }>;
  road?: { asphalt: { slot: string; color: readonly number[] }; walk: { slot: string; color: readonly number[] }; verge: { slot: string; color: readonly number[] } };
  /** a frontage apron's bands (frontageGrade apronBands, each within its drive's outline), drawn in `apron` */
  aprons?: Array<{ owner: string; rings: number[][][] }>;
  apron?: { slot: string; color: readonly number[] };
  /** cut the mesh on the bends round each pad (the walk's edge, the end of the 10 ft slope away) */
  padBends?: boolean;
}

/** The order finishes are drawn in. It never sets a height. */
export const GROUND_PRIORITY = {
  inferredStreet: 2, neighbour: 5, roadVerge: 6, roadWalk: 7, road: 8, parcel: 10, lot: 20, planted: 25, stormwater: 26, walk: 40, walkRibbon: 42, walkStrip: 43, driveway: 50,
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

/** The widths of a mapped street's parts, m, as the scene drew them on the old ground (streetDetails): the carriageway
 *  24 ft, the walk from 17 ft 3 in to 21 ft 8 in off the middle, the verge out to 22 ft. */
export const MAPPED_ROAD_M = { asphalt: 7.3, walkNear: 5.25, walkFar: 6.6, verge: 13.4 } as const;

/** The outline of a mapped street's carriageway, walks (both sides) or whole verge, along its middle line. */
export function mappedRoadOutline(path: number[][], part: 'asphalt' | 'walk' | 'verge'): ClipPolygon[] {
  if (part === 'asphalt') return ribbonOutline(path, MAPPED_ROAD_M.asphalt);
  if (part === 'verge') return ribbonOutline(path, MAPPED_ROAD_M.verge);
  const outer = ribbonOutline(path, 2 * MAPPED_ROAD_M.walkFar), inner = ribbonOutline(path, 2 * MAPPED_ROAD_M.walkNear);
  try { return inner.length ? outer.flatMap(o => polygonClipping.difference(o, ...inner)) : outer; } catch { return []; }
}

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
  /** on the property (the parcel, 10 ft round it, and the paving 33 ft round it): where the mesh holds the plan to 1/2 in */
  fine: (x: number, y: number) => boolean;
  /** the plan polygons that are regions: the scene draws no solid for them */
  drawn: Set<Polygon>;
  /** Each region's finish worked out again from another look's plan (`refinish`), in the order of `regions`: null where
   *  that look would not draw it as the same region. */
  finishes: Array<(plan: GroundPlan) => GroundFinish | null>;
  /** the same for each line's faces (a wall's, a pad's edge), null for a line with no finish of its own */
  lineFinishes: Array<((plan: GroundPlan) => { slot: string; color: readonly number[] }) | null>;
}

export function groundRegions(data: MassingData, grade: Grade, plan: GroundPlan): GroundRegions {
  const regions: GroundRegion[] = [];
  const drawn = new Set<Polygon>();
  // (each region keeps how its finish is read from the plan, so a model of the same plan in another look takes the
  // regions and the mesh as they were cut and only reads its finishes again: refinish)
  const finishes: GroundRegions['finishes'] = [];
  let shade = 1;       // paving shades as its own surface; every lawn-like finish shades as one (class 0)
  type Finisher = (plan: GroundPlan) => GroundFinish | null;
  const lawn = (finish: Finisher, priority: number, rings: number[][][]) => { finishes.push(finish); regions.push({ ...finish(plan)!, priority, rings, heightClass: 0 }); };
  const hard = (finish: Finisher, priority: number, rings: number[][][], cls = shade++) => { finishes.push(finish); regions.push({ ...finish(plan)!, priority, rings, heightClass: cls, paved: true }); };
  const only = (f: GroundFinish & { grass?: boolean }): GroundFinish => ({ owner: f.owner, slot: f.slot, color: f.color });

  if (plan.inferredStreets) for (const p of plan.inferredStreets.polygons) hard(q => q.inferredStreets && { owner: 'streets', slot: q.inferredStreets.slot, color: q.inferredStreets.color }, GROUND_PRIORITY.inferredStreet, xy(p));
  if (plan.neighbourLawn) for (const c of data.contextPolygons) {
    if (c.elevation < 1 && (c.polygon[0]?.length ?? 0) >= 3) lawn(q => q.neighbourLawn && { owner: 'context-parcels', slot: 'grass|flat', color: q.neighbourLawn }, GROUND_PRIORITY.neighbour, xy([c.polygon[0]!]));
  }
  // (a mapped street is over the neighbours' lawns, which often run to its middle, and under the parcel and all it holds)
  const roadRings: number[][][] = [];
  for (const r of plan.roads ?? []) {
    for (const o of mappedRoadOutline(r.path, 'verge')) lawn(q => q.road ? { owner: `${r.owner}:verge`, ...q.road.verge } : null, GROUND_PRIORITY.roadVerge, xy(o));
    for (const o of mappedRoadOutline(r.path, 'walk')) { hard(q => q.road ? { owner: `${r.owner}:walk`, ...q.road.walk } : null, GROUND_PRIORITY.roadWalk, xy(o)); roadRings.push(xy(o)[0]!); }
    for (const o of mappedRoadOutline(r.path, 'asphalt')) { hard(q => q.road ? { owner: r.owner, ...q.road.asphalt } : null, GROUND_PRIORITY.road, xy(o)); roadRings.push(xy(o)[0]!); }
  }
  for (const l of data.lawn) if ((l.polygon[0]?.length ?? 0) >= 3) lawn(q => ({ owner: 'site', slot: 'grass|flat', color: q.parcelLawn }), GROUND_PRIORITY.parcel, xy([l.polygon[0]!]));
  if (plan.lotLawn) data.lots.forEach((lot, i) => { if (lot.length >= 3) lawn(q => q.lotLawn && { owner: `lot:${i + 1}`, slot: 'grass|flat', color: q.lotLawn(i) }, GROUND_PRIORITY.lot, xy([lot])); });
  for (const p of data.polygons) {
    if (p.building || plan.court.pieces.has(p) || (p.polygon[0]?.length ?? 0) < 3) continue;
    const f = plan.polygon(p);
    if (!f) continue;
    drawn.add(p);
    // (another look's finish stands for this region only while it is the same kind of ground: lawn or paving)
    const again: Finisher = q => { const g = q.polygon(p); return g && g.grass === f.grass ? only(g) : null; };
    // (a pond or swale is drawn over the planted ground it lies in, the held-out greenspace round it most often)
    if (f.grass) lawn(again, p.stormwaterRole ? GROUND_PRIORITY.stormwater : GROUND_PRIORITY.planted, xy(p.polygon));
    else hard(again, pavingPriority(p.kind), xy(p.polygon));
  }
  // (a frontage apron is the plan's own paving: the frontage grade it was drawn at is the plan's there)
  for (const a of plan.aprons ?? []) hard(q => q.apron ? { owner: a.owner, slot: q.apron.slot, color: q.apron.color } : null, GROUND_PRIORITY.driveway, xy(a.rings));
  for (const w of plan.walks) {
    for (const outline of ribbonOutline(w.path, w.widthM)) hard(q => ({ owner: w.owner, slot: 'concrete|flat', color: q.walk.concrete }), GROUND_PRIORITY.walkRibbon, xy(outline));
    if (w.strip) for (const outline of ribbonOutline(w.path, w.widthM / 2)) lawn(q => ({ owner: w.owner, slot: 'grass|flat', color: q.walk.strip }), GROUND_PRIORITY.walkStrip, xy(outline));
  }
  const courtShade = shade++;
  plan.court.outlines.forEach((outline, i) => hard(q => ({ owner: `court-pavement:${i}`, slot: q.court.slot, color: q.court.color }), GROUND_PRIORITY.paving, xy(outline), courtShade));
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
    const curbFinish: Finisher = q => ({ owner: c.owner, slot: q.curb.slot, color: q.curb.color });
    for (const g of gutter) if ((g[0]?.length ?? 0) >= 4) hard(curbFinish, GROUND_PRIORITY.gutter, xy(g));
    for (const band of curbStrip(c.path, 0, CURB_BACK_M, joins[ci])) { finishes.push(curbFinish); regions.push({ ...curbFinish(plan)!, priority: GROUND_PRIORITY.curb, rings: xy(band), heightClass: shade++, paved: true, emit: false }); }
  }
  for (const [ci, c] of plan.cutOut.entries()) {
    if (c.fill) {
      const filled: Finisher = q => { const f = q.cutOut[ci]?.fill; return f ? only(f) : null; };
      finishes.push(filled);
      regions.push({ ...only(c.fill), priority: GROUND_PRIORITY.cutOut, rings: xy(c.polygon), heightClass: shade++, paved: true });
      continue;
    }
    const cut: GroundFinish = { owner: c.owner, slot: 'plain|flat', color: [255, 255, 255, 255] };
    finishes.push(() => cut);
    regions.push({ ...cut, priority: GROUND_PRIORITY.cutOut, rings: xy(c.polygon), heightClass: shade++, paved: true, emit: false });
  }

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
  // (and the rings pads were levelled on, cut before: a wall at a pad's edge traced on that ring as well left a sliver
  // 1/1000 in wide between the two lines, at 2400 W Heiman St)
  // (indexed only in the 1 m squares a traced step's points lie in: the outline is asked about those points alone)
  const outlines = () => (outline ??= nearPaths([...regions.flatMap(r => r.rings), ...lines.map(l => l.path)], WALL_ON_EDGE_M, squaresOf(tracedSteps(grade).traced.map(t => t.path))));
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
        // (the plan's own: kept with the grade, as its traced steps are)
        const N = P.length / 4, memo = bendsByGrade.get(grade.terrain as object) ?? new Map<string, Int8Array>(), mk = `${id}|${d}|${N}`;
        if (!bendsByGrade.has(grade.terrain as object)) bendsByGrade.set(grade.terrain as object, memo);
        const st = memo.get(mk) ?? new Int8Array(N).fill(-1);
        memo.set(mk, st);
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
        // (the points on a straight run of the ring are left out: they cut nothing, and each was a point to place)
        const flush = () => { if (run.length > 1) lines.push({ kind: 'edge', path: simplify(run, 1e-4) }); run = []; };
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
  // (a mapped street's crown too: cut across, the cells drew it 1/4 in under the plan all along 1023 21st Ave N's streets)
  for (const r of plan.roads ?? []) lines.push({ kind: 'crease', path: r.path.map(p => [p[0] ?? 0, p[1] ?? 0]) });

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
  // The plan is held to 1/2 in on the property, on the ground within 10 ft of it, and on the paving within 33 ft of it
  // (the street in front, its walk and curb, a neighbour's drive). The neighbours' lawns past 10 ft are held to 6 in, as
  // all ground further off is: they are the survey, not the plan's grading, and held to 1/2 in out to 33 ft they were
  // 15,000 of 177,000 triangles at 2400 W Heiman St.
  const margin = 10, near = 3;
  const pavedBoxes = regions.filter(r => r.paved && (r.rings[0]?.length ?? 0) >= 3).map(r => {
    let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
    for (const v of r.rings[0]!) { a = Math.min(a, v[0]!); b = Math.max(b, v[0]!); c = Math.min(c, v[1]!); d = Math.max(d, v[1]!); }
    return { ring: r.rings[0]!, x0: a, x1: b, y0: c, y1: d };
  });
  const pavedAt = (x: number, y: number): boolean => pavedBoxes.some(b => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1 && inRing(x, y, b.ring));
  let px0 = Infinity, px1 = -Infinity, py0 = Infinity, py1 = -Infinity;
  for (const p of parcel) { px0 = Math.min(px0, p[0]!); px1 = Math.max(px1, p[0]!); py0 = Math.min(py0, p[1]!); py1 = Math.max(py1, p[1]!); }
  const PN = parcel.length, PX = new Float64Array(PN), PY = new Float64Array(PN);
  parcel.forEach((p, i) => { PX[i] = p[0]!; PY[i] = p[1]!; });
  /** the square of the distance to the parcel's edge, or the first under `stop` found */
  const edgeDist2 = (x: number, y: number, stop = 0): number => {
    let best = Infinity;
    for (let i = 0, j = PN - 1; i < PN; j = i++) {
      const ax = PX[j]!, ay = PY[j]!, dx = PX[i]! - ax, dy = PY[i]! - ay, l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)), ex = x - ax - dx * t, ey = y - ay - dy * t, d2 = ex * ex + ey * ey;
      if (d2 < best) { best = d2; if (best < stop) return best; }
    }
    return best;
  };
  const edgeDist = (x: number, y: number): number => Math.sqrt(edgeDist2(x, y));
  const exactFine = (x: number, y: number): boolean => {
    if (inRing(x, y, parcel)) return true;
    const d2 = edgeDist2(x, y, near * near);
    return d2 < near * near || (d2 < margin * margin && pavedAt(x, y));
  };
  // (the mesh asks for every cell's corners and middle: each 1 m square that lies wholly on the property or wholly off
  // it is told once, and only a square the line 33 ft round the parcel crosses is worked out point by point)
  const SQ = 1, gx0 = Math.floor(px0 - margin - 1), gy0 = Math.floor(py0 - margin - 1);
  const GW = Math.ceil(px1 + margin + 1) - gx0 + 1, GH = Math.ceil(py1 + margin + 1) - gy0 + 1;
  const sqFine = parcel.length >= 3 && GW > 0 && GH > 0 && GW * GH < 4_000_000 ? new Int8Array(GW * GH).fill(-1) : null;
  const HALF_DIAG = Math.SQRT1_2 * SQ + 1e-6;
  const pavedNear = (x: number, y: number): boolean => pavedBoxes.some(b => x >= b.x0 - SQ && x <= b.x1 + SQ && y >= b.y0 - SQ && y <= b.y1 + SQ);
  // (a mapped street's carriageway and walks are held to 1/2 in wherever the mesh draws them: its running grade is read
  // along its whole length, and at 6 in road-5 at 1023 21st Ave N ran at 17.9% where the plan has 10.6%)
  const roadBoxes = roadRings.filter(r => r.length >= 3).map(ring => {
    let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
    for (const v of ring) { a = Math.min(a, v[0]!); b = Math.max(b, v[0]!); c = Math.min(c, v[1]!); d = Math.max(d, v[1]!); }
    return { ring, x0: a, x1: b, y0: c, y1: d };
  });
  const onRoad = (x: number, y: number): boolean => roadBoxes.some(b => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1 && inRing(x, y, b.ring));
  const fine = (x: number, y: number): boolean => propertyFine(x, y) || (roadBoxes.length > 0 && onRoad(x, y));
  const propertyFine = (x: number, y: number): boolean => {
    if (parcel.length < 3) return true;
    if (x < px0 - margin || x > px1 + margin || y < py0 - margin || y > py1 + margin) return false;
    if (!sqFine) return exactFine(x, y);
    const i = Math.floor((x - gx0) / SQ), j = Math.floor((y - gy0) / SQ), k = j * GW + i;
    let f = sqFine[k]!;
    if (f < 0) {
      const cx = gx0 + (i + 0.5) * SQ, cy = gy0 + (j + 0.5) * SQ, d = edgeDist(cx, cy);
      // 1: every point of the square is on the property; 0: none is; 2: the square is worked out point by point
      // (between 10 ft and 33 ft off it, a square no paving reaches is off the property)
      f = d < near - HALF_DIAG || (d > HALF_DIAG && inRing(cx, cy, parcel)) ? 1 : d > margin + HALF_DIAG && !inRing(cx, cy, parcel) ? 0
        : d > near + HALF_DIAG && !inRing(cx, cy, parcel) && !pavedNear(cx, cy) ? 0 : 2;
      sqFine[k] = f;
    }
    return f === 2 ? exactFine(x, y) : f === 1;
  };
  const lineFinishes: GroundRegions['lineFinishes'] = lines.map(l => !l.owner ? null
    : l.owner.startsWith('plinth:') ? (q: GroundPlan) => q.plinth : (q: GroundPlan) => q.wall);
  return { regions, lines, window: w, fine, drawn, finishes, lineFinishes };
}

/**
 * The same regions and lines with each finish read from another look's plan: what one plan looks like in Review and in
 * the rendering differs only in its finishes (a lawn's colour, a street's material), so the second look keeps the
 * regions, and the mesh cut from them, as they are. Null where the other look would not draw a region as the same
 * kind of ground; that look then cuts its own regions.
 */
export function refinish(cut: GroundRegions, plan: GroundPlan): GroundRegions | null {
  const regions: GroundRegion[] = [];
  for (const [i, r] of cut.regions.entries()) {
    const f = cut.finishes[i]!(plan);
    if (!f) return null;
    regions.push({ ...r, owner: f.owner, slot: f.slot, color: f.color });
  }
  const lines = cut.lines.map((l, i) => { const f = cut.lineFinishes[i]?.(plan); return f ? { ...l, slot: f.slot, color: f.color } : l; });
  return { ...cut, regions, lines };
}

/**
 * A mesh cut for one look, in another look's finishes: each part (every top of one owner and slot, or every face of
 * one) takes the finish its regions, lines or open ground have in the other look. The positions, the heights and
 * everything read from the mesh are shared. Null where two regions that were one part take different finishes in the
 * other look: that look then cuts its own mesh.
 */
export function relook(mesh: GroundMesh, regions: GroundRegion[], lines: GroundLine[], open: GroundFinish,
  again: Pick<GroundRegions, 'regions' | 'lines'>, openAgain: GroundFinish): GroundMesh | null {
  const to = new Map<string, GroundFinish>();
  let clash = false;
  const add = (a: { owner: string; slot: string }, b: GroundFinish) => {
    const k = `${a.owner}|${a.slot}`, had = to.get(k);
    if (had && (had.owner !== b.owner || had.slot !== b.slot || had.color.join() !== b.color.join())) clash = true;
    to.set(k, b);
  };
  add(open, openAgain);
  regions.forEach((r, i) => {
    const b = again.regions[i]!;
    add(r, b);
    if (r.face && b.face) add(r.face, b.face);
  });
  lines.forEach((l, i) => { const b = again.lines[i]!; if (l.owner && l.slot && b.owner && b.slot) add({ owner: l.owner, slot: l.slot }, { owner: b.owner, slot: b.slot, color: b.color ?? l.color ?? [] }); });
  if (clash) return null;
  const groups: GroundMesh['groups'] = [];
  for (const g of mesh.groups) {
    const b = to.get(`${g.owner}|${g.slot}`);
    if (!b) return null;
    groups.push({ ...g, owner: b.owner, slot: b.slot, color: b.color });
  }
  return { ...mesh, groups };
}

/**
 * A key of everything in a plan that decides where the regions and lines of the ground lie (outlines, which polygons
 * are drawn and as what kind of ground, walks, cut-outs, curbs) and nothing that only decides what they look like. Two
 * looks of one plan with the same key cut the same mesh: the scene builds it once and gives each look its own finishes
 * (refinish). The regions also depend on the plan's data and its grade, which the scene keys by already.
 */
export function groundShapeKey(data: MassingData, plan: GroundPlan): string {
  // FNV-1a over the numbers (to a micron) and the strings, in order
  let h1 = 0x811c9dc5, h2 = 0x01000193, n = 0;
  const num = (v: number) => { const k = Math.round(v * 1e6); h1 = Math.imul(h1 ^ (k | 0), 16777619); h2 = Math.imul(h2 ^ ((k / 4294967296) | 0) ^ n, 2246822519); n++; };
  const str = (s: string) => { num(s.length); for (let i = 0; i < s.length; i++) num(s.charCodeAt(i) / 1e6); };
  const rings = (rs: ReadonlyArray<ReadonlyArray<ReadonlyArray<number>>>) => { num(rs.length); for (const r of rs) { num(r.length); for (const p of r) { num(p[0] ?? 0); num(p[1] ?? 0); } } };
  num(plan.inferredStreets ? plan.inferredStreets.polygons.length : -1);
  for (const p of plan.inferredStreets?.polygons ?? []) rings(p);
  num(plan.neighbourLawn ? 1 : 0); num(plan.lotLawn ? 1 : 0); num(plan.padBends ? 1 : 0);
  for (const p of data.polygons) {
    if (p.building || plan.court.pieces.has(p) || (p.polygon[0]?.length ?? 0) < 3) { num(-1); continue; }
    const f = plan.polygon(p);
    num(f ? (f.grass ? 1 : 2) : 0);
    if (f) str(f.owner);
  }
  num(plan.roads?.length ?? 0);
  for (const r of plan.roads ?? []) { str(r.owner); rings([r.path]); }
  num(plan.aprons?.length ?? 0);
  for (const a of plan.aprons ?? []) { str(a.owner); rings(a.rings); }
  num(plan.court.outlines.length);
  for (const o of plan.court.outlines) rings(o);
  num(plan.walks.length);
  for (const w of plan.walks) { str(w.owner); num(w.widthM); num(w.strip ? 1 : 0); rings([w.path]); }
  num(plan.cutOut.length);
  for (const c of plan.cutOut) { str(c.owner); num(c.fill ? 1 : 0); rings(c.polygon); }
  num(plan.curbs.length);
  for (const c of plan.curbs) { str(c.owner); rings([c.path]); num(c.paving.length); for (const q of c.paving) rings(q); }
  return `${(h1 >>> 0).toString(36)}.${(h2 >>> 0).toString(36)}.${n}`;
}

/** how far to each side of a pad's bend the plan's step is looked for: 1 ft; and the least step that is one: 2 in */
const BEND_SEARCH_M = 0.3;
const BEND_STEP_M = 0.05;
/** that search halves the 2 ft four times, to 1 1/2 in, where a 3:1 slope makes 1/2 in: enough to tell a 2 in step
 *  (halved seven times it read 3 more points of the plan at each, 7,000 reads at 4701 Bowfield Dr) */
const BEND_HALVINGS = 4;
/** and is made at every fourth point round the ring (3 ft 4 in), and between two of those only where they differ */
const BEND_COARSE = 4;
/** how far to each side of a wall piece the plan's own step is looked for: half a metre (20 in), where the grading's
 *  wall scan read the two grades it found the wall between */
const WALL_SEARCH_M = 0.5;
/** a step this near a line traced before is that line: 2 in */
const WALL_SAME_M = 0.05;
/** a wall's step this near the edge of a finish lies on that edge, which carries it: 1/2 in (the plan's step is drawn in
 *  1 cm squares, so beside an outline it falls either side of it by up to 3/8 in) */
const WALL_ON_EDGE_M = 0.0127;
/** the step is traced this far at a time: 10 in */
const TRACE_STEP_M = 0.25;
/** looked for square to the way it runs, this far each side of the point ahead: 6 in (a turn of up to 30 degrees) */
const TRACE_BAND_M = 0.15;
/** and round a circle of 10 in about the last point found, at this many places, where the step turns more than that */
const TRACE_RING = 24;
/** while the plan steps at least this much: 4 in */
const TRACE_MIN_M = 0.1;
/** while within this distance of a wall piece the scene draws: 2 ft 6 in; past that, for 25 ft more at most */
const TRACE_NEAR_M = 0.75;
const TRACE_PAST_M = 7.6;
/** the plan's step is found to this: 2 mm */
const STEP_WITHIN_M = 0.002;
/** a traced line keeps no point within this distance of the straight line past it: 3/16 in */
const SIMPLIFY_M = 0.0048;
/** a line that ends on an outline runs on past it this far: 1 in */
const PAST_OUTLINE_M = 0.0254;
/** a stretch is on the step where the plan steps within this distance of it, square to it: 2 in */
const ALONG_BAND_M = 0.05;
/** at most this many steps in one direction (a guard: 500 ft) */
const TRACE_MAX = 600;
/** the line between two points found on the step is put on the step to 1/16 in: the step is looked for again square to
 *  the middle of each stretch, and where it lies further off than that a point is put in, down to stretches of 1/2 in */
const TRACE_TOL_M = 0.0095;
const TRACE_MIN_CHORD_M = 0.05;
const TRACE_DEPTH = 10;

/**
 * The lines the mesh is cut on for the plan's retaining walls, each on the plan's own step. A wall piece from the
 * grading lies on the edge between two 1 m squares whose middles differ by more than a 3:1 slope allows, so the plan's
 * step (the edge of a lot's grade, a drive's ramp, a tie-in's reach) is anywhere from the piece to 20 in off it. So the
 * step is found on the plan across each piece, and from there traced along the plan itself both ways, every 10 in, with a
 * point put in wherever the step leaves the straight line between two points found by more than 1/16 in: the line is
 * the plan's step, not a line near it. (Before, points found across the pieces were joined and snapped to points
 * found within 1 1/4 in, and the line ran up to 1/2 in off the step: ground between the two was drawn on the far side's
 * grade, up to 57 in off the plan at 4701 Bowfield Dr.)
 *
 * A step is traced once: a piece whose step lies within 2 in of a line traced already adds nothing, and a trace that
 * comes within 2 in of another line joins it there and stops. A trace runs on while the plan steps 4 in or more, and
 * while it is within 2 ft 6 in of a wall piece the scene draws (8 in or more), and 25 ft past that at most. Where the
 * step lies on the outline of a finish (within 1/16 in), the outline carries it, and no line is drawn there: the line
 * stops on the outline. A piece across which the plan does not step at all (a slope, not a step: the grading's scan
 * reads the plan only at the middles of the squares) gives no line and is listed in `unstepped`.
 */
export function wallLines(grade: Pick<Grade, 'walls' | 'terrain'>, look: { slot: string; color: readonly number[] },
  onEdge?: ((x: number, y: number) => boolean) & { nearest?: (x: number, y: number) => number[] | null }): GroundLine[] & { unstepped: string[]; traced: number } {
  const out: GroundLine[] = [];
  const { traced, unstepped, traces } = tracedSteps(grade);
  for (const { owner, path } of traced) {
    // the stretches the outline of a finish does not carry are the lines; each ends on the outline where it meets it.
    // (a stretch off the outline shorter than 2 in between two points on it is the outline's: the plan's step is drawn
    // in 1 cm squares, and beside an outline it falls either side of it by up to 3/8 in)
    const on = path.map(q => !!onEdge?.(q[0]!, q[1]!));
    for (let k = 0; k < path.length;) {
      if (on[k]) { k++; continue; }
      let e = k, len = 0;
      while (e + 1 < path.length && !on[e + 1]) { len += Math.hypot(path[e + 1]![0]! - path[e]![0]!, path[e + 1]![1]! - path[e]![1]!); e++; }
      const bounded = k > 0 && e + 1 < path.length;
      if (bounded && len < WALL_SAME_M) for (let q = k; q <= e; q++) on[q] = true;
      k = e + 1;
    }
    let run: number[][] = [];
    const flush = () => {
      const r = run.filter((q, n) => !n || Math.hypot(q[0]! - run[n - 1]![0]!, q[1]! - run[n - 1]![1]!) > 1e-4);
      if (r.length > 1) out.push({ kind: 'wall', path: r, owner, ...look });
      run = [];
    };
    // (where a line ends on an outline it runs on 1 in past it: two outlines a fraction of an inch apart, the parcel's
    // and a lot's, leave a thread of ground between them that the plan's step crosses, and a line stopped on the
    // nearer one left the thread to slope from one side of the step to the other, at 4701 Bowfield Dr. Past the
    // outline the plan does not step across the line, and its two sides are one height.)
    const past = (e: number[], from: number[]): number[] => {
      const dx = e[0]! - from[0]!, dy = e[1]! - from[1]!, l = Math.hypot(dx, dy);
      return l > 1e-6 ? [e[0]! + dx / l * PAST_OUTLINE_M, e[1]! + dy / l * PAST_OUTLINE_M] : e;
    };
    // (and the stretches the outline carries are face lines: they cut nothing, and the face the outline draws there is
    // the wall's. Drawn in the lower side's finish, the step along the parcel's line at 4701 Bowfield Dr stood as a lawn
    // 7 ft high where the wall's face turned onto it.)
    let carried: number[][] = [];
    const flushCarried = () => {
      const r = carried.filter((q, n) => !n || Math.hypot(q[0]! - carried[n - 1]![0]!, q[1]! - carried[n - 1]![1]!) > 1e-4);
      if (r.length > 1) out.push({ kind: 'face', path: r, owner, ...look });
      carried = [];
    };
    for (let k = 0; k < path.length; k++) {
      const q = path[k]!;
      if (!on[k]) {
        flushCarried();
        if (!run.length && k > 0) { const e = onEdge?.nearest?.(path[k - 1]![0]!, path[k - 1]![1]!) ?? path[k - 1]!; run.push(past(e, q), e); }
        run.push(q);
      } else {
        const e = onEdge?.nearest?.(q[0]!, q[1]!) ?? q;
        if (onEdge) carried.push(e);
        if (run.length) { run.push(e, past(e, run[run.length - 1]!)); flush(); }
      }
    }
    flush();
    flushCarried();
  }
  return Object.assign(out, { unstepped, traced: traces });
}

/** Where the plan steps at a pad's bend, by grade, pad, distance and point (groundRegions). */
const bendsByGrade = new WeakMap<object, Map<string, Int8Array>>();

/** The plan's steps along its walls, traced (wallLines), by grade: they are the grading plan's own, so a model built
 *  again on the same grade (the other look, a redraw) takes them as they were traced. */
const tracedByGrade = new WeakMap<object, { walls: unknown; result: ReturnType<typeof traceSteps> }>();
function tracedSteps(grade: Pick<Grade, 'walls' | 'terrain'>): ReturnType<typeof traceSteps> {
  const key = grade.terrain as object, hit = tracedByGrade.get(key);
  if (hit && hit.walls === grade.walls) return hit.result;
  const result = traceSteps(grade);
  tracedByGrade.set(key, { walls: grade.walls, result });
  return result;
}

function traceSteps(grade: Pick<Grade, 'walls' | 'terrain'>): { traced: Array<{ owner: string; path: number[][] }>; unstepped: string[]; traces: number } {
  const terrain = grade.terrain;
  // (to 2 mm: the plan keeps its readings in 1 cm squares, and halving finer than that only reads new squares)
  const stepOn = (ax: number, ay: number, bx: number, by: number) => planStep(terrain, ax, ay, bx, by, Math.max(3, Math.ceil(Math.log2(Math.hypot(bx - ax, by - ay) / STEP_WITHIN_M))));
  const traced: Array<{ owner: string; path: number[][] }> = [], unstepped: string[] = [];
  const walls = (grade.walls ?? []).map((w, i) => ({ w, i })).filter(({ w }) => w.path.length >= 2 && w.topM - w.bottomM >= 0.2);
  // the wall pieces the scene draws, by 1 m square, to tell how far a point is from the nearest
  const pieces: number[] = [], pieceAt = new Map<string, number[]>();
  for (const { w } of walls) for (let s = 1; s < w.path.length; s++) {
    const a = w.path[s - 1]!, b = w.path[s]!, k = pieces.length;
    pieces.push(a[0], a[1], b[0], b[1]);
    const r = TRACE_NEAR_M;
    for (let gx = Math.floor(Math.min(a[0], b[0]) - r); gx <= Math.floor(Math.max(a[0], b[0]) + r); gx++)
      for (let gy = Math.floor(Math.min(a[1], b[1]) - r); gy <= Math.floor(Math.max(a[1], b[1]) + r); gy++) {
        const key = `${gx},${gy}`, list = pieceAt.get(key);
        if (list) list.push(k); else pieceAt.set(key, [k]);
      }
  }
  const nearPiece = (x: number, y: number): boolean => {
    for (const k of pieceAt.get(`${Math.floor(x)},${Math.floor(y)}`) ?? []) if (segDist(x, y, pieces[k]!, pieces[k + 1]!, pieces[k + 2]!, pieces[k + 3]!) < TRACE_NEAR_M) return true;
    return false;
  };
  // every stretch traced so far (drawn or carried by an outline), by 1 m square: trace, order within it, its two ends
  const segs: number[] = [], segTrace: number[] = [], segOrder: number[] = [], segAt = new Map<string, number[]>();
  const addSeg = (a: number[], b: number[], trace: number, order: number) => {
    const k = segTrace.length;
    segs.push(a[0]!, a[1]!, b[0]!, b[1]!); segTrace.push(trace); segOrder.push(order);
    const m = WALL_SAME_M;
    for (let gx = Math.floor(Math.min(a[0]!, b[0]!) - m); gx <= Math.floor(Math.max(a[0]!, b[0]!) + m); gx++)
      for (let gy = Math.floor(Math.min(a[1]!, b[1]!) - m); gy <= Math.floor(Math.max(a[1]!, b[1]!) + m); gy++) {
        const key = `${gx},${gy}`, list = segAt.get(key);
        if (list) list.push(k); else segAt.set(key, [k]);
      }
  };
  /** the stretch traced before within 2 in of a point (not the last few of the trace in hand), or -1 */
  const nearSeg = (x: number, y: number, trace: number, order: number): number => {
    let best = -1, bd = WALL_SAME_M;
    for (const k of segAt.get(`${Math.floor(x)},${Math.floor(y)}`) ?? []) {
      if (segTrace[k] === trace && Math.abs(segOrder[k]! - order) < 4) continue;
      const d = segDist(x, y, segs[k * 4]!, segs[k * 4 + 1]!, segs[k * 4 + 2]!, segs[k * 4 + 3]!);
      if (d < bd) { bd = d; best = k; }
    }
    return best;
  };
  /** the point of stretch k nearest a point: one of its ends where that is within 1/4 in */
  const onSeg = (k: number, x: number, y: number): number[] => {
    const ax = segs[k * 4]!, ay = segs[k * 4 + 1]!, bx = segs[k * 4 + 2]!, by = segs[k * 4 + 3]!, dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)), l = Math.sqrt(l2);
    return t * l < 0.006 ? [ax, ay] : (1 - t) * l < 0.006 ? [bx, by] : [ax + dx * t, ay + dy * t];
  };
  /** The next point on the step from p, going on along d: square to d 10 in ahead, or, where the step turns more than
   *  that allows, where it crosses a circle of 10 in about p, the crossing furthest along d. */
  /** whether the plan steps all along from p to q: square to the stretch, 2 in each way (a fifth of its length, if less),
   *  at a quarter, half and three quarters of the way. (A step found 10 in ahead can be another step: across a channel 1 ft wide between two walls
   *  at 4701 Bowfield Dr, the trace ran from one wall's step to the other's, on no step, and the tops between stood on
   *  end.) */
  const along = (p: number[], q: number[], middle = false): boolean => {
    const dx = q[0]! - p[0]!, dy = q[1]! - p[1]!, len = Math.hypot(dx, dy) || 1, band = Math.min(ALONG_BAND_M, Math.max(0.006, 0.2 * len)), ux = -dy / len * band, uy = dx / len * band;
    for (const t of middle ? [0.5] : [0.25, 0.5, 0.75]) {
      const x = p[0]! + dx * t, y = p[1]! + dy * t;
      if (stepOn(x - ux, y - uy, x + ux, y + uy).jump < TRACE_MIN_M / 2) return false;
    }
    return true;
  };
  const ahead = (p: number[], dx: number, dy: number): number[] | null => {
    const x = p[0]! + dx * TRACE_STEP_M, y = p[1]! + dy * TRACE_STEP_M, nx = -dy * TRACE_BAND_M, ny = dx * TRACE_BAND_M;
    const f = stepOn(x - nx, y - ny, x + nx, y + ny);
    if (f.jump >= TRACE_MIN_M && along(p, [f.x, f.y], true)) return [f.x, f.y];
    // (round a sharp turn the stretch from p to the crossing 10 in off cuts the corner, off the step: the circle is drawn
    // again at 5 in and 2 1/2 in, where the stretch runs to the corner along the step)
    for (const rad of [TRACE_STEP_M, TRACE_STEP_M / 2, TRACE_STEP_M / 4]) {
      const found: Array<[number, number[]]> = [];
      const ring: number[] = [];
      for (let k = 0; k < TRACE_RING; k++) { const t = 2 * Math.PI * k / TRACE_RING; ring.push(terrain.heightAt(p[0]! + Math.cos(t) * rad, p[1]! + Math.sin(t) * rad)); }
      for (let k = 0; k < TRACE_RING; k++) {
        if (Math.abs(ring[k]! - ring[(k + 1) % TRACE_RING]!) < TRACE_MIN_M / 2) continue;
        const t0 = 2 * Math.PI * k / TRACE_RING, t1 = 2 * Math.PI * (k + 1) / TRACE_RING;
        const g = stepOn(p[0]! + Math.cos(t0) * rad, p[1]! + Math.sin(t0) * rad, p[0]! + Math.cos(t1) * rad, p[1]! + Math.sin(t1) * rad);
        if (g.jump < TRACE_MIN_M) continue;
        const dot = ((g.x - p[0]!) * dx + (g.y - p[1]!) * dy) / rad;
        if (dot > -0.5) found.push([dot, [g.x, g.y]]);
      }
      found.sort((a, b) => b[0] - a[0]);
      for (const [, q] of found) if (along(p, q)) return q;
    }
    return null;
  };
  /** the points between p and q that put the line on the step to 1/16 in, in order, into `into` */
  const bow = (p: number[], q: number[], into: number[][], depth: number): void => {
    const dx = q[0]! - p[0]!, dy = q[1]! - p[1]!, len = Math.hypot(dx, dy);
    if (depth >= TRACE_DEPTH || len < TRACE_MIN_CHORD_M) return;
    const band = Math.min(TRACE_BAND_M, Math.max(0.6 * len, 0.01)), mx = (p[0]! + q[0]!) / 2, my = (p[1]! + q[1]!) / 2, ux = -dy / len * band, uy = dx / len * band;
    const f = stepOn(mx - ux, my - uy, mx + ux, my + uy);
    if (f.jump < TRACE_MIN_M / 2 || Math.abs((f.x - mx) * dy - (f.y - my) * dx) / len <= TRACE_TOL_M) return;
    const m = [f.x, f.y];
    // (a step found there that is not the step from p and on to q is another one beside it: 4 in off at 4701 Bowfield Dr,
    // where a second step runs along the parcel line, and the line zigzagged between the two)
    // (looked for at the middle of each half only: the halves are checked again as they are halved in turn, and read at
    // their quarters too, the check cost two thirds of the trace's reads)
    if (!along(p, m, true) || !along(m, q, true)) return;
    bow(p, m, into, depth + 1); into.push(m); bow(m, q, into, depth + 1);
  };
  let traces = 0;
  /** The step traced from p one way: the points after p, in order. It stops where the step fades under 4 in, runs too far
   *  from the walls, or meets a line traced before (at that line's point). */
  const trace = (p0: number[], d0: number[], id: number, sign: number): number[][] => {
    const pts: number[][] = [];
    let p = p0, dx = d0[0]!, dy = d0[1]!, past = 0, order = 0;
    const add = (q: number[]): boolean => {
      const k = nearSeg(q[0]!, q[1]!, id, order);
      const r = k >= 0 ? onSeg(k, q[0]!, q[1]!) : q;
      addSeg(p, r, id, order); order += sign; pts.push(r);
      past = nearPiece(r[0]!, r[1]!) ? 0 : past + Math.hypot(r[0]! - p[0]!, r[1]! - p[1]!);
      p = r;
      return k < 0 && past <= TRACE_PAST_M;
    };
    for (let n = 0; n < TRACE_MAX; n++) {
      const q = ahead(p, dx, dy);
      if (!q) break;
      const onward = (q[0]! - p[0]!) * dx + (q[1]! - p[1]!) * dy, len = Math.hypot(q[0]! - p[0]!, q[1]! - p[1]!);
      if (len < TRACE_STEP_M / 6 || len > 2 * TRACE_STEP_M || onward < -0.5 * len) break;
      const between: number[][] = [], from = p;
      bow(p, q, between, 0);
      let go = true;
      for (const m of [...between, q]) if (!(go = add(m))) break;
      if (!go) break;
      dx = q[0]! - from[0]!; dy = q[1]! - from[1]!;
      const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    }
    return pts;
  };
  for (const { w, i } of walls) {
    const owner = `retaining:${i}`, min = 0.5 * (w.topM - w.bottomM);
    let stepped = false;
    for (let s = 1; s < w.path.length; s++) {
      const a = w.path[s - 1]!, b = w.path[s]!, len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1e-3) continue;
      const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len, nx = -uy * WALL_SEARCH_M, ny = ux * WALL_SEARCH_M;
      for (const t of [0.5, 0.1, 0.9]) {
        const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, f = stepOn(x - nx, y - ny, x + nx, y + ny);
        if (f.jump < min) continue;
        stepped = true;
        // (each of the three places looked at can find a step no trace has reached yet: a second step that branches off
        // the first near the piece, at 4701 Bowfield Dr where a step runs off a wall's at 45 degrees)
        if (nearSeg(f.x, f.y, -1, 0) >= 0) continue;
        const id = traces++, seed = [f.x, f.y];
        const fwd = trace(seed, [ux, uy], id, 1), back = trace(seed, [-ux, -uy], id, -1);
        // (points within 3/16 in of the straight line between their neighbours are left out: the plan's step is drawn in
        // 1 cm squares, and a line through every point found on it bends by a few degrees every few inches. The mesh cuts a
        // piece on the whole line of each stretch, so a stretch run on past a slight bend lay a hair from the next one,
        // and the sliver between stood on end: 1/2 in to 6 in slits at 4701 Bowfield Dr and 2400 W Heiman St.)
        traced.push({ owner, path: simplify([...back.reverse(), seed, ...fwd], SIMPLIFY_M) });
      }
    }
    if (!stepped) unstepped.push(owner);
  }
  return { traced, unstepped, traces };
}

/** A path with the points left out that lie within `tol` of the straight line kept past them (Douglas and Peucker). */
function simplify(path: number[][], tol: number): number[][] {
  if (path.length < 3) return path;
  const keep = new Uint8Array(path.length);
  keep[0] = 1; keep[path.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, path.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    let worst = -1, at = -1;
    for (let k = i + 1; k < j; k++) { const d = segDist(path[k]![0]!, path[k]![1]!, path[i]![0]!, path[i]![1]!, path[j]![0]!, path[j]![1]!); if (d > worst) { worst = d; at = k; } }
    if (worst > tol) { keep[at] = 1; stack.push([i, at], [at, j]); }
  }
  return path.filter((_, k) => keep[k]);
}

const segDist = (x: number, y: number, ax: number, ay: number, bx: number, by: number): number => {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
  return Math.hypot(x - ax - dx * t, y - ay - dy * t);
};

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
    const t0 = Math.atan2(a[1], a[0]);
    let t1 = Math.atan2(b[1], b[0]);
    // outward round a convex corner: the turn from one edge's normal to the next is the ring's own way round
    if (sgn > 0) { while (t1 < t0) t1 += 2 * Math.PI; } else { while (t1 > t0) t1 -= 2 * Math.PI; }
    const k = Math.max(1, Math.ceil(Math.abs(t1 - t0) / (Math.PI / 12)));
    for (let j = 0; j <= k; j++) { const t = t0 + (t1 - t0) * j / k; out.push([p[0]! + d * Math.cos(t), p[1]! + d * Math.sin(t)]); }
  }
  return out.filter((p, i, all) => !i || Math.hypot(p[0]! - all[i - 1]![0]!, p[1]! - all[i - 1]![1]!) > 1e-3);
}

/** Whether a point lies within `d` metres of any of the paths; `nearest` gives the nearest point of them within `d`. */
function nearPaths(paths: ReadonlyArray<ReadonlyArray<readonly number[]>>, d: number, only?: Set<number>): ((x: number, y: number) => boolean) & { nearest: (x: number, y: number) => number[] | null } {
  // (1 m squares keyed by a whole number under 2^30: a string key cost more than the tests it saves)
  const sqKey = (gx: number, gy: number): number => (gx + 16384) * 32768 + gy + 16384;
  const segs: number[] = [], at = new Map<number, number[]>();
  const seen = new Set<number>();
  for (const path of paths) for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!, k = segs.length;
    // the 1 m squares within reach of the segment, found along it (a long slanting outline's box holds thousands);
    // only those in `only`, where given
    const n = Math.max(1, Math.ceil(Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!) / 0.5)), r = d + 0.25;
    seen.clear();
    let added = false;
    for (let j = 0; j <= n; j++) {
      const x = a[0]! + (b[0]! - a[0]!) * j / n, y = a[1]! + (b[1]! - a[1]!) * j / n;
      for (let gx = Math.floor(x - r); gx <= Math.floor(x + r); gx++) for (let gy = Math.floor(y - r); gy <= Math.floor(y + r); gy++) {
        const key = sqKey(gx, gy);
        if (seen.has(key) || (only && !only.has(key))) continue;
        seen.add(key);
        if (!added) { segs.push(a[0]!, a[1]!, b[0]!, b[1]!); added = true; }
        const list = at.get(key);
        if (list) list.push(k); else at.set(key, [k]);
      }
    }
  }
  const near = (x: number, y: number): boolean => {
    for (const k of at.get(sqKey(Math.floor(x), Math.floor(y))) ?? []) {
      const ax = segs[k]!, ay = segs[k + 1]!, dx = segs[k + 2]! - ax, dy = segs[k + 3]! - ay, l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)), ex = x - ax - dx * t, ey = y - ay - dy * t;
      if (ex * ex + ey * ey < d * d) return true;
    }
    return false;
  };
  const nearest = (x: number, y: number): number[] | null => {
    let best: number[] | null = null, bd = d;
    for (const k of at.get(sqKey(Math.floor(x), Math.floor(y))) ?? []) {
      const ax = segs[k]!, ay = segs[k + 1]!, dx = segs[k + 2]! - ax, dy = segs[k + 3]! - ay, l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)), e = Math.hypot(x - ax - dx * t, y - ay - dy * t);
      // (a corner of the outline within 1/4 in is that corner, so the line meets the outline at a point it has)
      if (e < bd) { bd = e; best = t * Math.sqrt(l2) < 0.006 ? [ax, ay] : (1 - t) * Math.sqrt(l2) < 0.006 ? [ax + dx, ay + dy] : [ax + dx * t, ay + dy * t]; }
    }
    return best;
  };
  return Object.assign(near, { nearest });
}

/** The 1 m squares (nearPaths' keys) the points of the paths lie in. */
function squaresOf(paths: ReadonlyArray<ReadonlyArray<readonly number[]>>): Set<number> {
  const out = new Set<number>();
  for (const path of paths) for (const p of path) out.add((Math.floor(p[0]!) + 16384) * 32768 + Math.floor(p[1]!) + 16384);
  return out;
}
