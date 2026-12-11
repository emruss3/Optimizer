import { describe, it, expect } from 'vitest';
import type { Element, SiteMetrics } from '../../../engine/types';
import {
  parkingFacilityFromElements,
  parkingSupplyTruth,
  serializeParkingFacility,
  attachParkingFacilityToElements,
  metricsFromParkingFacility,
  PARKING_FACILITY_VERSION,
} from './parkingFacility';
import { seedFamilyPlanToElements, type SeedFamilyResponse } from './generateMfPlan';

const meta = { createdAt: 't', updatedAt: 't', source: 'ai-generated' as const };
const rect = (x1: number, y1: number, x2: number, y2: number) =>
  ({ type: 'Polygon' as const, coordinates: [[[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]]] });
const el = (id: string, type: Element['type'], geom: ReturnType<typeof rect>, props: Record<string, unknown> = {}): Element =>
  ({ id, type, name: id, geometry: geom, properties: props, metadata: meta }) as Element;

const baseMetrics = {
  totalBuiltSF: 180000, siteCoveragePct: 55, achievedFAR: 2.1, parkingRatio: 0, openSpacePct: 0,
  zoningCompliant: true, violations: [], warnings: [],
} as SiteMetrics;

const parcel = [[-5, -5], [110, -5], [110, 100], [-5, 100], [-5, -5]];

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

describe('parkingFacilityFromElements — schematic', () => {
  it('marks schematic plates as client_schematic with placed=0 and no fabricated entry', () => {
    const schematic = el('mfgen-garage', 'parking', rect(0, 0, 100, 80), {
      structured: true, schematic: true, synthesized: true, stalls: 162,
      garageEntries: [[110, 40]],
      levels: 1,
    });
    const facility = parkingFacilityFromElements([schematic], {
      planRevision: 'rev-test',
      metrics: { ...baseMetrics, stallsSchematic: 162, stallsModeled: 162, stallsRequired: 162 },
      parcelRing: parcel,
    });
    expect(facility).not.toBeNull();
    expect(facility!.version).toBe(PARKING_FACILITY_VERSION);
    expect(facility!.schematic).toBe(true);
    expect(facility!.provenance).toBe('client_schematic');
    expect(facility!.accessPoints).toHaveLength(0);
    expect(facility!.levels[0]!.slab).toBeNull();
    expect(facility!.stalls).toHaveLength(0);
    expect(facility!.aisles).toHaveLength(0);
    expect(facility!.ramps).toHaveLength(0);
    expect(facility!.counts.placed).toBe(0);
    expect(facility!.counts.candidate).toBe(162);
    expect(facility!.counts.reachable).toBeNull();
    expect(facility!.drivingGraph.edges).toHaveLength(0);
    expect(JSON.parse(serializeParkingFacility(facility!)).planRevision).toBe('rev-test');
  });
});

