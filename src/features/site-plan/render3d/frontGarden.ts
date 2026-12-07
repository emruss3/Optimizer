import type { ApproachAnchor } from './streetDetails';
import { compile } from './kit/compile';
import { ENTRY_SHRUBS, KIT_VERSION } from './kit/recipes';
import type { ExclusionMask, KitFeature } from './kit/recipe';

type Spot = [number, number, number];
export interface FrontBed { spot: Spot; bearing: number; variant: number; kind: 'shrub' | 'perennial' }
const FRONTAGE = {
  ...ENTRY_SHRUBS, id: 'layered-entry-garden', version: '1',
  localTransforms: [
    ...ENTRY_SHRUBS.localTransforms,
    ...([
      [1.53, -1.92, .25], [1.61, 1.99, .23], [0.92, -3.11, .26], [1.08, 3.15, .24],
      [1.89, -3.85, .31], [1.71, 3.88, .29],
    ] as const).map(([x,y,size]) => ({ part: 'perennial', at: [x,y] as [number,number], size: [size,size] as [number,number] })),
  ],
};
type Line = { path: number[][]; widthM: number };
const xy = (ring: number[][]): Array<[number, number]> => ring.map(p => [p[0] ?? 0, p[1] ?? 0]);

/** Small, illustrative entry plantings. Never add any if the plan does not show both the authored entry and usable
 *  ground in its own lot. Placed through the environment kit's `entry-shrubs` recipe (render3d/kit), so the masks,
 *  the lot container and the reasons for declining are the kit's own. */
function gardens(anchors: ApproachAnchor[], authored: ReadonlySet<string>, lots: number[][][],
  occupied: number[][][][], lines: Line[], recipe: typeof ENTRY_SHRUBS): FrontBed[] {
  const features: KitFeature[] = anchors
    .filter(a => a.kind === 'walk' && a.facing && authored.has(a.building))
    .map(a => ({ id: a.id, role: 'building-front', points: [[a.threshold[0], a.threshold[1]]], facing: a.facing! }));
  if (!features.length) return [];
  const masks: ExclusionMask[] = [
    ...occupied.flatMap((rings, i) => rings[0]?.length ? [{ id: `occupied-${i}`, kind: 'building' as const, ring: xy(rings[0]), holes: rings.slice(1).map(xy) }] : []),
    ...lines.map((l, i) => ({ id: `line-${i}`, kind: 'paving' as const, path: xy(l.path), widthM: l.widthM })),
  ];
  const { placements } = compile([recipe], features, () => 0, masks, KIT_VERSION, 0, lots.map((ring, i) => ({ id: `lot-${i + 1}`, ring: xy(ring) })));
  return placements.map(p => ({ spot: [p.at[0], p.at[1], p.radius ?? 0.3], bearing: p.headingDeg, variant: p.variant, kind: p.part === 'perennial' ? 'perennial' : 'shrub' }));
}

export function frontGarden(anchors: ApproachAnchor[], authored: ReadonlySet<string>, lots: number[][][],
  occupied: number[][][][], lines: Line[]): Spot[] {
  return gardens(anchors, authored, lots, occupied, lines, ENTRY_SHRUBS).map(p => p.spot);
}

export function layeredFrontGarden(anchors: ApproachAnchor[], authored: ReadonlySet<string>, lots: number[][][],
  occupied: number[][][][], lines: Line[]): FrontBed[] {
  return gardens(anchors, authored, lots, occupied, lines, FRONTAGE);
}

/**
 * Foundation beds along the front of each home (owner, 12-07: "the landscaping is awful": a few entry plants in
 * mulch rings on bare lawn). A mulch bed about 1.2 m deep runs along every wall that faces the home's entry walk, either
 * side of the stoop and up to the drive, with a shrub every 0.9 m in it; it stops at anything paved or built.
 * `front` is a point the front faces (the home's walk); `blocked` says where nothing can be planted.
 */
