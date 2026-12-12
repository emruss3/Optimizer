/**
 * The grading, measured (owner, 12-07: "Should we add an entire cut/fill module/view that shows this so that we know
 * what's happening and that it's actually working correctly?"). Everything here is read off the finished surface the
 * 3D draws (render3d/terrain gradeMassingSite) against the existing terrain model, so the numbers and the picture are one
 * thing; the engine's own figures (fn_sf_v1_plan_core grading) sit beside them for reconciliation.
 */
import { extent } from './extent';
import { drivewayCentreline, pathLengthFt, pathLengthM } from './driveAccess';
import { conceptCourt, gradedEarthwork, gradedPaving, gradingWorkPolygons, holesOfPolygon, type Grade, type GradeWall, type Terrain } from './terrain';
import { earthworkTakeoff, type Earthwork } from './streetProfileReport';
import { STREET_STANDARDS } from './streetDesign';
import { DRIVE_LIMIT_PCT, driveOverLimit } from './driveLimit';

const FT = 0.3048;

type Ring = Array<[number, number]>;
export interface GradingInput {
  existing: Pick<Terrain, 'heightAt' | 'zeroFt'>;
  grade: Pick<Grade, 'terrain' | 'pads' | 'padList' | 'profiles' | 'walls' | 'balance' | 'frontage' | 'pavementHeightAt' | 'entries' | 'finishedWalks' | 'frontageWalkGaps'> & Partial<Pick<Grade, 'grading' | 'parcelLineTies'>>;
  polygons: ReadonlyArray<{ id?: string; kind?: string; building?: unknown; structured?: unknown; polygon: number[][][] }>;
  /** A subdivision with only one placed house still has multiple lots. */
  lotCount?: number;
  /** walk ribbons: street sidewalks and walks around buildings (local metres) */
  walks?: ReadonlyArray<{ id?: string; path: number[][]; widthM: number }>;
  /** the engine's finished pad elevations, feet, by building id */
  enginePadFt?: Readonly<Record<string, number>>;
  engine?: EngineGradingSummary | null;
  name?: (id: string) => string;
  /** $ per CY of earthwork and per SF of retaining-wall face (the site cost set's rates). A plan with no walls has no
   *  wall line in its budget, so the wall rate may be missing: the earthwork is priced all the same. */
  rates?: { excavationCy: number; wallFaceSf?: number; borrowCy?: number; haulLoad?: number; haulCyPerLoad?: number };
  /** the property line, local metres: the limit of grading */
  site?: number[][];
}

/** The engine's grading totals as the plan reports them. */
export interface EngineGradingSummary {
  cutCy: number | null; fillCy: number | null; netCy: number | null;
  maxCutFt: number | null; maxFillFt: number | null; wallCount: number | null; gradedAc: number | null;
}

export interface GradingCheck { id: string; label: string; value: string; limit: string; pass: boolean; notEvaluated?: boolean; detail?: string | undefined }
export interface DriveProfile { id: string; label: string; lengthFt: number; riseFt: number; maxGradePct: number; basis?: 'mapped-frontage' | 'parcel-line' | 'axis-study'; worstFromFt?: number; worstToFt?: number; stations: Array<{ ft: number; existingFt: number; finishedFt: number }>; from?: [number, number]; to?: [number, number] }
export interface WalkReading {
  id: string;
  maxRunningPct: number;
  maxCrossPct: number;
  steps: number;
  /** true when the walk is too short or too narrow to measure (not a clean 0% / 0 steps) */
  notMeasured?: boolean;
  worstCrossAt?: [number, number];
  stepsAt?: Array<[number, number]>;
}
export interface PadReading { id: string; label: string; engineFt: number | null; modelFt: number; existingLowFt: number; existingHighFt: number; cutFt: number; fillFt: number }
/** A floor cut into the ground with nothing drawn to hold the bank: the finished ground stands `bankFt` above the floor
 *  `runFt` from the wall, more than the tie-in slope takes up in that run, and no retaining wall is listed there. */
export interface PadBank { id: string; label: string; bankFt: number; runFt: number; at: [number, number] }

export interface GradingReport {
  /** finished minus existing on a regular grid, metres (NaN outside the work) */
  map: { x0: number; y0: number; cellM: number; nx: number; ny: number; depthM: Float32Array; existingFt: Float32Array; finishedFt: Float32Array };
  /** slope arrows on the streets: where, which way down, and the grade */
  streetArrows: Array<{ at: [number, number]; down: [number, number]; pct: number }>;
  earthwork: Earthwork;
  pavingDatumShiftFt?: number;
  courtSlopePct?: number;
  pads: PadReading[];
  /** the floors below the ground beside them with no wall to hold it (GP-5), the deepest first */
  padBanks: PadBank[];
  drives: DriveProfile[];
  walks: WalkReading[];
  /** every wall piece, as drawn (the map) */
  walls: Array<GradeWall & { cost: number | null; engineering: boolean }>;
  /** the walls, pieces of one wall together: what is listed, priced and checked */
  wallGroups: Array<{ id: string; source: 'engine' | 'step'; height_ft: number; length_ft: number; face_sf: number; cost: number | null; engineering: boolean; at?: [number, number]; topFt?: number; bottomFt?: number }>;
  tieIn: { maxSlopePct: number; steepShare: number; steepAt?: Array<[number, number]> };
  streets: Array<{ id: string; maxGradePct: number }>;
  checks: GradingCheck[];
  reconciliation: Array<{ label: string; engine: string; model: string; agrees: boolean | null }>;
  costs: { earthwork: number | null; walls: number | null };
  /** the plan drawn over the map: buildings, paving and the rest */
  outlines: Array<{ id?: string; kind: 'building' | 'paved' | 'other'; ring: Ring; holes?: Ring[] }>;
  /** the property line and its area, and the disturbed ground of the earthwork takeoff by where it lies: on the
   *  property (never more than the property), in the street right-of-way the plan builds in, and off the property */
  site?: { ring: Ring; acres: number; onsiteAcres: number; rightOfWayAcres: number; offsiteAcres: number };
  /** the open ground raised or lowered to use the cut on the site before hauling */
  balance?: { offsetFt: number; netBeforeCy: number; capped: boolean };
}

