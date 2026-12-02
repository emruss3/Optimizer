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
