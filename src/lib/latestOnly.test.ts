import { describe, it, expect } from 'vitest';
import { latestOnly } from './latestOnly';

const after = <T,>(ms: number, v: T) => new Promise<T>(r => setTimeout(() => r(v), ms));

describe('latestOnly', () => {
  it('click A, then B, with A answering last: B stays selected', async () => {
    const gate = latestOnly();
    const opened: string[] = [];
    const click = async (id: string, delay: number) => {
      const current = gate.next();
      const row = await after(delay, id);
      if (current()) opened.push(row);
    };
    await Promise.all([click('A', 40), click('B', 5)]);
    expect(opened).toEqual(['B']);
  });
});
