import type { ApproachAnchor } from './streetDetails';
import { compile } from './kit/compile';
import { ENTRY_SHRUBS, KIT_VERSION } from './kit/recipes';
import type { ExclusionMask, KitFeature } from './kit/recipe';

type Spot = [number, number, number];
type Line = { path: number[][]; widthM: number };
const xy = (ring: number[][]): Array<[number, number]> => ring.map(p => [p[0] ?? 0, p[1] ?? 0]);

/** Small, illustrative entry plantings. Never add any if the plan does not show both the authored entry and usable
 *  ground in its own lot. Placed through the environment kit's `entry-shrubs` recipe (render3d/kit), so the masks,
 *  the lot container and the reasons for declining are the kit's own. */
export function frontGarden(anchors: ApproachAnchor[], authored: ReadonlySet<string>, lots: number[][][],
  occupied: number[][][][], lines: Line[]): Spot[] {
  const features: KitFeature[] = anchors
    .filter(a => a.kind === 'walk' && a.facing && authored.has(a.building))
    .map(a => ({ id: a.id, role: 'building-front', points: [[a.threshold[0], a.threshold[1]]], facing: a.facing! }));
  if (!features.length) return [];
  const masks: ExclusionMask[] = [
    ...occupied.flatMap((rings, i) => rings[0]?.length ? [{ id: `occupied-${i}`, kind: 'building' as const, ring: xy(rings[0]), holes: rings.slice(1).map(xy) }] : []),
    ...lines.map((l, i) => ({ id: `line-${i}`, kind: 'paving' as const, path: xy(l.path), widthM: l.widthM })),
  ];
  const { placements } = compile([ENTRY_SHRUBS], features, () => 0, masks, KIT_VERSION, 0, lots.map((ring, i) => ({ id: `lot-${i + 1}`, ring: xy(ring) })));
  return placements.map(p => [p.at[0], p.at[1], p.radius ?? 0.3]);
}
