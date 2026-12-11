import { describe, expect, it } from 'vitest';
import { stallTakeoff, stallTakeoffLine, surfaceBayChecks } from './stallTakeoff';
import type { Element } from '../../../engine/types';

const rect = (x: number, y: number, w: number, h: number) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]];
const parcel = rect(-50, -50, 400, 300);

describe('stall takeoff at 9 x 18 ft (audit 99ebcc9, C3)', () => {
  it('a single row facing an aisle holds a stall every 9 ft', () => {
    // 180 ft x 18 ft bay, a 24 ft aisle along its south side
    const t = stallTakeoff([{ id: 'b1', ring: rect(0, 24, 180, 18), stalls: 20, served: true }], [rect(0, 0, 180, 24)], [], parcel, 1);
    expect(t.bays[0]).toMatchObject({ rows: 1, perRow: 20, fitted: 20, usable: 20, reason: null });
  });
  it('a double row needs an aisle on both fronts; a label above the fit is shown as such', () => {
    const t = stallTakeoff([{ id: 'b2', ring: rect(0, 24, 90, 36), stalls: 30, served: true }], [rect(0, 0, 90, 24)], [], parcel, 1);
    expect(t.bays[0]).toMatchObject({ rows: 2, perRow: 10, fitted: 20, usable: 10 });
    expect(t.bays[0]!.reason).toMatch(/does not open onto a drive aisle/);
    expect(t.labelled).toBe(30);
  });
  it('drops stalls under a building or off the parcel, and every stall of a bay no drive brings to the street', () => {
    const t = stallTakeoff([
      { id: 'b3', ring: rect(0, 24, 90, 18), stalls: 10, served: true },
      { id: 'b4', ring: rect(200, 24, 90, 18), stalls: 10, served: false },
    ], [rect(0, 0, 300, 24)], [rect(0, 30, 20, 20)], parcel, 1);
    expect(t.bays[0]!.usable).toBe(8);
    expect(t.bays[0]!.reason).toMatch(/under a building/);
    expect(t.bays[1]!.usable).toBe(0);
    expect(t.bays[1]!.reason).toMatch(/does not reach the street/);
    expect(stallTakeoffLine(t)).toMatch(/^Stall takeoff at 9 × 18 ft: 8 usable of 20 that fit the bays \(bays labelled 20\)/);
  });
  it('lays out a stepped bay row by row instead of fitting none (1011 21st Ave N: 37 stalls on two stepped bays fitted 0)', () => {
    // two rows of 18 ft: the north row 13 stalls (117 ft), the south row 12 (108 ft) set 9 ft in at the west end; aisles both sides
    const stepped = [[9, 24], [117, 24], [117, 60], [0, 60], [0, 42], [9, 42], [9, 24]];
    const t = stallTakeoff([{ id: 'b6', ring: stepped, stalls: 25, served: true }], [rect(0, 0, 120, 24), rect(0, 60, 120, 24)], [], parcel, 1);
    expect(t.bays[0]).toMatchObject({ rows: 2, fitted: 25, usable: 25, reason: null });
  });
  it('a stall stepped out past the row opens onto no aisle and is said so', () => {
    // a 99 ft row of 11 with one stall hanging off the far end on the side away from the aisle
    const tail = [[0, 24], [99, 24], [99, 60], [90, 60], [90, 42], [0, 42], [0, 24]];
    const t = stallTakeoff([{ id: 'b7', ring: tail, stalls: 12, served: true }], [rect(0, 0, 120, 24)], [], parcel, 1);
    expect(t.bays[0]).toMatchObject({ rows: 2, fitted: 12, usable: 11 });
    expect(t.bays[0]!.reason).toMatch(/does not open onto a drive aisle/);
  });
  it('reads a plan in its own units: EPSG:3857 metres at Nashville', () => {
    const ftPerUnit = Math.cos((36.17 * Math.PI) / 180) / 0.3048;
    const u = 1 / ftPerUnit;
    const t = stallTakeoff([{ id: 'b5', ring: rect(0, 24 * u, 180 * u, 18 * u), stalls: 20, served: true }], [rect(0, 0, 180 * u, 24 * u)], [], null, ftPerUnit);
    expect(t.bays[0]!.usable).toBe(20);
  });
});

