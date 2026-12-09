/**
 * 2400 W Heiman (owner, 12-09): "The stoops and garage aprons need to meet the driveway correctly." With catalogue homes
 * on the plan, every driveway follows the yard at the house paving height, but a provisional pad's generic house kept
 * its garage apron and front walk on a 0.3 m slab: a 5 in ledge where each met the drive.
 */
import { beforeAll, expect, it } from 'vitest';
import type { Element } from '../../../engine/types';
import { createGroundFrame } from '../scene/frame';
import { buildMassingData } from '../ui/massingData';
import { buildSiteModel } from './siteScene';
import { GROUND } from './groundLayers';

// the textures draw on a 2D canvas, which the test DOM lacks: a stand-in that accepts every call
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

const frame = createGroundFrame(-9662400, 4317000);
const rect = (id: string, name: string, type: Element['type'], x: number, y: number, w: number, d: number, properties: Element['properties'] = {}): Element => ({
  id, name, type, properties,
  geometry: { type: 'Polygon', coordinates: [[[x, y], [x + w, y], [x + w, y + d], [x, y + d], [x, y]].map(p => frame.fromFeet(p as [number, number]))] },
} as Element);

it('ends a provisional house\'s garage apron and front walk at the driveway\'s own height', () => {
  const elements = [
    rect('sfv1-lot-1', 'Lot 1', 'other', 0, 0, 55, 110),
    rect('sfv1-street-1', 'Street', 'circulation', -10, -30, 75, 26),
    rect('sfv1-pad-1', 'House 1 · provisional pad', 'building', 12, 25, 34, 40, { house: true, floors: 2, lotId: 'sfv1-lot-1' }),
    rect('sfv1-drive-1', 'Driveway', 'circulation', 30, -4, 12, 29, { kind: 'driveway', lotId: 'sfv1-lot-1' }),
  ];
  const base = buildMassingData(elements, {});
  // another lot on the plan carries a catalogue home: the plan's driveways are drawn at the house paving height
  const data = { ...base, authoredHomes: ['sfv1-pad-9'], trees: [] };
  const model = buildSiteModel(data, { keepParts: true, light: true });
  try {
    const mine = model.ground.approaches.filter(a => a.building === 'sfv1-pad-1');
    expect(mine.map(a => a.kind).sort()).toEqual(['apron', 'walk']);
    for (const a of mine) {
      const [x, y, z] = a.connection as [number, number, number];
      expect(z - model.groundAt(x, y)).toBeCloseTo(GROUND.homePavement, 3);
    }
  } finally { model.dispose(); }
});
