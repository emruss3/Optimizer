import type { Feature, Polygon, Point } from 'geojson';

export interface Vertex {
  x: number;
  y: number;
  id: string;
}

export interface Element {
  id: string;
  type: 'building' | 'parking' | 'parking-bay' | 'parking-aisle' | 'circulation' | 'greenspace' | 'road' | 'utility' | 'other';
  name: string;
  geometry: Polygon;
  properties: {
    areaSqFt?: number;
    units?: number;
    parkingSpaces?: number;
    heightFt?: number;
    stories?: number;
    use?: string; // e.g., 'residential', 'commercial', 'mixed-use'
    color?: string;
    rotation?: number; // in degrees
    /** Per-building unit mix (drives the unit-level floorplate rendering) */
    unitMix?: Array<{ type: string; count: number; avgSqft: number }>;
    [key: string]: any;
  };
  metadata: {
    createdAt: string;
    updatedAt: string;
    source: 'user-drawn' | 'ai-generated' | 'imported';
    [key: string]: any;
  };
}

export interface Envelope {
  geometry: Polygon;
  areaSqFt: number;
  bounds: {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
  };
}

export interface PlannerConfig {
  parcelId: string;
  buildableArea: Polygon;
  zoning: {
    frontSetbackFt: number;
    sideSetbackFt: number;
    rearSetbackFt: number;
    maxFar?: number;
    maxCoveragePct?: number;
    minParkingRatio?: number; // e.g., stalls per unit/sqft
    maxHeightFt?: number;
    maxDensityDuPerAcre?: number;
    maxImperviousPct?: number;
    minOpenSpacePct?: number;
  };
  designParameters: {
    targetFAR: number;
    targetCoveragePct?: number;
    padElevationFt?: number; // Pad elevation in feet for earthwork calculation
    parking: {
      targetRatio: number; // e.g., 1.5 stalls per unit
      stallWidthFt: number;
      stallDepthFt: number;
      aisleWidthFt: number;
      adaPct: number;
      evPct: number;
      layoutAngle?: number; // in degrees
    };
    buildingTypology: string; // e.g., 'bar', 'L-shape', 'podium'
    /** Explicit building count; unset = coverage/precedent-driven auto count */
    numBuildings?: number;
  };
}

export interface PlannerOutput {
  elements: Element[];
  metrics: {
    totalBuiltSF: number;
    siteCoveragePct: number;
    achievedFAR: number;
    parkingRatio: number; // stalls per unit or per 1000 sqft
    openSpacePct: number;
    stallsProvided?: number;
    stallsRequired?: number;
    parkingAngleDeg?: number;
    adaStalls?: number;
    evStalls?: number;
    totalUnits?: number;
    unitMixSummary?: string;
    zoningCompliant: boolean;
    violations: string[];
    warnings: string[];
  };
  envelope: Envelope;
  processingTime: number; // in milliseconds
}

export interface BuildingTypology {
  id: string;
  name: string;
  description: string;
  shape: 'rectangle' | 'L-shape' | 'podium' | 'custom';
  aspectRatio: number; // width / depth
  minAreaSqFt?: number;
  maxAreaSqFt?: number;
  defaultStories: number;
  defaultHeightFt: number;
}

export interface ParkingMetrics {
  totalStalls: number;
  adaStalls: number;
  evStalls: number;
  utilizationPct: number;
  overlapCount: number;
}

