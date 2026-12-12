// The drawing scene: one typed description of what is on the sheet, read by
// the plan, the 3D model, the section and the printed exhibits. It is built
// once from the accepted scheme (`buildDrawingScene`) and is read-only: a
// renderer draws what is here and never adds a stall, a lot or a unit.
import type { ApartmentFloorplateBrief } from '../api/apartmentFloorplateBrief';
import type { GroundFrame, Pt } from './frame';
import type { BuildingUse, SceneHeight } from './heights';

/** Where a value comes from. A view says so when it is not `engine`. */
export type Authority =
  | 'engine'      // returned by the plan generator
  | 'record'      // the parcel record or a public layer
  | 'derived'     // arithmetic on engine values (footprint x stories)
  | 'estimated'   // a drawing assumption
  | 'unavailable';

export interface Sourced<T> {
  value: T;
  authority: Authority;
}

export interface SceneIdentity {
  parcelId: string;
  /** The scheme on the sheet: a saved candidate id, or the generator and pattern. */
  schemeId: string;
  /** A hash of the scheme's geometry and stories: the cheap key for the drawing and the camera (selection, view memory). */
  revision: string;
  /**
   * The plan's revision as a deal (audit 51faeab): the geometry key and every element's quantities (units, stalls, areas,
   * stories, use, the home chosen for a lot). What sheets, exports, labels and saved-plan matches are keyed by, so a
   * change of units or stalls on the same geometry is a new revision there.
   */
  planRevision: string;
  /** Each home's design and asset version and the scheme's chosen design: what an image looks like, apart from the plan. */
  appearanceRevision: string;
  /** `parcel|scheme`: what a selection or a camera position is remembered for. */
  key: string;
  /**
   * Housing design chosen for this scheme in the session (`abhp:1754-00010`).
   * Not yet part of the persisted candidate schema — see housing/index.ts save gap.
   */
  housingDesignId?: string | null;
}

export type FeatureRole = 'building' | 'parking' | 'drive' | 'street' | 'open-space' | 'lot' | 'other';
export type StyleRole = 'building' | 'amenity' | 'house' | 'parking' | 'garage' | 'walk' | 'drive' | 'driveway' | 'street' | 'open-space' | 'lot' | 'other';

/** Polygons of one feature in local ground feet: polygon, ring (0 is the outer, the rest are holes), point. */
export type ScenePolygons = Pt[][][];

export interface SceneFeature {
  /** The plan element's own id, unchanged, in every view. */
  id: string;
  role: FeatureRole;
  styleRole: StyleRole;
  name: string;
  polygons: ScenePolygons;
  /** The element's own on-plan label (`properties.label`), as the plan view shows it, or null. */
  label: string | null;
  /** Stalls on a parking feature, as the plan reports them. */
  stalls: number | null;
  /** Parking levels below grade, on a garage that has any: the levels Building stack lists as B1, B2. */
  belowGradeLevels?: number;
  /** The feature's area as the plan reports it, square feet. Never measured here. */
  reportedAreaSqFt: number | null;
  provenance: { elementType: string; generator: string | null };
}

export interface BuildingDisplay {
  /** "Building A" */
  title: string;
  use: string;
  /** "4 stories" */
  floors: string;
  /** "13,561 sf" or "not reported" */
  footprint: string;
  /** "54,244 sf" or "not reported" */
  gross: string;
  /** "30" or "not reported" */
  units: string;
  /** "Estimated height" or "Height" */
  heightLabel: string;
  /** "44 ft" */
  height: string;
  /** "est. 44 ft" or "44 ft" */
  heightShort: string;
  /** Lines under the tag on the plan, most important first. */
  planLines: string[];
  /** One line for a status bar: tag, id, floors, footprint, height. */
  oneLine: string;
}

export interface ScenePoolStatus {
  id: string;
  status: 'included' | 'does-not-fit';
  support: 'grade' | 'garage-deck' | 'unresolved';
  deckElevationFt: number;
  waterSqFt: number | null;
  /** Reserved deck outside the pool water. Includes coping and circulation. */
  deckOutsideWaterSqFt: number | null;
  loungers: number;
  umbrellas: number;
  furnished: boolean;
  reason: string | null;
}

/** Exit stairs and elevator for one apartment building, from the engine's building code (IBC 1006.3.3/1006.3.4). */
export interface BuildingCode {
  exitStairs: number; elevator: boolean; elevatorCars: number | null;
  /** 'engine': the engine's program, which describes the building the plan draws; 'rulebook': worked out from the interior
   *  rulebook for the plan's stories and homes, because the engine's did not (scene/buildingCodeGuard) */
  source?: 'engine' | 'rulebook';
  /** why the engine's program was not taken, in plain words (a plan finding on the Checks list and the Building stack) */
  finding?: string;
}

