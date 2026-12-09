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
export interface UtilityRules { manholeSpacingFt: number; hydrantSpacingFt: number; inletSpacingFt: number; lightSpacingFt: number }
/** The cost set's takeoff rules (rule_manhole_spacing_ft, rule_hydrant_spacing_ft, rule_inlet_spacing_ft, rule_light_spacing_ft). */
export const DEFAULT_RULES: UtilityRules = { manholeSpacingFt: 300, hydrantSpacingFt: 500, inletSpacingFt: 300, lightSpacingFt: 150 };

export interface UtilityHome { id: string; label: string; ring: P[]; floorM: number | null }
export interface UtilitiesInput {
  /** the designed streets: centreline stations and finished elevations (render3d/streetDesign) */
  profiles: StreetProfile[];
  /** street pavement rings, to read each street's width */
  streets: P[][];
  homes: UtilityHome[];
  /** metres to feet of elevation: the survey's zero */
  zeroFt: number;
  rules?: UtilityRules;
  /** detention ponds on the plan: where the storm system outfalls */
  ponds?: P[][];
  /** existing public streets' centrelines: a home that faces one ties into the mains already in it */
  existingStreets?: P[][];
}
export interface Lateral { home: string; label: string; path: P[]; lengthFt: number }
export interface SewerLateral extends Lateral { mainInvertFt: number; houseDrainFt: number | null; marginFt: number | null; gravity: boolean | null; existing?: boolean }
export interface UtilitiesPlan {
  sewer: { mains: P[][]; manholes: P[]; laterals: SewerLateral[] };
  water: { mains: P[][]; hydrants: P[]; services: Lateral[] };
  electric: { conduit: P[][]; services: Lateral[]; lights: P[] };
  /** storm drainage: a trunk along each street, curb inlets in pairs, the crossings to them, and the outfall to the pond */
  storm: { trunks: P[][]; inlets: P[]; crossings: P[][]; outfall: P[] | null };
  quantities: { sewerMainLf: number; sewerLateralLf: number; manholes: number; waterMainLf: number; waterServiceLf: number; hydrants: number; conduitLf: number; electricServiceLf: number; stormPipeLf: number; inlets: number; lights: number };
  checks: Array<{ id: string; label: string; value: string; limit: string; pass: boolean; detail?: string }>;
  /** the streets whose profile dips inside the site: a gravity main through a dip runs uphill unless deepened or pumped */
  sags: Array<{ street: string; at: P; depthFt: number }>;
  /** the existing public streets the homes tie into, where the public mains run (not taken off: they are there) */
  existingMains: P[][];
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
  const streets = input.profiles.filter(p => p.pts.length >= 2);
  const centre = streets.map(p => p.pts.map(q => [q[0], q[1]] as P));
  // each street's half width, read at its middle station from the pavement it runs in
  const half = centre.map(l => {
    const mid = l[Math.floor(l.length / 2)]!;
    const ring = input.streets.find(r => insideRing(mid, r));
    const w = ring ? edgeDistance(mid, ring) : NaN;
    return Number.isFinite(w) && w > 1 ? w : 3.6;
  });
  const sewerMains = centre;
  const waterMains = centre.map((l, i) => offset(l, half[i]! * 0.5));
  const conduit = centre.map((l, i) => offset(l, -(half[i]! + STREET_STANDARDS.verge.widthM * 0.5)));

