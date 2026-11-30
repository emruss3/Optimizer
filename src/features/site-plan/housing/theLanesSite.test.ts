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