describe('parkingFacilityFromElements — operable wrap (curb→portal→aisle→stall)', () => {
  it('places stall modules, aisle, portal, curb link, and reachable ≤ placed', () => {
    const garage = el('mfgen-garage', 'parking', rect(10, 10, 90, 70), {
      structured: true, stalls: 40, levels: 2,
      garageEntries: [[95, 40]],
    });
    // Drive from curb (y≈0) up to the portal
    const drive = el('drive', 'circulation', rect(90, -4, 100, 50));
    const facility = parkingFacilityFromElements([garage, drive], {
      metrics: { ...baseMetrics, stallsStructured: 40, stallsRequired: 40, parkingStatus: 'verified' },
      parcelRing: parcel,
      parcelRingSource: 'real',
      planRevision: 'wrap-operable',
    });
    expect(facility!.schematic).toBe(false);
    expect(facility!.provenance).toBe('engine_garage');
    expect(facility!.accessPoints.some(a => a.kind === 'portal')).toBe(true);
    expect(facility!.accessPoints.some(a => a.kind === 'curb' && !a.assumed)).toBe(true);
    expect(facility!.aisles.length).toBeGreaterThan(0);
    expect(facility!.stalls.length).toBeGreaterThan(0);
    expect(facility!.stalls.every(s => s.centroidFt != null)).toBe(true);
    expect(facility!.counts.placed).toBe(facility!.stalls.length);
    expect(facility!.counts.placed!).toBeLessThanOrEqual(40);
    // Multi-level → ramp with both landings
    expect(facility!.ramps.length).toBeGreaterThan(0);
    for (const r of facility!.ramps) {
      expect(r.lowerLandingFt).not.toBeNull();
      expect(r.upperLandingFt).not.toBeNull();
      expect(r.gradePct).toBeGreaterThan(0);
    }
    expect(facility!.drivingGraph.edges.length).toBeGreaterThan(0);
    expect(facility!.counts.reachable).not.toBeNull();
    expect(facility!.counts.reachable!).toBeLessThanOrEqual(facility!.counts.placed!);
    expect(facility!.drivingGraph.reachableStallIds.length).toBe(facility!.counts.reachable);
  });

  it('synthesized element envelope must not count as curb — reachable stays null (Eric #285)', () => {
    // Same geometry that would false-green if a padded bbox were treated as street.
    const garage = el('mfgen-garage', 'parking', rect(10, 10, 90, 70), {
      structured: true, stalls: 40, levels: 2,
      garageEntries: [[95, 40]],
    });
    const drive = el('drive', 'circulation', rect(90, -4, 100, 50));
    // Padded element envelope — the false-green path before the fix.
    const envelope = [[2, -12], [108, -12], [108, 78], [2, 78], [2, -12]];
    const facility = parkingFacilityFromElements([garage, drive], {
      metrics: { ...baseMetrics, stallsStructured: 40, stallsRequired: 40, parkingStatus: 'verified' },
      parcelRing: envelope,
      parcelRingSource: 'synthesized',
    });
    expect(facility!.counts.placed).toBeGreaterThan(0);
    expect(facility!.accessPoints.some(a => a.kind === 'curb' && a.assumed === true)).toBe(true);
    expect(facility!.counts.reachable).toBeNull();
    expect(facility!.drivingGraph.reachableStallIds).toHaveLength(0);
    expect(facility!.stalls.every(s => s.reachable === null)).toBe(true);
    expect(facility!.counts.unknown.some(u => /curb assumed|synthesized element envelope/i.test(u))).toBe(true);
  });

  it('negative: portal without curb reach → reachable 0, not unknown-as-zero confusion', () => {
    const garage = el('mfgen-garage', 'parking', rect(10, 10, 90, 70), {
      structured: true, stalls: 20, levels: 1,
      garageEntries: [[95, 40]],
    });
    // Island drive that never touches the parcel edge
    const island = el('island', 'circulation', rect(40, 40, 50, 50));
    const facility = parkingFacilityFromElements([garage, island], {
      metrics: { ...baseMetrics, stallsStructured: 20, stallsRequired: 20, parkingStatus: 'verified' },
      parcelRing: parcel,
      parcelRingSource: 'real',
    });
    expect(facility!.counts.placed).toBeGreaterThan(0);
    expect(facility!.counts.reachable).toBe(0);
    expect(facility!.counts.unknown.some(u => /curb|drive does not reach/i.test(u))).toBe(true);
  });

  it('false-green: portal on the plate with no nearby drive → 0 reachable through it (Eric #294)', () => {
    // Curb-connected drive on the west; only portal is on the east — no drive near it.
    const garage = el('mfgen-garage', 'parking', rect(10, 10, 90, 70), {
      structured: true, stalls: 20, levels: 1,
      garageEntries: [[88, 40]],
    });
    const westDrive = el('drive', 'circulation', rect(-2, -4, 12, 40));
    const facility = parkingFacilityFromElements([garage, westDrive], {
      metrics: { ...baseMetrics, stallsStructured: 20, stallsRequired: 20, parkingStatus: 'verified' },
      parcelRing: parcel,
      parcelRingSource: 'real',
    });
    expect(facility!.counts.placed).toBeGreaterThan(0);
    const curb = facility!.accessPoints.find(a => a.kind === 'curb')!;
    const portal = facility!.accessPoints.find(a => a.kind === 'portal')!;
    expect(facility!.drivingGraph.edges.some(([a, b]) =>
      (a === curb.id && b === portal.id) || (b === curb.id && a === portal.id))).toBe(false);
    expect(facility!.counts.reachable).toBe(0);
    expect(facility!.counts.unknown.some(u => /no drive\/curb|not curb-linked/i.test(u))).toBe(true);
  });

  it('535-style rear portal reached via a real rear drive → reachable > 0 (Eric #294)', () => {
    // Diamond (skewed) plate: rear portal only; rear drive reaches parcel + portal.
    const diamond = {
      type: 'Polygon' as const,
      coordinates: [[[20, 40], [60, 10], [100, 40], [60, 70], [20, 40]]],
    };
    const garage = el('mfgen-garage', 'parking', diamond, {
      structured: true, stalls: 40, levels: 2,
      garageEntries: [[60, 68]],
    });
    // Rear drive along the north edge, south to the parcel line.
    const rearDrive = el('rear', 'circulation', {
      type: 'Polygon' as const,
      coordinates: [[[50, -4], [70, -4], [70, 72], [50, 72], [50, -4]]],
    });
    const facility = parkingFacilityFromElements([garage, rearDrive], {
      metrics: { ...baseMetrics, stallsStructured: 40, stallsRequired: 40, parkingStatus: 'verified' },
      parcelRing: parcel,
      parcelRingSource: 'real',
    });
    const curb = facility!.accessPoints.find(a => a.kind === 'curb')!;
    const portal = facility!.accessPoints.find(a => a.kind === 'portal')!;
    expect(facility!.drivingGraph.edges.some(([a, b]) =>
      (a === curb.id && b === portal.id) || (b === curb.id && a === portal.id))).toBe(true);
    const groundAisle = facility!.aisles.find(a => a.levelId === facility!.levels[0]?.id)!;
    expect(facility!.drivingGraph.edges.some(([a, b]) =>
      (a === portal.id && b === groundAisle.id) || (b === portal.id && a === groundAisle.id))).toBe(true);
    expect(facility!.counts.reachable).not.toBeNull();
    expect(facility!.counts.reachable!).toBeGreaterThan(0);
    expect(facility!.counts.reachable!).toBeLessThanOrEqual(facility!.counts.placed!);
  });

  it('returns null when there is no parking element (empty plan)', () => {
    expect(parkingFacilityFromElements([])).toBeNull();
    expect(parkingFacilityFromElements([
      el('b1', 'building', rect(0, 0, 40, 40), { floors: 5 }),
    ])).toBeNull();
  });
});

