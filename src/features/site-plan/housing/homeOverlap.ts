/**
 * A subdivision is not thrown away because one home overlaps another.
 *
 * Owner, 12-10: "The goal is to max out units on the site." 0 Delk Ave (fid 675423) drew nothing on the live site
 * that day: two house pads in the engine's answer lay over each other, and the geometry gate refused the whole plan,
 * its lots and its drive included. When homes over homes are the only thing the gate finds, the plan is kept:
 *
 *   1. One home of the pair is moved inside its own lot, the shortest distance that clears: the smaller one first,
 *      unless only one of the two stands off its own lot (that one belongs back on it). If the first has no room the
 *      other is tried, so a home is given up only when neither can move.
 *   2. If neither clears, that first home is left off. Its lot stays on the plan, tagged Empty.
 *   3. One line says what was done, by lot, with the overlap in sq ft.
 *
 * A moved home keeps the lot's recorded setbacks, edge by edge, as a chosen home does (lotFit). Where the lot's
 * front edge cannot be told, a home already on its lot keeps the yard it had from each line (so a home the engine
 * set between the setbacks stays between them), and a home off its lot must keep the largest setback from every
 * line. Any other failure (a home over a drive, a street over a home) is not touched: the gate rejects that plan
 * as before.
 */
import type { Element } from '../../../engine/types';
import { OVERLAP_TYPES, validatePlanElements } from '../../../engine/validatePlan';
import { METERS_PER_FOOT } from '../../../engine/units';
import { DEFAULT_HOME_SETBACKS, parentLotOf } from './eligibility';
import { isMappedHomeExclusion, lotEdgeSetbacks, lotGeometry, pointInPolygon, type Pt } from './lotFit';

export interface HomeOverlapChange {
  homeId: string;
  /** "lot 4", or the home's own name when no lot is drawn for it */
  lot: string;
  action: 'moved' | 'left off';
  /** how far the home was moved, ground feet */
  movedFt?: number;
  /** what it overlapped its neighbour by, ground square feet (the gate's own figure) */
  overlapSqFt: number;
}

export interface HomeOverlapResult {
  elements: Element[];
  changes: HomeOverlapChange[];
  /** the one line for the sheet */
  note: string;
}

// Positions are tried 2 ft apart, nearest first (a provisional pad is not placed to the inch). On a very large lot
// the spacing grows, and the search stops after MAX_TRIES positions that keep the yards but do not clear: about
// 45 ft in every direction, more than a home's own width.
const STEP_FT = 2;
const MAX_STEPS = 160;
const MAX_TRIES = 1500;
// a home the engine set exactly on a setback line reads a hair inside it after the projection
const YARD_SLACK_FT = 0.05;
// how many homes the sheet's line gives a distance and an area for, one by one
const MAX_ITEMISED = 3;

const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1];
const cross = (a: Pt, b: Pt) => a[0] * b[1] - a[1] * b[0];

function pointSegDist(p: Pt, a: Pt, b: Pt): number {
  const ab = sub(b, a);
  const L2 = dot(ab, ab);
  const t = L2 > 0 ? Math.max(0, Math.min(1, dot(sub(p, a), ab) / L2)) : 0;
  return Math.hypot(p[0] - (a[0] + ab[0] * t), p[1] - (a[1] + ab[1] * t));
}
function segsCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const d1 = cross(sub(b, a), sub(c, a)), d2 = cross(sub(b, a), sub(d, a));
  const d3 = cross(sub(d, c), sub(a, c)), d4 = cross(sub(d, c), sub(b, c));
  return d1 * d2 < 0 && d3 * d4 < 0;
}
/** Distance from a ring to one segment: 0 when they cross. */
function ringSegDist(ring: Pt[], c: Pt, d: Pt): number {
  let m = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
    if (segsCross(a, b, c, d)) return 0;
    m = Math.min(m, pointSegDist(a, c, d), pointSegDist(c, a, b), pointSegDist(d, a, b));
  }
  return m;
}
/** The yard a ring keeps from each edge of its lot, or null when the ring is not wholly inside the lot. */
function yards(ring: Pt[], lot: Pt[]): number[] | null {
  if (!ring.every(p => pointInPolygon(p, lot))) return null;
  const out = lot.map((c, i) => ringSegDist(ring, c, lot[(i + 1) % lot.length]!));
  return out.every(d => d > 0) ? out : null;
}