describe('the takeoff on live plans (audit 99ebcc9: pin one candidate and verify its stalls)', async () => {
  const { mfAccessSummary, collectDrives, ringOf } = await import('./mfAccess');
  const { feature4326To3857 } = await import('../../../utils/reproject');
  const d = (await import('./__fixtures__/centennial-561936-parking.json')).default as unknown as {
    bays: Array<{ geom: unknown; stalls: number }>; drives: Array<{ geom: unknown; kind: string }>; buildings: unknown[]; parcel: unknown;
  };
  type El = import('../../../engine/types').Element;
  const el = (id: string, type: string, g: unknown, properties: Record<string, unknown> = {}) => ({ id, type, name: id, geometry: feature4326To3857(g as never), properties, metadata: {} }) as unknown as El;
  const elements: El[] = [
    ...d.bays.map((b, i) => el(`mfgen-park-${i + 1}`, 'parking', b.geom, { stalls: b.stalls })),
    ...d.drives.map((x, i) => el(`mfgen-drive-${i + 1}`, 'circulation', x.geom, { kind: x.kind })),
    ...d.buildings.map((g, i) => el(`mfgen-bldg-${i + 1}`, 'building', g)),
  ];
  const ring = (feature4326To3857(d.parcel as never) as unknown as { coordinates: number[][][][] }).coordinates[0]![0]!;
  it('5500 Centennial Blvd: every labelled stall fits at 9 x 18 ft on an aisle, inside the parcel, off the buildings, and reaches the curb', () => {
    const acc = mfAccessSummary(elements, ring, 3, null);
    const y = ring.reduce((a, p) => a + p[1]!, 0) / ring.length, lat = 2 * Math.atan(Math.exp(y / 6378137)) - Math.PI / 2;
    const t = stallTakeoff(acc.bayChecks!, collectDrives(elements), elements.filter(e => e.type === 'building').map(ringOf).filter((r): r is number[][] => !!r), ring, Math.cos(lat) / 0.3048);
    expect(acc.served).toBe(4);
    expect(t.labelled).toBe(263);
    expect(t.fitted).toBe(263);
    expect(t.usable).toBe(263);
    expect(t.bays.every(b => b.reason === null)).toBe(true);
  });
  it('flags the same plan when its aisles are removed: the stalls fit but none is usable', () => {
    const noAisles = elements.filter(e => !(e.type === 'circulation' && (e.properties as { kind?: string }).kind === 'aisle'));
    const acc = mfAccessSummary(noAisles, ring, 3, null);
    const t = stallTakeoff(acc.bayChecks!, collectDrives(noAisles), [], ring, 1 / 0.3048 * Math.cos((36.166 * Math.PI) / 180));
    expect(t.fitted).toBe(263);
    expect(t.usable).toBeLessThan(263);
  });
});

it('excludes garage plates, aprons, and schematic reservations from surface stall takeoff', () => {
  const base = { type: 'parking', name: 'Parking', geometry: { type: 'Polygon', coordinates: [rect(0, 0, 24, 18)] }, metadata: { source: 'generated', createdAt: '', updatedAt: '' } } as const;
  const elements = [
    { ...base, id: 'garage', properties: { structured: true } },
    { ...base, id: 'apron', properties: { apron: true } },
    { ...base, id: 'outline', properties: { schematic: true } },
    { ...base, id: 'surface', properties: {} },
  ] as Element[];
  expect(surfaceBayChecks(['garage', 'apron', 'outline', 'surface'].map(id => ({ id })), elements)).toEqual([{ id: 'surface' }]);
  expect(surfaceBayChecks([{ id: 'garage' }], elements)).toEqual([]);
});