  // storm: the trunk under the gutter on the conduit side; curb inlets in pairs at every low point of the street profile
  // and at most every inlet spacing; a crossing from each far-side inlet; the outfall from the lowest inlet to the pond
  const trunks = centre.map((l, i) => offset(l, -half[i]! * 0.8));
  const inlets: P[] = [], crossings: P[][] = [];
  let lowest: { at: P; z: number } | null = null;
  const inStep = rules.inletSpacingFt * FT;
  streets.forEach((pr, si) => {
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
  for (const l of waterMains) { const L = lineLength(l), n = Math.max(1, Math.ceil(L / hyStep)); every(l, L / n, L / n / 2).slice(0, n).forEach(p => hydrants.push(p)); }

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
  const laterals: SewerLateral[] = [];
  for (const h of input.homes) {
    if (onExisting.has(h.id)) {
      const s = service(h, existing);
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
  const waterServices = input.homes.map(h => service(h, onExisting.has(h.id) ? existing : waterMains)).filter((s): s is Lateral => !!s);
  const electricServices = input.homes.map(h => service(h, onExisting.has(h.id) ? existing : conduit)).filter((s): s is Lateral => !!s);

  // a dip in a street's profile inside the site: the gravity main would run uphill out of it
  const sags: UtilitiesPlan['sags'] = [];
  streets.forEach(pr => {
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
  const quantities = {
    sewerMainLf: ft(sewerMains.reduce((t, l) => t + lineLength(l), 0)),
    sewerLateralLf: Math.round(laterals.reduce((t, s) => t + s.lengthFt, 0)),
    manholes: manholes.length,
    waterMainLf: ft(waterMains.reduce((t, l) => t + lineLength(l), 0)),
    waterServiceLf: Math.round(waterServices.reduce((t, s) => t + s.lengthFt, 0)),
    hydrants: hydrants.length,
    conduitLf: ft(conduit.reduce((t, l) => t + lineLength(l), 0)),
    electricServiceLf: Math.round(electricServices.reduce((t, s) => t + s.lengthFt, 0)),
    stormPipeLf: ft(trunks.reduce((t, l) => t + lineLength(l), 0) + crossings.reduce((t, l) => t + lineLength(l), 0) + (outfall ? lineLength(outfall) : 0)),
    inlets: inlets.length,
    lights: lights.length,
  };
  const pumped = laterals.filter(s => s.gravity === false);
  // every home within the hydrant spacing of a hydrant (fire flow coverage, measured straight)
  const servedNew = input.homes.filter(h => !onExisting.has(h.id));
  const farthest = servedNew.reduce((m, h) => {
    const c = h.ring.reduce<P>((t, p) => [t[0] + p[0] / h.ring.length, t[1] + p[1] / h.ring.length], [0, 0]);
    return Math.max(m, hydrants.reduce((d, q) => Math.min(d, len(q, c)), Infinity));
  }, 0);
  const checks: UtilitiesPlan['checks'] = [
    { id: 'sewer.gravity', label: 'Homes that drain to the sewer by gravity', value: `${laterals.length - pumped.length} of ${laterals.length}`, limit: `drain ${HOUSE_DRAIN_FT} ft below the floor at 1/4 in per ft to a main ${SEWER_DEPTH_FT} ft deep or deeper, falling ${SEWER_MIN_SLOPE * 100}% to its outlet`, pass: pumped.length === 0,
      ...(pumped.length ? { detail: `${pumped.map(s => s.label).join(', ')}: a grinder pump, a deeper main or a higher floor` } : {}) },
    { id: 'sewer.sags', label: 'Street dips the sewer crosses', value: sags.length ? `${sags.length} (deepest ${Math.max(...sags.map(s => s.depthFt))} ft): main deepened, ${deepestMainFt} ft at most` : 'none',
      limit: `the main falls ${SEWER_MIN_SLOPE * 100}% or more, no deeper than ${SEWER_MAX_DEPTH_FT} ft`, pass: deepestMainFt <= SEWER_MAX_DEPTH_FT,
      ...(sags.length ? { detail: deepestMainFt <= SEWER_MAX_DEPTH_FT ? `the main runs deeper through the dip, down to ${deepestMainFt} ft under the street` : `the main would run ${deepestMainFt} ft deep: a pump station or another route` } : {}) },
    { id: 'storm.outfall', label: 'Storm outfall', value: outfall ? `to the pond, ${Math.round(lineLength(outfall) / FT)} ft` : streets.length ? 'no pond on the plan' : 'no streets', limit: 'a detention pond or a public storm sewer', pass: !!outfall || !streets.length,
      ...(!outfall && streets.length ? { detail: 'the street drainage needs somewhere to go: a detention pond or a connection to the public system' } : {}) },
    { id: 'water.hydrants', label: 'Farthest home from a hydrant', value: servedNew.length && Number.isFinite(farthest) ? `${Math.round(farthest / FT)} ft` : input.homes.length ? 'on the public street (hydrants not on record)' : 'no homes', limit: `${rules.hydrantSpacingFt} ft`, pass: !servedNew.length || farthest / FT <= rules.hydrantSpacingFt },
    ...(onExisting.size ? [{ id: 'sewer.existing', label: 'Homes on the existing public mains', value: `${onExisting.size} of ${input.homes.length}`, limit: 'confirm the main depth and capacity with Metro Water Services', pass: true }] : []),
  ];
  return { sewer: { mains: sewerMains, manholes, laterals }, water: { mains: waterMains, hydrants, services: waterServices }, electric: { conduit, services: electricServices, lights },
    storm: { trunks, inlets, crossings, outfall }, quantities, checks, sags,
    existingMains: onExisting.size ? existing.filter((_, li) => [...laterals, ...waterServices].some(s => onExisting.has(s.home) && nearestOn([existing[li]!], s.path[1]!)!.d < 0.05)) : [] };
}

/** The cost set's site rates by key, as fn_site_rates_app returns them. */
export type SiteRates = Record<string, { value?: number | string | null; unit?: string; basis?: string; note?: string } | undefined>;
/** Costs of the utilities takeoff at the cost set's unit prices. Electric services are left unpriced: the cost set
 *  carries conduit only (no conductors, transformers or utility charges). */
export function utilityCosts(q: UtilitiesPlan['quantities'], rates: SiteRates | null) {
  const r = (k: string) => { const v = Number(rates?.[k]?.value); return Number.isFinite(v) ? v : null; };
  const rows: Array<{ item: string; qty: number; unit: string; rate: number | null; key: string }> = [
    { item: 'Sewer main', qty: q.sewerMainLf, unit: 'LF', rate: r('sewer_main_lf'), key: 'sewer_main_lf' },
    { item: 'Sewer laterals', qty: q.sewerLateralLf, unit: 'LF', rate: r('sewer_lateral_lf'), key: 'sewer_lateral_lf' },
    { item: 'Sewer manholes', qty: q.manholes, unit: 'each', rate: r('manhole_ea'), key: 'manhole_ea' },
    { item: 'Water main', qty: q.waterMainLf, unit: 'LF', rate: r('water_main_lf'), key: 'water_main_lf' },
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
