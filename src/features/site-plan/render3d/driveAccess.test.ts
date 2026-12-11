import { describe, expect, it } from 'vitest';
import { accessAlongDrive, engineDriveDisagrees, pathLengthFt } from './driveAccess';
import { utilitiesPlan } from './utilitiesPlan';

const FT = 0.3048;
type P = [number, number];

/** A long thin driveway from a house at y=190 down to a public street at y=0 (one-lot plan, LIVE-8). */
const drive: P[] = [
  [-2, 0], [2, 0], [2, 190], [-2, 190], [-2, 0],
];
const houseRing: P[] = [
  [-6, 190], [6, 190], [6, 210], [-6, 210], [-6, 190],
];
const street: P[] = [[-50, 0], [50, 0]];

describe('accessAlongDrive (LIVE-8)', () => {
  it('follows the drawn driveway from the house to the street', () => {
    const a = accessAlongDrive({
      home: { id: 'h1', ring: houseRing },
      driveways: [drive],
      existingStreets: [street],
    });
    expect(a).not.toBeNull();
    expect(a!.lengthFt).toBeGreaterThan(180 / FT - 15);
    expect(a!.lengthFt).toBeLessThan(200 / FT + 15);
    // ends near the street
    expect(a!.path[a!.path.length - 1]![1]).toBeLessThan(5);
  });

  it('flags an engine note that disagrees with the plan length', () => {
    expect(engineDriveDisagrees(128, 626)).toBe(true);
    expect(engineDriveDisagrees(626, 620)).toBe(false);
  });
});

describe('utilitiesPlan: one-lot services follow the driveway (LIVE-8)', () => {
  it('service length equals driveway length within a few feet', () => {
    const access = accessAlongDrive({
      home: { id: 'h1', ring: houseRing },
      driveways: [drive],
      existingStreets: [street],
    })!;
    const home = { id: 'h1', label: 'House 1', ring: houseRing, floorM: 1 };
    // without the access path, a straight cut from the house corner to the street is still ~190 m,
    // but a house offset far sideways would not; the path forces the driveway route
    const bentDrive: P[] = [
      [-2, 0], [2, 0], [2, 100], [80, 100], [80, 190], [76, 190], [76, 104], [-2, 104], [-2, 0],
    ];
    const bent = accessAlongDrive({
      home: { id: 'h1', ring: [[70, 190], [90, 190], [90, 210], [70, 210]] },
      driveways: [bentDrive],
      existingStreets: [street],
    })!;
    const straight = Math.hypot(80, 190) / FT;
    expect(bent.lengthFt).toBeGreaterThan(straight + 50); // longer than crow-flies via the bend
    const p = utilitiesPlan({
      profiles: [], streets: [], zeroFt: 500,
      homes: [{ id: 'h1', label: 'House 1', ring: [[70, 190], [90, 190], [90, 210], [70, 210]], floorM: 1 }],
      existingStreets: [street],
      accessPaths: [{ home: 'h1', path: bent.path }],
      engineDriveFt: 626,
    });
    expect(p.water.services[0]!.lengthFt).toBeCloseTo(bent.lengthFt, 0);
    expect(p.sewer.laterals[0]!.lengthFt).toBeCloseTo(bent.lengthFt, 0);
    expect(Math.abs(p.water.services[0]!.lengthFt - bent.lengthFt)).toBeLessThan(5);
    expect(p.checks.find(c => c.id === 'access.drive')!.value).toMatch(/ft along the drawn driveway/);
    expect(p.checks.find(c => c.id === 'access.drive')!.detail).toMatch(/Engine note 626/);
    // keep the short straight driveway case within a few feet too
    const short = utilitiesPlan({
      profiles: [], streets: [], zeroFt: 500, homes: [home], existingStreets: [street],
      accessPaths: [{ home: 'h1', path: access.path }],
    });
    expect(Math.abs(short.water.services[0]!.lengthFt - access.lengthFt)).toBeLessThan(5);
    expect(pathLengthFt(access.path)).toBe(access.lengthFt);
  });
});
