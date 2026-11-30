/**
 * Designated site-entry anchoring (live audit Ocala / Gallatin).
 *
 * The seed emits `drives[].entry_2274` on the primary fabric midpoint even when
 * access.side is "none" and the aisle-first network actually approaches the
 * street elsewhere along that frontage (Gallatin ~167 ft, Ocala ~138 ft). A
 * different part of the same driveway is typically ~3 ft from the primary
 * segment. This module re-anchors the designated entry to the drive↔frontage
 * contact and, when needed, builds a short curb spur so the drawn network
 * reaches the mapped street edge.
 */
import type { LineString, Point, Polygon } from 'geojson';
import { geom2274To4326 } from '../../../utils/tnStatePlane';
import { feature4326To3857 } from '../../../utils/reproject';

export type Pt = [number, number];

export interface DriveFrontageContact {
  /** Point on the drive ring nearest the frontage. */
  drivePt: Pt;
  /** Point on the frontage nearest the drive. */
  frontagePt: Pt;
  /** Canvas-metre gap between those points. */
  gapM: number;
}

export interface EntryAnchorResult {
  /** Designated entry after anchoring (on the frontage contact). */
  entry: Pt;
  /** True when the engine entry was replaced. */
  reanchored: boolean;
  /** Original engine entry, when one was supplied. */
  previous: Pt | null;
  contact: DriveFrontageContact;
  /**
   * Short spur polygon (EPSG:3857) from the drive to the frontage when the
   * network stops short of the curb. Null when already touching.
   */
  spur: Polygon | null;
}

/** ~33 ft — well below the live Ocala/Gallatin mid-frontage misses (~140–170 ft). */
export const ENTRY_REANCHOR_FT = 33;
/** ~10 ft — drive must nearly reach a mapped frontage before we trust the contact. */
export const DRIVE_NEAR_FRONTAGE_FT = 10;
/** ~1 ft — below this, no spur is needed. */
export const SPUR_MIN_GAP_FT = 1;

const FT_PER_M = 1 / 0.3048;

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): { d: number; q: Pt } {
  const ex = bx - ax;
  const ey = by - ay;
  const len2 = ex * ex + ey * ey;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * ex + (py - ay) * ey) / len2)) : 0;
  const q: Pt = [ax + t * ex, ay + t * ey];
  return { d: Math.hypot(px - q[0], py - q[1]), q };
}

/** Nearest pair of points between a polyline/ring and an open frontage line. */
export function nearestPair(a: number[][], b: number[][]): DriveFrontageContact | null {
  let best: DriveFrontageContact | null = null;
  const consider = (from: Pt, to: Pt, d: number) => {
    if (!best || d < best.gapM) best = { drivePt: from, frontagePt: to, gapM: d };
  };
  for (const pt of a) {
    const px = pt[0] ?? 0;
    const py = pt[1] ?? 0;
    for (let i = 1; i < b.length; i++) {
      const ax = b[i - 1]?.[0] ?? 0;
      const ay = b[i - 1]?.[1] ?? 0;
      const bx = b[i]?.[0] ?? 0;
      const by = b[i]?.[1] ?? 0;
      const { d, q } = segDist(px, py, ax, ay, bx, by);
      consider([px, py], q, d);
    }
  }
  for (const pt of b) {
    const px = pt[0] ?? 0;
    const py = pt[1] ?? 0;
    for (let i = 1; i < a.length; i++) {
      const ax = a[i - 1]?.[0] ?? 0;
      const ay = a[i - 1]?.[1] ?? 0;
      const bx = a[i]?.[0] ?? 0;
      const by = a[i]?.[1] ?? 0;
      const { d, q } = segDist(px, py, ax, ay, bx, by);
      consider(q, [px, py], d);
    }
  }
  return best;
}

export function nearestDriveFrontageContact(
  driveRings: number[][][],
  frontageLines: number[][][],
): DriveFrontageContact | null {
  let best: DriveFrontageContact | null = null;
  for (const drive of driveRings) {
    if (!drive || drive.length < 2) continue;
    for (const front of frontageLines) {
      if (!front || front.length < 2) continue;
      const pair = nearestPair(drive, front);
      if (pair && (!best || pair.gapM < best.gapM)) best = pair;
    }
  }
  return best;
}

