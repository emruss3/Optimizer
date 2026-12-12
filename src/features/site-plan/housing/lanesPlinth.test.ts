import { expect, it } from 'vitest';
import { METERS_PER_FOOT as FT } from '../../../engine/units';
import { Kit } from '../ui/architecture/kit';
import { drawHome } from './architecture';
import { floorBase } from './drawings';
import { findHome } from './originalDesigns';
import { WEST_HEIMAN_IDS, WEST_HEIMAN_TYPE_IDS } from './westHeimanDesigns';

const types = { ...WEST_HEIMAN_TYPE_IDS, B: WEST_HEIMAN_IDS[0], E: WEST_HEIMAN_IDS[1], F: WEST_HEIMAN_IDS[2] };

it.each(Object.entries(types))('Type %s has a single front finish at the floor rim', (type, id) => {
  const home = findHome(id)!;
  const { slabs } = drawHome(new Kit(id, home.name), home);
  const landing = floorBase(home, 0) * FT;
  // In local coordinates +y runs into the home. Check the whole edge of each
  // front room below the windows, including the entry at 313 Edith Circle (F).
  const boxes = slabs.filter(s => s.polygon[0]![0]![2] === 0 && s.elevation === landing).map(s => {
    const ring = s.polygon[0]!;
    const x = ring.map(v => v[0]!), y = ring.map(v => v[1]!);
    return { part: s.part, left: Math.min(...x), right: Math.max(...x), front: Math.min(...y), back: Math.max(...y) };
  });
  const rooms = home.levels[0]!.rooms.filter(r => r.rect[1] === 0);
  expect(rooms.length).toBeGreaterThan(0);
  for (const { rect: [x, , w, d] } of rooms) {
    const mid = (x + w / 2) * FT;
    const section = boxes.filter(b => b.left < mid && mid < b.right && b.back > 0);
    const slab = section.find(b => b.part === 'base')!;
    expect(slab.back).toBeCloseTo(d * FT, 8);
    if (['C', 'D', 'F', 'H'].includes(type)) {
      const finish = section.find(b => b.part === 'detail' && b.front === 0)!;
      expect(finish.back).toBeCloseTo(0.15, 8);
      expect(slab.front).toBeCloseTo(finish.back, 8);
    } else {
      expect(slab.front).toBe(0);
    }
  }
});