export function foundationBeds(
  homes: ReadonlyArray<{ ring: number[][]; front: [number, number]; drive?: [number, number] | null }>,
  blocked: (x: number, y: number) => boolean,
): { beds: number[][][]; shrubs: Spot[]; islands: Spot[] } {
  const beds: number[][][] = [], shrubs: Spot[] = [], islands: Spot[] = [];
  const STEP = 0.9, NEAR = 0.2, DEEP = 1.25, RETURN = 3.2;
  for (const { ring: raw, front, drive } of homes) {
    const ring = raw.length > 3 && raw[0]![0] === raw[raw.length - 1]![0] && raw[0]![1] === raw[raw.length - 1]![1] ? raw.slice(0, -1) : raw;
    if (ring.length < 3) continue;
    const cx = ring.reduce((s, p) => s + (p[0] ?? 0), 0) / ring.length, cy = ring.reduce((s, p) => s + (p[1] ?? 0), 0) / ring.length;
    const fx = front[0] - cx, fy = front[1] - cy, fl = Math.hypot(fx, fy);
    if (!(fl > 0.5)) continue;
    const ffx = fx / fl, ffy = fy / fl;
    let area = 0;
    for (let i = 0; i < ring.length; i++) { const a = ring[i]!, b = ring[(i + 1) % ring.length]!; area += (a[0] ?? 0) * (b[1] ?? 0) - (b[0] ?? 0) * (a[1] ?? 0); }
    const sgn = area > 0 ? 1 : -1;
    let frontMost: [number, number] | null = null, frontScore = -Infinity;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
      const ax = a[0] ?? 0, ay = a[1] ?? 0, dx = (b[0] ?? 0) - ax, dy = (b[1] ?? 0) - ay, len = Math.hypot(dx, dy);
      if (len < 1.5) continue;
      const ux = dx / len, uy = dy / len, nx = sgn * uy, ny = -sgn * ux;
      const facing = nx * ffx + ny * ffy;
      // the walls that face the entry walk, whole; the side walls for a return from their front corner
      const isFront = facing >= 0.55, isSide = Math.abs(facing) < 0.35;
      if (!isFront && !isSide) continue;
      const proj = (t: number) => (ax + ux * t - cx) * ffx + (ay + uy * t - cy) * ffy;
      const reach = (t: number) => isFront || proj(t) >= Math.max(proj(0), proj(len)) - RETURN;
      const at = (t: number, d: number): [number, number] => [ax + ux * t + nx * d, ay + uy * t + ny * d];
      const ok = (t: number) => reach(t) && [NEAR, 0.7, DEEP].every(d => !blocked(...at(t, d)));
      let run: number[] = [];
      const flush = () => {
        if (run.length >= 2) {
          const t0 = run[0]! - STEP / 2, t1 = run[run.length - 1]! + STEP / 2;
          beds.push([at(t0, 0.08), at(t1, 0.08), at(t1, DEEP + 0.05), at(t0, DEEP + 0.05)].map(p => [p[0], p[1]]));
          run.forEach((t, k) => { const [x, y] = at(t, 0.68); shrubs.push([x, y, k % 2 ? 0.38 : 0.46]); });
        }
        run = [];
      };
      for (let t = STEP / 2; t <= len - STEP / 2 + 1e-6; t += STEP) { if (ok(t)) run.push(t); else flush(); }
      flush();
      if (isFront) for (const t of [0, len]) {
        const sc = proj(t) * 0 + (drive ? Math.hypot(ax + ux * t - drive[0], ay + uy * t - drive[1]) : 0);
        if (sc > frontScore) { frontScore = sc; frontMost = [ax + ux * t, ay + uy * t]; }
      }
    }
    // a planted island in the front yard at the corner away from the drive: a bed with a cluster of shrubs
    if (frontMost) {
      for (const out of [4.5, 3.5]) {
        const ix = frontMost[0] + ffx * out, iy = frontMost[1] + ffy * out;
        const clear = [[0, 0], [1.4, 0], [-1.4, 0], [0, 1.4], [0, -1.4]].every(([u, v]) => !blocked(ix + u!, iy + v!));
        if (!clear) continue;
        islands.push([ix, iy, 1.25]);
        for (const [u, v, r] of [[0, 0, 0.55], [0.8, 0.45, 0.4], [-0.75, 0.5, 0.42], [0.15, -0.8, 0.38]] as const) shrubs.push([ix + u, iy + v, r]);
        break;
      }
    }
  }
  return { beds, shrubs, islands };
}
