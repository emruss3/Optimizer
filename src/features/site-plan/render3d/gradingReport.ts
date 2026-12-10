/**
 * The grading, measured (owner, 12-07: "Should we add an entire cut/fill module/view that shows this so that we know
 * what's happening and that it's actually working correctly?"). Everything here is read off the finished surface the
 * 3D draws (render3d/terrain gradeMassingSite) against the existing terrain model, so the numbers and the picture are one
 * thing; the engine's own figures (fn_sf_v1_plan_core grading) sit beside them for reconciliation.
 */
import { extent } from './extent';
import { conceptCourt, gradedEarthwork, gradingWorkPolygons, holesOfPolygon, type Grade, type GradeWall, type Terrain } from './terrain';
import type { Earthwork } from './streetProfileReport';
import { STREET_STANDARDS } from './streetDesign';

const FT = 0.3048;

type Ring = Array<[number, number]>;
export interface GradingInput {
  existing: Pick<Terrain, 'heightAt' | 'zeroFt'>;
  grade: Pick<Grade, 'terrain' | 'pads' | 'padList' | 'profiles' | 'walls' | 'balance' | 'frontage' | 'pavementHeightAt' | 'entries' | 'finishedWalks' | 'frontageWalkGaps'> & Partial<Pick<Grade, 'grading'>>;
  polygons: ReadonlyArray<{ id?: string; kind?: string; building?: unknown; structured?: unknown; polygon: number[][][] }>;
  /** walk ribbons: street sidewalks and walks around buildings (local metres) */
  walks?: ReadonlyArray<{ id?: string; path: number[][]; widthM: number }>;
  /** the engine's finished pad elevations, feet, by building id */
  enginePadFt?: Readonly<Record<string, number>>;
  engine?: EngineGradingSummary | null;
  name?: (id: string) => string;
  /** $ per CY of earthwork and per SF of retaining-wall face (the site cost set's rates) */
  rates?: { excavationCy: number; wallFaceSf: number; borrowCy?: number; haulLoad?: number; haulCyPerLoad?: number };
  /** the property line, local metres: the limit of grading */
  site?: number[][];
}

/** The engine's grading totals as the plan reports them. */
export interface EngineGradingSummary {
  cutCy: number | null; fillCy: number | null; netCy: number | null;
  maxCutFt: number | null; maxFillFt: number | null; wallCount: number | null; gradedAc: number | null;
}

export interface GradingCheck { id: string; label: string; value: string; limit: string; pass: boolean; notEvaluated?: boolean; detail?: string | undefined }
export interface DriveProfile { id: string; label: string; lengthFt: number; riseFt: number; maxGradePct: number; basis?: 'mapped-frontage' | 'axis-study'; worstFromFt?: number; worstToFt?: number; stations: Array<{ ft: number; existingFt: number; finishedFt: number }>; from?: [number, number]; to?: [number, number] }
export interface WalkReading { id: string; maxRunningPct: number; maxCrossPct: number; steps: number; worstCrossAt?: [number, number]; stepsAt?: Array<[number, number]> }
export interface PadReading { id: string; label: string; engineFt: number | null; modelFt: number; existingLowFt: number; existingHighFt: number; cutFt: number; fillFt: number }

export interface GradingReport {
  /** finished minus existing on a regular grid, metres (NaN outside the work) */
  map: { x0: number; y0: number; cellM: number; nx: number; ny: number; depthM: Float32Array; existingFt: Float32Array; finishedFt: Float32Array };
  /** slope arrows on the streets: where, which way down, and the grade */
  streetArrows: Array<{ at: [number, number]; down: [number, number]; pct: number }>;
  earthwork: Earthwork;
  pavingDatumShiftFt?: number;
  courtSlopePct?: number;
  pads: PadReading[];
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
  /** the property line, its area, and the ground changed outside it (0.1 ft or more) */
  site?: { ring: Ring; acres: number; offsiteAcres: number };
  /** the open ground raised or lowered to use the cut on the site before hauling */
  balance?: { offsetFt: number; netBeforeCy: number; capped: boolean };
}

