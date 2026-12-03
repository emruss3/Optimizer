import { describe, expect, it } from 'vitest';
import polygonClipping from 'polygon-clipping';
import type { Element } from '../../../engine/types';
import { buildDrawingScene } from '../scene/buildScene';
import { createGroundFrame, polygonArea } from '../scene/frame';
import { assessPools } from '../ui/architecture/poolPlanning';
import { buildMassingData } from '../ui/massingData';
import { expandLargePoolDeck } from './largePoolDeck';

const x = -9660000, y = 4320000;
const frame = createGroundFrame(x, y);
function rectangle(u: number, v: number, w: number, h: number) {
  return [[u,v],[u+w,v],[u+w,v+h],[u,v+h],[u,v]].map(([s,t]) => frame.fromFeet([s!,t!]));
}
const el = (id: string, type: Element['type'], rings: number[][][], properties: Element['properties']): Element => ({
  id, name: id === 'pool' ? 'Pool deck' : id, type, geometry: { type: 'Polygon', coordinates: rings }, properties,
  metadata: { source: 'ai-generated', createdAt: '', updatedAt: '' },
});
const scene = () => {
  const pool = el('pool', 'building', [rectangle(41, 46, 60, 30)], { areaSqFt: 1800, use: 'amenity', outdoor: true, poolLevel: 'garage-deck' });
  const court = el('court', 'greenspace', [rectangle(2, 30, 155, 86), rectangle(41, 46, 60, 30)], { role: 'podium_deck_courtyard', areaSqFt: 11530 });
  const garage = el('garage', 'parking', [rectangle(0, 0, 161, 121)], { structured: true, parkingSpaces: 253, levels: 1 });
  const homes = el('apartments', 'building', [rectangle(0, 0, 161, 30)], { use: 'residential', floors: 6, units: 196, overGarage: true });
  const clubhouse = el('clubhouse', 'building', [rectangle(0, 57, 21, 27)], { use: 'amenity', floors: 1 });
  return { elements: [pool,court,garage,homes,clubhouse], pool, court, garage, homes };
};

describe('larger podium pool reservations', () => {
  it('fits a second furnished side on the shared plan without changing unit, garage or court totals', () => {
    const { elements,pool,court,garage,homes } = scene();
    const before = buildDrawingScene({ elements, parcelId: 'podium', schemeId: 'before' })!.pools![0]!;
    expect(before).toMatchObject({ waterSqFt: 646, deckOutsideWaterSqFt: 1154, loungers: 7, umbrellas: 3 });
    const unchanged = structuredClone([garage,homes]);
    expect(expandLargePoolDeck(elements, 196, rectangle(0,0,161,121))).toBe(true);
    expect(pool.properties?.poolDeckSizing).toBe('podium-furnished-fit');
    expect(Number(pool.properties?.areaSqFt)).toBeGreaterThan(3000);
    expect(Number(court.properties?.areaSqFt) + Number(pool.properties?.areaSqFt)).toBe(13330);
    expect([garage,homes]).toEqual(unchanged);
    expect(assessPools(elements)[0]).toMatchObject({
      status: 'included', support: 'garage-deck', deckElevationFt: 14, fit: { room: { near: 3.45, far: 3.45 } },
    });
    const after = buildDrawingScene({ elements, parcelId: 'podium', schemeId: 'after' })!.pools![0]!;
    expect(after).toMatchObject({ waterSqFt: 1119, deckOutsideWaterSqFt: 3681, loungers: 18, umbrellas: 9 });
    const massing = buildMassingData(elements);
    const chairs = massing.slabs.filter(s => s.id === 'pool' && s.color[0] === 226 && s.color[1] === 220);
    const canopy = massing.roofs.filter(face => face.id === 'pool' && face.polygon[0]![2]! > 6.75);
    expect(canopy).toHaveLength(9 * 8);
    expect(Math.max(...canopy.flatMap(face => face.polygon.map(point => point[2]!)))).toBeCloseTo(14 * .3048 + 2.53, 6);
    const shade = massing.slabs.filter(s => s.id === 'pool' && s.surface === 'metalwork' && s.elevation > 2);
    expect(after.loungers).toBe(chairs.length);
    expect(after.umbrellas).toBe(shade.length);
    expect(after.loungers).toBeGreaterThan(before.loungers);
    expect(after.umbrellas).toBeGreaterThan(before.umbrellas);
    expect(after.deckOutsideWaterSqFt).toBeGreaterThan(2000);
    const water = massing.slabs.find(s => s.id === 'pool' && s.surface === 'pool-water')!;
    expect(Math.round(polygonArea(water.polygon) / .3048 ** 2)).toBe(after.waterSqFt);
    const overlap = polygonClipping.intersection(pool.geometry.coordinates as polygonClipping.Polygon, court.geometry.coordinates as polygonClipping.Polygon);
    expect(overlap).toHaveLength(0);
  });

  it('keeps the original pad when an obstruction leaves no room for a second furnished side', () => {
    const { elements,pool,court } = scene();
    const obstruction = el('hold', 'building', [rectangle(2, 77, 155, 39)], { use: 'residential', floors: 4 });
    const obstruction2 = el('hold2', 'circulation', [rectangle(2, 30, 155, 15)], {});
    const before = structuredClone([pool,court]);
    expect(expandLargePoolDeck([...elements, obstruction, obstruction2], 196)).toBe(false);
    expect([pool,court]).toEqual(before);
  });

  it('does not enlarge into an unsupported or at-grade courtyard', () => {
    const { elements,pool,court,garage } = scene();
    expect(expandLargePoolDeck(elements.filter(e => e !== garage), 196)).toBe(false);
    court.properties.atGrade = true;
    expect(expandLargePoolDeck(elements, 196)).toBe(false);
    expect(pool.properties?.areaSqFt).toBe(1800);
  });
});

// Opt-in native proof from exactly the same before/after fixture as the tests.
// POOL_DECK_PROOF_DIR=/absolute/output npx vitest run src/features/site-plan/api/largePoolDeck.test.ts
if (process.env.POOL_DECK_PROOF_DIR) it('exports matched podium proof jobs', async () => {
  const [{ mkdir, writeFile }, { webcrypto }, { buildRenderJob }] = await Promise.all([
    import('node:fs/promises'), import('node:crypto'), import('../render3d/exportJob'),
  ]);
  if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, 'crypto', { configurable: true, value: webcrypto });
  const root = process.env.POOL_DECK_PROOF_DIR!;
  const { elements } = scene();
  for (const stage of ['before', 'after']) {
    if (stage === 'after') expect(expandLargePoolDeck(elements, 196, rectangle(0,0,161,121))).toBe(true);
    const drawing = buildDrawingScene({ elements, parcelId: 'fixture-196-unit-podium', schemeId: stage })!;
    const { glb, job } = await buildRenderJob(buildMassingData(elements), drawing, {
      style: 'infill', poolCameras: true, housingProofLook: { noContext: true, light: true, omitParkedCars: true },
    });
    expect(job.cameras.map(c => c.id)).toEqual(expect.arrayContaining(['pool-deck', 'pool-aerial']));
    expect(job.anchors.filter(a => a.id.startsWith('pool-water-'))).toHaveLength(4);
    await mkdir(`${root}/${stage}`, { recursive: true });
    await writeFile(`${root}/${stage}/scene.glb`, new Uint8Array(glb));
    await writeFile(`${root}/${stage}/render-job.json`, JSON.stringify(job, null, 2));
    await writeFile(`${root}/${stage}/pool-status.json`, JSON.stringify(drawing.pools, null, 2));
  }
}, 60_000);