export interface SceneBuilding extends SceneFeature {
  role: 'building';
  /** A, B, C on the sheet; H1 or T1 for a house or a townhome. */
  tag: string;
  /** False for houses and townhomes: their lot or row carries the label. */
  tagOnPlan: boolean;
  use: BuildingUse;
  floors: Sourced<number>;
  footprintSqFt: Sourced<number> | null;
  grossSqFt: Sourced<number> | null;
  units: Sourced<number> | null;
  height: SceneHeight;
  /** Stories at the foot of the building that are parking levels of a garage it stands over; 0 when it has none. */
  parkingLevels: number;
  /** A point inside the footprint and clear of any court, in local feet. */
  labelPoint: Pt;
  display: BuildingDisplay;
  pool?: ScenePoolStatus;
  /** The building's unit mix as the plan gives it, or null. Drives the floor plate on the sheet. */
  apartmentBrief?: ApartmentFloorplateBrief;
  /** The engine's code program for the building (fn_mf_building_code): exit stairs, whether it has an elevator and how many
   *  cars its structure needs. The floor plates draw these instead of their own defaults. */
  buildingCode?: BuildingCode;
  /** First-floor wall below the ground outside it (engine fn_mf_entry_grading, owner 12-09: no homes along the underground
   *  area), local feet polylines. The ground-floor study turns the homes along it into below-grade rooms. */
  buriedWallFt?: Pt[][];
  /** The structure's entrance route from the door to the paving (engine fn_mf_entry_grading_core), local feet, with what it
   *  is (walk, ramp or entry stairs) and how much it climbs (door minus paving, ft). Only on the bar that carries it. */
  entryRoute?: { path: Pt[]; kind: 'walk' | 'ramp' | 'stairs'; riseFt: number | null; risers: number | null; rampRuns: number | null };
  unitMix: Array<{ type: string; count: number; avgSqft: number }> | null;
  /**
   * One placement identity for every view (SF adapter → scene → A-01 / section /
   * Three.js / Cycles). Absent on legacy CubiCasa pads that only carry a plan
   * number — those stay schematic massing with `status: 'schematic'`.
   */
  housing?: {
    designId: string;
    assetVersion: string;
    elevation: string;
    mirror: string;
    rotationDeg: number;
    parking: string;
    status: 'placed' | 'unplaced' | 'schematic';
    /** The lot's home as every screen states it: "Suggested", "Chosen", "Locked" (housing/planStates). */
    state?: string;
    fitReason: string | null;
    entryAnchorFt: [number, number] | null;
    vehicleAnchorFt: [number, number] | null;
    /** 3D geometry resolution, separate from legal lot fit and from placement status. */
    model?: { status: 'plan-model'; fingerprint: string; studyReason?: string } | { status: 'schematic'; reason: string };
  } | null;
}

export interface SceneContext {
  buildings: Array<{ polygons: ScenePolygons; stories: number }>;
  parcels: ScenePolygons;
  roads: Array<{ path: Pt[]; name: string | null }>;
}

export interface FrameCheck {
  /** `verified`: areas in this frame match the areas the engine reports. */
  status: 'verified' | 'unverified' | 'mismatch';
  samples: number;
  /** Largest disagreement, percent. */
  worstPct: number | null;
  note: string;
}

export interface SceneSchedule {
  /** Units and stalls of the accepted scheme, passed in, never recounted here. */
  units: number | null;
  stalls: number | null;
  /** Sum of the buildings' own unit counts, or null when a building has none. */
  buildingUnits: number | null;
  /** Sum of the parking features' own stall counts, or null when one has none. */
  featureStalls: number | null;
  /** False when a sum above disagrees with the scheme's figure. */
  consistent: boolean;
}

export interface DrawingScene {
  identity: SceneIdentity;
  frame: GroundFrame;
  units: { horizontal: 'ft'; vertical: 'ft' };
  /**
   * Heights in the scene are above grade at each building. Ground elevations
   * and a vertical datum are not part of it yet, and no view may add a height
   * to an elevation as if they shared a zero.
   */
  vertical: { heights: 'above-grade'; groundElevations: 'unavailable'; datum: null };
  /** The parcel, holes and parts kept. */
  parcel: { polygons: ScenePolygons } | null;
  envelope: { polygons: ScenePolygons } | null;
  features: SceneFeature[];
  buildings: SceneBuilding[];
  pools?: ScenePoolStatus[];
  context: SceneContext;
  /** Illustration only (scene/landscape): the trees the sheet and the model
   *  both draw. Never counted, never scheduled. `kit`: the environment kit version and placement hash. */
  landscape: { trees: import('./landscape').SceneTree[]; kit?: { version: string; hash: string } };
  schedule: SceneSchedule;
  /** Bounding box of the parcel and the plan, in local feet. */
  extentFt: { minX: number; minY: number; maxX: number; maxY: number };
  frameCheck: FrameCheck;
}