export interface SiteMetrics {
  totalBuiltSF: number;
  siteCoveragePct: number;
  achievedFAR: number;
  parkingRatio: number;
  openSpacePct: number;
  stallsProvided?: number;
  stallsRequired?: number;
  /**
   * The stalls the drawn parking bays hold (the sum of the bays' own counts)
   * and the stall total the engine reported in its summary. They should agree;
   * when they do not (0 Whites Creek Pike, 2026-11-09: bays of 32+85+10+108+8+49
   * under a summary of 85) the sheet counts the drawn bays and says so.
   */
  stallsDrawn?: number;
  stallsReported?: number;
  /** Stalls on bays a car can reach from the street through the drawn drives (mfAccess); absent when not checked. */
  stallsReachable?: number;
  /** Stalls a stall-by-stall takeoff fits at 9 × 18 ft in rows opening onto an aisle, inside the parcel, off the
   *  buildings, on bays whose drive reaches the street (site-plan api/stallTakeoff). */
  stallsFitted?: number;
  /** Surface-only fit/access intersection. Null = frontage not established. */
  stallsEligibleSurface?: number | null;
  /** Stalls inside a parking structure (a podium or wrap garage) that the plan reports but does not draw as bays. */
  stallsStructured?: number;
  /**
   * Engine/program stall claim when the garage is only a schematic outline
   * (podium_v1 client plate). Never treated as provided supply (535 Main P0).
   */
  stallsModeled?: number;
  /** Stall count carried on a schematic/synthesized outline — not supply. */
  stallsSchematic?: number;
  /**
   * The code basis of the requirement (NUM-9), e.g. "Urban Zoning Overlay: no minimum (Metro 2022)". With it a
   * `stallsRequired` of 0 is the requirement, not an unknown.
   */
  parkingRequiredBasis?: string;
  /** The market parking target the engine aims at where the code asks for fewer: never a requirement, never a cap on homes. */
  parkingMarketTarget?: number;
  /**
   * The most stalls the code allows, where it sets a maximum (Nashville's Urban Zoning Overlay: Table 17.20.030's UZO
   * column; the engine's `stalls_code_max`, release parking_code, off on live until it is switched on). Never a minimum.
   */
  parkingCodeMax?: number;
  /**
   * The engine's own modeled parking figures, named beside the drawn count rather than shown as counts of their own:
   * the stalls its unit program sized homes with (`limits.parking.stalls_basis`) and its provided ratio
   * (`parking_ratio_provided`), which divides by its first estimate of homes (`units_est`), not the homes drawn.
   */
  engineParking?: { unitProgramStalls: number | null; ratio: number | null; ratioHomes: number | null };
  /**
   * The drawn surface stalls that do not pass the stall and aisle screen, grouped by why, with the bays they are on
   * (site-plan api/surfaceParkingRecord). Absent when the screen did not run; empty when every drawn stall passes.
   */
  stallsScreenFailures?: Array<{ reason: string; stalls: number; bays: string[] }>;
  /** Stalls laid out on each level of a garage the app draws (site-plan api/parkingRecord), P1 … then B1 …. */
  garageLevelStalls?: Array<{ label: string; drawn: number; planned: number | null; sqFt?: number | null; reachable?: number | null }>;
  /**
   * Whether the parking figures can be stood on (the cohort retest, 2026-11-09):
   * `verified` when the drawn bays and the engine's summary agree (or only one
   * exists); `needs_verification` when they disagree (0 Whites Creek Pike:
   * 292 drawn, 85 reported, 92 required — the choice decides pass or fail, so
   * neither passes); `not_evaluated` when no requirement was computed (the
   * house sketch draws no parking). Never "Code compliant" over the last two.
   */
  parkingStatus?: 'verified' | 'needs_verification' | 'not_evaluated';
  parkingStatusReason?: string;
  /** A manual parking edit invalidates the generated layout's parking limit until the next solve. */
  parkingEdited?: boolean;
  /**
   * Why the drawn count stands when the engine's summary differs and the
   * difference is accounted for (2600 W Heiman St: the summary of 20 adds up
   * only the 2 bays that carry an area; the engine's own ratio gives 129).
   */
  parkingCountNote?: string;
  /**
   * The plan depends on an unverified precondition (the scope's P0.2): a
   * house sketched on a landlocked parcel assumes an access easement; one in
   * the flood hazard area assumes fill to the BFE and a floodplain permit.
   * The badge reads Conditional, never "Code compliant", while this is set.
   */
  conditional?: string | null;
  parkingAngleDeg?: number;
  totalUnits?: number;
  unitMixSummary?: string;
  zoningCompliant: boolean;
  violations: string[];
  warnings: string[];
  earthworkCutCY?: number;
  earthworkFillCY?: number;
  earthworkNetCY?: number;
  earthworkCost?: number;
  /** Server solver's own verdict — 'feasible' | 'feasible_optimization_incomplete'
   *  | 'feasible_demonstrably_constrained'. Displayed verbatim, never re-inferred. */
  optimizationStatus?: string;
  /** Quantified residual-capacity proof object from the solver. */
  optimizationProof?: Record<string, unknown>;
  /** Parking regime the returned solve used — 'surface' | 'tuck_under'. */
  parkingRegime?: string;
  /** Regime-comparison receipts when the dispatcher ran both complete
   *  solves (surface + tuck-under): both GSFs/errors, chosen, basis. */
  regimeComparison?: Record<string, unknown>;
  /** Dual parking ratios (seed_v2 payload): adequacy — stalls as % of the
   *  PLACED program's need. The honest number; ≥100 means the plan parks
   *  what it actually built. */
  parkingPctOfPlacedNeed?: number;
  /** Ambition — stalls as % of the max-target program's need. */
  parkingPctOfMaxNeed?: number;
  /** Stalls the max-target program would require. */
  parkingStallsTargetAtMax?: number;
  /** Parking placement strategy the generator chose (e.g. rear_field_perp). */
  parkingStrategy?: string;
  /** True when parking capacity trimmed the unit count below the program. */
  parkingLimited?: boolean;
  /** The generator's own capture claim (% of max buildout), verbatim. */
  capturePct?: number;
  /** The generator's floor-area target (metrics.target_max_gsf) and what clamped it (metrics.yield_clamp_reason,
   *  e.g. parking_land): named where the plan stops below the code's floor area (1011 21st Ave N, 12-11). */
  targetMaxGsf?: number;
  sizedBy?: string;
  /** Apartment program totals before the floor-plate test fit. Efficiency is a fraction. */
  apartmentProgram?: {
    netSqFt: number | null;
    efficiency: number | null;
    netSqFtByType: Record<string, number>;
    monthlyRentPerSqFt: Record<string, number>;
  };
}

export interface FeasibilityViolation {
  code: string;
  message: string;
  delta?: number;
  severity: 'error' | 'warning';
}