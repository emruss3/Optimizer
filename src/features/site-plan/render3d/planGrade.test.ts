/**
 * NUM-11 / SPD-5 / GP-8 step 1: one gradeMassingSite call per plan revision across
 * the four workspace readers, including when they run concurrently.
 */
import { describe, it, expect, vi } from 'vitest';
import { createPlanGradeReader } from './planGrade';
import type { MassingData } from '../ui/massingData';
import type { Grade } from './terrain';

function fakeData(tag: string): MassingData {
  return { tag } as unknown as MassingData;
}

function fakeGrade(tag: string): Grade {
  return { tag } as unknown as Grade;
}

describe('createPlanGradeReader', () => {
  it('grades once for one data object and revision across concurrent callers', async () => {
    const data = fakeData('r1');
    const grade = fakeGrade('g1');
    let inFlight = 0;
    let peak = 0;
    const gradeFn = vi.fn(async () => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise(r => setTimeout(r, 20));
      inFlight -= 1;
      return grade;
    });
    const read = createPlanGradeReader({
      readData: async () => data,
      revision: () => 'rev-a',
      grade: gradeFn,
    });

    const [a, b, c, d] = await Promise.all([read(), read(), read(), read()]);

    expect(gradeFn).toHaveBeenCalledTimes(1);
    expect(peak).toBe(1);
    expect(a).toEqual({ data, grade });
    expect(b).toBe(a);
    expect(c).toBe(a);
    expect(d).toBe(a);
  });

  it('re-grades when the MassingData object is new', async () => {
    const first = fakeData('1');
    const second = fakeData('2');
    let current = first;
    const gradeFn = vi.fn((data: MassingData) => fakeGrade((data as unknown as { tag: string }).tag));
    const read = createPlanGradeReader({
      readData: async () => current,
      revision: () => 'same-rev',
      grade: gradeFn,
    });

    const a = await read();
    current = second;
    const b = await read();

    expect(gradeFn).toHaveBeenCalledTimes(2);
    expect(a.grade).not.toBe(b.grade);
    expect(a.data).toBe(first);
    expect(b.data).toBe(second);
  });

  it('re-grades when the plan revision changes on the same data object', async () => {
    const data = fakeData('same');
    let revision = 'r1';
    const gradeFn = vi.fn(() => fakeGrade(revision));
    const read = createPlanGradeReader({
      readData: async () => data,
      revision: () => revision,
      grade: gradeFn,
    });

    const a = await read();
    revision = 'r2';
    const b = await read();

    expect(gradeFn).toHaveBeenCalledTimes(2);
    expect(a).not.toBe(b);
  });

  it('clears the held promise after a failure so the next read can grade again', async () => {
    const data = fakeData('x');
    let fail = true;
    const gradeFn = vi.fn(async () => {
      if (fail) throw new Error('grade failed');
      return fakeGrade('ok');
    });
    const read = createPlanGradeReader({
      readData: async () => data,
      revision: () => 'r',
      grade: gradeFn,
    });

    await expect(read()).rejects.toThrow('grade failed');
    // let the catch handler clear the held promise
    await Promise.resolve();
    fail = false;
    const ok = await read();
    expect(gradeFn).toHaveBeenCalledTimes(2);
    expect(ok.grade).toEqual(fakeGrade('ok'));
  });
});
