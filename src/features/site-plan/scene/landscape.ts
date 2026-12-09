// Planting for the drawing: illustration, never counted and never scheduled.
// The plan and the model draw the same trees because both read them here.
//
//  - street trees in the planting strip along a plan's own streets
//  - one or two yard trees on each lot, clear of the house and the driveway
//  - on a site with no lots, trees along the property line
//
// Nothing is planted on pavement, on a building, or outside the parcel, and no crown (as the
// model draws it) hangs over a building. The rules are the environment kit's tree recipes
// (render3d/kit/recipes.ts), placed by its compiler: one source of decoration, one set of masks.
import { compile, seeded } from '../render3d/kit/compile';
import { CROWN_DRAWN, EDGE_TREE, KIT_VERSION, STREET_TREE, TREE_CAP, YARD_TREE } from '../render3d/kit/recipes';
import type { Container, ExclusionMask, KitFeature } from '../render3d/kit/recipe';
import type { GroundFrame, Pt } from './frame';
import type { Element } from '../../../engine/types';
import type { SceneFeature, ScenePolygons } from './types';

export { CROWN_DRAWN, seeded };
export const MAX_TREES = TREE_CAP;

export interface SceneTree {
  at: Pt;
  /** Canopy radius, feet. */
  radiusFt: number;
  kind: 'street' | 'yard' | 'edge';
}

const FT = 0.3048;
const m = (ring: Pt[]): Array<[number, number]> => ring.map(p => [p[0] * FT, p[1] * FT]);
const KIND: Record<string, SceneTree['kind']> = { [STREET_TREE.id]: 'street', [YARD_TREE.id]: 'yard', [EDGE_TREE.id]: 'edge' };

export function plantTrees(features: SceneFeature[], parcel: ScenePolygons | null): SceneTree[] {
  return plantLandscape(features, parcel).trees;
}

/** The trees and the kit that placed them: its version and the hash of its placements, which the 4K manifest
 *  carries so a render says which planting it drew. */
export function plantLandscape(features: SceneFeature[], parcel: ScenePolygons | null): { trees: SceneTree[]; kit: { version: string; hash: string } } {
  const masks: ExclusionMask[] = features.flatMap(f => {
    const kind = f.role === 'building' ? 'building' : f.role === 'parking' || f.role === 'drive' || f.role === 'street' || f.styleRole === 'walk' || f.styleRole === 'driveway' ? 'paving' : null;
    return kind ? f.polygons.flatMap((poly, i) => poly[0] ? [{ id: `${f.id}#${i}`, kind, ring: m(poly[0]), holes: poly.slice(1).map(m) } as ExclusionMask] : []) : [];
  });
  const kit: KitFeature[] = [];
  for (const f of features) {
    if (f.styleRole === 'street') f.polygons.forEach((poly, i) => { if (poly[0]) kit.push({ id: i ? `${f.id}#${i}` : f.id, role: 'street-edge', points: m(poly[0]) }); });
    if (f.role === 'lot' && f.polygons[0]?.[0]) kit.push({ id: f.id, role: 'lot', points: m(f.polygons[0][0]) });
  }
  // no lots: a planted edge inside the property line
  if (!kit.some(k => k.role === 'lot')) for (const poly of parcel ?? []) {
    const outer = poly[0];
    if (outer) kit.push({ id: `edge:${outer.length}:${Math.round(outer[0]?.[0] ?? 0)}`, role: 'property-line', points: m(outer) });
  }
  const containers: Container[] = (parcel ?? []).flatMap((poly, i) => poly[0] ? [{ id: `parcel#${i}`, ring: m(poly[0]), holes: poly.slice(1).map(m) }] : []);
  const { placements, hash } = compile([STREET_TREE, YARD_TREE, EDGE_TREE], kit, () => 0, masks, KIT_VERSION, 0, containers);
  return {
    trees: placements.map(p => ({ at: [p.at[0] / FT, p.at[1] / FT] as Pt, radiusFt: (p.radius ?? 0) / FT, kind: KIND[p.recipe] ?? 'edge' })),
    kit: { version: KIT_VERSION, hash },
  };
}

/** Reference tree centers stay with the design elements in saved plans and
 * take precedence over procedural planting on both the sheet and in 3D. */
export function referenceLandscape(elements: Element[], frame: GroundFrame): ReturnType<typeof plantLandscape> | null {
  const carrier = elements.find(e => e.id.startsWith('lanes-final-sp-road-') &&
    e.metadata?.source === 'imported' && Array.isArray(e.properties?.referenceTrees));
  if (!carrier) return null;
  const input = carrier.properties.referenceTrees as unknown[];
  const trees: SceneTree[] = [];
  for (const item of input.slice(0, MAX_TREES)) {
    if (!item || typeof item !== 'object') continue;
    const { at, radiusFt } = item as { at?: unknown; radiusFt?: unknown };
    if (!Array.isArray(at) || at.length !== 2 || !at.every(Number.isFinite) ||
      typeof radiusFt !== 'number' || !Number.isFinite(radiusFt) || radiusFt <= 0 || radiusFt > 15) continue;
    trees.push({ at: frame.toFeet(at as Pt), radiusFt, kind: 'street' });
  }
  const layout = JSON.stringify(trees);
  let hash = 0x811c9dc5;
  for (let i = 0; i < layout.length; i++) hash = Math.imul(hash ^ layout.charCodeAt(i), 0x01000193);
  return { trees, kit: { version: 'lanes-final-sp-l2-v1', hash: (hash >>> 0).toString(16).padStart(8, '0') } };
}
