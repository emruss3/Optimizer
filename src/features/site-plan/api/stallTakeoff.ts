// A stall-by-stall takeoff of a plan's surface parking (audit 99ebcc9, C3: "verify individual usable stalls and access
// from the public street"; the Centennial ledger found an engine total far from the bays' own labels). Each bay is laid
// out at the design stall, 9 × 18 ft at 90°, in one or two rows by its depth. A row counts only where its stall fronts
// open onto a drive aisle, every stall must stand inside the parcel and off the buildings, and a bay counts only where
// its drive reaches the street (api/mfAccess). The label each bay carries is kept beside the fitted count.

import type { Element } from '../../../engine/types';

export const STALL = { widthFt: 9, depthFt: 18, aisleReachFt: 4 } as const;

type Ring = number[][];
type Pt = [number, number];

export interface BayTakeoff {
  id: string;
  /** the stall count the plan labels the bay with */
  label: number | null;
  /** the bay's drive reaches the street */
  served: boolean;
  rows: number;
  perRow: number;
  /** stalls the bay's rectangle holds at the design size */
  fitted: number;
  /** of those, stalls in rows whose fronts open onto an aisle, inside the parcel and off the buildings */
  usable: number;
  reason: string | null;
}

export interface StallReceipt {
  id: string;
  bayId: string;
  dimensionAndAisle: boolean;
  tracedAisle: boolean;
  center: Pt;
  /** Nominal cell from the drawn bay, not an individually surveyed stripe. */
  footprint: Pt[];
  fronts: Array<[Pt, Pt]>;
}

export interface StallTakeoff {
  receipts: StallReceipt[];
  bays: BayTakeoff[];
  labelled: number;
  fitted: number;
  /** usable stalls on bays that reach the street */
  usable: number;
}

/** Garage plates can participate in curb reach, but their stalls are checked on each garage level. */
export function surfaceBayChecks<T extends { id: string }>(checks: T[], elements: Element[]): T[] {
  const surfaceIds = new Set(elements.filter(e => (e.type === 'parking' || e.type === 'parking-bay') &&
    !e.properties?.structured && !e.properties?.apron && !e.properties?.schematic && !e.properties?.synthesized).map(e => e.id));
  return checks.filter(bay => surfaceIds.has(bay.id));
}

const inside = (x: number, y: number, r: Ring) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const xi = r[i]![0]!, yi = r[i]![1]!, xj = r[j]![0]!, yj = r[j]![1]!;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const segDist = (p: Pt, a: number[], b: number[]) => {
  const ax = a[0]!, ay = a[1]!, dx = b[0]! - ax, dy = b[1]! - ay;
  const t = Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p[0] - ax - dx * t, p[1] - ay - dy * t);
};
const nearRing = (p: Pt, r: Ring, tol: number) => inside(p[0], p[1], r) || r.some((a, i) => segDist(p, a, r[(i + 1) % r.length]!) <= tol);

/** The bay's four corners, long sides first (p0→p1 and q0→q1), or null when it is not near a rectangle. */
function rectangleOf(ring: Ring): { p0: Pt; p1: Pt; q0: Pt; q1: Pt; long: number; deep: number } | null {
  const open = (ring.length > 1 && ring[0]![0] === ring[ring.length - 1]![0] && ring[0]![1] === ring[ring.length - 1]![1] ? ring.slice(0, -1) : ring) as Pt[];
  const corners = open.filter((p, i) => {
    const a = open[(i + open.length - 1) % open.length]!, b = open[(i + 1) % open.length]!;
    const cross = (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]);
    return Math.abs(cross) > 0.02 * Math.hypot(p[0] - a[0], p[1] - a[1]) * Math.hypot(b[0] - p[0], b[1] - p[1]);
  });
  if (corners.length !== 4) return null;
  const [a, b, c, d] = corners as [Pt, Pt, Pt, Pt];
  const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
  return l1 >= l2 ? { p0: a, p1: b, q0: d, q1: c, long: l1, deep: l2 } : { p0: b, p1: c, q0: a, q1: d, long: l2, deep: l1 };
}

/**
 * The takeoff. `ftPerUnit` turns the plan's units into ground feet (EPSG:3857 metres × cos latitude ÷ 0.3048).
 * `bays` are the bays mfAccess traced (each with its label and whether its drive reaches the street).
 */