/** The earth moved on the graded surface: the one takeoff the Grading view and the proforma both use (render3d/terrain). */
export { gradedEarthwork };

/** Price the measured cut, imported fill and whole truckloads of surplus at the pro forma's rates. */
export function earthworkCost({ cutCy, fillCy }: Pick<Earthwork, 'cutCy' | 'fillCy'>, rates: GradingInput['rates']): number | null {
  if (!rates) return null;
  if (rates.borrowCy == null && rates.haulLoad == null) return Math.round(Math.max(cutCy, fillCy) * rates.excavationCy);
  const excavation = cutCy * rates.excavationCy;
  const borrow = Math.max(0, fillCy - cutCy) * (rates.borrowCy ?? 0);
  const loads = rates.haulCyPerLoad != null && rates.haulCyPerLoad > 0
    ? Math.ceil(Math.max(0, cutCy - fillCy) / rates.haulCyPerLoad) : 0;
  const haul = loads * (rates.haulLoad ?? 0);
  // The pro forma rounds each budget line to whole dollars before adding them.
  return Math.round(excavation) + Math.round(borrow) + Math.round(haul);
}

const SQFT_PER_ACRE = 43560;
type SitePolygon = { id?: string; kind?: string; building?: unknown; structured?: unknown; polygon: number[][][] };

/**
 * That takeoff with the property line (site audit 12-10, GP-3: 1023 21st Ave N read "Disturbed 4.65 ac of 2.88 ac
 * site", and the sod and the grading permit were priced on all 202,554 sq ft). Cut and fill are gradedEarthwork's, to
 * the yard; the disturbed ground is also told apart: on the property, in the street right-of-way the plan builds in
 * (its own streets, alleys and roads with the walk and strip behind the curb: a street running out to the public road
 * is built there), and off the property, which is a grading defect and is reported as one.
 *
 * It is here because terrain.ts, where gradedEarthwork lives, is held for the ground mesh. When that file is free,
 * gradedEarthwork can take the property line itself and this can go.
 */
export function gradedEarthworkOnSite(existing: Pick<Terrain, 'heightAt'>, finished: Pick<Terrain, 'heightAt'>,
  polygons: ReadonlyArray<SitePolygon>, grade: Pick<Grade, 'frontage' | 'pavementHeightAt'> | undefined,
  site: ReadonlyArray<ReadonlyArray<number>> | null | undefined): Earthwork {
  const ring = (site ?? []).map(q => [q[0] ?? 0, q[1] ?? 0] as [number, number]);
  if (ring.length < 3) return gradedEarthwork(existing, finished, polygons, grade);
  const work = gradingWorkPolygons(polygons, grade).filter(p => (p.polygon[0]?.length ?? 0) >= 3);
  const sections = work.filter(gradedPaving).map(p => ({ ring: ringOf(p), depthM: STREET_STANDARDS.pavementSectionM, holes: holesOfPolygon(p) }));
  const streets = work.filter(p => !p.building && STREET_KINDS.includes(p.kind ?? ''));
  const built = polygons.filter(p => !p.building && STREET_KINDS.includes(p.kind ?? '')).map(ringOf).filter(r => r.length >= 3);
  const verge = STREET_STANDARDS.verge.widthM + 0.5;
  return earthworkTakeoff(existing, finished, work.map(ringOf), streets.map(ringOf), undefined, undefined, undefined, sections, streets.map(holesOfPolygon),
    { ring, rightOfWay: (x, y) => built.some(r => inside(x, y, r) || edgeDistance(x, y, r) <= verge) });
}

/** The ground the site work is priced on (GP-3). `permitSf`: what the plan really disturbs where it may, the property
 *  and the street right-of-way it builds in, for the grading permit. `plantedSf`: the disturbed ground on the property,
 *  which is what gets sod. Ground graded off the property is in neither: it is a defect the Grading tab reports, not a
 *  quantity to buy. Without a property line both are the whole disturbed area, as before. */
export function disturbedForPricing(earthwork: Earthwork): { permitSf: number; plantedSf: number } {
  const d = earthwork.disturbedSf;
  if (!d) { const all = Math.round(earthwork.disturbedAcres * SQFT_PER_ACRE); return { permitSf: all, plantedSf: all }; }
  return { permitSf: d.property + d.rightOfWay, plantedSf: d.property };
}

const inside = (x: number, y: number, r: Ring) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i]!, [xj, yj] = r[j]!;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const edgeDistance = (x: number, y: number, r: Ring) => {
  let best = Infinity;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[j]!, b = r[i]!, dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2));
    best = Math.min(best, Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t));
  }
  return best;
};
const ringOf = (p: { polygon: number[][][] }): Ring => (p.polygon[0] ?? []).map(v => [v[0] ?? 0, v[1] ?? 0] as [number, number]);
const round1 = (v: number) => Math.round(v * 10) / 10;
const STREET_KINDS = ['street', 'alley', 'road'];
/** The shortest step the grader holds with a wall (terrain gradeSite, minWallM): under it the ground is sloped. */
const MIN_WALL_M = 0.25;
/** The first `show` of a list by name, and how many more. */
const listed = (items: string[], show: number) => items.slice(0, show).join(', ') + (items.length > show ? `, and ${items.length - show} more` : '');
const PAVED = new Set(['street', 'alley', 'road', 'driveway', 'drive', 'walk', 'parking', 'parking-aisle', 'parking-bay', 'circulation']);

/**
 * One walk reading for the Grading tab and the 3D Grade evidence panel (GP-7 / 3D-7).
 * Running grade along the centreline, cross-slope across the width, and steps (a jump of
 * 10 cm or more in half a metre). Both screens call this so they list the same numbers.
 */