/** The earth moved on the graded surface: the one takeoff the Grading view and the proforma both use (render3d/terrain). */
export { gradedEarthwork };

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
const PAVED = new Set(['street', 'alley', 'road', 'driveway', 'drive', 'walk', 'parking', 'parking-aisle', 'parking-bay', 'circulation']);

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

  const earthwork = gradedEarthwork(existing, finished, work);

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
  work.filter(p => !p.building && (p.kind === 'driveway' || p.kind === 'drive') && !String(p.id ?? '').startsWith('illustration:')).forEach(p => {
    const r = ringOf(p);
    const cx = r.reduce((t, q) => t + q[0], 0) / r.length, cy = r.reduce((t, q) => t + q[1], 0) / r.length;
    const house = buildings.map(b => ({ b, d: Math.min(...b.ring.map(q => Math.hypot(q[0] - cx, q[1] - cy))) })).sort((a, b) => a.d - b.d)[0];
    if (!house) return;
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

  // walks: running grade along, cross-slope across, and steps (a jump of 10 cm or more in half a metre)
  const exactWalks = input.grade.finishedWalks ?? [];
  const exactIds = new Set(exactWalks.map(w=>w.id));
  const entryIds = new Set(input.grade.entries?.map(e=>e.id)??[]);
  const walks: WalkReading[] = [...(input.walks ?? []).filter(w => (!('strip' in w) || !w.strip)
    && !exactIds.has(w.id??'') && !entryIds.has(String(w.id).replace(/:\d+$/,''))), ...(input.grade.frontage?.walks ?? [])].flatMap((w, wi) => {
    const path = w.path.map(q => [q[0] ?? 0, q[1] ?? 0] as [number, number]);
    if (path.length < 2 || !(w.widthM > 0.6)) return [];
    let run = 0, cross = 0, steps = 0, worstCrossAt: [number, number] | undefined; const stepsAt: Array<[number, number]> = [];
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]!, b = path[i]!, dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
      if (len < 0.5) continue;
      const ux = dx / len, uy = dy / len, half = w.widthM / 2 - 0.1;
      let prev: number | null = null;
      for (let t = 0; t <= len + 1e-6; t += 0.5) {
        const x = a[0] + ux * t, y = a[1] + uy * t, z = fz(x, y);
        if (prev != null) { const dz = Math.abs(z - prev); if (dz >= 0.1) { steps++; if (stepsAt.length < 8) stepsAt.push([x, y]); } else run = Math.max(run, dz / 0.5); }
        prev = z;
        const zl = fz(x - uy * half, y + ux * half), zr = fz(x + uy * half, y - ux * half);
        // across the walk, away from a bend (at a sharp corner the line across lands on the street, not the walk)
        if (t < w.widthM || t > len - w.widthM) continue;
        const c = Math.abs(zl - zr) / (2 * half);
        if (c > cross) { cross = c; worstCrossAt = [x, y]; }
      }
    }
    return [{ id: String(w.id ?? `walk-${wi}`), maxRunningPct: round1(run * 100), maxCrossPct: round1(cross * 100), steps, ...(worstCrossAt ? { worstCrossAt } : {}), ...(stepsAt.length ? { stepsAt } : {}) }];
  });

  for(const walk of exactWalks)walks.push({id:walk.id,maxRunningPct:round1(walk.maxRunningPct),maxCrossPct:round1(walk.maxCrossPct),steps:0});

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

  const streetsOut = (input.grade.profiles ?? []).map(p => ({ id: p.id, maxGradePct: round1(p.maxGrade * 100) }));
  const rates = input.rates;
  const walls = (input.grade.walls ?? []).map(w => ({ ...w, cost: rates ? Math.round(w.face_sf * rates.wallFaceSf) : null, engineering: w.height_ft > 4 }));
  const groups = new Map<string, Array<(typeof walls)[number]>>();
  walls.forEach((w, n) => { const k = w.group != null ? `step-${w.group}` : `wall-${n}`; const l = groups.get(k); if (l) l.push(w); else groups.set(k, [w]); });
  const wallGroups = [...groups.entries()].map(([id, ws]) => {
    const face = round1(ws.reduce((t, w) => t + w.face_sf, 0)), height = Math.max(...ws.map(w => w.height_ft));
    const big = ws.reduce((m, w) => (w.face_sf > m.face_sf ? w : m), ws[0]!), mid = big.path[Math.floor(big.path.length / 2)]!, prev = big.path[Math.max(0, Math.floor(big.path.length / 2) - 1)]!;
    return { id, source: ws[0]!.source === 'step' ? 'step' as const : 'engine' as const, height_ft: height, length_ft: round1(ws.reduce((t, w) => t + w.length_ft, 0)), face_sf: face, cost: rates ? Math.round(face * rates.wallFaceSf) : null, engineering: height > 4,
      at: [(mid[0] + prev[0]) / 2, (mid[1] + prev[1]) / 2] as [number, number], topFt: round1(toFt(Math.max(...ws.map(w => w.topM)))), bottomFt: round1(toFt(Math.min(...ws.map(w => w.bottomM)))) };
  }).sort((a, b) => b.face_sf - a.face_sf);
  const moved = Math.max(earthwork.cutCy, earthwork.fillCy);
  // as the pro forma prices it: the cut as excavation, the net import as borrow, surplus cut exported by the truckload
  // (owner, 12-08: "You can export excess material if you need to. You just have to pay per load.")
  const importCy = Math.max(0, earthwork.fillCy - earthwork.cutCy), exportCy = Math.max(0, earthwork.cutCy - earthwork.fillCy);
  const exportCost = rates?.haulLoad != null && (rates.haulCyPerLoad ?? 0) > 0 ? Math.ceil(exportCy / rates.haulCyPerLoad!) * rates.haulLoad : 0;
  const costs = { earthwork: rates ? Math.round(rates.borrowCy != null || rates.haulLoad != null ? earthwork.cutCy * rates.excavationCy + importCy * (rates.borrowCy ?? 0) + exportCost : moved * rates.excavationCy) : null, walls: rates ? wallGroups.reduce((t, w) => t + (w.cost ?? 0), 0) : null };

  const worstDrive = drives.reduce((m, d) => Math.max(m, d.maxGradePct), 0);
  const worstStreet = streetsOut.reduce((m, s) => Math.max(m, s.maxGradePct), 0);
  const worstCross = walks.reduce((m, w) => Math.max(m, w.maxCrossPct), 0);
  const worstRun = walks.reduce((m, w) => Math.max(m, w.maxRunningPct), 0);
  const walkSteps = walks.reduce((t, w) => t + w.steps, 0);
  const tall = wallGroups.filter(w => w.engineering);
  const padMismatch = pads.filter(p => p.engineFt != null && Math.abs(p.engineFt - p.modelFt) > 0.15);
  // the limit of grading: the property line, and the ground the grading changes beyond it
  const siteRing = input.site && input.site.length >= 3 ? input.site.map(q => [q[0] ?? 0, q[1] ?? 0] as [number, number]) : null;
  let site: GradingReport['site'];
  if (siteRing) {
    let area2 = 0;
    for (let i = 0, j = siteRing.length - 1; i < siteRing.length; j = i++) area2 += siteRing[j]![0] * siteRing[i]![1] - siteRing[i]![0] * siteRing[j]![1];
    // a street running out to the public road is built in its right-of-way, curb, walk and strip included: not off-site grading
    const streetRings = input.polygons.filter(p => !p.building && ['street', 'alley', 'road'].includes(p.kind ?? '')).map(ringOf).filter(r => r.length >= 3);
    const verge = STREET_STANDARDS.verge.widthM + 0.5;
    const nearStreet = (x: number, y: number) => streetRings.some(r => inside(x, y, r) || edgeDistance(x, y, r) <= verge);
    let off = 0;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (Math.abs(depthM[j * nx + i]!) < 0.1 * FT) continue;
      const x = x0 + (i + 0.5) * cellM, y = y0 + (j + 0.5) * cellM;
      if (!inside(x, y, siteRing) && !nearStreet(x, y)) off++;
    }
    site = { ring: siteRing, acres: Math.round((Math.abs(area2) / 2 / 4046.8564224) * 100) / 100, offsiteAcres: Math.round(((off * cellM * cellM) / 4046.8564224) * 100) / 100 };
  }
  const checks: GradingCheck[] = [
    { id: 'street.grade', label: 'Street grade', value: streetsOut.length ? `${worstStreet}% steepest` : 'No designed street profile', notEvaluated: !streetsOut.length, limit: `${Math.round(std.maxGrade * 100)}% max`, pass: !!streetsOut.length && worstStreet <= std.maxGrade * 100 + 0.05 },
    { id: 'drive.grade', label: 'Driveway grade', value: drives.length ? `${worstDrive}% steepest of ${drives.length} modeled segments` : 'No driveway profile measured', notEvaluated: !drives.length, limit: `${Math.round(std.driveMaxGrade * 100)}% max`, pass: worstDrive <= std.driveMaxGrade * 100 + 0.5,
      detail: drives.filter(d => d.maxGradePct > std.driveMaxGrade * 100 + 0.5).map(d => `${d.label} ${d.maxGradePct}%`).join(', ') || undefined },
    { id: 'access.continuity', label: 'Continuous pedestrian and emergency access', value: 'Not evaluated', limit: 'Route and entry geometry required', pass: false, notEvaluated: true },
    ...(input.grade.entries?.length ? [{
      id:'entry.protected',label:'Protected modeled door-to-frontage walks',
      value:`${input.grade.entries.filter(e=>e.state==='connected').length} of ${input.grade.entries.length} connected`,
      limit:'All modeled entrances',pass:input.grade.entries.every(e=>e.state==='connected'),
      detail:input.grade.entries.filter(e=>e.state==='blocked').map(e=>`${name(e.id)} — ${e.reason}`).join(' ')||undefined,
    }]:[]),
    ...(input.grade.frontageWalkGaps ? [{id:'walk.frontage-gaps',label:'Mapped frontage sidewalk',value:'Gap remains',
      limit:'Continuous along the street',pass:false,detail:'Missing or incompatible vehicle/sidewalk tie. The model does not bridge it.'}]:[]),
    { id: 'walk.cross', label: 'Sidewalk cross-slope', notEvaluated: !walks.length, value: walks.length ? `${worstCross}% steepest` : 'No walk profile measured', limit: '2% max', pass: worstCross <= 2.05 },
    { id: 'walk.running', label: 'Sidewalk running grade', notEvaluated: !walks.length, value: walks.length ? `${worstRun}% steepest` : 'No walk profile measured', limit: `${Math.round(std.maxGrade * 100)}% (the street's)`, pass: worstRun <= std.maxGrade * 100 + 0.05 },
    { id: 'walk.steps', label: 'Steps in walks and sidewalks', notEvaluated: !walks.length, value: walks.length ? `${walkSteps} found` : 'No walk profile measured', limit: 'none', pass: walkSteps === 0 },
    { id: 'tie.slope', label: `Tie-in slopes (${std.tieInRun}:1)`, value: open ? `${Math.round((steep / open) * 1000) / 10}% of graded ground steeper` : 'no tie-ins', limit: 'none steeper, walls excepted', pass: open === 0 || steep / open < 0.02 },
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
    ...(site ? { site } : {}), ...(input.grade.balance ? { balance: input.grade.balance } : {}), streetArrows, wallGroups, outlines, map: { x0, y0, cellM, nx, ny, depthM, existingFt, finishedFt }, earthwork, pads, drives, walks, walls, tieIn: { maxSlopePct: round1(maxSlope * 100), steepShare: open ? steep / open : 0, steepAt }, streets: streetsOut, checks, reconciliation, costs };
}
