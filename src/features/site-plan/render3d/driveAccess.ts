/**
 * One access length for a one-lot (or infill) plan: the drawn driveway from the house to the
 * street it meets (site audit 12-10, LIVE-8). Grading, utilities and the budget all read this
 * path so Inspector, Grading and Utilities stop disagreeing on three different distances.
 */
import { centrelines } from './serviceCorridor';

type P = [number, number];
const FT = 0.3048;

const dist = (a: P, b: P) => Math.hypot(b[0] - a[0], b[1] - a[1]);
export const pathLengthM = (l: P[]) => (l.length < 2 ? 0 : l.slice(1).reduce((t, q, i) => t + dist(l[i]!, q), 0));
export const pathLengthFt = (l: P[]) => Math.round((pathLengthM(l) / FT) * 10) / 10;

function nearestOn(lines: P[][], p: P): { at: P; d: number; line: number } | null {
  let best: { at: P; d: number; line: number } | null = null;
  lines.forEach((l, li) => {
    for (let i = 1; i < l.length; i++) {
      const a = l[i - 1]!, b = l[i]!, dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
      const at: P = [a[0] + dx * t, a[1] + dy * t], d = dist(at, p);
      if (!best || d < best.d) best = { at, d, line: li };
    }
  });
  return best;
}

/** The grid used for a pavement's centreline stops inside both ends of a driveway.
 *  Continue the last segment to its first intersection with the pavement edge. */
function pavementEnd(ring: P[], previous: P, end: P): P {
  const dx = end[0] - previous[0], dy = end[1] - previous[1];
  let nearest = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
    const ex = b[0] - a[0], ey = b[1] - a[1], cross = dx * ey - dy * ex;
    if (Math.abs(cross) < 1e-9) continue;
    const x = a[0] - end[0], y = a[1] - end[1];
    const t = (x * ey - y * ex) / cross, u = (x * dy - y * dx) / cross;
    if (t >= 0 && u >= -1e-9 && u <= 1 + 1e-9) nearest = Math.min(nearest, t);
  }
  return Number.isFinite(nearest) ? [end[0] + nearest * dx, end[1] + nearest * dy] : end;
}

/** The longest centreline of a driveway polygon (metres). Only a single, unbranched infill drive
 *  has two terminal ends. Keep every interior bend and leave shared runs and junctions alone. */
export function drivewayCentreline(ring: P[], endToEnd = false): P[] | null {
  return driveRun(ring, endToEnd)?.path ?? null;
}

function driveRun(ring: P[], endToEnd: boolean) {
  if (ring.length < 3) return null;
  const lines = centrelines([ring]);
  if (!lines.length) return null;
  const { path, ends } = lines.sort((a, b) => pathLengthM(b.path) - pathLengthM(a.path))[0]!;
  const continuous = lines.length === 1 && ends[0] && ends[1];
  if (!endToEnd || !continuous) return { path, continuous };
  const last = path.length - 1;
  return { continuous, path: [pavementEnd(ring, path[1]!, path[0]!), ...path.slice(1, last), pavementEnd(ring, path[last - 1]!, path[last]!)] };
}

/**
 * Path along the drawn driveway from the house to the public street it meets. Null when there is
 * no driveway that reaches a street, or the house does not meet that driveway.
 */
export function accessAlongDrive(input: {
  home: { id: string; ring: P[] };
  driveways: P[][];
  existingStreets: P[][];
  /** Parcel edges along a public street. Where known a single-lot drive must meet one. */
  frontage?: P[][];
  /** Use only the drawn centreline measured in the lot schedule. The public road can be offset from its edge. */
  drawnLengthOnly?: boolean;
}): { home: string; path: P[]; lengthFt: number } | null {
  const frontage = input.drawnLengthOnly ? (input.frontage ?? []).filter(l => l.length >= 2) : [];
  const streets = frontage.length ? frontage : input.existingStreets.filter(l => l.length >= 2);
  if (!streets.length || input.home.ring.length < 3) return null;
  const house = [...input.home.ring, input.home.ring[0]!];
  const houseEdge = (p: P) => input.drawnLengthOnly
    ? nearestOn([house], p)?.d ?? Infinity : Math.min(...input.home.ring.map(q => dist(q, p)));
  let best: { path: P[]; lengthFt: number } | null = null;
  for (const drive of input.driveways) {
    const run = driveRun(drive, !!input.drawnLengthOnly && input.driveways.length === 1);
    // A single arm ending at a junction is useful for an axis study, but cannot establish a service route.
    if (!run || run.path.length < 2 || (input.drawnLengthOnly && !run.continuous)) continue;
    const centre = run.path;
    // orient: end nearer the house first, end nearer the street last
    const houseAtStart = houseEdge(centre[0]!) <= houseEdge(centre[centre.length - 1]!);
    const ordered = houseAtStart ? centre : [...centre].reverse();
    const streetHit = nearestOn(streets, ordered[ordered.length - 1]!);
    // Only a mapped road centreline can be offset by the street width. A known frontage
    // must coincide with the drawn end, to the same precision as the utility tie-in.
    if (!streetHit || (frontage.length ? streetHit.d >= 0.05 : streetHit.d > 12)) continue;
    if (input.drawnLengthOnly) {
      // A side of the pavement can touch the house while this run ends well short of it.
      if (houseEdge(ordered[0]!) > 0.5 || pathLengthM(ordered) < 2) continue;
      const lengthFt = pathLengthFt(ordered);
      if (!best || lengthFt > best.lengthFt) best = { path: ordered, lengthFt };
      continue;
    }
    // house centre → nearest point on the drive, then along the drive to the street end
    const hx = input.home.ring.reduce((t, q) => t + q[0], 0) / input.home.ring.length;
    const hy = input.home.ring.reduce((t, q) => t + q[1], 0) / input.home.ring.length;
    const onDrive = nearestOn([ordered], [hx, hy]);
    if (!onDrive || onDrive.d > 20) continue;
    // trim the centreline from the house attachment to the street end
    let startIdx = 0, bestD = Infinity;
    for (let i = 0; i < ordered.length; i++) {
      const d = dist(ordered[i]!, onDrive.at);
      if (d < bestD) { bestD = d; startIdx = i; }
    }
    const path: P[] = [onDrive.at, ...ordered.slice(startIdx + 1)];
    if (streetHit.d > 0.05) path.push(streetHit.at);
    // drop duplicate first point when onDrive.at ≈ ordered[startIdx]
    const cleaned = path.filter((p, i) => i === 0 || dist(p, path[i - 1]!) > 0.05);
    if (cleaned.length < 2) continue;
    const lengthFt = pathLengthFt(cleaned);
    if (!best || lengthFt > best.lengthFt) best = { path: cleaned, lengthFt };
  }
  return best ? { home: input.home.id, path: best.path, lengthFt: best.lengthFt } : null;
}

/** True when the engine's stated drive length disagrees with the drawn driveway by more than a few feet. */
export function engineDriveDisagrees(planFt: number, engineFt: number | null | undefined, tolFt = 25): boolean {
  if (engineFt == null || !Number.isFinite(engineFt) || engineFt <= 0 || planFt <= 0) return false;
  return Math.abs(planFt - engineFt) > tolFt;
}