export function measureWalkReading(
  id: string,
  path: ReadonlyArray<readonly number[]>,
  widthM: number,
  heightAt: (x: number, y: number) => number,
): WalkReading | null {
  const pts = path.map(q => [q[0] ?? 0, q[1] ?? 0] as [number, number]);
  if (pts.length < 2 || !(widthM > 0.6)) return null;
  let run = 0, cross = 0, steps = 0, worstCrossAt: [number, number] | undefined;
  const stepsAt: Array<[number, number]> = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!, b = pts[i]!, dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
    if (len < 0.5) continue;
    const ux = dx / len, uy = dy / len, half = widthM / 2 - 0.1;
    let prev: number | null = null;
    for (let t = 0; t <= len + 1e-6; t += 0.5) {
      const x = a[0] + ux * t, y = a[1] + uy * t, z = heightAt(x, y);
      if (prev != null) {
        const dz = Math.abs(z - prev);
        if (dz >= 0.1) { steps++; if (stepsAt.length < 8) stepsAt.push([x, y]); }
        else run = Math.max(run, dz / 0.5);
      }
      prev = z;
      const zl = heightAt(x - uy * half, y + ux * half), zr = heightAt(x + uy * half, y - ux * half);
      // across the walk, away from a bend (at a sharp corner the line across lands on the street, not the walk)
      if (t < widthM || t > len - widthM) continue;
      const c = Math.abs(zl - zr) / (2 * half);
      if (c > cross) { cross = c; worstCrossAt = [x, y]; }
    }
  }
  return {
    id,
    maxRunningPct: round1(run * 100),
    maxCrossPct: round1(cross * 100),
    steps,
    ...(worstCrossAt ? { worstCrossAt } : {}),
    ...(stepsAt.length ? { stepsAt } : {}),
  };
}

/** The Grade evidence panel's walk list: the same measure as the Grading tab, on each finished walk. */
export function walkReadingFromFinished(walk: {
  id: string;
  widthM: number;
  stations: ReadonlyArray<{ at: readonly [number, number]; z: number }>;
  heightAt: (x: number, y: number) => number | null;
}): WalkReading {
  const path = walk.stations.map(s => s.at);
  const heightAt = (x: number, y: number) => {
    const z = walk.heightAt(x, y);
    if (z != null) return z;
    // off the slab: the nearest station (the measure still needs a height)
    let best = Infinity, pick = walk.stations[0]!.z;
    for (const s of walk.stations) {
      const d = Math.hypot(x - s.at[0], y - s.at[1]);
      if (d < best) { best = d; pick = s.z; }
    }
    return pick;
  };
  return measureWalkReading(walk.id, path, walk.widthM, heightAt)
    ?? { id: walk.id, maxRunningPct: 0, maxCrossPct: 0, steps: 0, notMeasured: true };
}

/** Plain words for a walk reading on the Grade evidence panel (and any other screen). */
export function walkReadingLine(reading: WalkReading): string {
  if (reading.notMeasured) return 'not measured';
  return `${reading.maxRunningPct.toFixed(1)}% running · ${reading.maxCrossPct.toFixed(1)}% cross · ${reading.steps === 0 ? 'no modeled steps' : `${reading.steps} modeled steps`}`;
}

