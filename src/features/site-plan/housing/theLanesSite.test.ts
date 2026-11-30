import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

interface Unit { index: number; address: string; type: string; phase: number; hand?: 'standard' | 'reversed'; ogcFid?: number; parcelNumber?: string }
const site = JSON.parse(readFileSync(resolve(__dirname, '../../../../qa/sites/the-lanes/site.json'), 'utf8')) as {
  masterParcel: { ogcFid: number; parcelNumber: string }; commonElement: { ogcFid: number }; units: Unit[];
};

describe('The Lanes canonical record (audit 22f25e7: canonical IDs, not nearby numbers)', () => {
  it('has 154 units with unique indexes and addresses, each typed, phased and handed', () => {
    expect(site.units).toHaveLength(154);
    expect(new Set(site.units.map(u => u.index)).size).toBe(154);
    expect(new Set(site.units.map(u => u.address)).size).toBe(154);
    for (const u of site.units) {
      expect(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']).toContain(u.type);
      expect([1, 2, 3, 4]).toContain(u.phase);
      expect(['standard', 'reversed']).toContain(u.hand);
    }
  });
  it('ties exactly the 20 Phase 1 units to the recorded HPR unit parcels', () => {
    const recorded = site.units.filter(u => u.ogcFid != null);
    expect(recorded).toHaveLength(20);
    expect(recorded.every(u => u.phase === 1)).toBe(true);
    expect(site.units.filter(u => u.phase === 1)).toHaveLength(20);
    expect(recorded.every(u => /^081140E0\d{4}CO$/.test(u.parcelNumber ?? ''))).toBe(true);
    expect(new Set(recorded.map(u => u.ogcFid)).size).toBe(20);
  });
  it('names the master parcel by its own record, never a nearby W Heiman number', () => {
    expect(site.masterParcel).toMatchObject({ ogcFid: 661807, parcelNumber: '08100003300' });
    expect(site.commonElement.ogcFid).toBe(550729);
    expect(site.units.some(u => /^25(0[1-9]|1[0-7]|2[1-9]|3[01]) W/i.test(u.address))).toBe(false);
  });
});

describe('The Lanes Phase 1 reference block (recorded unit envelopes)', () => {
  type Ring = Array<[number, number]>;
  const block = JSON.parse(readFileSync(resolve(__dirname, '../../../../qa/sites/the-lanes/phase1-envelopes.json'), 'utf8')) as {
    commonElement: { outer2274: Ring }; units: Array<Unit & { sqft: number; ring2274: Ring }>;
  };
  const area = (r: Ring) => Math.abs(r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]!; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
  const inside = (x: number, y: number, r: Ring) => {
    let hit = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i]!, [xj, yj] = r[j]!;
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  };
  it('holds the 20 Phase 1 units, each a house-sized envelope inside the common element, none overlapping', () => {
    expect(block.units.map(u => u.parcelNumber)).toEqual(site.units.filter(u => u.ogcFid).map(u => u.parcelNumber));
    const centres = block.units.map(u => {
      expect(area(u.ring2274)).toBeCloseTo(u.sqft, -1);
      expect(u.sqft).toBeGreaterThan(700);
      expect(u.sqft).toBeLessThan(950);
      const n = u.ring2274.length - 1;
      return [u.ring2274.slice(0, n).reduce((s, p) => s + p[0], 0) / n, u.ring2274.slice(0, n).reduce((s, p) => s + p[1], 0) / n] as [number, number];
    });
    for (const c of centres) expect(inside(c[0], c[1], block.commonElement.outer2274)).toBe(true);
    for (let i = 0; i < block.units.length; i++) for (let j = 0; j < block.units.length; j++)
      if (i !== j) expect(inside(centres[i]![0], centres[i]![1], block.units[j]!.ring2274)).toBe(false);
  });
});

describe('The Lanes Phase 1: rear-load across a private alley', () => {
  it('stands the two rows back to back across a 24 ft alley', () => {
    const block = JSON.parse(readFileSync(resolve(__dirname, '../../../../qa/sites/the-lanes/phase1-envelopes.json'), 'utf8')) as {
      units: Array<{ index: number; ring2274: Array<[number, number]> }>; alley: { clearFt: number };
    };
    const at = (i: number) => block.units.find(u => u.index === i)!.ring2274;
    // the south row's back (north) edge, and the nearest corner of the north row facing it
    const [a, b] = [at(43)[0]!, at(43)[1]!], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const gap = Math.min(...at(52).map(p => Math.abs(((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / len)));
    expect(gap).toBeCloseTo(block.alley.clearFt, 0);
    expect(gap).toBeGreaterThan(20);
    expect(gap).toBeLessThan(30);
  });
});
