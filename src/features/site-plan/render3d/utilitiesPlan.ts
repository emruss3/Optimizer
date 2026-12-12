/**
 * The utilities plan (owner, 12-08: "We should add a utilities plan next to grading / cut/fill. For electric, water and
 * sewer."): water, sanitary sewer and electric laid out from the plan's own streets and homes, on the same graded
 * surface as the Grading view, with quantities, a gravity check for every home's sewer, and costs at the cost set's
 * unit prices. A concept layout for feasibility and the takeoff, not a utility design: the utility providers and an
 * engineer set the real alignments.
 *
 * Layout: the sanitary main in the street centreline, gravity, SEWER_DEPTH_FT below the finished street; the water
 * main under the pavement on one side; electric conduit in the planting strip on the other. Each home gets a sewer
 * lateral, a water service and an electric service from the nearest main. Manholes at every end, every bend and at
 * most every manhole spacing; hydrants at the hydrant spacing (both from the cost set's takeoff rules).
 */
import type { ServiceCorridor } from './serviceCorridor';
import type { StreetProfile } from './streetDesign';
import { STREET_STANDARDS } from './streetDesign';

type P = [number, number];
const FT = 0.3048;

/** Depth to the invert of a residential gravity sewer main below the finished street, ft: a design assumption (mains
 *  are commonly 6 to 10 ft deep for cover, frost and to pass under the water main). Shown on the sheet. */
export const SEWER_DEPTH_FT = 8;
/** The least slope of an 8 in sanitary main, 0.40% (Recommended Standards for Wastewater Facilities, "Ten States
 *  Standards", 33.41): the main falls at least this much toward its outlet even where the street rises. */
export const SEWER_MIN_SLOPE = 0.004;
/** The deepest a gravity main is taken before a dip calls for a pump station or another route, ft: a design assumption
 *  (beyond about 20 ft trench costs and safety requirements climb steeply). */
export const SEWER_MAX_DEPTH_FT = 20;
/** A house drain leaves the house this far below its finished floor, ft (under-slab plumbing). */
export const HOUSE_DRAIN_FT = 2;
/** The least slope of a 4 in building sewer, 1/4 in per ft (2.08%), International Plumbing Code 704.1 for 3 in and
 *  smaller; a 4 in drain may run at 1/8 in per ft, so this is the safe side. */
export const LATERAL_SLOPE = 0.25 / 12;

/** The longest service run from a new main before a home is taken to front another street, ft. */
export const MAX_SERVICE_FT = 150;
export interface UtilityRules { manholeSpacingFt: number; hydrantSpacingFt: number; inletSpacingFt: number; lightSpacingFt: number;
  /** a parking lot drains to a catch basin for about every 10,000 SF and is lit by a pole for about every 6,400 SF (25 ft
   *  poles about 80 ft apart): takeoff rules, not a drainage or photometric design */
  parkingSfPerInlet?: number; parkingSfPerLight?: number }
/** The cost set's takeoff rules (rule_manhole_spacing_ft, rule_hydrant_spacing_ft, rule_inlet_spacing_ft, rule_light_spacing_ft,
 *  rule_parking_sf_per_inlet, rule_parking_sf_per_light). */
export const DEFAULT_RULES: UtilityRules = { manholeSpacingFt: 300, hydrantSpacingFt: 500, inletSpacingFt: 300, lightSpacingFt: 150, parkingSfPerInlet: 10000, parkingSfPerLight: 6400 };

export interface UtilityHome { id: string; label: string; ring: P[]; floorM: number | null;
  /** dwelling units in an apartment building (its services are sized on them); absent for a house or a townhome */
  units?: number | null }

/**
 * Service sizes for a building (owner, 12-09: "an apartment building will need larger capacity/service than a single
 * family home"). Concept sizing for the sheet and the takeoff, for the engineer to confirm:
 * - building sewer: about 12 drainage fixture units a dwelling (a bathroom group 6, kitchen sink 2, dishwasher 2, washer 3;
 *   IPC Table 709.1), against the building-drain capacities at 1/4 in per ft of IPC Table 710.1(2): 4 in 216 DFU, 6 in 720,
 *   8 in 2,640;
 * - domestic water: steps on the dwelling count, from fixture units and the peak-demand curve (IPC Appendix E, AWWA M22):
 *   1 in a house, 1.5 in to 8 units, 2 in to 24, 3 in to 80, 4 in beyond;
 * - fire: a building of three or more dwellings is sprinklered (IBC 903.2.8, Group R-2), fed by its own 6 in fire line;
 * - electric: a 200 A single-phase service a house; an apartment building a three-phase service from a pad-mounted
 *   transformer (the utility sizes it).
 */