function to3857Point(g: Point | null | undefined): Pt | null {
  if (!g || g.type !== 'Point' || !Array.isArray(g.coordinates)) return null;
  try {
    const c = (feature4326To3857(geom2274To4326(g as never) as never) as Point).coordinates;
    if (!Number.isFinite(c?.[0]) || !Number.isFinite(c?.[1])) return null;
    return [c[0]!, c[1]!];
  } catch {
    return null;
  }
}

function to3857Line(g: LineString | null | undefined): number[][] | null {
  if (!g || g.type !== 'LineString' || !Array.isArray(g.coordinates) || g.coordinates.length < 2) return null;
  try {
    const out = feature4326To3857(geom2274To4326(g as never) as never) as LineString;
    return out.coordinates as number[][];
  } catch {
    return null;
  }
}

function to3857Ring(g: Polygon | null | undefined): number[][] | null {
  if (!g || g.type !== 'Polygon') return null;
  const ring = g.coordinates?.[0];
  if (!ring || ring.length < 4) return null;
  try {
    const out = feature4326To3857(geom2274To4326(g as never) as never) as Polygon;
    const r = out.coordinates?.[0];
    return r && r.length >= 4 ? (r as number[][]) : null;
  } catch {
    return null;
  }
}

/** Flat rectangle spur from drive contact to frontage contact (half-width ~12 ft). */
export function curbSpurPolygon(from: Pt, to: Pt, halfWidthM = 3.7): Polygon | null {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const len = Math.hypot(dx, dy);
  if (!(len > 1e-6)) return null;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy * halfWidthM;
  const py = ux * halfWidthM;
  const ring: number[][] = [
    [from[0] + px, from[1] + py],
    [from[0] - px, from[1] - py],
    [to[0] - px, to[1] - py],
    [to[0] + px, to[1] + py],
    [from[0] + px, from[1] + py],
  ];
  return { type: 'Polygon', coordinates: [ring] };
}

/**
 * Re-anchor a designated entry when the engine point sits on (or near) a
 * mapped frontage but the drawn drive approaches that frontage elsewhere.
 */
export function anchorSiteEntry(input: {
  entry2274?: Point | null;
  driveGeom2274?: Polygon | null;
  /** Primary fabric frontage, plus any other mapped segments. */
  frontage2274?: Array<LineString | null | undefined> | null;
  /** Already-projected frontage lines in the plan frame (EPSG:3857). */
  frontageLines3857?: number[][][] | null;
  /** Already-projected drive rings in the plan frame. */
  driveRings3857?: number[][][] | null;
  reanchorFt?: number;
  nearFrontageFt?: number;
  spurMinGapFt?: number;
}): EntryAnchorResult | null {
  const driveRings = input.driveRings3857?.length
    ? input.driveRings3857
    : (() => {
        const r = to3857Ring(input.driveGeom2274 ?? null);
        return r ? [r] : [];
      })();
  const frontageLines = input.frontageLines3857?.length
    ? input.frontageLines3857
    : (input.frontage2274 ?? [])
        .map(to3857Line)
        .filter((l): l is number[][] => !!l && l.length >= 2);
  if (!driveRings.length || !frontageLines.length) return null;

  const contact = nearestDriveFrontageContact(driveRings, frontageLines);
  if (!contact) return null;

  const nearFrontageM = (input.nearFrontageFt ?? DRIVE_NEAR_FRONTAGE_FT) / FT_PER_M;
  if (contact.gapM > nearFrontageM) return null; // drive does not approach a mapped frontage

  const previous = to3857Point(input.entry2274 ?? null);
  const reanchorM = (input.reanchorFt ?? ENTRY_REANCHOR_FT) / FT_PER_M;
  const entryDist = previous
    ? Math.hypot(previous[0] - contact.frontagePt[0], previous[1] - contact.frontagePt[1])
    : Infinity;
  const reanchored = !previous || entryDist > reanchorM;
  const entry = reanchored ? contact.frontagePt : previous;

  const spurMinM = (input.spurMinGapFt ?? SPUR_MIN_GAP_FT) / FT_PER_M;
  const spur = contact.gapM >= spurMinM
    ? curbSpurPolygon(contact.drivePt, contact.frontagePt)
    : null;

  return { entry, reanchored, previous, contact, spur };
}

/** True when the solver reserved no access-lane side (seed emits the string "none"). */
export function hasAccessLaneSide(side: string | null | undefined): boolean {
  return !!side && side !== 'none';
}