const outerRing = (el: Element): Pt[] | null => {
  const r = (el.geometry as { coordinates?: number[][][] } | undefined)?.coordinates?.[0];
  return Array.isArray(r) && r.length >= 4 ? (r as Pt[]) : null;
};
const boxOf = (ring: Pt[]): [number, number, number, number] => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of ring) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return [x0, y0, x1, y1];
};
const ringArea = (ring: Pt[]): number => {
  let a = 0;
  for (let i = 0; i < ring.length - 1; i++) a += cross(ring[i]!, ring[i + 1]!);
  return Math.abs(a) / 2;
};
const isGateSubject = (e: Element) => OVERLAP_TYPES.includes(e.type) && e.properties?.structured !== true;
/** The gate's own measure of one pair. Held-out land is not a gate subject, so it is measured as a building would be. */
const overlapsHome = (home: Element, other: Element): boolean =>
  !validatePlanElements([home, isGateSubject(other) ? other : { ...other, type: 'building', properties: {} }]).ok;
/** Whether the home stands wholly on its own lot. */
function onOwnLot(home: Element, plan: Element[]): boolean {
  const lot = parentLotOf(home, plan);
  const lotRing = lot && outerRing(lot);
  return !!lotRing && (outerRing(home) ?? []).every(p => pointInPolygon(p, lotRing));
}

/** The home moved inside its own lot by the shortest distance that clears everything, or null when it has no room. */
function moveInsideLot(home: Element, plan: Element[]): { home: Element; movedFt: number } | null {
  const lot = parentLotOf(home, plan);
  const g = lot && lotGeometry(lot, plan, DEFAULT_HOME_SETBACKS);
  const homeRing = outerRing(home);
  const lotRing = lot && outerRing(lot);
  if (!lot || !g || !homeRing || !lotRing) return null;
  const lotFt = g.ringFt;
  const homeFt = homeRing.slice(0, -1).map(p => g.frame.toFeet(p));

  const byEdge = lotEdgeSetbacks(g);
  const least = Math.min(g.setbacks.front, g.setbacks.side, g.setbacks.rear);
  const most = Math.max(g.setbacks.front, g.setbacks.side, g.setbacks.rear);
  const had = yards(homeFt, lotFt);
  const need = lotFt.map((_, i) => (byEdge ? byEdge[i]! : Math.max(least, Math.min(had?.[i] ?? most, most))) - YARD_SLACK_FT);

  // everything the home could meet inside its lot: the gate's subjects and the land held out of building
  const lb = boxOf(lotRing);
  const near = plan.filter(e => {
    if (e.id === home.id || e.id === lot.id || !(isGateSubject(e) || isMappedHomeExclusion(e))) return false;
    const r = outerRing(e);
    if (!r) return false;
    const b = boxOf(r);
    return !(b[2] < lb[0] || lb[2] < b[0] || b[3] < lb[1] || lb[3] < b[1]);
  });

  // positions on a grid laid along the lot's longest line, so a home on a setback line slides along it, not into the yard
  let u: Pt = [1, 0], longest = 0;
  lotFt.forEach((p, i) => {
    const e = sub(lotFt[(i + 1) % lotFt.length]!, p), L = Math.hypot(e[0], e[1]);
    if (L > longest) { longest = L; u = [e[0] / L, e[1] / L]; }
  });
  const w: Pt = [-u[1], u[0]];
  const span = (axis: Pt): { lo: number; hi: number; step: number } | null => {
    const l = lotFt.map(p => dot(p, axis)), h = homeFt.map(p => dot(p, axis));
    const lo = Math.min(...l) - Math.min(...h), hi = Math.max(...l) - Math.max(...h);
    return hi > lo ? { lo, hi, step: Math.max(STEP_FT, (hi - lo) / MAX_STEPS) } : null;
  };
  const along = span(u), across = span(w);
  if (!along || !across) return null;
  const offsets: Array<{ d: Pt; r: number }> = [];
  for (let i = Math.ceil(along.lo / along.step); i * along.step <= along.hi; i++) {
    for (let j = Math.ceil(across.lo / across.step); j * across.step <= across.hi; j++) {
      const a = i * along.step, b = j * across.step;
      if (i !== 0 || j !== 0) offsets.push({ d: [u[0] * a + w[0] * b, u[1] * a + w[1] * b], r: Math.hypot(a, b) });
    }
  }
  offsets.sort((p, q) => p.r - q.r);
  let tries = 0;
  for (const { d, r } of offsets) {
    const got = yards(homeFt.map(p => [p[0] + d[0], p[1] + d[1]] as Pt), lotFt);
    if (!got || got.some((y, i) => y < need[i]!)) continue;
    if (++tries > MAX_TRIES) break;
    const dx = (d[0] * METERS_PER_FOOT) / g.frame.kx, dy = (d[1] * METERS_PER_FOOT) / g.frame.ky;
    const moved: Element = {
      ...home,
      geometry: { ...home.geometry, coordinates: home.geometry.coordinates.map(ring => ring.map(p => [p[0]! + dx, p[1]! + dy])) },
    };
    if (near.every(n => !overlapsHome(moved, n))) return { home: moved, movedFt: r };
  }
  return null;
}

