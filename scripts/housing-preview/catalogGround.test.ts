import { describe, expect, it } from 'vitest';
import { catalogFrontFinish, catalogGround, catalogSurfaces } from './catalogGround';

describe('illustrative home display ground', () => {
  const bounds = [0, 0, 24, 40] as const;
  it('draws landings without inventing a road at pedestrian doors', () => {
    const display = catalogGround(bounds, [
      { face: 'back', kind: 'garden', point: [8, 40], width: 3 },
      { face: 'left', kind: 'entry', point: [0, 18], width: 3 },
    ]);
    expect(display.streets.map(s => s.face)).toEqual(['front']);
    expect(display.paths.slice(1)).toEqual([
      { kind: 'walk', rect: [6, 40, 4, 5] },
      { kind: 'walk', rect: [-5, 16, 5, 4] },
    ]);
  });

  it('deduplicates a lane shared by two garages and meets the exact road edge', () => {
    const display = catalogGround(bounds, [
      { face: 'back', kind: 'garage', point: [7, 40], width: 8 },
      { face: 'back', kind: 'garage', point: [17, 38], width: 8 },
    ]);
    expect(display.streets.map(s => s.face)).toEqual(['front', 'back']);
    expect(display.paths.slice(1).map(p => p.rect[1] + p.rect[3])).toEqual([54, 54]);
  });

  it('removes duplicate illustrative apron stubs but retains the drawn threshold and drive', () => {
    const ids = ['display-road-back', 'display-arrival-2', 'illustration:street-connection', 'illustration:street-connection:1'];
    expect(catalogSurfaces(ids.map(id => ({ id }))).map(x => x.id)).toEqual(ids.slice(0, 2));
  });

  it('meets the side-load drive and front sidewalk without extending the house', () => {
    const display = catalogGround(bounds, [
      { face: 'front', kind: 'entry', point: [8, 0], width: 3 },
      { face: 'right', kind: 'garage', point: [24, 18], width: 9 },
    ]);
    expect(display.streets.map(s => s.face)).toEqual(['front', 'right']);
    expect(display.paths[1]?.rect).toEqual([6, -14, 4, 14]);
    expect(display.paths[2]?.rect).toEqual([24, 12.75, 14, 10.5]);
  });
});

it('keeps catalog curb and sidewalk scores out of the crossing', () => {
  const display = catalogGround([0, 0, 24, 40], [{ face: 'front', kind: 'garage', point: [10, 0], width: 9 }]);
  const finish = catalogFrontFinish(display);
  expect(finish.curb).toHaveLength(2);
  expect(finish.curb[0]![0] + finish.curb[0]![2]).toBeCloseTo(4.5);
  expect(finish.curb[1]![0]).toBeCloseTo(15.5);
  expect(finish.joints.some(([x]) => x >= 4.75 && x <= 15.25)).toBe(false);
  expect(finish.joints.some(([x]) => x === 25)).toBe(true);
});

it('shows the cottage surface space and motor court only in their illustrative settings', () => {
  const cottage = catalogGround([0,-6,38,34], [], { cottagePad:true });
  expect(cottage.paths).toContainEqual({ kind:'driveway', rect:[28.25,-24,9,18] });
  const motor = catalogGround([0,-7,88,53], [
    { face:'right', kind:'garage', point:[88,15], width:9 },
    { face:'right', kind:'garage', point:[88,30], width:16 },
  ], { motorCourt:[88,5,28,36] });
  expect(motor.paths.filter(p => p.kind === 'driveway')).toEqual([{ kind:'driveway', rect:[88,5,28,36] }]);
  expect(motor.streets.find(r => r.face === 'right')!.rect[0]).toBe(116);
});