describe('attach + metricsFromParkingFacility', () => {
  it('writes facility ids onto the garage element and reachable onto metrics', () => {
    const garage = el('mfgen-garage', 'parking', rect(10, 10, 90, 70), {
      structured: true, stalls: 16, levels: 1, garageEntries: [[95, 40]],
    });
    const drive = el('drive', 'circulation', rect(90, -4, 100, 50));
    const facility = parkingFacilityFromElements([garage, drive], {
      metrics: { ...baseMetrics, stallsStructured: 16, stallsRequired: 16, parkingStatus: 'verified' },
      parcelRing: parcel,
      parcelRingSource: 'real',
    })!;
    const attached = attachParkingFacilityToElements([garage, drive], facility);
    const g = attached.find(e => e.id === 'mfgen-garage')!;
    expect(g.properties?.parkingFacilityId).toBe(facility.id);
    expect(g.properties?.parkingFacilityPlaced).toBe(facility.counts.placed);
    expect(Array.isArray(g.properties?.facilityRamps) || facility.ramps.length === 0).toBe(true);
    const m = metricsFromParkingFacility(
      { ...baseMetrics, stallsStructured: 16, stallsProvided: 16, stallsRequired: 16 },
      facility,
    )!;
    expect(m.stallsReachable).toBe(facility.counts.reachable);
    // engine claim preserved — module placed must not overwrite structured/provided
    expect(m.stallsStructured).toBe(16);
    expect(m.stallsProvided).toBe(16);
  });

  it('does not promote schematic candidate into provided', () => {
    const schematic = el('mfgen-garage', 'parking', rect(0, 0, 100, 80), {
      structured: true, schematic: true, synthesized: true, stalls: 162,
    });
    const facility = parkingFacilityFromElements([schematic], {
      metrics: { ...baseMetrics, stallsSchematic: 162, stallsModeled: 162, stallsRequired: 162 },
    })!;
    const m = metricsFromParkingFacility(
      { ...baseMetrics, stallsSchematic: 162, stallsModeled: 162, stallsRequired: 162, parkingStatus: 'needs_verification' },
      facility,
    )!;
    expect(m.stallsProvided).toBeUndefined();
    expect(m.stallsReachable).toBeUndefined();
  });
});

