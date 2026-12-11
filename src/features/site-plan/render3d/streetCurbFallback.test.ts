// The curb of a street laid between parcels, on the single ground mesh, is a line of the mesh worked out by
// inferredStreetCurbs: open where a curb of the plan's own, its paving, another street or a lawn drawn over the street
// meets it. The old curb laid round the street's whole outline is the ground off the mesh only (ground mesh step 8).
// Run on the mesh as well wherever inferredStreetCurbs found no stretch to keep, it stood round every edge it had left
// open: over a court's own curbs at a drive's mouth (451 Ponder Pl) and in the lawn drawn over the street (1023 21st Ave N).
import { beforeAll, describe, expect, it } from 'vitest';
import type { MultiPolygon, Polygon } from 'geojson';
import capture from './__fixtures__/mt-view-dec08-court.json';
import { buildMassingData, type MassingData } from '../ui/massingData';
import { ringIn3857 } from '../ui/parcelRing';
import { seedFamilyPlanToElements, type SeedFamilyResponse } from '../api/generateMfPlan';
import type { ParcelTopo } from '../api/parcelTopo';
import { buildSiteModel, INFERRED_STREET_CURBS } from './siteScene';

beforeAll(() => {
  const image = (w = 1, h = 1) => ({ width: w, height: h, data: new Uint8ClampedArray(Math.max(1, w * h) * 4) });
  const ctx: object = new Proxy({}, {
    get: (_t, k) => k === 'createImageData' || k === 'getImageData' ? (a: number, b: number, c?: number, d?: number) => image(c ?? a, d ?? b)
      : k === 'measureText' ? () => ({ width: 1 })
      : k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern' ? () => ({ addColorStop: () => {} })
      : k === 'canvas' ? undefined : () => {},
    set: () => true,
  });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as unknown as HTMLCanvasElement['getContext'];
});

/** The court plan at 5525 Mt View Rd with a neighbour 26 ft (8 m) north of the parcel: a street laid between them. */
const plan = (lawnOverStreet: boolean): MassingData => {
  const parcelRing = ringIn3857(capture.parcelGeometry as Polygon | MultiPolygon)!;
  const { elements } = seedFamilyPlanToElements(capture.plan as unknown as SeedFamilyResponse, { parcelRing });
  const data = buildMassingData(elements, { topo: capture.topo as unknown as ParcelTopo, parcelRing, contextRoads: [] });
  data.trees = [];
  const ring = data.lawn[0]!.polygon[0]!;
  const xs = ring.map(p => p[0]!), ys = ring.map(p => p[1]!);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y1 = Math.max(...ys);
  const rect = (a: number, b: number, c: number, d: number) => [[[a, c], [b, c], [b, d], [a, d], [a, c]]];
  data.contextPolygons = [{ polygon: rect(x0 - 20, x1 + 20, y1 + 8, y1 + 40), elevation: 0.05, color: [241, 245, 249, 160], label: 'Neighboring parcel' }] as MassingData['contextPolygons'];
  // a lawn drawn over the whole street (as the parcel's own lawn runs over a street laid under it at 1023 21st Ave N)
  if (lawnOverStreet) data.lawn = [...data.lawn, { polygon: rect(x0 - 40, x1 + 40, y1 - 30, y1 + 12) } as MassingData['lawn'][number]];
  return data;
};
const streetCurbs = (data: MassingData) => buildSiteModel(data, { keepParts: true, light: true })
  .parts.filter(p => /^streets:gap-/.test(p.owner) && /:curb$/.test(p.owner));

describe('the curb of a street laid between parcels on the single ground mesh', () => {
  it.skipIf(!INFERRED_STREET_CURBS)('is drawn where the street\'s edge meets ground', () => {
    expect(streetCurbs(plan(false)).length).toBeGreaterThan(0);
  });
  it('is not drawn round an edge inferredStreetCurbs left open, even where it left no stretch at all', () => {
    expect(streetCurbs(plan(true))).toHaveLength(0);
  });
});
