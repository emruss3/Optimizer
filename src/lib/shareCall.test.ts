import { describe, it, expect, beforeEach } from 'vitest';
import { shareCall, __resetShareCall } from './shareCall';

beforeEach(() => { __resetShareCall(); });

describe('shareCall', () => {
  it('gives a second caller the promise already in flight, and runs again once that has finished', async () => {
    let runs = 0;
    let release: (value: number) => void = () => {};
    const first = shareCall('k', () => new Promise<number>(resolve => { runs += 1; release = resolve; }));
    const second = shareCall('k', async () => { runs += 1; return 9; });
    release(7);
    expect(await first).toBe(7);
    expect(await second).toBe(7);
    expect(runs).toBe(1);
    expect(await shareCall('k', async () => { runs += 1; return 3; })).toBe(3);
    expect(runs).toBe(2);
  });
});
