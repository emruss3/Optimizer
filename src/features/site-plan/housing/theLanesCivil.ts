import polygonClipping, { type Pair, type Polygon } from 'polygon-clipping';
import type { Element } from '../../../engine/types';
import { feature4326To3857, lngLat4326ToMercator3857 } from '../../../utils/reproject';
import { geom2274To4326, tn2274ToLngLat } from '../../../utils/tnStatePlane';
import { pointInPolygon, polygonArea, type Pt } from '../scene/frame';
import type { LanesBlock } from './theLanesBlock';
import type { ParcelTopo } from '../api/parcelTopo';

export const LANES_CIVIL_ROAD_PREFIX = 'lanes-final-sp-road-';
const replaced = new Set(['lanes-edith-circle', 'lanes-hudson-way', 'lanes-sidewalk-edith', 'lanes-sidewalk-hudson']);
export interface LanesCivilData {
  plan: string;
  roads: number[][][][];
  walks: { id: string; path: number[][] }[];
  trees: { id: string; at: number[]; species: string }[];
  /** Back-of-curb trace from the approved plan face, rendered only. */
  curbRuns?: Array<{ id: string; back: [[number, number], [number, number]]; outside: 'left' | 'right' }>;
}

export type LanesApprovedGrade = Pick<ParcelTopo, 'datum' | 'units' | 'source' | 'spacing_ft' | 'grid'> & { heightsFt: number[] };
function walkBand(path: number[][]): number[][][][] {
  // C1.1 calls for five-foot interior walks. This is a reconstructed band
  // around the traced centerline, not a surveyed pair of sidewalk edges.
  const half = 2.5, bands: Polygon[] = [];
  for (let i = 1; i < path.length; i++) {
    const [ax, ay] = path[i - 1]!, [bx, by] = path[i]!;
    const dx = bx! - ax!, dy = by! - ay!, length = Math.hypot(dx, dy);
    if (length < 0.06) continue;
    const nx = -dy / length * half, ny = dx / length * half;
    const a: Pair = [ax! + nx, ay! + ny];
    bands.push([[a, [bx! + nx, by! + ny], [bx! - nx, by! - ny], [ax! - nx, ay! - ny], a]]);
  }
  for (const [x, y] of path.slice(1, -1)) {
    bands.push([Array.from({ length: 13 }, (_, i) =>
      [x! + half * Math.cos(i * Math.PI / 6), y! + half * Math.sin(i * Math.PI / 6)] as Pair)]);
  }
  return bands.length ? polygonClipping.union(bands[0]!, ...bands.slice(1)) : [];
}

function projectPolygon(coordinates: number[][][]): Element['geometry'] {
  return feature4326To3857(geom2274To4326({ type: 'Polygon', coordinates }));
}

/** Decorate only after home placement. Its lot IDs, envelopes, garages,
 * approaches, and existing alley remain the ones in the recorded block. */
export function withLanesCivil(block: LanesBlock, data: LanesCivilData, grade: LanesApprovedGrade) {
  const kept = block.elements.filter(e => !replaced.has(e.id));
  const make = (id: string, name: string, type: Element['type'], coordinates: number[][][], evidence: string): Element => ({
    id, name, type,
    geometry: { type: 'Polygon', coordinates },
    properties: { evidence, planCase: data.plan },
    metadata: { createdAt: '', updatedAt: '', source: 'imported' },
  });
  const vehicular = kept.filter(e => e.type === 'road' || (e.type === 'circulation' && e.name !== 'Walk'));
  const houses = kept.filter(e => e.type === 'building');
  const originalHouseWalks = kept.filter(e => e.type === 'circulation' && e.name === 'Walk');
  const rings = (e: Element) => e.geometry.coordinates as Polygon;
  const exclude = (poly: Polygon, obstacles: Element[]) =>
    obstacles.length ? polygonClipping.difference(poly, ...obstacles.map(rings)) : [poly];
  // Remove coincident surfaces at the alley and garage approaches rather
  // than stacking two materials over a junction.
  const roads = data.roads.flatMap((road, i) =>
    exclude(projectPolygon(road).coordinates as Polygon, [...vehicular, ...houses])
      .filter(p => polygonArea(p) > 0.06)
      .map((p, part) => make(`${LANES_CIVIL_ROAD_PREFIX}${i}-${part}`, 'Final SP street', 'road', p,
        'C1.1 pavement polygons, locally aligned to Phase 1 envelopes; a design reference, not an as-built survey.')));
  const corrected = new Map(originalHouseWalks.map(w => {
    const landings = exclude(rings(w), roads).filter(poly => polygonArea(poly) > 0.04);
    // The legacy path reached the edge of an inferred street. Do not leave
    // a disconnected fragment on the far side of the real public pavement.
    const owner = houses.find(h => w.id.startsWith(h.id + '-home-path-'));
    const origin = owner?.geometry.coordinates[0]?.[0] ?? w.geometry.coordinates[0]?.[0];
    const nearest = (poly: Polygon) => Math.min(...poly[0]!.map(p => Math.hypot(p[0] - (origin?.[0] ?? 0), p[1] - (origin?.[1] ?? 0))));
    landings.sort((a, b) => nearest(a) - nearest(b));
    const poly = landings[0];
    return [w.id, poly ? { ...w, geometry: { ...w.geometry, coordinates: poly } } : null] as const;
  }));
  const houseWalks = [...corrected.values()].flatMap(w => w ? [w] : []);
  const walks: Element[] = [];
  for (const walk of data.walks) {
    walkBand(walk.path).forEach((band, i) => {
      const parts = exclude(projectPolygon(band).coordinates as Polygon, [...roads, ...vehicular, ...houses, ...houseWalks, ...walks]);
      parts.filter(p => polygonArea(p) > 0.04).forEach((p, j) => {
        walks.push(make(`lanes-final-sp-walk-${walk.id}-${i}-${j}`, 'Walk', 'circulation', p,
          'Locally aligned C1.1 centerline with a five-foot interior sidewalk band; individual edges are not surveyed.'));
      });
    });
  }
  if (!roads.length || !walks.length) throw new Error('Phase 1 civil reference has no usable street or sidewalk geometry');
  const occupied = [...roads, ...walks, ...vehicular, ...houses, ...houseWalks];
  const trees = data.trees.flatMap(tree => {
    const at = lngLat4326ToMercator3857(tn2274ToLngLat(tree.at) as Pt);
    if (occupied.some(e => pointInPolygon(at[0], at[1], rings(e)))) return [];
    return [{ id: tree.id, at, radiusFt: /redbud|dogwood/i.test(tree.species) ? 3.3 : 4.6 }];
  });
  // Keep the tree layout with the actual reference geometry through saved
  // plans and still exports, without creating counted landscape polygons.
  roads[0]!.properties.referenceTrees = trees;
  roads[0]!.properties.referenceTopography = grade;
  roads[0]!.properties.referenceLawnRing = block.site.coordinates[0];
  roads[0]!.properties.referenceCurbRuns = data.curbRuns;
  const homesAndGround = kept.flatMap(e => corrected.has(e.id) ? corrected.get(e.id) ?? [] : [e]);
  return { elements: [...homesAndGround, ...roads, ...walks], treeCount: trees.length };
}