export function gradingReport(input: GradingInput): GradingReport {
  const std = STREET_STANDARDS;
  const finished = input.grade.terrain, existing = input.existing;
  const fz = (x: number, y: number) => finished.heightAt(x, y), ez = (x: number, y: number) => existing.heightAt(x, y);
  const toFt = (m: number) => existing.zeroFt + m / FT;
  const name = input.name ?? ((id: string) => id);
  const work = gradingWorkPolygons(input.polygons, input.grade).filter(p => (p.polygon[0]?.length ?? 0) >= 3);
  const rings = work.map(ringOf);
  const buildings = work.filter(p => p.building).map(p => ({ id: String(p.id ?? ''), ring: ringOf(p) }));
  // a garage inside a building is a structure on its pad, not paving (terrain: gradedPaving)
  const paved = work.filter(p => !p.building && !p.structured && PAVED.has(p.kind ?? '')).map(p => ({ ring: ringOf(p), holes: holesOfPolygon(p) }));
  const pts = rings.flat();
  const reach = std.tieInReachM;

  // the cut/fill map: finished minus existing over the work and its tie-in reach, at most ~160k cells
  const [px0, px1] = extent(pts.map(p => p[0])), [py0, py1] = extent(pts.map(p => p[1]));
  const x0 = pts.length ? px0 - reach : 0, x1 = pts.length ? px1 + reach : 0;
  const y0 = pts.length ? py0 - reach : 0, y1 = pts.length ? py1 + reach : 0;
  const cellM = Math.max(2, Math.sqrt(((x1 - x0) * (y1 - y0)) / 160_000));
  const nx = Math.max(1, Math.ceil((x1 - x0) / cellM)), ny = Math.max(1, Math.ceil((y1 - y0) / cellM));
  const depthM = new Float32Array(nx * ny), existingFt = new Float32Array(nx * ny), finishedFt = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + (i + 0.5) * cellM, y = y0 + (j + 0.5) * cellM, f = fz(x, y), e0 = ez(x, y);
    depthM[j * nx + i] = f - e0; existingFt[j * nx + i] = toFt(e0); finishedFt[j * nx + i] = toFt(f);
  }

  // the limit of grading: the property line. The takeoff then says where the ground it disturbs lies
  const siteRing = input.site && input.site.length >= 3 ? input.site.map(q => [q[0] ?? 0, q[1] ?? 0] as [number, number]) : null;
  const earthwork = gradedEarthworkOnSite(existing, finished, input.polygons, input.grade, siteRing);

  // pads: the 3D's level against the engine's
  const pads: PadReading[] = input.grade.padList.map(p => ({
    id: p.building, label: name(p.building), engineFt: input.enginePadFt?.[p.building] ?? null, modelFt: p.pad_elevation_ft,
    existingLowFt: p.lowest_ground_ft, existingHighFt: p.highest_ground_ft, cutFt: p.deepest_cut_ft, fillFt: p.deepest_fill_ft,
  }));

  // Mapped entrance aprons have an actual station line. A parking polygon's
  // axis is only an on-site probe, not proof of the whole route from the street.
  const drives: DriveProfile[] = (input.grade.frontage?.drives ?? []).map(d => {
    const n = Math.max(2, Math.ceil(d.lengthM / .25));
    const stations = Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n;
      const x = d.from[0] + (d.to[0] - d.from[0]) * t, y = d.from[1] + (d.to[1] - d.from[1]) * t;
      return { ft: round1(t * d.lengthM / FT), existingFt: round1(toFt(ez(x, y))), finishedFt: toFt(d.heightAt(x, y)) };
    });
    let worst = -1, from = 0, to = 0;
    for (let i = 1; i < stations.length; i++) {
      const a = stations[i - 1]!, b = stations[i]!;
      const grade = Math.abs(b.finishedFt - a.finishedFt) / (d.lengthM / n / FT);
      if (grade > worst) { worst = grade; from = a.ft; to = b.ft; }
    }
    return { id: d.id, label: 'Mapped street apron (concept)', from: d.from, to: d.to,
      lengthFt: round1(d.lengthM / FT), riseFt: round1(stations[n]!.finishedFt - stations[0]!.finishedFt),
      maxGradePct: round1(d.maxGrade * 100), worstFromFt: from, worstToFt: to, stations, basis: 'mapped-frontage' };
  });
  // a drive tied across the parcel line to a street with no centre line on record (parcelLineTie): its centre line from
  // the parcel line to where it meets the court, read on the finished ground
  for (const t of input.grade.parcelLineTies ?? []) {
    const legs = t.path.slice(1).map((b, i) => ({ a: t.path[i]!, b, len: Math.hypot(b[0] - t.path[i]![0], b[1] - t.path[i]![1]) }));
    const total = legs.reduce((s, l) => s + l.len, 0);
    if (!(total > 0.5)) continue;
    const n = Math.max(2, Math.ceil(total / .25)), stepM = total / n;
    const at = (m: number): [number, number] => {
      for (const l of legs) { if (m <= l.len || l === legs[legs.length - 1]) { const u = l.len ? Math.min(1, m / l.len) : 0; return [l.a[0] + (l.b[0] - l.a[0]) * u, l.a[1] + (l.b[1] - l.a[1]) * u]; } m -= l.len; }
      return t.path[t.path.length - 1]!;
    };
    // read on the paving (the tie's centre line runs straight in and can cross a planted island the drive goes round; the
    // island's ground is not the drive)
    const paveZ = input.grade.pavementHeightAt ?? fz;
    const stations = Array.from({ length: n + 1 }, (_, i) => { const [x, y] = at(i * stepM); return { ft: round1(i * stepM / FT), existingFt: round1(toFt(ez(x, y))), finishedFt: toFt(paveZ(x, y)) }; });
    // a station pair across a wall the plan draws is the wall, not the drive's grade (the tie's centre line runs straight
    // in and can cross a planted island the drive goes round), and across the sidewalk strip the drive is at the
    // sidewalk's own grade: the climb is read from the back of the strip
    const tieWalls = (input.grade.walls ?? []).flatMap(w => w.path.slice(1).map((q, i) => [w.path[i]!, q] as const));
    const segDist = (x: number, y: number, p: readonly [number, number], q: readonly [number, number]) => {
      const dx = q[0] - p[0], dy = q[1] - p[1], u = Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(x - p[0] - dx * u, y - p[1] - dy * u);
    };
    let worst = 0, from = 0, to = 0;
    for (let i = 1; i < stations.length; i++) {
      const m = at((i - 0.5) * stepM);
      if ((i - 1) * stepM < (t.holdM ?? 0) - 1e-6) continue;
      if (tieWalls.some(([p, q]) => segDist(m[0], m[1], p, q) < 0.3)) continue;
      const a = stations[i - 1]!, b = stations[i]!, g = Math.abs(b.finishedFt - a.finishedFt) / (stepM / FT);
      if (g > worst) { worst = g; from = a.ft; to = b.ft; }
    }
    drives.push({ id: t.id, label: t.ramped ? 'Drive across the parcel line to the street (concept)' : `Drive across the parcel line: does not reach the street within the drive limit (the court stands ${round1(Math.abs(t.stepM) / FT)} ft ${t.stepM >= 0 ? 'over' : 'under'} the street at the line; the court itself must be set lower or higher, a wall across the only way in is not drawn) (concept)`, from: t.from, to: t.to, lengthFt: round1(total / FT),
      riseFt: round1(stations[n]!.finishedFt - stations[0]!.finishedFt), maxGradePct: round1((t.ramped ? Math.max(worst, t.maxGrade) : t.maxGrade) * 100), worstFromFt: from, worstToFt: to,
      stations: stations.map(s => ({ ...s, finishedFt: round1(s.finishedFt) })), basis: 'parcel-line' });
  }
  const driveways = work.filter(p => !p.building && (p.kind === 'driveway' || p.kind === 'drive') && !String(p.id ?? '').startsWith('illustration:'));
  const infill = driveways.length === 1 && !input.grade.profiles?.length && (input.lotCount ?? 0) <= 1
    && buildings.length === 1 && /^sfv1-pad-\d+$/.test(buildings[0]!.id);
  driveways.forEach(p => {
    const r = ringOf(p);
    const cx = r.reduce((t, q) => t + q[0], 0) / r.length, cy = r.reduce((t, q) => t + q[1], 0) / r.length;
    const house = buildings.map(b => ({ b, d: Math.min(...b.ring.map(q => Math.hypot(q[0] - cx, q[1] - cy))) })).sort((a, b) => a.d - b.d)[0];
    if (!house) return;
    // LIVE-8: prefer the driveway centreline so a bent or long drive reports the same length Utilities uses
    const centre = drivewayCentreline(r, infill);
    if (centre && centre.length >= 2 && pathLengthM(centre) >= 2) {
      const total = pathLengthM(centre);
      const n = Math.max(2, Math.ceil(total / .25));
      const at = (m: number): [number, number] => {
        let left = m;
        for (let i = 1; i < centre.length; i++) {
          const a = centre[i - 1]!, b = centre[i]!, seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (left <= seg || i === centre.length - 1) {
            const u = seg ? Math.min(1, left / seg) : 0;
            return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
          }
          left -= seg;
        }
        return centre[centre.length - 1]!;
      };
      const stations = Array.from({ length: n + 1 }, (_, i) => {
        const [x, y] = at((i / n) * total);
        return { ft: round1((i / n) * total / FT), existingFt: round1(toFt(ez(x, y))), finishedFt: toFt(fz(x, y)) };
      });
      let maxG = 0;
      for (let k = 3; k < stations.length; k++) maxG = Math.max(maxG, Math.abs(stations[k]!.finishedFt - stations[k - 3]!.finishedFt) / Math.max(0.1, stations[k]!.ft - stations[k - 3]!.ft));
      if (stations.length >= 2 && stations.length < 4) maxG = Math.abs(stations[stations.length - 1]!.finishedFt - stations[0]!.finishedFt) / Math.max(0.1, stations[stations.length - 1]!.ft - stations[0]!.ft);
      drives.push({ id: String(p.id ?? ''), label: name(house.b.id), basis: 'axis-study', lengthFt: pathLengthFt(centre),
        riseFt: round1(stations[n]!.finishedFt - stations[0]!.finishedFt), maxGradePct: round1(maxG * 100), stations,
        from: centre[0]!, to: centre[centre.length - 1]! });
      return;
    }
    const hx = house.b.ring.reduce((t, q) => t + q[0], 0) / house.b.ring.length, hy = house.b.ring.reduce((t, q) => t + q[1], 0) / house.b.ring.length;
    let ux = hx - cx, uy = hy - cy; const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
    const s = r.map(q => (q[0] - cx) * ux + (q[1] - cy) * uy);
    const s0 = Math.min(...s), s1 = Math.max(...s), len = s1 - s0;
    if (len < 2) return;
    const stations: DriveProfile['stations'] = [];
    for (let t = 0.5; t <= len - 0.5 + 1e-6; t += 1) {
      const x = cx + ux * (s0 + t), y = cy + uy * (s0 + t);
      // A line through the centroid of a bent drive can leave the
      // pavement. Do not report a grass / wall slope as a driveway grade.
      if (!inside(x, y, r)) return;
      stations.push({ ft: round1(t / FT), existingFt: round1(toFt(ez(x, y))), finishedFt: toFt(fz(x, y)) });
    }
    let maxG = 0;
    for (let k = 3; k < stations.length; k++) maxG = Math.max(maxG, Math.abs(stations[k]!.finishedFt - stations[k - 3]!.finishedFt) / Math.max(0.1, stations[k]!.ft - stations[k - 3]!.ft));
    if (stations.length >= 2 && stations.length < 4) maxG = Math.abs(stations[stations.length - 1]!.finishedFt - stations[0]!.finishedFt) / Math.max(0.1, stations[stations.length - 1]!.ft - stations[0]!.ft);
    drives.push({ id: String(p.id ?? ''), label: name(house.b.id), basis: 'axis-study', lengthFt: round1(len / FT), riseFt: round1(stations.length ? stations[stations.length - 1]!.finishedFt - stations[0]!.finishedFt : 0), maxGradePct: round1(maxG * 100), stations,
      from: [cx + ux * (s0 + 0.5), cy + uy * (s0 + 0.5)], to: [cx + ux * (s1 - 0.5), cy + uy * (s1 - 0.5)] });
  });

  // walks: one measure for the Grading tab and the 3D panel (GP-7 / 3D-7). Exact finished walks are
  // measured on their own slab, not forced to 0 steps.
  const exactWalks = input.grade.finishedWalks ?? [];
  const exactIds = new Set(exactWalks.map(w => w.id));
  const entryIds = new Set(input.grade.entries?.map(e => e.id) ?? []);
  const walks: WalkReading[] = [...(input.walks ?? []).filter(w => (!('strip' in w) || !w.strip)
    && !exactIds.has(w.id ?? '') && !entryIds.has(String(w.id).replace(/:\d+$/, ''))), ...(input.grade.frontage?.walks ?? [])].flatMap((w, wi) => {
    const reading = measureWalkReading(String(w.id ?? `walk-${wi}`), w.path, w.widthM, fz);
    return reading ? [reading] : [];
  });

  for (const walk of exactWalks) walks.push(walkReadingFromFinished(walk));

  // the tie-in slopes: the finished ground off the paving and the pads, steeper than 3:1 (walls excepted)
  const wallSegs = (input.grade.walls ?? []).flatMap(w => w.path.slice(1).map((b, i) => [w.path[i]!, b] as const));
  const nearWall = (x: number, y: number) => wallSegs.some(([a, b]) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2));
    return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t) < 1.5;
  });
  let steep = 0, open = 0, maxSlope = 0; const steepAt: Array<[number, number]> = [];
  const limit = 1 / std.tieInRun + 0.03;
  for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const k = j * nx + i;
    if (Math.abs(depthM[k]!) < 0.05) continue; // untouched ground is not a tie-in
    const x = x0 + (i + 0.5) * cellM, y = y0 + (j + 0.5) * cellM;
    if (buildings.some(b => inside(x, y, b.ring)) || paved.some(p => inside(x, y, p.ring) && !p.holes.some(h => inside(x, y, h))) || nearWall(x, y)) continue;
    const gx = (fz(x + cellM, y) - fz(x - cellM, y)) / (2 * cellM), gy = (fz(x, y + cellM) - fz(x, y - cellM)) / (2 * cellM);
    const slope = Math.hypot(gx, gy);
    // a slope the grading made: steeper than 3:1 and steeper than the ground was (a natural hillside left at its own
    // grade is not a tie-in)
    const ex = (ez(x + cellM, y) - ez(x - cellM, y)) / (2 * cellM), ey = (ez(x, y + cellM) - ez(x, y - cellM)) / (2 * cellM);
    const natural = Math.hypot(ex, ey);
    open++; if (slope > limit && slope > natural + 0.03) { steep++; if (steepAt.length < 400) steepAt.push([x, y]); }
    maxSlope = Math.max(maxSlope, slope);
  }

  // Floors cut into the ground (site audit 12-10, GP-5: 451 Ponder Pl, 14 of 58 townhome floors below the lowest
  // existing ground under them, cuts to 6 ft, "RETAINING WALLS 0"). From each building wall outward, the finished
  // ground may rise one foot in every `tieInRun` (the tie-in slope), plus the height of each retaining wall on the
  // way. Where graded ground stands higher than that, by a wall's height or more, the bank has nothing to hold it.
  // This is the grader's own wall rule (terrain gradeSite: a step of 0.25 m or more that the 3:1 slope cannot reach),
  // which it applies to paved edges on court plans only; here it is read off the finished surface, lawn and paving
  // alike. The look outward ends at the next building and at the property line.
  const padBanks: PadBank[] = [];
  {
    const boxOf = (r: Ring) => { const [a, b] = extent(r.map(q => q[0])), [c, d] = extent(r.map(q => q[1])); return [a, b, c, d] as const; };
    const bBox = buildings.map(b => boxOf(b.ring));
    const yardEnds = (x: number, y: number, self: number) => (siteRing != null && !inside(x, y, siteRing))
      || buildings.some((b, i) => { const q = bBox[i]!; return i !== self && x >= q[0] && x <= q[1] && y >= q[2] && y <= q[3] && inside(x, y, b.ring); });
    // the walls as segments with their height, to count the ones a line outward crosses
    const held = (input.grade.walls ?? []).flatMap(w => w.path.slice(1).map((q, i) => ({ a: w.path[i]!, b: q, h: w.topM - w.bottomM })));
    const side = (p: readonly [number, number], q: readonly [number, number], x: number, y: number) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]);
    const crosses = (x0: number, y0: number, x1: number, y1: number, w: (typeof held)[number]) =>
      side(w.a, w.b, x0, y0) * side(w.a, w.b, x1, y1) <= 0 && side([x0, y0], [x1, y1], w.a[0], w.a[1]) * side([x0, y0], [x1, y1], w.b[0], w.b[1]) <= 0;
    buildings.forEach((b, bi) => {
      const floor = input.grade.pads.get(b.id);
      if (floor == null || b.ring.length < 3) return;
      let area2 = 0;
      for (let i = 0, j = b.ring.length - 1; i < b.ring.length; j = i++) area2 += b.ring[j]![0] * b.ring[i]![1] - b.ring[i]![0] * b.ring[j]![1];
      const out = area2 >= 0 ? 1 : -1;
      let worst: PadBank | null = null;
      for (let i = 0, j = b.ring.length - 1; i < b.ring.length; j = i++) {
        const a = b.ring[j]!, c = b.ring[i]!, dx = c[0] - a[0], dy = c[1] - a[1], len = Math.hypot(dx, dy);
        if (!(len > 0.5)) continue;
        const nx = out * dy / len, ny = out * -dx / len, n = Math.max(1, Math.round(len / 2));
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) / n, ex = a[0] + dx * t, ey = a[1] + dy * t;
          // outward a metre at a time, as far as a tie-in is looked for
          let cut = false, wasGraded = false, walled = 0, px = ex, py = ey;
          for (let d = 0.5; d <= reach; d += 1) {
            const x = ex + nx * d, y = ey + ny * d;
            if (yardEnds(x, y, bi)) break;
            for (const w of held) if (crosses(px, py, x, y, w)) walled += w.h;
            px = x; py = y;
            const f = fz(x, y), e0 = ez(x, y), h = f - floor - walled, graded = Math.abs(f - e0) > 0.05;
            if (f < e0 - 0.05) cut = true;
            // only ground the grading cut, out to where it meets the ground left alone: a hillside left at its own
            // slope above a floor set on it is not a bank
            const measured = cut && (graded || wasGraded);
            wasGraded = graded;
            if (!measured || h < MIN_WALL_M || h <= d / std.tieInRun + 0.05 || nearWall(x, y)) continue;
            if (!worst || h / FT > worst.bankFt) worst = { id: b.id, label: name(b.id), bankFt: round1(h / FT), runFt: round1(d / FT), at: [x, y] };
          }
        }
      }
      if (worst) padBanks.push(worst);
    });
    padBanks.sort((p, q) => q.bankFt - p.bankFt);
  }
  // the floors wholly in cut: below the lowest existing ground under them
  const sunk = pads.map(p => ({ p, by: round1(p.existingLowFt - p.modelFt) })).filter(x => x.by >= 0.1);

  const streetsOut = (input.grade.profiles ?? []).map(p => ({ id: p.id, maxGradePct: round1(p.maxGrade * 100) }));
  const rates = input.rates;
  const wallRate = rates?.wallFaceSf ?? null;
  const walls = (input.grade.walls ?? []).map(w => ({ ...w, cost: wallRate != null ? Math.round(w.face_sf * wallRate) : null, engineering: w.height_ft > 4 }));
  const groups = new Map<string, Array<(typeof walls)[number]>>();
  walls.forEach((w, n) => { const k = w.group != null ? `step-${w.group}` : `wall-${n}`; const l = groups.get(k); if (l) l.push(w); else groups.set(k, [w]); });
  const wallGroups = [...groups.entries()].map(([id, ws]) => {
    const face = round1(ws.reduce((t, w) => t + w.face_sf, 0)), height = Math.max(...ws.map(w => w.height_ft));
    const big = ws.reduce((m, w) => (w.face_sf > m.face_sf ? w : m), ws[0]!), mid = big.path[Math.floor(big.path.length / 2)]!, prev = big.path[Math.max(0, Math.floor(big.path.length / 2) - 1)]!;
    return { id, source: ws[0]!.source === 'step' ? 'step' as const : 'engine' as const, height_ft: height, length_ft: round1(ws.reduce((t, w) => t + w.length_ft, 0)), face_sf: face, cost: wallRate != null ? Math.round(face * wallRate) : null, engineering: height > 4,
      at: [(mid[0] + prev[0]) / 2, (mid[1] + prev[1]) / 2] as [number, number], topFt: round1(toFt(Math.max(...ws.map(w => w.topM)))), bottomFt: round1(toFt(Math.min(...ws.map(w => w.bottomM)))) };
  }).sort((a, b) => b.face_sf - a.face_sf);
  const costs = {
    earthwork: earthworkCost(earthwork, rates),
    walls: wallRate != null ? wallGroups.reduce((t, w) => t + (w.cost ?? 0), 0) : null,
  };

  const worstDrive = drives.reduce((m, d) => Math.max(m, d.maxGradePct), 0);
  const worstStreet = streetsOut.reduce((m, s) => Math.max(m, s.maxGradePct), 0);
  const measuredWalks = walks.filter(w => !w.notMeasured);
  const worstCross = measuredWalks.reduce((m, w) => Math.max(m, w.maxCrossPct), 0);
  const worstRun = measuredWalks.reduce((m, w) => Math.max(m, w.maxRunningPct), 0);
  const walkSteps = measuredWalks.reduce((t, w) => t + w.steps, 0);
  const tall = wallGroups.filter(w => w.engineering);
  const padMismatch = pads.filter(p => p.engineFt != null && Math.abs(p.engineFt - p.modelFt) > 0.15);
  let site: GradingReport['site'];
  if (siteRing && earthwork.disturbedSf) {
    let area2 = 0;
    for (let i = 0, j = siteRing.length - 1; i < siteRing.length; j = i++) area2 += siteRing[j]![0] * siteRing[i]![1] - siteRing[i]![0] * siteRing[j]![1];
    const acres = Math.abs(area2) / 2 / 4046.8564224, ac2 = (v: number) => Math.round(v * 100) / 100;
    const d = earthwork.disturbedSf;
    // the lattice counts whole cells, so a fully graded property can count a few over its own area: never more than it
    site = { ring: siteRing, acres: ac2(acres), onsiteAcres: ac2(Math.min(acres, d.property / SQFT_PER_ACRE)),
      rightOfWayAcres: ac2(d.rightOfWay / SQFT_PER_ACRE), offsiteAcres: ac2(d.offProperty / SQFT_PER_ACRE) };
  }
  const alleyPolys = work.filter(p => !p.building && (p.kind === 'alley'));
  const drivePolys = work.filter(p => !p.building && (p.kind === 'driveway' || p.kind === 'drive') && !String(p.id ?? '').startsWith('illustration:'));
  const measuredDriveIds = new Set(drives.map(d => d.id));
  const unmeasuredDriveCount = drivePolys.filter(p => !measuredDriveIds.has(String(p.id ?? ''))).length;
  const checks: GradingCheck[] = [
    { id: 'street.grade', label: 'Street grade', value: streetsOut.length ? `${worstStreet}% steepest` : 'No designed street profile', notEvaluated: !streetsOut.length, limit: `${Math.round(std.maxGrade * 100)}% max`, pass: !!streetsOut.length && worstStreet <= std.maxGrade * 100 + 0.05 },
    ...(alleyPolys.length && !streetsOut.length ? [{
      id: 'alley.grade', label: 'Alley grade', value: 'No alley profile measured', notEvaluated: true,
      limit: `${Math.round(std.maxGrade * 100)}% max`, pass: false,
    }] : []),
    { id: 'drive.grade', label: 'Driveway grade',
      value: drives.length
        ? `${worstDrive}% steepest of ${drives.length} modeled segments${unmeasuredDriveCount ? ` · ${unmeasuredDriveCount} drive${unmeasuredDriveCount === 1 ? '' : 's'} not evaluated` : ''}`
        : drivePolys.length ? 'No driveway profile measured' : 'No driveway on the plan',
      notEvaluated: !drives.length,
      limit: `${DRIVE_LIMIT_PCT}% max`, pass: !!drives.length && !driveOverLimit(worstDrive),
      detail: drives.filter(d => driveOverLimit(d.maxGradePct)).map(d => `${d.label} ${d.maxGradePct}%`).join(', ') || undefined },
    { id: 'access.continuity', label: 'Continuous pedestrian and emergency access', value: 'Not evaluated', limit: 'Route and entry geometry required', pass: false, notEvaluated: true },
    ...(input.grade.entries?.length ? [{
      id:'entry.protected',label:'Protected modeled door-to-frontage walks',
      value:`${input.grade.entries.filter(e=>e.state==='connected').length} of ${input.grade.entries.length} connected`,
      limit:'All modeled entrances',pass:input.grade.entries.every(e=>e.state==='connected'),
      detail:input.grade.entries.filter(e=>e.state==='blocked').map(e=>`${name(e.id)} — ${e.reason}`).join(' ')||undefined,
    }]:[]),
    ...(input.grade.frontageWalkGaps ? [{id:'walk.frontage-gaps',label:'Mapped frontage sidewalk',value:'Gap remains',
      limit:'Continuous along the street',pass:false,detail:'Missing or incompatible vehicle/sidewalk tie. The model does not bridge it.'}]:[]),
    { id: 'walk.cross', label: 'Sidewalk cross-slope', notEvaluated: !measuredWalks.length, value: measuredWalks.length ? `${worstCross}% steepest` : 'No walk profile measured', limit: '2% max', pass: worstCross <= 2.05 },
    { id: 'walk.running', label: 'Sidewalk running grade', notEvaluated: !measuredWalks.length, value: measuredWalks.length ? `${worstRun}% steepest` : 'No walk profile measured', limit: `${Math.round(std.maxGrade * 100)}% (the street's)`, pass: worstRun <= std.maxGrade * 100 + 0.05 },
    { id: 'walk.steps', label: 'Steps in walks and sidewalks', notEvaluated: !measuredWalks.length, value: measuredWalks.length ? `${walkSteps} found` : 'No walk profile measured', limit: 'none', pass: walkSteps === 0 },
    { id: 'tie.slope', label: `Tie-in slopes (${std.tieInRun}:1)`, value: open ? `${Math.round((steep / open) * 1000) / 10}% of graded ground steeper` : 'no tie-ins', limit: 'none steeper, walls excepted', pass: open === 0 || steep / open < 0.02 },
    { id: 'pad.bank', label: 'Floors below the ground beside them', notEvaluated: !buildings.length,
      value: !buildings.length ? 'No building pad measured' : padBanks.length ? `${padBanks.length} of ${buildings.length} with no wall, to ${padBanks[0]!.bankFt} ft` : 'none past the tie-in slope',
      limit: `${std.tieInRun}:1 tie-in inside the yard, or a wall`, pass: padBanks.length === 0,
      detail: [
        padBanks.length ? `${listed(padBanks.map(b => `${b.label} ${b.bankFt} ft (${b.runFt} ft from the wall)`), 12)}: a retaining wall, or the ground lowered` : null,
        sunk.length ? `${sunk.length} floor${sunk.length === 1 ? ' is' : 's are'} below the lowest existing ground under ${sunk.length === 1 ? 'it' : 'them'}, by ${sunk.length === 1 ? `${sunk[0]!.by} ft` : `${Math.min(...sunk.map(x => x.by))} to ${Math.max(...sunk.map(x => x.by))} ft`}; deepest cut ${Math.max(...pads.map(p => p.cutFt))} ft` : null,
      ].filter(Boolean).join('. ') || undefined },
    { id: 'wall.height', label: 'Retaining walls over 4 ft', value: `${tall.length} of ${wallGroups.length}`, limit: 'engineered design required', pass: tall.length === 0, detail: tall.length ? `tallest ${Math.max(...tall.map(w => w.height_ft))} ft` : undefined },
    ...(site ? [{ id: 'site.limit', label: 'Grading stays on the property', value: site.offsiteAcres > 0 ? `${site.offsiteAcres} ac graded off the property` : 'none off the property', limit: 'none without an easement', pass: site.offsiteAcres < 0.05,
      ...(site.offsiteAcres >= 0.05 ? { detail: 'street and drive tie-ins reach past the property line: an easement or a wall at the line' } : {}) }] : []),
    { id: 'earth.balance', label: 'Earthwork balance', value: earthwork.netCy === 0 ? 'balanced' : earthwork.netCy > 0 ? `${earthwork.netCy.toLocaleString()} CY to import` : `${(-earthwork.netCy).toLocaleString()} CY to export`, limit: 'reported', pass: true },
  ];

  const e = input.engine;
  const fmt = (v: number | null | undefined, unit: string) => v == null ? '—' : `${Math.round(v).toLocaleString()} ${unit}`;
  const near = (a: number | null | undefined, b: number, tol: number) => a == null ? null : Math.abs(a - b) <= Math.max(tol, Math.abs(b) * 0.25);
  // the deepest cut and fill anywhere on the finished surface (the engine reports its own the same way)
  let lowest = 0, highest = 0;
  for (const v of depthM) { if (v < lowest) lowest = v; if (v > highest) highest = v; }
  const maxCut = -lowest / FT, maxFill = highest / FT;
  const reconciliation = [
    { label: 'Cut', engine: fmt(e?.cutCy, 'CY'), model: fmt(earthwork.cutCy, 'CY'), agrees: near(e?.cutCy, earthwork.cutCy, 50) },
    { label: 'Fill', engine: fmt(e?.fillCy, 'CY'), model: fmt(earthwork.fillCy, 'CY'), agrees: near(e?.fillCy, earthwork.fillCy, 50) },
    { label: 'Deepest cut', engine: e?.maxCutFt == null ? '—' : `${e.maxCutFt} ft`, model: `${round1(maxCut)} ft`, agrees: near(e?.maxCutFt, maxCut, 1) },
    { label: 'Deepest fill', engine: e?.maxFillFt == null ? '—' : `${e.maxFillFt} ft`, model: `${round1(maxFill)} ft`, agrees: near(e?.maxFillFt, maxFill, 1) },
    { label: 'Retaining walls', engine: e?.wallCount == null ? '—' : String(e.wallCount), model: `${wallGroups.length} (${wallGroups.filter(w => w.source === 'engine').length} the engine's)`, agrees: e?.wallCount == null ? null : wallGroups.filter(w => w.source === 'engine').length === e.wallCount },
    { label: 'Pads at the engine elevation', engine: String(pads.filter(p => p.engineFt != null).length), model: String(pads.length - padMismatch.length), agrees: padMismatch.length === 0 },
  ];
  // slope arrows along each street, about every 40 m, pointing downhill
  const streetArrows: GradingReport['streetArrows'] = [];
  for (const pr of input.grade.profiles ?? []) {
    let along = 20;
    for (let i = 1; i < pr.pts.length; i++) {
      const a = pr.pts[i - 1]!, b = pr.pts[i]!, l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      along += l;
      if (along < 40 || l < 0.5) continue;
      along = 0;
      const dz = pr.design[i]! - pr.design[i - 1]!, sgn = dz > 0 ? -1 : 1;
      streetArrows.push({ at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], down: [sgn * (b[0] - a[0]) / l, sgn * (b[1] - a[1]) / l], pct: round1(Math.abs(dz / l) * 100) });
    }
  }
  const outlines = work.map(p => { const holes = holesOfPolygon(p); return { ...(p.id ? { id: String(p.id) } : {}), kind: (p.building || p.structured ? 'building' : PAVED.has(p.kind ?? '') ? 'paved' : 'other') as 'building' | 'paved' | 'other', ring: ringOf(p), ...(holes.length ? { holes } : {}) }; });
  for(const walk of exactWalks)for(const tri of walk.triangles){
    const points=tri.pts.map(p=>[p[0],p[1]] as [number,number]);
    outlines.push({id:walk.id,kind:'paved',ring:[...points,points[0]!]});
  }
  return { ...(input.grade.frontage ? { pavingDatumShiftFt: round1(input.grade.frontage.pavingDatumShiftM / FT) } : {}),
    ...(input.grade.grading && conceptCourt(input.grade,input.polygons) ? { courtSlopePct: input.grade.grading.graded_slope_pct } : {}),
    ...(site ? { site } : {}), ...(input.grade.balance ? { balance: input.grade.balance } : {}), streetArrows, wallGroups, outlines, map: { x0, y0, cellM, nx, ny, depthM, existingFt, finishedFt }, earthwork, pads, padBanks, drives, walks, walls, tieIn: { maxSlopePct: round1(maxSlope * 100), steepShare: open ? steep / open : 0, steepAt }, streets: streetsOut, checks, reconciliation, costs };
}