export const DFU_PER_DWELLING = 12;
export function serviceSizes(units: number | null | undefined): { units: number; sewerIn: number; waterIn: number; fireIn: number | null; electric: string } {
  const n = Math.max(1, Math.round(units ?? 1)), dfu = n * DFU_PER_DWELLING;
  const sewerIn = dfu <= 216 ? 4 : dfu <= 720 ? 6 : 8;
  const waterIn = n <= 1 ? 1 : n <= 8 ? 1.5 : n <= 24 ? 2 : n <= 80 ? 3 : 4;
  return { units: n, sewerIn, waterIn, fireIn: n >= 3 ? 6 : null, electric: n >= 3 ? 'three-phase, pad-mounted transformer' : '200 A single-phase' };
}
export interface UtilitiesInput {
  /** the designed streets: centreline stations and finished elevations (render3d/streetDesign) */
  profiles: StreetProfile[];
  /** street pavement rings, to read each street's width */
  streets: P[][];
  homes: UtilityHome[];
  /** metres to feet of elevation: the survey's zero */
  zeroFt: number;
  rules?: UtilityRules;
  /** the parking lots and their aisles: drained to catch basins and lit, like a street (owner, 12-09: sitework priced
   *  separately on an apartment plan, so the lot's own drainage and lighting are in the takeoff) */
  parking?: P[][];
  /** detention ponds on the plan: where the storm system outfalls */
  ponds?: P[][];
  /** existing public streets' centrelines: a home that faces one ties into the mains already in it */
  existingStreets?: P[][];
  /** where the mains run on a plan with no designed street (a townhome plan's alleys and private streets): the
   *  pavement's own centrelines, with the grading plan's height at each station (render3d/serviceCorridor). Read only
   *  when `profiles` is empty. */
  corridors?: ServiceCorridor[];
  /** Drawn driveway (or private-drive) centreline from a home to the street it meets: one-lot / infill plans run
   *  water, sewer and electric along this path so the service length matches the driveway (LIVE-8). */
  accessPaths?: Array<{ home: string; path: P[] }>;
  /** The engine's stated drive length, feet, when it differs from the drawn driveway (flagged, not used for length). */
  engineDriveFt?: number | null;
}
export interface Lateral { home: string; label: string; path: P[]; lengthFt: number; privateMain?: boolean }
export interface SewerLateral extends Lateral { mainInvertFt: number; houseDrainFt: number | null; marginFt: number | null; gravity: boolean | null; existing?: boolean }
export interface UtilitiesPlan {
  /** One detached lot without a new main. Null means no continuous driveway to public frontage was found. */
  singleDriveFt?: number | null;
  sewer: { mains: P[][]; manholes: P[]; laterals: SewerLateral[] };
  water: { mains: P[][]; hydrants: P[]; services: Lateral[] };
  electric: { conduit: P[][]; services: Lateral[]; lights: P[] };
  /** storm drainage: a trunk along each street, curb inlets in pairs, the crossings to them, and the outfall to the pond */
  storm: { trunks: P[][]; inlets: P[]; crossings: P[][]; outfall: P[] | null };
  quantities: { sewerMainLf: number; sewerLateralLf: number; manholes: number; waterMainLf: number; waterServiceLf: number; hydrants: number; conduitLf: number; electricServiceLf: number; stormPipeLf: number; inlets: number; lights: number;
    /** of the sewer main LF: building sewers of 6 in and over (priced as main) */
    buildingSewerLf?: number;
    /** of the water main LF: domestic services of 2 in and over and the fire lines (priced as main) */
    largeWaterServiceLf?: number; fireLineLf?: number };
  checks: Array<{ id: string; label: string; value: string; limit: string; pass: boolean; notEvaluated?: boolean; detail?: string }>;
  /** the streets whose profile dips inside the site: a gravity main through a dip runs uphill unless deepened or pumped */
  sags: Array<{ street: string; at: P; depthFt: number }>;
  /** the existing public streets the homes tie into, where the public mains run (not taken off: they are there) */
  existingMains: P[][];
  /** each building's services, sized on its dwellings */
  sizing: Array<{ home: string; label: string; units: number; sewerIn: number; waterIn: number; fireIn: number | null; electric: string }>;
}

/** A connection can be measured even when the sewer invert is unknown. Match the routes by building. */
export function serviceCoverage(plan: UtilitiesPlan) {
  const connected = (runs: Lateral[]) => new Set(runs.map(l => l.home));
  const sewer = connected(plan.sewer.laterals), water = connected(plan.water.services), electric = connected(plan.electric.services);
  const ids = new Set(plan.sizing?.map(z => z.home) ?? [...sewer, ...water, ...electric]);
  const missing = (runs: Set<string>) => [...ids].filter(id => !runs.has(id)).length;
  return {
    buildings: ids.size,
    served: [...ids].filter(id => sewer.has(id) && water.has(id)).length,
    assumedPrivate: connected(plan.sewer.laterals.filter(l => l.privateMain)).size,
    missing: { water: missing(water), sewer: missing(sewer), electric: missing(electric) },
  };
}

export function gravitySummary(laterals: SewerLateral[], buildings: number) {
  const total = Math.max(laterals.length, buildings);
  const drains = laterals.filter(l => l.gravity === true).length;
  const failed = laterals.filter(l => l.gravity === false);
  const unknown = total - drains - failed.length;
  const value = !laterals.length ? 'No laterals measured' : `${drains} of ${total}${unknown ? ` · ${unknown} unknown` : ''}`;
  return { value, failed, unknown, notEvaluated: !failed.length && (!total || unknown > 0) };
}

const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]];
const len = (a: P, b: P) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const lineLength = (l: P[]) => l.slice(1).reduce((t, q, i) => t + len(l[i]!, q), 0);
function nearestOn(lines: P[][], p: P): { at: P; line: number; seg: number; t: number; d: number } | null {
  let best: { at: P; line: number; seg: number; t: number; d: number } | null = null;
  lines.forEach((l, li) => {
    for (let i = 1; i < l.length; i++) {
      const a = l[i - 1]!, b = l[i]!, [dx, dy] = sub(b, a), l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
      const at: P = [a[0] + dx * t, a[1] + dy * t], d = len(at, p);
      if (!best || d < best.d) best = { at, line: li, seg: i, t, d };
    }
  });
  return best;
}
/** A polyline offset sideways by `off` metres (positive to its left). */
function offset(l: P[], off: number): P[] {
  return l.map((p, i) => {
    const a = l[Math.max(0, i - 1)]!, b = l[Math.min(l.length - 1, i + 1)]!, [dx, dy] = sub(b, a), n = Math.hypot(dx, dy) || 1;
    return [p[0] - (dy / n) * off, p[1] + (dx / n) * off] as P;
  });
}
const edgeDistance = (p: P, r: P[]) => {
  let best = Infinity;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[j]!, b = r[i]!, [dx, dy] = sub(b, a), l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
    best = Math.min(best, Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t));
  }
  return best;
};
const insideRing = (p: P, r: P[]) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i]!, [xj, yj] = r[j]!;
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
/** Points along a polyline every `step` metres, from `start` metres in. */
function every(l: P[], step: number, start: number): P[] {
  const out: P[] = [];
  let next = start, run = 0;
  for (let i = 1; i < l.length; i++) {
    const a = l[i - 1]!, b = l[i]!, s = len(a, b);
    while (next <= run + s + 1e-9) { const t = s ? (next - run) / s : 0; out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); next += step; }
    run += s;
  }
  return out;
}
/** Where the line turns by more than `deg` degrees. */
function bends(l: P[], deg = 10): P[] {
  const out: P[] = [];
  for (let i = 1; i < l.length - 1; i++) {
    const [ax, ay] = sub(l[i]!, l[i - 1]!), [bx, by] = sub(l[i + 1]!, l[i]!);
    const turn = Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by)) * 180 / Math.PI;
    if (turn > deg) out.push(l[i]!);
  }
  return out;
}

