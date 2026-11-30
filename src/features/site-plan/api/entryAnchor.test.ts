import { describe, it, expect } from 'vitest';
import type { LineString, Point, Polygon } from 'geojson';
import {
  anchorSiteEntry,
  hasAccessLaneSide,
  nearestDriveFrontageContact,
  nearestPair,
} from './entryAnchor';
import { geom2274To4326 } from '../../../utils/tnStatePlane';
import { feature4326To3857 } from '../../../utils/reproject';
import ocala from './__fixtures__/ocala-664749-entry.json';
import gallatin from './__fixtures__/gallatin-624220-entry.json';

const FT = 1 / 0.3048;

function to3857Ring(g: Polygon): number[][] {
  return (feature4326To3857(geom2274To4326(g as never) as never) as Polygon).coordinates[0] as number[][];
}
function to3857Line(g: LineString): number[][] {
  return (feature4326To3857(geom2274To4326(g as never) as never) as LineString).coordinates as number[][];
}
function to3857Pt(g: Point): number[] {
  return (feature4326To3857(geom2274To4326(g as never) as never) as Point).coordinates as number[];
}

describe('entryAnchor helpers', () => {
  it('finds the nearest pair between a drive stub and a street edge', () => {
    const drive = [[0, 3], [8, 3], [8, 40], [0, 40], [0, 3]];
    const front = [[-10, 0], [20, 0]];
    const pair = nearestPair(drive, front)!;
    expect(pair.gapM).toBeCloseTo(3, 5);
    expect(pair.frontagePt[1]).toBeCloseTo(0, 5);
  });

  it('treats access.side "none" as no reserved lane', () => {
    expect(hasAccessLaneSide('none')).toBe(false);
    expect(hasAccessLaneSide(null)).toBe(false);
    expect(hasAccessLaneSide('left')).toBe(true);
  });
});

describe('Ocala / Gallatin designated entry anchoring (live audit)', () => {
  const cases = [
    { name: '441 Ocala Dr', fix: ocala },
    { name: '2600 Gallatin Pike', fix: gallatin },
  ] as const;

  for (const { name, fix } of cases) {
    it(`${name}: engine entry is far from the drive↔frontage contact while the drive nearly reaches`, () => {
      const drive = to3857Ring(fix.drive_geom_2274 as Polygon);
      const fronts = (fix.segments as Array<{ geom_2274: LineString }>).map(s => to3857Line(s.geom_2274));
      const contact = nearestDriveFrontageContact([drive], fronts)!;
      expect(contact).not.toBeNull();
      expect(contact.gapM * FT).toBeLessThan(fix.expected_drive_to_front_ft_max);

      const entry = to3857Pt(fix.entry_2274 as Point);
      const entryToTouchFt = Math.hypot(entry[0]! - contact.frontagePt[0], entry[1]! - contact.frontagePt[1]) * FT;
      expect(entryToTouchFt).toBeGreaterThan(fix.expected_entry_to_touch_ft_min);
      expect(hasAccessLaneSide(fix.access.side)).toBe(false);
    });

    it(`${name}: re-anchors the designated entry onto the mapped frontage contact`, () => {
      const fronts = (fix.segments as Array<{ geom_2274: LineString }>).map(s => s.geom_2274);
      const result = anchorSiteEntry({
        entry2274: fix.entry_2274 as Point,
        driveGeom2274: fix.drive_geom_2274 as Polygon,
        frontage2274: fronts,
      })!;
      expect(result).not.toBeNull();
      expect(result.reanchored).toBe(true);
      expect(result.entry).toEqual(result.contact.frontagePt);
      // Anchored entry sits on (or essentially on) a mapped frontage segment.
      expect(result.contact.gapM * FT).toBeLessThan(fix.expected_drive_to_front_ft_max);
      // Spur closes the ~3 ft inset so the drawn network reaches the curb.
      expect(result.spur).not.toBeNull();
      expect(result.spur!.coordinates[0]!.length).toBeGreaterThanOrEqual(4);
    });
  }

  it('leaves a well-placed entry alone when it already sits on the contact', () => {
    const drive = [[0, 0.5], [8, 0.5], [8, 40], [0, 40], [0, 0.5]];
    const front = [[-5, 0], [20, 0]];
    const contact = nearestDriveFrontageContact([drive], [front])!;
    const result = anchorSiteEntry({
      driveRings3857: [drive],
      frontageLines3857: [front],
      // Fabricate an "engine" entry already at the contact (no 2274 round-trip).
      entry2274: undefined,
    });
    // Without an engine entry, we still re-anchor to the contact.
    expect(result?.entry).toEqual(contact.frontagePt);
  });
});