// ── 535 Main–shaped live fixtures (wrap vs podium) ──────────────────────────
const rect2274 = (x: number, y: number, w: number, h: number) => ({
  type: 'Polygon' as const,
  coordinates: [[[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]],
});

const MAIN_WRAP: SeedFamilyResponse = {
  parcel_ogc_fid: 469303,
  typology: 'multifamily',
  seed: 1,
  generator_version: 'wrap_v1',
  plan_basis: 'wrap fixture · 535 Main shaped',
  buildings: [
    { structure_id: 1, kind: 'wrap_bar', name: 'frontage bar', geom_2274: rect2274(1727000, 670000, 323, 67), footprint_sqft: 21641, gsf: 108205, stories: 5, residential_levels: 5, over_garage: false, is_single_polygon: true },
    { structure_id: 2, kind: 'wrap_bar', name: 'rear bar', geom_2274: rect2274(1727000, 670213, 323, 67), footprint_sqft: 21641, gsf: 64923, stories: 5, residential_levels: 3, over_garage: true, is_single_polygon: true },
  ],
  drives: [
    { kind: 'access', name: 'Side drive', geom_2274: rect2274(1727325, 669980, 26, 328), area_sqft: 8528, lane_ft: 26,
      entry_2274: { type: 'Point', coordinates: [1727338, 669980] },
      spine_2274: { type: 'LineString', coordinates: [[1727338, 669980], [1727338, 670295]] } },
  ],
  parking: {
    strategy: 'wrap_garage',
    stalls: 80, stalls_required: 80, stalls_required_at_placed: 80,
    bays: [],
    garage: { geom_2274: rect2274(1727000, 670067, 323, 146), area_sqft: 47000, levels: 2, stalls_per_level: 40, capacity_stalls: 80, stalls: 80, sf_per_stall: 370,
      entry_2274: { type: 'Point', coordinates: [1727338, 670140] } },
  },
  greens: [{ name: 'Courtyard', geom_2274: rect2274(1727067, 670100, 189, 60), area_sqft: 11340 }],
  metrics: { gsf: 173128, units: 90, stalls: 80, stories: 5, garage_levels: 2, far: 1.5, coverage_pct: 55 },
  flags: ['wrap_v1_deterministic', 'pattern_wrap_garage_courtyard'],
};

const MAIN_PODIUM: SeedFamilyResponse = {
  parcel_ogc_fid: 469303,
  typology: 'multifamily',
  seed: 1,
  generator_version: 'podium_v1',
  plan_basis: 'podium fixture · 535 Main shaped · 5-over-1',
  buildings: [{
    structure_id: 1, role: 'residential_over_podium',
    geom_2274: rect2274(1727000, 670000, 200, 120),
    footprint_sqft: 24000, gsf: 144000, stories: 6, residential_levels: 5, podium_levels: 1, over_garage: true, is_single_polygon: true,
  }],
  drives: [{ role: 'garage_entry', geom_2274: rect2274(1727200, 669970, 40, 30), area_sqft: 1200 }],
  parking: {
    bays: [], structured: true, stalls: 162, stalls_required: 162,
    ground_level_stalls: 162, levels_below_grade: 0, stalls_per_level: 162, strategy: 'podium_garage',
  },
  greens: [{ name: 'Podium deck courtyard', geom_2274: rect2274(1727050, 670030, 80, 50), area_sqft: 4000 }],
  metrics: { gsf: 180000, units: 182, stalls: 162, stories: 6, parking_limited: false, far: 2.1, coverage_pct: 55 },
  flags: ['podium_v1'],
};

describe('535 Main–shaped fixtures (wrap + podium operable)', () => {
  it('wrap_v1 without a real parcel ring: operable modules, but curb assumed → reachable null', () => {
    // Default adapter path uses a synthesized envelope — must not false-green reachable.
    const { elements, metrics, parkingFacility, flags } = seedFamilyPlanToElements(MAIN_WRAP);
    expect(parkingFacility).not.toBeNull();
    expect(parkingFacility!.schematic).toBe(false);
    expect(parkingFacility!.stalls.length).toBeGreaterThan(0);
    expect(parkingFacility!.aisles.length).toBeGreaterThan(0);
    expect(parkingFacility!.accessPoints.some(a => a.kind === 'portal')).toBe(true);
    expect(parkingFacility!.ramps.every(r => r.lowerLandingFt && r.upperLandingFt)).toBe(true);
    expect(flags).toContain('parking_facility_operable');
    expect(flags).toContain('parking_facility_curb_assumed');
    expect(parkingFacility!.accessPoints.some(a => a.kind === 'curb' && a.assumed)).toBe(true);
    expect(parkingFacility!.counts.reachable).toBeNull();
    expect(metrics?.stallsReachable).toBeUndefined();
    const garage = elements.find(e => e.id === 'mfgen-garage')!;
    expect(garage.properties?.parkingFacilityId).toBe(parkingFacility!.id);
    expect(garage.properties?.parkingFacilitySchematic).toBe(false);
  });

  it('wrap_v1 with a real parcel ring: reachable ≤ placed from curb graph', () => {
    const draft = seedFamilyPlanToElements(MAIN_WRAP);
    // Real frontage: south of the side drive entry (669980 TN feet → canvas after adapter).
    // Rebuild with the drive's own south edge as the parcel line in canvas frame.
    const drive = draft.elements.find(e => e.type === 'circulation')!;
    const ring = drive.geometry.coordinates[0] as number[][];
    const xs = ring.map(p => p[0]!), ys = ring.map(p => p[1]!);
    const realParcel = [
      [Math.min(...xs) - 5, Math.min(...ys) - 0.5],
      [Math.max(...xs) + 5, Math.min(...ys) - 0.5],
      [Math.max(...xs) + 5, Math.max(...ys) + 50],
      [Math.min(...xs) - 5, Math.max(...ys) + 50],
      [Math.min(...xs) - 5, Math.min(...ys) - 0.5],
    ];
    const { parkingFacility, metrics, flags } = seedFamilyPlanToElements(MAIN_WRAP, { parcelRing: realParcel });
    expect(flags).toContain('parking_facility_operable');
    expect(flags).not.toContain('parking_facility_curb_assumed');
    expect(parkingFacility!.accessPoints.some(a => a.kind === 'curb' && !a.assumed)).toBe(true);
    expect(parkingFacility!.counts.reachable).not.toBeNull();
    expect(parkingFacility!.counts.reachable!).toBeLessThanOrEqual(parkingFacility!.counts.placed!);
    expect(metrics?.stallsReachable).toBe(parkingFacility!.counts.reachable);
  });

  it('podium_v1 with no parking.garage → claim modeled (Eric #301), laid-out stalls drawn (NUM-9)', () => {
    const { metrics, parkingFacility, flags, elements } = seedFamilyPlanToElements(MAIN_PODIUM);
    expect(parkingFacility!.schematic).toBe(false);
    expect(parkingFacility!.provenance).toBe('client_garage');
    expect(parkingFacility!.counts.placed!).toBeGreaterThan(0);
    expect(parkingFacility!.counts.candidate!).toBeGreaterThanOrEqual(parkingFacility!.counts.placed!);
    expect(parkingFacility!.accessPoints.some(a => a.kind === 'portal')).toBe(true);
    expect(parkingFacility!.aisles.length).toBeGreaterThan(0);
    expect(flags).toContain('parking_facility_operable');
    expect(flags).not.toContain('parking_facility_schematic');
    expect(metrics?.stallsSchematic).toBeUndefined();
    expect(metrics?.stallsModeled).toBe(162);
    // the stalls the garage levels lay out are drawn parking; the engine's 162 is the modeled claim (NUM-9)
    const laid = (metrics?.garageLevelStalls ?? []).reduce((t, l) => t + l.drawn, 0);
    expect(laid).toBeGreaterThan(0);
    expect(metrics?.stallsStructured).toBe(laid);
    expect(metrics?.stallsProvided).toBe(laid);
    expect(metrics?.parkingStatusReason).toMatch(/the engine modeled 162/);
    expect(metrics?.stallsReachable).toBeUndefined();
    const garage = elements.find(e => e.id === 'mfgen-garage')!;
    expect(garage.properties?.operable).toBe(true);
    expect(garage.properties?.schematic).toBe(false);
    expect(garage.name).toMatch(/^Garage ·/);
  });

  it('apron 144 ft from frontage / nearest side lot → assumed curb, reachable null (Eric #301)', () => {
    // Apron at y≈669970. Frontage is ~144 ft south; side lot line is nearer east.
    const draft = seedFamilyPlanToElements(MAIN_PODIUM);
    const apron = draft.elements.find(e => e.properties?.garageEntry === true)!;
    const ring = apron.geometry.coordinates[0] as number[][];
    const xs = ring.map(p => p[0]!), ys = ring.map(p => p[1]!);
    const midX = (Math.min(...xs) + Math.max(...xs)) / 2;
    const south = Math.min(...ys);
    const east = Math.max(...xs);
    const gapM = 144 * 0.3048;
    // Mapped frontage far south; side lot line close east of the apron.
    const frontage = [
      [midX - 40, south - gapM],
      [midX + 40, south - gapM],
    ];
    const realParcel = [
      [midX - 80, south - gapM - 1],
      [east + 3, south - gapM - 1], // east edge ~3 m from apron (nearer than frontage)
      [east + 3, Math.max(...ys) + 80],
      [midX - 80, Math.max(...ys) + 80],
      [midX - 80, south - gapM - 1],
    ];
    const { elements, parkingFacility, flags, metrics } = seedFamilyPlanToElements(MAIN_PODIUM, {
      parcelRing: realParcel,
      frontageLines: [frontage],
    });
    // Connector may draw toward frontage, but >10 ft → assumed (not curb-connected supply).
    const spur = elements.find(e => e.properties?.garageCurbAccess === true || e.properties?.curbSpur === true);
    expect(spur).toBeTruthy();
    expect(spur!.properties?.curbAssumed).toBe(true);
    expect(spur!.name).toMatch(/Assumed curb access/i);
    expect(flags).toContain('parking_facility_operable');
    expect(flags).toContain('parking_facility_curb_assumed');
    expect(parkingFacility!.schematic).toBe(false);
    expect(parkingFacility!.accessPoints.some(a => a.kind === 'curb' && a.assumed)).toBe(true);
    expect(parkingFacility!.counts.reachable).toBeNull();
    expect(metrics?.stallsProvided).toBe((metrics?.garageLevelStalls ?? []).reduce((t, l) => t + l.drawn, 0));
    expect(metrics?.stallsModeled).toBe(162);
    expect(metrics?.stallsReachable).toBeUndefined();
  });
});

describe('connected layout entry level and stacked ramps', () => {
  it('cuts the entry lane on the street-entry deck when every authored level is below grade', () => {
    const slab = rect(10, 10, 90, 70);
    const zone = (index: number, elevationFt: number, streetEntry: boolean, candidateStalls: number) => ({
      index,
      label: `B${-index}`,
      elevationFt,
      slab,
      streetEntry,
      candidateStalls,
    });
    const garage = el('mfgen-garage', 'parking', slab, {
      structured: true,
      operable: true,
      stalls: 40,
      garageEntries: [[95, 40]],
      garageDeckZones: [zone(-2, -20, false, 20), zone(-1, -10, true, 20)],
    });
    const facility = parkingFacilityFromElements([garage], { layout: 'connected' })!;
    const upper = facility.levels.find(l => l.index === -1)!;
    const lower = facility.levels.find(l => l.index === -2)!;
    expect(facility.aisles.some(a => a.kind === 'entry' && a.levelId === upper.id)).toBe(true);
    expect(facility.aisles.some(a => a.kind === 'entry' && a.levelId === lower.id)).toBe(false);
  });

  it('emits one ramp between each adjacent level on a shared bay', () => {
    const garage = el('mfgen-garage', 'parking', rect(10, 10, 90, 70), {
      structured: true,
      stalls: 60,
      levels: 2,
      belowGradeLevels: 1,
      garageEntries: [[95, 40]],
    });
    const facility = parkingFacilityFromElements([garage], { layout: 'connected' })!;
    const ids = [...facility.levels].sort((a, b) => (a.elevationFt ?? 0) - (b.elevationFt ?? 0)).map(l => l.id);
    expect(facility.ramps.map(r => [r.fromLevelId, r.toLevelId])).toEqual([[ids[0], ids[1]], [ids[1], ids[2]]]);
    expect(facility.ramps.every(r => r.lowerLandingFt && r.upperLandingFt)).toBe(true);
  });
});
