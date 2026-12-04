import { describe, expect, it } from 'vitest';
import { buildArchitecture } from '.';
import { Kit, type Wall } from './kit';
import { drawWindowRoom, roomViewFits } from './windowRooms';
import { placedArchitecture } from '../../housing/architecture';
import { WEST_HEIMAN_DESIGNS } from '../../housing/westHeimanDesigns';
import { buildingHeight } from '../../scene/heights';

const wall: Wall = { a: [0, 0], t: [1, 0], n: [0, -1], len: 12 };
const pocket = { left: 3, right: 7, depth: 2.8 };
const shell = [[0, 0], [12, 0], [12, 17], [0, 17], [0, 0]];

describe('street-level room geometry', () => {
  it('rejects a pocket that crosses a small courtyard even when its four corners are valid', () => {
    const court = [[4, 1], [6, 1], [6, 2], [4, 2], [4, 1]];
    expect(roomViewFits(wall, pocket, [shell])).toBe(true);
    expect(roomViewFits(wall, pocket, [shell, court])).toBe(false);
    expect(roomViewFits(wall, { ...pocket, depth: 22 }, [shell])).toBe(false);
  });

  it('keeps everything inside the façade with no extra building or fixture in the low-detail model', () => {
    const kit = new Kit('lobby', 'Lobby detail');
    drawWindowRoom(kit, wall, { ...pocket, floor: 0.16, ceiling: 2.9, kind: 'lobby' });
    expect(kit.glass).toHaveLength(0);
    expect(kit.slabs.some(s => s.surface === 'interior-light')).toBe(true);
    for (const x of [...kit.flats.flatMap(f => f.polygon), ...kit.slabs.flatMap(s => s.polygon.flat())]) {
      expect(x[0]).toBeGreaterThanOrEqual(3);
      expect(x[0]).toBeLessThanOrEqual(7);
      expect(x[1]).toBeGreaterThanOrEqual(0.19);
      expect(x[1]).toBeLessThanOrEqual(2.8);
    }
    const lite = new Kit('lite', 'Lite');
    lite.lite = true;
    drawWindowRoom(lite, wall, { ...pocket, floor: 0.16, ceiling: 2.9, kind: 'lobby' });
    expect(lite.slabs.length + lite.flats.length).toBe(0);
  });

  it.each(WEST_HEIMAN_DESIGNS)('uses existing residential openings and keeps home and approach extents for $name', home => {
    const full = placedArchitecture(home, 'authored', 'Authored', [0, 0], [1, 0], false, [])!;
    const lite = placedArchitecture(home, 'authored', 'Authored', [0, 0], [1, 0], true, [])!;
    expect(full.slabs.some(s => s.surface === 'interior-light')).toBe(true);
    expect(lite.slabs.some(s => s.surface === 'interior-light')).toBe(false);
    expect(full.slabs.filter(s => s.approach)).toEqual(lite.slabs.filter(s => s.approach));
    expect(full.slabs.filter(s => s.part !== 'detail')).toEqual(lite.slabs.filter(s => s.part !== 'detail'));
  });

  it('does not dress a garage level as a lobby', () => {
    const depth = 2.3;
    const result = buildArchitecture('wrap', 'Wrap', [shell], 'apartments', buildingHeight('apartments', 4),
      [[6, -9]], 1, 'infill', [], [[6, -9]], undefined, { ring: shell, deckM: depth, over: true });
    expect(result.slabs.some(s => s.surface === 'interior-light')).toBe(false);
  });
});

it('adds slim flashing to upper court windows without adding any outside massing or glazing', () => {
  const outer = [[0,0],[42,0],[42,37],[0,37],[0,0]];
  const court = [[10,10],[10,27],[30,27],[30,10],[10,10]];
  const build = (scale: number) => buildArchitecture('court','Court apartments',[outer,court],
    'apartments',buildingHeight('apartments',4),[],scale,'infill');
  const full = build(1);
  const flashing = full.slabs.filter(s => s.surface === 'metalwork' && s.color[0] === 143 && s.color[1] === 145);
  expect(flashing.length).toBeGreaterThan(8);
  expect(flashing.every(s => s.part === 'detail' && s.elevation <= .04 &&
    s.polygon.flat().every(([x,y,z]) => x! >= 9.8 && x! <= 30.2 && y! >= 9.8 && y! <= 27.2 && z! > 4))).toBe(true);
  expect(build(2).slabs.some(s => s.surface === 'metalwork' && s.color[0] === 143 && s.color[1] === 145)).toBe(false);
});
