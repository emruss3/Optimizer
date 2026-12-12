import { expect, it } from 'vitest';
import { Kit, mat, type Wall } from './kit';

const wall: Wall = { a: [0, 0], t: [1, 0], n: [0, -1], len: 5 };
const spec = { frame: mat(55, 52, 50), sill: mat(203, 198, 189), grid: [2, 2] as [number, number], glazed: true, insetJoinery: true };

it('changes only the requested finish on clear panes in a standard frame', () => {
  const draw = (photoGlass: boolean, glazed = true, lite = false) => {
    const k = new Kit('window', 'Window');
    k.lite = lite;
    k.window(wall, 2.5, 1.5, 1, 2.3, { frame: spec.frame, glazed, ...(photoGlass ? { photoGlass: true as const } : {}) });
    return k.done();
  };
  const ordinary = draw(false);
  expect(ordinary.glass[0]?.clear).toBe(true);
  expect(ordinary.glass[0]?.photoGlass).toBeUndefined();
  expect(draw(true)).toEqual({ ...ordinary, glass: [{ ...ordinary.glass[0], photoGlass: true }] });
  expect(draw(true, false)).toEqual(draw(false, false));
  expect(draw(true, true, true)).toEqual(draw(false, true, true));
});

it('keeps glazing within the source opening and behind the facade with visible outboard joinery', () => {
  const k = new Kit('one', 'House');
  k.window(wall, 2.5, 1.5, 1.0, 2.3, spec);
  const { slabs, flats, glass } = k.done();
  expect(glass).toHaveLength(1);
  expect(glass[0]).toMatchObject({ clear: true, id: 'one' });
  for (const [x, y, z] of glass[0]!.polygon) {
    expect(x).toBeGreaterThan(1.75);
    expect(x).toBeLessThan(3.25);
    expect(y).toBeCloseTo(0.096);
    expect(z).toBeGreaterThan(1.0);
    expect(z).toBeLessThan(2.3);
  }
  expect(slabs.some(s => s.polygon[0]!.some(p => p[1]! < -0.09))).toBe(true);
  expect(flats.some(s => s.polygon.every(p => p[1]! > 0.15))).toBe(true);
});

it('keeps the simple geometry path for constrained scenes', () => {
  const k = new Kit('one', 'House');
  k.lite = true;
  k.window(wall, 2.5, 1.5, 1.0, 2.3, spec);
  const { slabs, glass } = k.done();
  expect(glass).toHaveLength(1);
  expect(slabs).toHaveLength(0);
});

it('keeps the latch and glazed reveal on a visible front entrance in the light tier', () => {
  const k = new Kit('entry', 'Entry');
  k.lite = true;
  k.door(wall, 2.5, .93, .2, 2.05, { frame: mat(225, 221, 210), leaf: mat(225, 221, 210),
    narrowLite: true, retainEntryDetail: true }, -.115);
  const { slabs, flats, glass } = k.done();
  expect(slabs.filter(s => s.surface === 'metalwork')).toHaveLength(2);
  expect(flats.some(s => s.surface === 'metalwork')).toBe(true);
  expect(glass).toHaveLength(1);
  expect(glass[0]!.polygon.every(([x]) => x! > 2.5 - .93 / 2 && x! < 2.5 + .93 / 2)).toBe(true);
});