const list = (items: string[]): string =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

/** "1 home left off lot 4: it overlapped its neighbour by 1,130 sq ft" */
export function homeOverlapNote(changes: HomeOverlapChange[]): string {
  const say = (action: HomeOverlapChange['action']): string | null => {
    const c = changes.filter(x => x.action === action);
    if (!c.length) return null;
    const one = c.length === 1;
    // "lot 4", "lots 4 and 7"; a home with no lot drawn for it keeps its own name
    const numbered = c.every(x => /^lot \d+$/.test(x.lot));
    // The line stays one line. Past MAX_ITEMISED homes a figure for each no longer reads (a 43-lot plan with 21
    // pairs gave a line of 60 numbers): the lots are named in order, with the largest overlap only.
    if (c.length > MAX_ITEMISED) {
      const lots = numbered ? `lots ${list(c.map(x => Number(x.lot.slice(4))).sort((a, b) => a - b).map(String))}` : list(c.map(x => x.lot));
      const most = Math.round(Math.max(...c.map(x => x.overlapSqFt))).toLocaleString('en-US');
      return `${c.length} homes ${action === 'moved' ? 'moved on' : 'left off'} ${lots}: they overlapped their neighbours by up to ${most} sq ft`;
    }
    const where = numbered ? `lot${one ? '' : 's'} ${list(c.map(x => x.lot.slice(4)))}` : list(c.map(x => x.lot));
    const did = action === 'moved'
      ? `moved ${list(c.map(x => String(Math.max(1, Math.round(x.movedFt ?? 0)))))} ft on ${where}`
      : `left off ${where}`;
    const by = list(c.map(x => Math.round(x.overlapSqFt).toLocaleString('en-US')));
    return `${c.length} home${one ? '' : 's'} ${did}: ${one ? 'it' : 'they'} overlapped ${one ? 'its neighbour' : 'their neighbours'} by ${by} sq ft`;
  };
  return [say('left off'), say('moved')].filter(Boolean).join(' · ');
}

/**
 * The plan with its overlapping homes settled, or null when there is nothing to settle here: the plan already
 * passes the gate, or it fails for something other than a home over a home (the gate then rejects it as before).
 */
export function keepPlanOnHomeOverlap(elements: Element[]): HomeOverlapResult | null {
  let plan = elements;
  const changes: HomeOverlapChange[] = [];
  // each pass settles one home for good (a moved home clears everything; a home left off is gone)
  for (let pass = elements.length; pass >= 0; pass--) {
    const v = validatePlanElements(plan);
    if (v.ok) return changes.length ? { elements: plan, changes, note: homeOverlapNote(changes) } : null;
    if (pass === 0 || !v.overlaps.length || v.overlaps.some(o => o.aType !== 'building' || o.bType !== 'building')) return null;
    const worst = v.overlaps[0]!;
    const pair = [worst.aId, worst.bId].map(id => plan.find(e => e.id === id));
    if (!pair.every((h): h is Element => !!h && h.properties?.house === true && !!outerRing(h))) return null;
    // the smaller home first; a home standing off its own lot goes ahead of one that is on its lot
    const order = [...pair]
      .sort((a, b) => ringArea(outerRing(a)!) - ringArea(outerRing(b)!))
      .sort((a, b) => Number(onOwnLot(a, plan)) - Number(onOwnLot(b, plan)));
    // "lot 3"; a home with no lot drawn for it goes by its own name ("House 3")
    const lotLabel = (h: Element) => (parentLotOf(h, plan)?.name ?? (h.name ?? h.id).split(' · ')[0]!).replace(/^Lot (\d+)$/, 'lot $1');
    let moved: { from: Element; home: Element; movedFt: number } | null = null;
    for (const from of order) {
      const to = moveInsideLot(from, plan);
      if (to) { moved = { from, ...to }; break; }
    }
    if (moved) {
      const { from, home, movedFt } = moved;
      plan = plan.map(e => (e.id === from.id ? home : e));
      changes.push({ homeId: from.id, lot: lotLabel(from), action: 'moved', movedFt, overlapSqFt: worst.areaSqFt });
      continue;
    }
    const out = order[0]!;
    const lot = parentLotOf(out, plan);
    changes.push({ homeId: out.id, lot: lotLabel(out), action: 'left off', overlapSqFt: worst.areaSqFt });
    plan = plan.filter(e => e.id !== out.id).map(e => (e.id !== lot?.id ? e : {
      ...e,
      // the lot's tag on the sheet reads "Empty" where the home's "3 bed · 917 sf" was
      properties: { ...e.properties, houseLabel: 'Empty', houseBeds: undefined, houseBaths: undefined, houseFootprintSf: undefined },
    }));
  }
  return null;
}
