import { describe, it, expect } from 'vitest';
import { CentimetreMemo } from './terrain';

// The grading remembers the finished ground to the centimetre (terrain.ts gradeDesigned and gradeSite): the same keys and
// the same cap as the Map it replaced, held in a table on the two whole centimetres.
describe('CentimetreMemo', () => {
  it('answers a point in a centimetre already read with the first reading there', () => {
    const memo = new CentimetreMemo();
    let calls = 0;
    const f = (x: number, y: number) => { calls++; return x * 1000 + y; };
    const a = memo.get(1.234, -5.678, f);
    expect(memo.get(1.2341, -5.6779, f)).toBe(a);
    expect(calls).toBe(1);
    // the next centimetre over is read again
    expect(memo.get(1.246, -5.678, f)).toBe(1.246 * 1000 - 5.678);
    expect(calls).toBe(2);
  });

  it('keeps every point it took as the table grows, and stops taking points at its limit', () => {
    const memo = new CentimetreMemo(50_000, 16);
    let calls = 0;
    const f = (x: number, y: number) => { calls++; return x - 3 * y; };
    for (let i = 0; i < 300; i++) for (let j = 0; j < 300; j++) memo.get(i * 0.37 - 40, j * 0.29 - 20, f);
    expect(memo.size).toBe(50_000);
    expect(calls).toBe(90_000);
    calls = 0;
    // the first 50,000 are answered from the table, the rest read again
    for (let i = 0; i < 300; i++) for (let j = 0; j < 300; j++) expect(memo.get(i * 0.37 - 40, j * 0.29 - 20, f)).toBe((i * 0.37 - 40) - 3 * (j * 0.29 - 20));
    expect(calls).toBe(40_000);
  });

  it('reads a point it cannot key each time', () => {
    const memo = new CentimetreMemo();
    let calls = 0;
    const f = () => { calls++; return 7; };
    memo.get(NaN, 0, f); memo.get(NaN, 0, f); memo.get(2e8, 0, f); memo.get(2e8, 0, f);
    expect(calls).toBe(4);
    expect(memo.size).toBe(0);
  });
  it('can be read again while a point is being worked out', () => {
    // (a reading that itself reads the table: every point worked out keeps its slot. The slot was found before the reading
    // and written after it, over a point the reading had put there, which was then lost and read again.)
    const memo = new CentimetreMemo(1000, 16);
    const plain = (x: number, y: number) => x * 10 + y;
    const worked = new Map<number, number>();
    let depth = 0;
    const f = (x: number, y: number): number => {
      worked.set(Math.round(x * 100), x);
      if (depth < 3) { depth++; for (let k = 1; k <= 3; k++) memo.get(x + k * 0.05, y, f); depth--; }
      return plain(x, y);
    };
    for (let i = 0; i < 20; i++) memo.get(i * 0.37, 1, f);
    expect(worked.size).toBeGreaterThan(40);
    expect(memo.size).toBe(worked.size);
    for (const [cm, x] of worked) expect(memo.get(x, 1, () => NaN), `${cm}`).toBe(plain(x, 1));
  });
  it('keeps the centimetre at the origin and those at the ends of its range, and keeps them as it grows', () => {
    // (a free slot is 0, as the table is made: every key kept is moved off 0, the origin's among them)
    const memo = new CentimetreMemo(1000, 16);
    let calls = 0;
    const f = (x: number, y: number) => { calls++; return x + 2 * y; };
    const ends = [[0, 0], [0.004, -0.004], [-335544.32, -335544.32], [335544.31, 335544.31], [-335544.32, 335544.31], [335544.31, -335544.32], [0, -335544.32]];
    for (const [x, y] of ends) memo.get(x!, y!, f);
    expect(calls).toBe(6);
    // more points than the first table holds: it grows, and every point is kept (the first is the origin, kept already)
    for (let i = 0; i < 40; i++) memo.get(i * 0.5, -i * 0.25, f);
    expect(calls).toBe(45);
    // (the second point lies in the origin's centimetre: it has the origin's reading)
    for (const [x, y] of ends) expect(memo.get(x!, y!, () => NaN)).toBe(x === 0.004 ? 0 : x! + 2 * y!);
    expect(calls).toBe(45);
  });
});
