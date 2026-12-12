import { describe, expect, it, vi } from 'vitest';
import { createKeptMemo, createModelPark } from './modelPark';

const model = (name: string) => ({ name, disposed: false, dispose() { this.disposed = true; } });

describe('a built 3D model is kept for the way back (3D audit, 12-10: back to 3D rebuilt everything, 10 to 28 s)', () => {
  it('gives back the model built from the same data with the same options, once', () => {
    const park = createModelPark<ReturnType<typeof model>>({ ttlMs: 0 });
    const data = {}, m = model('review');
    park.park(data, 'review', m);
    expect(park.take(data, 'rendering')).toBeNull();
    expect(park.take(data, 'review')).toBe(m);
    expect(park.take(data, 'review')).toBeNull();   // it is on screen now, not parked
    expect(m.disposed).toBe(false);
  });

  it('never gives a model of another plan: models of older data are disposed as soon as newer data asks', () => {
    const park = createModelPark<ReturnType<typeof model>>({ ttlMs: 0 });
    const before = {}, after = {}, m = model('review');
    park.park(before, 'review', m);
    expect(park.take(after, 'review')).toBeNull();
    expect(m.disposed).toBe(true);
    expect(park.size()).toBe(0);
  });

  it('keeps the two newest looks of one plan and disposes the rest', () => {
    const park = createModelPark<ReturnType<typeof model>>({ ttlMs: 0, max: () => 2 });
    const data = {}, a = model('a'), b = model('b'), c = model('c');
    park.park(data, 'a', a); park.park(data, 'b', b); park.park(data, 'c', c);
    expect([a.disposed, b.disposed, c.disposed]).toEqual([true, false, false]);
    // the same look parked again replaces its older copy
    const b2 = model('b2');
    park.park(data, 'b', b2);
    expect(b.disposed).toBe(true);
    expect(park.take(data, 'b')).toBe(b2);
  });

  it('lets a parked model go after it has been off screen for the keep time', () => {
    vi.useFakeTimers();
    try {
      const park = createModelPark<ReturnType<typeof model>>({ ttlMs: 1000 });
      const data = {}, m = model('review'), n = model('rendering');
      park.park(data, 'review', m);
      park.park(data, 'rendering', n);
      vi.advanceTimersByTime(500);
      expect(park.take(data, 'rendering')).toBe(n);   // taken in time: its timer is cancelled
      vi.advanceTimersByTime(600);
      expect(m.disposed).toBe(true);
      expect(n.disposed).toBe(false);
      expect(park.size()).toBe(0);
    } finally { vi.useRealTimers(); }
  });
});

describe('the model data is the same object for the same inputs, across mounts', () => {
  it('makes the value once per set of inputs, compared by identity and order', () => {
    const keptMemo = createKeptMemo();
    const elements = [1], topo = {};
    const make = vi.fn(() => ({}));
    const a = keptMemo('view', [elements, topo], make);
    const b = keptMemo('view', [elements, topo], make);
    expect(b).toBe(a);
    expect(make).toHaveBeenCalledTimes(1);
    const c = keptMemo('view', [[1], topo], make);   // equal content, another object: the plan was rebuilt
    expect(c).not.toBe(a);
    expect(make).toHaveBeenCalledTimes(2);
  });

  it('finds a plan shown again after others, up to the last three', () => {
    const keptMemo = createKeptMemo();
    const make = vi.fn(() => ({}));
    const [p, q, r, s] = [[1], [2], [3], [4]];
    const a = keptMemo('view', [p], make);
    keptMemo('view', [q], make);
    expect(keptMemo('view', [p], make)).toBe(a);   // back to the first plan: its data, its grading and its ground
    expect(make).toHaveBeenCalledTimes(2);
    keptMemo('view', [r], make);
    keptMemo('view', [s], make);                     // four plans: the one shown longest ago (q) is let go
    expect(make).toHaveBeenCalledTimes(4);
    expect(keptMemo('view', [p], make)).toBe(a);
    keptMemo('view', [q], make);
    expect(make).toHaveBeenCalledTimes(5);
  });
});

