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
});
