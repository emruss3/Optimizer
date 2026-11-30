// The kit compiler: accepted plan + grade evidence + context + kit version + seed → placements linked to plan feature
// ids, the rejects with their reasons, and a hash of the result. Deterministic: the same inputs give the same output,
// whatever the camera or the frame.
import type { AssemblyRecipe, ExclusionMask, KitFeature } from './recipe';

export interface Placement {
  recipe: string;
  recipeVersion: string;
  featureId: string;
  anchor: string;
  /** Local metres and degrees: the assembly's origin and heading. */
  at: [number, number];
  headingDeg: number;
  /** Ground height at the origin, metres. */
  z: number;
  /** Stable variation from the feature id: which variant of planting, which shrub, which turn. */
  variant: number;
}
export interface Reject { recipe: string; featureId: string; reason: string }
export interface Compiled { placements: Placement[]; rejects: Reject[]; hash: string }

/** FNV-1a: a stable 32-bit number from a string. */
export function stableSeed(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

function inRing(x: number, y: number, ring: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!, [xj, yj] = ring[j]!;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function segDist(px: number, py: number, a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / l2)) : 0;
  return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
}
function ringDist(x: number, y: number, ring: Array<[number, number]>): number {
  if (inRing(x, y, ring)) return 0;
  let d = Infinity;
  for (let i = 0; i < ring.length; i++) d = Math.min(d, segDist(x, y, ring[i]!, ring[(i + 1) % ring.length]!));
  return d;
}

/** The footprint's sample points in plan coordinates for an origin and heading. */
function footprintSamples(r: AssemblyRecipe, at: [number, number], headingDeg: number): Array<[number, number]> {
  const [x0, y0, x1, y1] = r.constraints.footprint, n = Math.max(2, r.constraints.supportSamples);
  const c = Math.cos((headingDeg * Math.PI) / 180), s = Math.sin((headingDeg * Math.PI) / 180);
  const out: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const u = x0 + ((x1 - x0) * i) / (n - 1), v = y0 + ((y1 - y0) * j) / (n - 1);
    out.push([at[0] + u * c - v * s, at[1] + u * s + v * c]);
  }
  return out;
}

/** Where a recipe anchors on a feature: an entry walk's door end, a curb's or street edge's even spacing. */
function anchorsFor(r: AssemblyRecipe, f: KitFeature): Array<{ anchor: string; at: [number, number]; headingDeg: number }> {
  const p = f.points;
  if (p.length < 2) return [];
  const heading = (a: [number, number], b: [number, number]) => (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
  if (f.role === 'entry-walk') {
    // beside the walk at the door: one assembly each side, facing along the walk
    const door = p[0]!, next = p[1]!, h = heading(door, next);
    const nx = -Math.sin((h * Math.PI) / 180), ny = Math.cos((h * Math.PI) / 180), off = 1.1;
    return [
      { anchor: 'door-left', at: [door[0] + nx * off, door[1] + ny * off], headingDeg: h },
      { anchor: 'door-right', at: [door[0] - nx * off, door[1] - ny * off], headingDeg: h + 180 },
    ];
  }
  // linear features: one anchor every `spacing` metres of the path, the first half a spacing in
  const spacing = Math.max(4, (r.localTransforms[0]?.size[0] ?? 4) * 3);
  const out: Array<{ anchor: string; at: [number, number]; headingDeg: number }> = [];
  let walked = 0, next = spacing / 2;
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1]!, b = p[i]!, len = Math.hypot(b[0] - a[0], b[1] - a[1]), h = heading(a, b);
    while (next <= walked + len) {
      const t = (next - walked) / len;
      out.push({ anchor: `along-${out.length}`, at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], headingDeg: h });
      next += spacing;
    }
    walked += len;
  }
  return out;
}

export function compile(
  recipes: AssemblyRecipe[], features: KitFeature[], groundAt: (x: number, y: number) => number,
  masks: ExclusionMask[], kitVersion: string, seed: number,
): Compiled {
  const placements: Placement[] = [], rejects: Reject[] = [];
  for (const r of recipes) {
    for (const f of features.filter(x => r.requiredFeatureRoles.includes(x.role)).sort((a, b) => a.id.localeCompare(b.id))) {
      for (const a of anchorsFor(r, f)) {
        const samples = footprintSamples(r, a.at, a.headingDeg);
        const zs = samples.map(([x, y]) => groundAt(x, y));
        const rise = Math.max(...zs) - Math.min(...zs);
        if (!(rise <= r.constraints.maxRiseM)) { rejects.push({ recipe: r.id, featureId: f.id, reason: `${a.anchor}: the ground rises ${rise.toFixed(2)} m across the footprint (limit ${r.constraints.maxRiseM} m): it would float or dig in` }); continue; }
        const hit = masks.filter(m => r.constraints.exclusionMasks.includes(m.kind))
          .find(m => samples.some(([x, y]) => ringDist(x, y, m.ring) < r.constraints.clearanceM));
        if (hit) { rejects.push({ recipe: r.id, featureId: f.id, reason: `${a.anchor}: within ${r.constraints.clearanceM} m of ${hit.kind} ${hit.id}` }); continue; }
        placements.push({
          recipe: r.id, recipeVersion: r.version, featureId: f.id, anchor: a.anchor, at: [round(a.at[0]), round(a.at[1])],
          headingDeg: round(a.headingDeg), z: round(Math.min(...zs)), variant: stableSeed(`${seed}|${kitVersion}|${r.id}|${f.id}|${a.anchor}`) % 997,
        });
      }
    }
  }
  const hash = stableSeed(JSON.stringify({ kitVersion, seed, placements, rejects })).toString(16).padStart(8, '0');
  return { placements, rejects, hash };
}

const round = (n: number) => Math.round(n * 1000) / 1000;
