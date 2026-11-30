// The kit compiler: accepted plan + grade evidence + context + kit version + seed → placements linked to plan feature
// ids, the rejects with their reasons, and a hash of the result. Deterministic: the same inputs give the same output,
// whatever the camera or the frame.
import type { AssemblyRecipe, Container, ExclusionMask, KitFeature } from './recipe';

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
  /** For a part placed on its own: which part, and its radius, metres. */
  part?: string;
  radius?: number;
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
function edgeDist(x: number, y: number, ring: Array<[number, number]>): number {
  let d = Infinity;
  for (let i = 0; i < ring.length; i++) d = Math.min(d, segDist(x, y, ring[i]!, ring[(i + 1) % ring.length]!));
  return d;
}
/** Distance from a point to a mask: 0 inside an area (not in one of its holes), else to the nearest edge or line. */
function maskDist(x: number, y: number, m: ExclusionMask): number {
  if (m.path && m.path.length >= 2) {
    let d = Infinity;
    for (let i = 1; i < m.path.length; i++) d = Math.min(d, segDist(x, y, m.path[i - 1]!, m.path[i]!));
    return Math.max(0, d - (m.widthM ?? 0) / 2);
  }
  if (!m.ring) return Infinity;
  const holes = m.holes ?? [];
  const inside = inRing(x, y, m.ring) && !holes.some(h => inRing(x, y, h));
  if (inside) return 0;
  return Math.min(edgeDist(x, y, m.ring), ...holes.map(h => edgeDist(x, y, h)));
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
  const heading = (a: [number, number], b: [number, number]) => (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
  if (f.role === 'building-front' && f.facing && p.length >= 1) {
    // at the threshold, the frame's x out from the door along its facing, y to the side
    return [{ anchor: 'threshold', at: p[0]!, headingDeg: (Math.atan2(f.facing[1], f.facing[0]) * 180) / Math.PI }];
  }
  if (p.length < 2) return [];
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
  masks: ExclusionMask[], kitVersion: string, seed: number, containers: Container[] = [],
): Compiled {
  const placements: Placement[] = [], rejects: Reject[] = [];
  for (const r of recipes) {
    for (const f of features.filter(x => r.requiredFeatureRoles.includes(x.role)).sort((a, b) => a.id.localeCompare(b.id))) {
      for (const a of anchorsFor(r, f)) {
        if (r.constraints.partwise) { placeParts(r, f, a, groundAt, masks, containers, kitVersion, seed, placements, rejects); continue; }
        const samples = footprintSamples(r, a.at, a.headingDeg);
        const zs = samples.map(([x, y]) => groundAt(x, y));
        const rise = Math.max(...zs) - Math.min(...zs);
        if (!(rise <= r.constraints.maxRiseM)) { rejects.push({ recipe: r.id, featureId: f.id, reason: `${a.anchor}: the ground rises ${rise.toFixed(2)} m across the footprint (limit ${r.constraints.maxRiseM} m): it would float or dig in` }); continue; }
        const hit = masks.filter(m => r.constraints.exclusionMasks.includes(m.kind))
          .find(m => samples.some(([x, y]) => maskDist(x, y, m) < r.constraints.clearanceM));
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

/** Place each part of a recipe on its own (planting): inside the anchor's container, clear of its edge, of the
 *  masks and of the parts already placed, each clearance growing with the part's size. */
function placeParts(
  r: AssemblyRecipe, f: KitFeature, a: { anchor: string; at: [number, number]; headingDeg: number },
  groundAt: (x: number, y: number) => number, masks: ExclusionMask[], containers: Container[],
  kitVersion: string, seed: number, placements: Placement[], rejects: Reject[],
): void {
  const box = r.constraints.within === 'container' ? containers.find(c => inRing(a.at[0], a.at[1], c.ring)) : undefined;
  if (r.constraints.within === 'container' && !box) { rejects.push({ recipe: r.id, featureId: f.id, reason: `${a.anchor}: no container (lot) holds the anchor` }); return; }
  const c = Math.cos((a.headingDeg * Math.PI) / 180), s = Math.sin((a.headingDeg * Math.PI) / 180);
  const kinds = new Set(r.constraints.exclusionMasks);
  const here: Placement[] = [];
  r.localTransforms.forEach((t, i) => {
    const radius = t.size[0] / 2, clearance = radius * 2 + r.constraints.clearanceM;
    const x = a.at[0] + t.at[0] * c - t.at[1] * s, y = a.at[1] + t.at[0] * s + t.at[1] * c;
    const why = box && (!inRing(x, y, box.ring) || edgeDist(x, y, box.ring) <= clearance) ? `outside or at the edge of ${box.id}`
      : masks.find(m => kinds.has(m.kind) && maskDist(x, y, m) <= clearance)?.id
      ?? (here.some(p => Math.hypot(x - p.at[0], y - p.at[1]) < clearance + (p.radius ?? 0) * 2) ? 'crowds a part already placed' : null);
    if (why) { rejects.push({ recipe: r.id, featureId: f.id, reason: `${a.anchor}:${t.part}#${i}: ${why}` }); return; }
    here.push({
      recipe: r.id, recipeVersion: r.version, featureId: f.id, anchor: `${a.anchor}:${t.part}#${i}`, at: [x, y],
      headingDeg: round(a.headingDeg), z: round(groundAt(x, y)), part: t.part, radius,
      variant: stableSeed(`${seed}|${kitVersion}|${r.id}|${f.id}|${a.anchor}|${i}`) % 997,
    });
  });
  placements.push(...here);
}