/** The utilities plan of a graded plan. */
export function utilitiesPlan(input: UtilitiesInput): UtilitiesPlan {
  const rules = input.rules ?? DEFAULT_RULES;
  const toFt = (m: number) => input.zeroFt + m / FT;
  const designed = input.profiles.filter(p => p.pts.length >= 2);
  // With no designed street the mains follow the plan's own alleys and streets, at the grading plan's heights (site
  // audit 12-10, NUM-6: a townhome mews had 0 ft of mains and 0 homes served, so its site work was a per-lot allowance).
  const runs = designed.length ? [] : (input.corridors ?? []).filter(c => c.pts.length >= 2 && c.z.length === c.pts.length);
  const streets: StreetProfile[] = designed.length ? designed : runs.map(c => {
    const s = c.pts.map(() => 0);
    for (let i = 1; i < s.length; i++) s[i] = s[i - 1]! + len(c.pts[i - 1]!, c.pts[i]!);
    return { id: c.id, pts: c.pts, s, ground: c.z, design: c.z, maxGrade: 0, minK: null, flatM: 0, junctions: [] };
  });
  // a designed street, or a street drawn without a profile, is kerbed: drained by curb inlets and lit along its length.
  // An alley is paved as a court and is drained and lit with the parking courts; the run out to the public street
  // carries the mains only.
  const kerbed = (i: number) => !runs[i] || (!runs[i]!.court && !runs[i]!.tie);
  const centre = streets.map(p => p.pts.map(q => [q[0], q[1]] as P));
  // each street's half width, read at its middle station from the pavement it runs in
  const half = centre.map((l, i) => {
    if (runs[i]) return runs[i]!.halfM;
    const mid = l[Math.floor(l.length / 2)]!;
    const ring = input.streets.find(r => insideRing(mid, r));
    const w = ring ? edgeDistance(mid, ring) : NaN;
    return Number.isFinite(w) && w > 1 ? w : 3.6;
  });
  const sewerMains = centre;
  const waterMains = centre.map((l, i) => offset(l, half[i]! * 0.5));
  // an alley has no planting strip: its conduit runs under the pavement on the side away from the water
  const conduit = centre.map((l, i) => offset(l, kerbed(i) ? -(half[i]! + STREET_STANDARDS.verge.widthM * 0.5) : -half[i]! * 0.5));

  // storm: the trunk under the gutter on the conduit side; curb inlets in pairs at every low point of the street profile
  // and at most every inlet spacing; a crossing from each far-side inlet; the outfall from the lowest inlet to the pond
  const trunks = centre.flatMap((l, i) => (kerbed(i) ? [offset(l, -half[i]! * 0.8)] : []));
  const inlets: P[] = [], crossings: P[][] = [];
  let lowest: { at: P; z: number } | null = null;
  const inStep = rules.inletSpacingFt * FT;
  streets.forEach((pr, si) => {
    if (!kerbed(si)) return;
    const l = centre[si]!, L = lineLength(l), stations: number[] = [];
    for (let i = 1; i < pr.design.length - 1; i++) if (pr.design[i]! < pr.design[i - 1]! && pr.design[i]! <= pr.design[i + 1]!) stations.push(pr.s[i]! - pr.s[0]!);
    const ends = pr.design[0]! < pr.design[pr.design.length - 1]! ? [0] : [L];
    const n = Math.max(1, Math.ceil(L / inStep));
    for (let k = 1; k < n; k++) stations.push((L / n) * k);
    for (const st of [...ends, ...stations]) {
      const near = every(l, Math.max(L, 1), Math.min(Math.max(st, 0), L))[0];
      if (!near) continue;
      const nearIdx = nearestOn([l], near);
      const seg = nearIdx ? nearIdx.seg : 1, a = l[seg - 1]!, b = l[seg]!, [dx, dy] = sub(b, a), nn = Math.hypot(dx, dy) || 1;
      const side = (sgn: number): P => [near[0] - (dy / nn) * half[si]! * sgn, near[1] + (dx / nn) * half[si]! * sgn];
      const curbTrunk = side(-0.8), curbFar = side(1);
      inlets.push(side(-1), curbFar);
      crossings.push([curbFar, curbTrunk]);
      const z = nearIdx ? pr.design[seg - 1]! + (pr.design[seg]! - pr.design[seg - 1]!) * nearIdx.t : Infinity;
      if (!lowest || z < lowest.z) lowest = { at: curbTrunk, z };
    }
  });
  // street lights: one at each end of a street and at most every light spacing between, alternating sides in the strip
  const lights: P[] = [];
  const liStep = rules.lightSpacingFt * FT;
  streets.forEach((_, si) => {
    if (!kerbed(si)) return;
    const l = centre[si]!, L = lineLength(l), n = Math.max(1, Math.ceil(L / liStep));
    for (let k = 0; k <= n; k++) {
      const at = every(l, Math.max(L, 1), Math.min(L, (L / n) * k))[0];
      if (!at) continue;
      const ni = nearestOn([l], at), seg = ni ? ni.seg : 1, a = l[seg - 1]!, b = l[seg]!, [dx, dy] = sub(b, a), nn = Math.hypot(dx, dy) || 1;
      const off = (half[si]! + STREET_STANDARDS.verge.widthM * 0.3) * (k % 2 ? 1 : -1);
      const p: P = [at[0] - (dy / nn) * off, at[1] + (dx / nn) * off];
      if (!lights.some(q => len(q, p) < 10)) lights.push(p);
    }
  });
  const pondCentre = (input.ponds ?? []).filter(r => r.length >= 3).map(r => r.reduce<P>((t, p) => [t[0] + p[0] / r.length, t[1] + p[1] / r.length], [0, 0]));
  // the outfall leaves the storm trunk where it passes nearest a pond and runs to the pond's edge: the pipe stays in the
  // streets as long as it can (a run from the lowest inlet straight to the pond's middle crossed lots). The trunk is laid
  // to fall toward that point; its depth is the engineer's.
  void lowest;
  let outfall: P[] | null = null, outfallLen = Infinity;
  (input.ponds ?? []).filter(r => r.length >= 3).forEach((ring, k) => {
    const n = nearestOn(trunks, pondCentre[k]!);
    if (!n) return;
    const closed = [...ring, ring[0]!];
    const edge = nearestOn([closed], n.at);
    if (!edge) return;
    const d = len(n.at, edge.at);
    if (d < outfallLen) { outfallLen = d; outfall = [n.at, edge.at]; }
  });

  // manholes at both ends, at bends and at most every manhole spacing; hydrants at the hydrant spacing
  const mhStep = rules.manholeSpacingFt * FT, hyStep = rules.hydrantSpacingFt * FT;
  const manholes: P[] = [];
  const addMh = (p: P) => { if (!manholes.some(q => len(q, p) < 3)) manholes.push(p); };
  for (const l of sewerMains) {
    addMh(l[0]!); addMh(l[l.length - 1]!); bends(l).forEach(addMh);
    const L = lineLength(l), n = Math.ceil(L / mhStep);
    for (let k = 1; k < n; k++) every(l, L / n, (L / n) * k).slice(0, 1).forEach(addMh);
  }
  const hydrants: P[] = [];
  // as many hydrants as the hydrant spacing calls for (the cost set counts ceil(length / spacing)), spread evenly
  if (!runs.length) for (const l of waterMains) { const L = lineLength(l), n = Math.max(1, Math.ceil(L / hyStep)); every(l, L / n, L / n / 2).slice(0, n).forEach(p => hydrants.push(p)); }
  else {
    // an alley network is many short runs: the spacing is kept over the network as a whole, its runs laid end to end
    // (one hydrant a run put 10 on 960 ft of alley)
    const net = waterMains.filter((_, i) => !runs[i]!.tie), total = net.reduce((t, l) => t + lineLength(l), 0);
    const n = Math.max(1, Math.ceil(total / hyStep)), gap = total / n;
    let next = gap / 2, before = 0;
    for (const l of net) {
      const L = lineLength(l);
      for (; next <= before + L + 1e-9 && hydrants.length < n; next += gap) { const at = every(l, Math.max(L, 1), Math.max(0, next - before))[0]; if (at) hydrants.push(at); }
      before += L;
    }
  }

  // services and laterals: from the home's nearest corner to the nearest main
  const service = (home: UtilityHome, mains: P[][]): Lateral | null => {
    let best: { from: P; to: P; d: number } | null = null;
    for (const c of home.ring) {
      const n = nearestOn(mains, c);
      if (n && (!best || n.d < best.d)) best = { from: c, to: n.at, d: n.d };
    }
    return best ? { home: home.id, label: home.label, path: [best.from, best.to], lengthFt: Math.round((best.d / FT) * 10) / 10 } : null;
  };
  // each main's invert, metres: SEWER_DEPTH_FT under the street, falling at least SEWER_MIN_SLOPE toward the street's
  // lower end, so through a dip the main runs deeper instead of uphill (4701 Bowfield: a 7.8 ft dip in the street)
  const inverts = streets.map(pr => {
    const n = pr.design.length, inv = pr.design.map(z => z - SEWER_DEPTH_FT * FT);
    if (pr.design[0]! >= pr.design[n - 1]!) for (let i = 1; i < n; i++) inv[i] = Math.min(inv[i]!, inv[i - 1]! - SEWER_MIN_SLOPE * (pr.s[i]! - pr.s[i - 1]!));
    else for (let i = n - 2; i >= 0; i--) inv[i] = Math.min(inv[i]!, inv[i + 1]! - SEWER_MIN_SLOPE * (pr.s[i + 1]! - pr.s[i]!));
    return inv;
  });
  // the main's invert at a point on it (its nearest station)
  const invertAt = (p: P): number | null => {
    const n = nearestOn(sewerMains, p);
    if (!n) return null;
    const inv = inverts[n.line]!, i = n.seg;
    return inv[i - 1]! + (inv[i]! - inv[i - 1]!) * n.t;
  };
  // a home ties into the existing public street only when no new main is within a service length of it: a subdivision
  // lot fronts its new street even where its back corner is nearer the parcel's frontage (2601 Osage read 14 of 24)
  const existing = (input.existingStreets ?? []).filter(l => l.length >= 2);
  const onExisting = new Set(input.homes.filter(h => {
    if (!existing.length) return false;
    const nw = sewerMains.length ? service(h, sewerMains) : null;
    return !!service(h, existing) && (!nw || nw.lengthFt > MAX_SERVICE_FT);
  }).map(h => h.id));
  // a home too low for the main at 8 ft: the main is lowered where it connects (and on downstream, still falling) so it
  // drains by gravity, as long as the main stays within SEWER_MAX_DEPTH_FT; past that it is pumped (4701 Bowfield,
  // Houses 25 and 33 were read as grinder pumps)
  for (const h of input.homes) {
    if (onExisting.has(h.id) || h.floorM == null) continue;
    const sv = service(h, sewerMains), n = sv ? nearestOn(sewerMains, sv.path[1]!) : null;
    if (!sv || !n) continue;
    const need = h.floorM - HOUSE_DRAIN_FT * FT - sv.lengthFt * FT * LATERAL_SLOPE;
    const pr = streets[n.line]!, inv = inverts[n.line]!;
    const street = pr.design[n.seg - 1]! + (pr.design[n.seg]! - pr.design[n.seg - 1]!) * n.t;
    if (street - need > SEWER_MAX_DEPTH_FT * FT) continue;
    // both stations of the segment it ties into, then the fall carried on toward the outlet
    for (const i of [n.seg - 1, n.seg]) inv[i] = Math.min(inv[i]!, need);
    const len = inv.length;
    if (pr.design[0]! >= pr.design[len - 1]!) for (let i = 1; i < len; i++) inv[i] = Math.min(inv[i]!, inv[i - 1]! - SEWER_MIN_SLOPE * (pr.s[i]! - pr.s[i - 1]!));
    else for (let i = len - 2; i >= 0; i--) inv[i] = Math.min(inv[i]!, inv[i + 1]! - SEWER_MIN_SLOPE * (pr.s[i + 1]! - pr.s[i]!));
  }
  // buildings that tie into the existing public street share one private line per utility from a single tap there, the
  // shortest tree of straight runs from the tap to each building, with a short service at the building (2622 W Heiman:
  // three buildings ran 948 ft of separate services to the street, 285 ft for one)
  const onSite = input.homes.filter(h => onExisting.has(h.id));
  const privateRuns: P[][] = [];
  const privateAt = new Map<string, P>();
  let tapAt: P | null = null;
  if (onSite.length >= 2) {
    const all = onSite.flatMap(h => h.ring);
    const centre: P = [all.reduce((t, q) => t + q[0], 0) / all.length, all.reduce((t, q) => t + q[1], 0) / all.length];
    const tap = nearestOn(existing, centre)!.at;
    tapAt = tap;
    // each building joins the network by the shortest run that crosses no building, from the tap or anywhere along the
    // runs laid so far, the nearest building first (straight from wall to wall ran through the buildings between)
    const rings = input.homes.map(h => h.ring);
    const bounds = rings.map(ring => {
      const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]);
      return { ring, minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
    });
    const crosses = (a: P, b: P) => {
      const L = len(a, b), n = Math.ceil(L / 0.5);
      for (let k = 1; k < n; k++) {
        const t = k / n, q: P = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        if (len(q, a) < 0.3 || len(q, b) < 0.3) continue;
        for (const r of bounds) {
          if (q[0] < r.minX || q[0] > r.maxX || q[1] < r.minY || q[1] > r.maxY) continue;
          if (insideRing(q, r.ring) && edgeDistance(q, r.ring) > 0.05) return true;
        }
      }
      return false;
    };
    // a run may also turn once, round a building's corner 2 m off its walls, where no straight one is clear
    const waypoints: P[] = input.homes.flatMap(h => {
      const c: P = [h.ring.reduce((t, q) => t + q[0], 0) / h.ring.length, h.ring.reduce((t, q) => t + q[1], 0) / h.ring.length];
      return h.ring.map(q => { const d = len(q, c) || 1; return [q[0] + ((q[0] - c[0]) / d) * 2.8, q[1] + ((q[1] - c[1]) / d) * 2.8] as P; });
    }).filter(w => !rings.some(r => insideRing(w, r)));
    type Run = { id: string; path: P[]; d: number; clear: boolean };
    // Existing connections and building obstacles never move. Keep each home's best run
    // and check only the points added by the last connection, in their original order.
    const candidates = onSite.map(h => ({ ...h, closed: [...h.ring, h.ring[0]!], best: null as Run | null }));
    const left = new Set(onSite.map(h => h.id));
    const added: P[] = [tap];
    while (left.size) {
      let chosen: Run | null = null;
      for (const h of candidates) {
        if (!left.has(h.id)) continue;
        let best: Run | null = h.best;
        for (const from of added) {
          for (const to of [nearestOn([h.closed], from)!.at, ...h.ring]) {
            const direct = len(from, to);
            // A bend cannot shorten this distance. Keep the first candidate on ties.
            if (best?.clear && direct >= best.d) continue;
            if (!crosses(from, to)) {
              best = { id: h.id, path: [from, to], d: direct, clear: true };
              continue;
            }
            if (!best || (!best.clear && direct < best.d)) best = { id: h.id, path: [from, to], d: direct, clear: false };
            for (const w of waypoints) {
              const d = len(from, w) + len(w, to);
              if (best.clear && d >= best.d) continue;
              if (!crosses(from, w) && !crosses(w, to)) best = { id: h.id, path: [from, w, to], d, clear: true };
            }
          }
        }
        h.best = best;
        // A clear run always beats a crossing one. Equal runs retain the original home order.
        if (best && (!chosen || (best.clear && !chosen.clear) || (best.clear === chosen.clear && best.d < chosen.d))) chosen = best;
      }
      if (!chosen) break;
      left.delete(chosen.id);
      privateAt.set(chosen.id, chosen.path[chosen.path.length - 1]!);
      privateRuns.push(chosen.path);
      added.length = 0;
      for (let i = 1; i < chosen.path.length; i++) {
        const a = chosen.path[i - 1]!, b = chosen.path[i]!, n = Math.max(1, Math.ceil(len(a, b) / 2));
        for (let k = 1; k <= n; k++) added.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
      }
    }
  }
  const privateSewer = privateRuns, privateWater = privateRuns.map(l => offset(l, 1.5)), privateConduit = privateRuns.map(l => offset(l, -1.5));
  // the private sewer's manholes: at the tap, at each junction and building, and at most every manhole spacing
  for (const l of privateSewer) {
    addMh(l[0]!); addMh(l[l.length - 1]!); l.slice(1, -1).forEach(addMh);
    const L = lineLength(l), n = Math.ceil(L / mhStep);
    for (let k = 1; k < n; k++) every(l, L / n, (L / n) * k).slice(0, 1).forEach(addMh);
  }
  // the parking lots: catch basins on a grid, about one per rule area, piped by the shortest tree to the pond, the street
  // trunk or the public street; light poles on a grid
  const parkingRuns: P[][] = [];
  let parkingBasins = 0, parkingOutlet = '';
  const parkingRings = (input.parking ?? []).filter(r => r.length >= 3);
  if (parkingRings.length) {
    const ringArea = (r: P[]) => Math.abs(r.reduce((t, q, i) => { const n = r[(i + 1) % r.length]!; return t + q[0] * n[1] - n[0] * q[1]; }, 0)) / 2;
    const gridIn = (r: P[], areaFt2: number) => {
      const step = Math.sqrt(areaFt2) * FT, xs = r.map(q => q[0]), ys = r.map(q => q[1]);
      const out: P[] = [];
      for (let x = Math.min(...xs) + step / 2; x < Math.max(...xs); x += step) for (let y = Math.min(...ys) + step / 2; y < Math.max(...ys); y += step) if (insideRing([x, y], r)) out.push([x, y]);
      // a bay narrower than the grid still drains and is lit: at its middle
      if (!out.length && ringArea(r) >= areaFt2 * FT * FT * 0.25) { const c: P = [xs.reduce((t, v) => t + v, 0) / xs.length, ys.reduce((t, v) => t + v, 0) / ys.length]; out.push(insideRing(c, r) ? c : r[0]!); }
      return out;
    };
    const basins = parkingRings.flatMap(r => gridIn(r, rules.parkingSfPerInlet ?? DEFAULT_RULES.parkingSfPerInlet!));
    for (const r of parkingRings) for (const p of gridIn(r, rules.parkingSfPerLight ?? DEFAULT_RULES.parkingSfPerLight!)) lights.push(p);
    if (basins.length) {
      for (const b of basins) inlets.push(b);
      parkingBasins = basins.length;
      const pond = (input.ponds ?? []).find(r => r.length >= 3);
      parkingOutlet = pond ? 'the pond' : trunks.length ? 'the street drainage' : existing.length ? 'the public street' : '';
      const outlets: P[][] = pond ? [[...pond, pond[0]!]] : trunks.length ? trunks : existing;
      // the shortest tree from the outlet nearest the basins to each basin
      const c: P = [basins.reduce((t, q) => t + q[0], 0) / basins.length, basins.reduce((t, q) => t + q[1], 0) / basins.length];
      const start = outlets.length ? nearestOn(outlets, c)?.at ?? null : null;
      if (start) {
        const pts: P[] = [start, ...basins], linked = pts.map((_, i) => i === 0);
        for (let k = 1; k < pts.length; k++) {
          let bi = -1, bj = -1, bestD = Infinity;
          for (let i = 0; i < pts.length; i++) if (linked[i]) for (let j = 0; j < pts.length; j++) if (!linked[j] && len(pts[i]!, pts[j]!) < bestD) { bestD = len(pts[i]!, pts[j]!); bi = i; bj = j; }
          if (bj < 0) break;
          linked[bj] = true;
          parkingRuns.push([pts[bi]!, pts[bj]!]);
        }
      }
    }
  }
  const atBuilding = (h: UtilityHome): Lateral | null => { const at = privateAt.get(h.id); return at ? { home: h.id, label: h.label, path: [at, at], lengthFt: 0, privateMain: true } : null; };
  // one-lot / infill: services follow the drawn driveway to the street (LIVE-8), not a straight cut across the parcel
  const accessByHome = new Map((input.accessPaths ?? []).filter(a => a.path.length >= 2).map(a => [a.home, a.path] as const));
  const alongAccess = (h: UtilityHome): Lateral | null => {
    const path = accessByHome.get(h.id);
    if (!path) return null;
    const lengthFt = Math.round((lineLength(path) / FT) * 10) / 10;
    return { home: h.id, label: h.label, path, lengthFt };
  };
  const laterals: SewerLateral[] = [];
  for (const h of input.homes) {
    if (onExisting.has(h.id)) {
      const s = atBuilding(h) ?? alongAccess(h) ?? service(h, existing);
      // the public main's depth is not on record: the gravity check cannot be made
      if (s) laterals.push({ ...s, mainInvertFt: NaN, houseDrainFt: h.floorM == null ? null : Math.round((toFt(h.floorM) - HOUSE_DRAIN_FT) * 10) / 10, marginFt: null, gravity: null, existing: true });
      continue;
    }
    const s = service(h, sewerMains);
    if (!s) continue;
    const invert = invertAt(s.path[1]!);
    const mainInvertFt = invert == null ? NaN : toFt(invert);
    const houseDrainFt = h.floorM == null ? null : toFt(h.floorM) - HOUSE_DRAIN_FT;
    const marginFt = houseDrainFt == null || !Number.isFinite(mainInvertFt) ? null : Math.round((houseDrainFt - s.lengthFt * LATERAL_SLOPE - mainInvertFt) * 10) / 10;
    laterals.push({ ...s, mainInvertFt: Math.round(mainInvertFt * 10) / 10, houseDrainFt: houseDrainFt == null ? null : Math.round(houseDrainFt * 10) / 10, marginFt, gravity: marginFt == null ? null : marginFt >= 0 });
  }
  const waterServices = input.homes.map(h => (onExisting.has(h.id) ? atBuilding(h) ?? alongAccess(h) ?? service(h, existing) : service(h, waterMains))).filter((s): s is Lateral => !!s);
  const electricServices = input.homes.map(h => (onExisting.has(h.id) ? atBuilding(h) ?? alongAccess(h) ?? service(h, existing) : service(h, conduit))).filter((s): s is Lateral => !!s);

  // a dip in a street's profile inside the site: the gravity main would run uphill out of it
  const sags: UtilitiesPlan['sags'] = [];
  streets.forEach((pr, si) => {
    if (runs[si]?.tie) return;
    for (let i = 1; i < pr.design.length - 1; i++) {
      const z = pr.design[i]!;
      if (z < pr.design[i - 1]! && z <= pr.design[i + 1]!) {
        const rise = Math.min(Math.max(...pr.design.slice(0, i)), Math.max(...pr.design.slice(i + 1))) - z;
        if (rise / FT >= 0.5) sags.push({ street: pr.id, at: pr.pts[i] as P, depthFt: Math.round((rise / FT) * 10) / 10 });
      }
    }
  });

  // the deepest the mains run under the street, ft
  const deepestMainFt = Math.round(Math.max(SEWER_DEPTH_FT * FT, ...streets.flatMap((pr, si) => pr.design.map((z, i) => z - inverts[si]![i]!))) / FT * 10) / 10;
  const ft = (m: number) => Math.round(m / FT);
  // the services sized on each building's dwellings: a 4 in lateral and a 1 to 1.5 in water service are priced as services;
  // a larger building sewer, a domestic service of 2 in and over and a fire line are priced at the main rates
  const sizes = new Map(input.homes.map(h => [h.id, serviceSizes(h.units)]));
  const sizeOf = (id: string) => sizes.get(id) ?? serviceSizes(1);
  const buildingSewerLf = Math.round(laterals.filter(l => sizeOf(l.home).sewerIn > 4).reduce((t, l) => t + l.lengthFt, 0));
  const largeWaterServiceLf = Math.round(waterServices.filter(l => sizeOf(l.home).waterIn >= 2).reduce((t, l) => t + l.lengthFt, 0));
  const fireLineLf = Math.round(waterServices.filter(l => sizeOf(l.home).fireIn != null).reduce((t, l) => t + l.lengthFt, 0));
  const quantities = {
    sewerMainLf: ft([...sewerMains, ...privateSewer].reduce((t, l) => t + lineLength(l), 0)) + buildingSewerLf,
    sewerLateralLf: Math.round(laterals.reduce((t, s) => t + s.lengthFt, 0)) - buildingSewerLf,
    buildingSewerLf, largeWaterServiceLf, fireLineLf,
    manholes: manholes.length,
    waterMainLf: ft([...waterMains, ...privateWater].reduce((t, l) => t + lineLength(l), 0)) + largeWaterServiceLf + fireLineLf,
    waterServiceLf: Math.round(waterServices.reduce((t, s) => t + s.lengthFt, 0)) - largeWaterServiceLf,
    hydrants: hydrants.length,
    conduitLf: ft([...conduit, ...privateConduit].reduce((t, l) => t + lineLength(l), 0)),
    electricServiceLf: Math.round(electricServices.reduce((t, s) => t + s.lengthFt, 0)),
    stormPipeLf: ft(trunks.reduce((t, l) => t + lineLength(l), 0) + crossings.reduce((t, l) => t + lineLength(l), 0) + (outfall ? lineLength(outfall) : 0) + parkingRuns.reduce((t, l) => t + lineLength(l), 0)),
    inlets: inlets.length,
    lights: lights.length,
  };
  const gravity = gravitySummary(laterals, input.homes.length);
  const gravityDetail = [
    gravity.failed.length ? `${gravity.failed.map(s => s.label).join(', ')}: check a grinder pump, a deeper main or a higher floor.` : null,
    gravity.unknown ? 'Confirm missing routes, floor elevations and sewer depths before assessing gravity drainage.' : null,
  ].filter(Boolean).join(' ');
  // the runs that join the plan's own mains to the public street
  const ties = centre.filter((_, i) => runs[i]?.tie);
  // every home within the hydrant spacing of a hydrant (fire flow coverage, measured straight)
  const servedWater = new Set(waterServices.map(s => s.home));
  const servedNew = input.homes.filter(h => !onExisting.has(h.id) && servedWater.has(h.id));
  const farthest = servedNew.reduce((m, h) => {
    const c = h.ring.reduce<P>((t, p) => [t[0] + p[0] / h.ring.length, t[1] + p[1] / h.ring.length], [0, 0]);
    return Math.max(m, hydrants.reduce((d, q) => Math.min(d, len(q, c)), Infinity));
  }, 0);
  // LIVE-5: a check with nothing to measure is "not evaluated", never a pass (0 of 0 / no streets).
  const hydrantUnknown = input.homes.length - servedNew.length;
  const hydrantUnevaluated = !servedNew.length || (hydrantUnknown > 0 && farthest / FT <= rules.hydrantSpacingFt);
  const stormUnevaluated = !trunks.length;
  const checks: UtilitiesPlan['checks'] = [
    { id: 'sewer.gravity', label: 'Homes that drain to the sewer by gravity',
      value: gravity.value,
      limit: `drain ${HOUSE_DRAIN_FT} ft below the floor at 1/4 in per ft to a main ${SEWER_DEPTH_FT} ft deep or deeper, falling ${SEWER_MIN_SLOPE * 100}% to its outlet`,
      pass: !gravity.notEvaluated && !gravity.failed.length, ...(gravity.notEvaluated ? { notEvaluated: true } : {}),
      ...(gravityDetail ? { detail: gravityDetail } : {}) },
    { id: 'sewer.sags', label: 'Street dips the sewer crosses', value: !streets.length ? 'No sewer profile' : sags.length ? `${sags.length} (deepest ${Math.max(...sags.map(s => s.depthFt))} ft): main deepened, ${deepestMainFt} ft at most` : 'none',
      limit: `the main falls ${SEWER_MIN_SLOPE * 100}% or more, no deeper than ${SEWER_MAX_DEPTH_FT} ft`, pass: !!streets.length && deepestMainFt <= SEWER_MAX_DEPTH_FT,
      ...(!streets.length ? { notEvaluated: true } : {}),
      ...(sags.length ? { detail: deepestMainFt <= SEWER_MAX_DEPTH_FT ? `the main runs deeper through the dip, down to ${deepestMainFt} ft under the street` : `the main would run ${deepestMainFt} ft deep: a pump station or another route` } : {}) },
    { id: 'storm.outfall', label: 'Storm outfall',
      value: outfall ? `to the pond, ${Math.round(lineLength(outfall) / FT)} ft` : trunks.length ? 'no pond on the plan' : 'no streets',
      limit: 'a detention pond or a public storm sewer',
      pass: !stormUnevaluated && (!!outfall || !trunks.length), ...(stormUnevaluated ? { notEvaluated: true } : {}),
      ...(!outfall && trunks.length ? { detail: 'the street drainage needs somewhere to go: a detention pond or a connection to the public system' } : {}) },
    { id: 'water.hydrants', label: 'Farthest home from a hydrant',
      value: servedNew.length && Number.isFinite(farthest) ? `${Math.round(farthest / FT)} ft${hydrantUnknown ? ` · ${hydrantUnknown} unknown` : ''}` : !input.homes.length ? 'no homes' : onExisting.size ? 'on the public street (hydrants not on record)' : 'no measured hydrant coverage',
      limit: `${rules.hydrantSpacingFt} ft`,
      pass: !hydrantUnevaluated && farthest / FT <= rules.hydrantSpacingFt, ...(hydrantUnevaluated ? { notEvaluated: true } : {}) },
    ...(onExisting.size ? [{ id: 'sewer.existing', label: 'Assumed public main connections', value: `${onExisting.size} of ${input.homes.length}`, limit: 'confirm the tap, main depth and capacity with Metro Water Services', pass: false, notEvaluated: true }] : []),
    ...(parkingBasins ? [{ id: 'storm.parking', label: 'Parking lot drainage', value: `${parkingBasins} catch basins${parkingOutlet ? `, ${ft(parkingRuns.reduce((t, l) => t + lineLength(l), 0))} ft of pipe to ${parkingOutlet}` : ', no outlet on the plan'}`,
      limit: `about one basin per ${(rules.parkingSfPerInlet ?? DEFAULT_RULES.parkingSfPerInlet!).toLocaleString()} SF of parking`, pass: !!parkingOutlet,
      detail: parkingOutlet ? 'detention is not sized: an engineer sets it from the site\'s runoff' : 'the lot has nowhere to drain: a pond or a public storm sewer' }] : []),
    // mains with no designed street under them: where they meet the public mains, and that their heights are the graded surface's
    ...(runs.length ? [{ id: 'mains.connection', label: 'Connection to the public mains',
      value: !existing.length ? 'no public street on record to connect to' : ties.length ? `${ft(ties.reduce((t, l) => t + lineLength(l), 0))} ft of sewer, water and electric from the plan's mains to the public street` : 'the plan\'s mains meet the public street',
      limit: 'confirm the main size, depth and capacity with Metro Water Services', pass: existing.length > 0,
      detail: `the mains follow the plan's ${[runs.some(c => !c.tie && !c.court) ? 'streets' : '', runs.some(c => !c.tie && c.court) ? 'alleys' : ''].filter(Boolean).join(' and ')}, at the grading plan's heights; no street profile is designed for them` }] : []),
    ...(privateRuns.length ? [{ id: 'site.private', label: 'Modeled private lines', value: `${ft(privateRuns.reduce((t, l) => t + lineLength(l), 0))} ft each of sewer, water and electric`, limit: 'assumes one tap at the public street and a run to each building', pass: false, notEvaluated: true,
      detail: `${onSite.length} buildings modeled with one line per utility from an assumed tap at the street: sewer ${Math.max(6, ...onSite.map(h => sizeOf(h.id).sewerIn))} in, water ${onSite.some(h => sizeOf(h.id).fireIn != null) ? `${Math.max(6, ...onSite.map(h => sizeOf(h.id).waterIn))} in, a fire service main (NFPA 24, 6 in minimum)` : `${Math.max(...onSite.map(h => sizeOf(h.id).waterIn))} in`}` }] : []),
    // LIVE-8: the drawn driveway is the length; an engine note that disagrees is flagged, not used for cost
    ...(() => {
      // Only a single service following the driveway supports this claim. A private main or a new
      // street can supersede a candidate driveway, even if that driveway also touches the building.
      const lateral = laterals[0];
      if (input.homes.length !== 1 || !lateral || lateral.path !== accessByHome.get(lateral.home)
          || waterServices[0]?.path !== lateral.path || electricServices[0]?.path !== lateral.path) return [];
      const planFt = lateral.lengthFt;
      const engineFt = input.engineDriveFt;
      const disagrees = engineFt != null && Number.isFinite(engineFt) && engineFt > 0 && Math.abs(planFt - engineFt) > 25;
      return [{ id: 'access.drive', label: 'Driveway and service length', value: `${planFt} ft along the drawn driveway`,
        limit: disagrees ? `the engine note says ${engineFt} ft; the plan's drawn driveway is used` : 'services follow the drawn driveway to the street',
        pass: true, ...(disagrees ? { detail: `Engine note ${engineFt} ft disagrees with the drawn driveway (${planFt} ft); Grading, Utilities and the budget use the plan` } : {}) }];
    })(),
  ];
  return { sewer: { mains: [...sewerMains, ...privateSewer], manholes, laterals }, water: { mains: [...waterMains, ...privateWater], hydrants, services: waterServices }, electric: { conduit: [...conduit, ...privateConduit], services: electricServices, lights },
    storm: { trunks: [...trunks, ...parkingRuns], inlets, crossings, outfall }, quantities, checks, sags,
    sizing: input.homes.map(h => ({ home: h.id, label: h.label, ...sizeOf(h.id) })),
    existingMains: onExisting.size || ties.length ? existing.filter((_, li) => [...laterals, ...waterServices].some(s => onExisting.has(s.home) && nearestOn([existing[li]!], s.path[s.path.length - 1]!)!.d < 0.05)
      || (tapAt != null && nearestOn([existing[li]!], tapAt)!.d < 0.05) || ties.some(l => nearestOn([existing[li]!], l[l.length - 1]!)!.d < 0.05)) : [] };
}