export function stallTakeoff(
  bays: Array<{ id: string; ring: Ring; stalls: number | null; served: boolean }>,
  drives: Ring[], buildings: Ring[], parcel: Ring | null, ftPerUnit: number, tracedDrives?: Ring[],
): StallTakeoff {
  const receipts: StallReceipt[] = [];
  const out: BayTakeoff[] = bays.map(bay => {
    const base = { id: bay.id, label: bay.stalls, served: bay.served };
    const rect = rectangleOf(bay.ring);
    if (!rect) return { ...base, rows: 0, perRow: 0, fitted: 0, usable: 0, reason: 'not a rectangle: laid out by hand' };
    const L = rect.long * ftPerUnit, D = rect.deep * ftPerUnit;
    const rows = D >= 2 * STALL.depthFt - 1 ? 2 : D >= STALL.depthFt - 1 ? 1 : 0;
    const perRow = Math.floor((L + 0.5) / STALL.widthFt);
    const fitted = rows * perRow;
    if (!fitted) return { ...base, rows, perRow, fitted: 0, usable: 0, reason: rows ? `shorter than one ${STALL.widthFt} ft stall` : `shallower than an ${STALL.depthFt} ft stall` };
    const mix = (u: Pt, v: Pt, t: number): Pt => [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t];
    const reach = STALL.aisleReachFt / ftPerUnit;
    // a row's fronts open onto an aisle: points along its open edge, a little outside the bay, lie on a drive
    const opensOnAisle = (edge0: Pt, edge1: Pt, away: Pt) => {
      const n = [edge0[0] - away[0], edge0[1] - away[1]], len = Math.hypot(n[0]!, n[1]!) || 1;
      const off: Pt = [(n[0]! / len) * reach * 0.6, (n[1]! / len) * reach * 0.6];
      const hits = [0.1, 0.3, 0.5, 0.7, 0.9].filter(t => { const p = mix(edge0, edge1, t); return drives.some(r => nearRing([p[0] + off[0], p[1] + off[1]], r, reach * 0.5)); }).length;
      return hits >= 3;
    };
    let usable = 0;
    const reasons = new Set<string>();
    for (let r = 0; r < rows; r++) {
      // row 0 fronts on the p edge, the last row on the q edge; a single row may front on either
      const onP = opensOnAisle(rect.p0, rect.p1, rect.q0), onQ = opensOnAisle(rect.q0, rect.q1, rect.p0);
      const fronts = rows === 1 ? onP || onQ : r === 0 ? onP : onQ;
      if (!fronts) reasons.add('a row does not open onto a drive aisle');
      const u0 = mix(rect.p0, rect.q0, r / rows), u1 = mix(rect.p1, rect.q1, r / rows), v0 = mix(rect.p0, rect.q0, (r + 1) / rows), v1 = mix(rect.p1, rect.q1, (r + 1) / rows);
      for (let i = 0; i < perRow; i++) {
        const t = (i + 0.5) / perRow, c0 = mix(u0, u1, t), c1 = mix(v0, v1, t), c: Pt = [(c0[0] + c1[0]) / 2, (c0[1] + c1[1]) / 2];
        const insideParcel = !parcel || inside(c[0], c[1], parcel);
        const offBuildings = !buildings.some(b => inside(c[0], c[1], b));
        if (!insideParcel) reasons.add('stalls outside the parcel');
        if (!offBuildings) reasons.add('stalls under a building');
        const atDrive = (p: Pt, opposite: Pt) => {
          if (!tracedDrives) return bay.served;
          const dx = p[0] - opposite[0], dy = p[1] - opposite[1];
          const length = Math.hypot(dx,dy) || 1;
          const probe: Pt = [p[0] + dx / length * reach * 0.6, p[1] + dy / length * reach * 0.6];
          return tracedDrives.some(drive => nearRing(probe, drive, reach * 0.5));
        };
        const dimensionAndAisle = fronts && insideParcel && offBuildings;
        const tracedAisle = bay.served && ((rows === 1 || r === 0) && atDrive(c0,c1)
          || (rows === 1 || r === rows-1) && atDrive(c1,c0));
        const a = mix(u0, u1, i / perRow), b = mix(u0, u1, (i + 1) / perRow);
        const d = mix(v0, v1, i / perRow), e = mix(v0, v1, (i + 1) / perRow);
        const frontEdges: Array<[Pt, Pt]> = [];
        if (rows === 1 || r === 0) frontEdges.push([a,b]);
        if (rows === 1 || r === rows - 1) frontEdges.push([d,e]);
        receipts.push({ id: `${bay.id}:r${r}:s${i}`, bayId:bay.id, dimensionAndAisle, tracedAisle, center:c, footprint:[a,b,e,d,a], fronts:frontEdges });
        if (dimensionAndAisle && tracedAisle) usable++;
      }
    }
    if (!bay.served) reasons.add('its drive does not reach the street');
    return { ...base, rows, perRow, fitted, usable: bay.served ? usable : 0, reason: reasons.size ? [...reasons].join('; ') : null };
  });
  return {
    bays: out,
    receipts,
    labelled: out.reduce((s, b) => s + (b.label ?? 0), 0),
    fitted: out.reduce((s, b) => s + b.fitted, 0),
    usable: out.reduce((s, b) => s + b.usable, 0),
  };
}

/** The takeoff in one line, beside the plan's own counts. */
export function stallTakeoffLine(t: StallTakeoff): string {
  const short = t.bays.filter(b => b.reason);
  return `Stall takeoff at ${STALL.widthFt} × ${STALL.depthFt} ft: ${t.usable.toLocaleString()} usable of ${t.fitted.toLocaleString()} that fit the bays (bays labelled ${t.labelled.toLocaleString()})${short.length ? ` · ${short.length} bay${short.length === 1 ? '' : 's'} short: ${[...new Set(short.map(b => b.reason))].join('; ')}` : ''}`;
}
