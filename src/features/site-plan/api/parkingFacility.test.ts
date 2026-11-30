import { describe, it, expect } from 'vitest';
import type { Element, SiteMetrics } from '../../../engine/types';
import {
  parkingFacilityFromElements,
  parkingSupplyTruth,
  serializeParkingFacility,
  PARKING_FACILITY_VERSION,
} from './parkingFacility';

const meta = { createdAt: 't', updatedAt: 't', source: 'ai-generated' as const };
const rect = (x1: number, y1: number, x2: number, y2: number) =>
  ({ type: 'Polygon' as const, coordinates: [[[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]]] });
const el = (id: string, type: Element['type'], geom: ReturnType<typeof rect>, props: Record<string, unknown> = {}): Element =>
  ({ id, type, name: id, geometry: geom, properties: props, metadata: meta }) as Element;

const baseMetrics = {
  totalBuiltSF: 180000, siteCoveragePct: 55, achievedFAR: 2.1, parkingRatio: 0, openSpacePct: 0,
  zoningCompliant: true, violations: [], warnings: [],
} as SiteMetrics;

describe('parkingSupplyTruth — schematic hull is never supply', () => {
  it('keeps a schematic podium claim out of provided / structuredAuthoritative', () => {
    const schematic = el('mfgen-garage', 'parking', rect(0, 0, 100, 80), {
      structured: true, schematic: true, synthesized: true, stalls: 162,
    });
    const truth = parkingSupplyTruth([schematic], {
      ...baseMetrics,
      stallsModeled: 162,
      stallsSchematic: 162,
      stallsRequired: 162,
      parkingStatus: 'needs_verification',
    });
    expect(truth.schematicClaim).toBe(162);
    expect(truth.modeled).toBe(162);
    expect(truth.structuredAuthoritative).toBeNull();
    expect(truth.provided).toBeNull();
    expect(truth.codeRequired).toBe(162);
    expect(truth.unknown.some(u => /schematic/i.test(u))).toBe(true);
  });

  it('counts an authoritative wrap garage as structured supply', () => {
    const garage = el('mfgen-garage', 'parking', rect(0, 0, 100, 80), {
      structured: true, stalls: 238, levels: 2, areaSqFt: 68799,
    });
    const truth = parkingSupplyTruth([garage], {
      ...baseMetrics,
      stallsStructured: 238,
      stallsRequired: 226,
      parkingStatus: 'verified',
    });
    expect(truth.structuredAuthoritative).toBe(238);
    expect(truth.provided).toBe(238);
    expect(truth.schematicClaim).toBeNull();
  });

  it('separates surface drawn stalls from missing requirement (no-context)', () => {
    const bay = el('bay', 'parking', rect(10, 10, 40, 30), { stalls: 40 });
    const truth = parkingSupplyTruth([bay], {
      ...baseMetrics,
      stallsDrawn: 40,
      parkingStatus: 'not_evaluated',
    });
    expect(truth.drawnSurface).toBe(40);
    expect(truth.provided).toBe(40);
    expect(truth.codeRequired).toBeNull();
    expect(truth.unknown).toContain('code requirement not evaluated');
  });

  it('does not invent supply from malformed geometry with no stall counts', () => {
    const empty = el('bad', 'parking', rect(0, 0, 1, 1), { structured: true, schematic: true });
    const truth = parkingSupplyTruth([empty], baseMetrics);
    expect(truth.provided).toBeNull();
    expect(truth.schematicClaim).toBe(0);
    expect(truth.unknown.length).toBeGreaterThan(0);
  });
});

describe('parkingFacilityFromElements', () => {
  it('marks schematic plates as client_schematic with placed=0 and no fabricated entry', () => {
    const schematic = el('mfgen-garage', 'parking', rect(0, 0, 100, 80), {
      structured: true, schematic: true, synthesized: true, stalls: 162,
      garageEntries: [[110, 40]],
      levels: 1,
    });
    const facility = parkingFacilityFromElements([schematic], {
      planRevision: 'rev-test',
      metrics: { ...baseMetrics, stallsSchematic: 162, stallsModeled: 162, stallsRequired: 162 },
    });
    expect(facility).not.toBeNull();
    expect(facility!.version).toBe(PARKING_FACILITY_VERSION);
    expect(facility!.schematic).toBe(true);
    expect(facility!.provenance).toBe('client_schematic');
    expect(facility!.accessPoints).toHaveLength(0); // never fabricate usable entry
    expect(facility!.levels[0]!.slab).toBeNull(); // hull is not authoritative slab
    expect(facility!.counts.placed).toBe(0);
    expect(facility!.counts.candidate).toBe(162);
    expect(facility!.counts.reachable).toBeNull();
    expect(facility!.drivingGraph.edges).toHaveLength(0);
    expect(JSON.parse(serializeParkingFacility(facility!)).planRevision).toBe('rev-test');
  });

  it('keeps engine wrap garage access points and placed stall ids', () => {
    const garage = el('mfgen-garage', 'parking', rect(0, 0, 100, 80), {
      structured: true, stalls: 4, levels: 1,
      garageEntries: [[105, 40]],
    });
    const facility = parkingFacilityFromElements([garage], {
      metrics: { ...baseMetrics, stallsStructured: 4, stallsRequired: 4, parkingStatus: 'verified' },
    });
    expect(facility!.schematic).toBe(false);
    expect(facility!.provenance).toBe('engine_garage');
    expect(facility!.accessPoints).toHaveLength(1);
    expect(facility!.stalls).toHaveLength(4);
    expect(facility!.counts.placed).toBe(4);
    expect(new Set(facility!.stalls.map(s => s.id)).size).toBe(4);
  });

  it('returns null when there is no parking element (no-entry / empty plan)', () => {
    expect(parkingFacilityFromElements([])).toBeNull();
    expect(parkingFacilityFromElements([
      el('b1', 'building', rect(0, 0, 40, 40), { floors: 5 }),
    ])).toBeNull();
  });
});