/** The cost set's site rates by key, as fn_site_rates_app returns them. */
export type SiteRates = Record<string, { value?: number | string | null; unit?: string; basis?: string; note?: string } | undefined>;
/** Costs of the utilities takeoff at the cost set's unit prices. Electric services are left unpriced: the cost set
 *  carries conduit only (no conductors, transformers or utility charges). */
export function utilityCosts(q: UtilitiesPlan['quantities'], rates: SiteRates | null) {
  const r = (k: string) => {
    const value = rates?.[k]?.value;
    if (value == null || (typeof value === 'string' && !value.trim())) return null;
    return Number.isFinite(Number(value)) ? Number(value) : null;
  };
  const rows: Array<{ item: string; qty: number; unit: string; rate: number | null; key: string }> = [
    { item: q.buildingSewerLf ? `Sewer main (with ${q.buildingSewerLf.toLocaleString()} LF of 6–8 in building sewers)` : 'Sewer main', qty: q.sewerMainLf, unit: 'LF', rate: r('sewer_main_lf'), key: 'sewer_main_lf' },
    { item: 'Sewer laterals', qty: q.sewerLateralLf, unit: 'LF', rate: r('sewer_lateral_lf'), key: 'sewer_lateral_lf' },
    { item: 'Sewer manholes', qty: q.manholes, unit: 'each', rate: r('manhole_ea'), key: 'manhole_ea' },
    { item: q.largeWaterServiceLf || q.fireLineLf ? `Water main (with ${((q.largeWaterServiceLf ?? 0) + (q.fireLineLf ?? 0)).toLocaleString()} LF of 2 in and larger services and fire lines)` : 'Water main', qty: q.waterMainLf, unit: 'LF', rate: r('water_main_lf'), key: 'water_main_lf' },
    { item: 'Water services', qty: q.waterServiceLf, unit: 'LF', rate: r('water_service_lf'), key: 'water_service_lf' },
    { item: 'Fire hydrants', qty: q.hydrants, unit: 'each', rate: r('hydrant_ea'), key: 'hydrant_ea' },
    { item: 'Storm pipe', qty: q.stormPipeLf, unit: 'LF', rate: r('storm_pipe_lf'), key: 'storm_pipe_lf' },
    { item: 'Storm inlets', qty: q.inlets, unit: 'each', rate: r('catch_basin_ea'), key: 'catch_basin_ea' },
    { item: 'Electric conduit (street)', qty: q.conduitLf, unit: 'LF', rate: r('conduit_lf'), key: 'conduit_lf' },
    { item: 'Street lights (pole, foundation, luminaire)', qty: q.lights, unit: 'each', rate: [r('light_pole_ea'), r('light_found_ea'), r('luminaire_ea')].every(v => v != null) ? r('light_pole_ea')! + r('light_found_ea')! + r('luminaire_ea')! : null, key: 'light_pole_ea' },
    { item: 'Electric services', qty: q.electricServiceLf, unit: 'LF', rate: null, key: '' },
  ];
  const lines = rows.map(x => ({ ...x, amount: x.rate == null ? null : Math.round(x.qty * x.rate) }));
  return { lines, total: lines.reduce((t, l) => t + (l.amount ?? 0), 0) };
}
