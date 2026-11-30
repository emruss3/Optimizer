// Environment kit (photoreal environment work order, 11-29): authored assemblies placed through rules on top of the
// accepted plan. A recipe never invents a road, moves a threshold or changes a quantity: it reads features the plan
// already has, adds decoration that respects them, and records why it declined when it cannot.

/** Plan features a recipe can attach to. Ids are the plan's own element ids, unchanged. */
export type FeatureRole = 'entry-walk' | 'driveway' | 'curb' | 'lawn' | 'street-edge' | 'building-front' | 'lot' | 'property-line';

export interface KitFeature {
  id: string;
  role: FeatureRole;
  /** Local metres. A path for linear roles (walk, curb, street edge), a ring for areas (lawn, driveway). */
  points: Array<[number, number]>;
  /** For a building front or an entry walk: the outward direction from the door. */
  facing?: [number, number];
}

/** Where a placement may not go: actual paving, garage sweeps, door clearances, drainage and protected land. */
export interface ExclusionMask {
  id: string;
  kind: 'paving' | 'garage-sweep' | 'door-clearance' | 'drainage' | 'protected' | 'building' | 'hazard';
  /** An area (outer ring, then holes), or a line with a width. */
  ring?: Array<[number, number]>;
  holes?: Array<Array<[number, number]>>;
  path?: Array<[number, number]>;
  widthM?: number;
}

/** An area a placement must stay inside, clear of its edge (a lot). */
export interface Container { id: string; ring: Array<[number, number]>; holes?: Array<Array<[number, number]>> }

export interface MaterialSlot {
  /** Size of one repeat of the material on the ground or wall, metres: real scale, never a guess per parcel. */
  realScaleM: [number, number];
  maps: string[];
  colorSpace: 'srgb' | 'linear';
  roughness?: number;
}

export interface AssemblyRecipe {
  id: string;
  version: string;
  /** Where the authored assembly comes from and under what licence (an owned or approved open source). */
  source: string;
  license: string;
  /** The plan feature this recipe anchors to. */
  requiredFeatureRoles: FeatureRole[];
  anchorNames: string[];
  /** Parts of the assembly in its own frame: x along the anchor, y away from it (metres), with a size. */
  localTransforms: Array<{ part: string; at: [number, number]; size: [number, number]; rotationDeg?: number }>;
  constraints: {
    /** The ground the assembly occupies in its own frame, a rectangle [x0, y0, x1, y1] in metres. */
    footprint: [number, number, number, number];
    /** How many points per side are checked for support, and the largest rise across them, metres. */
    supportSamples: number;
    maxRiseM: number;
    /** Masks the footprint may not touch. */
    exclusionMasks: ExclusionMask['kind'][];
    /** Clear distance kept from those masks, metres. */
    clearanceM: number;
    /** Each part is placed or declined on its own (planting), its clearance growing with its size; otherwise the
     *  whole footprint is placed or declined together. */
    partwise?: boolean;
    /** Partwise: inside the container (a lot) that holds the anchor, clear of its edge. Whole: inside some
     *  container, when any are given (the parcel). */
    within?: 'container';
    /** Linear anchors: metres between them along the path, and off it (right of travel; on a closed ring, + is
     *  outside). Without a spacing, three times the first part's size, at least 4 m. */
    spacing?: number;
    offset?: number;
    /** Scatter in an area feature (a lot) instead of anchoring on it: `want` placements, one more with chance
     *  `extraChance`, from at most `tries` seeded candidates, each at least `edgeClear` from the area's edge. */
    scatter?: { want: number; extraChance: number; tries: number; edgeClear: number };
    /** A radius per placement: base + a seeded share of range (the stream follows the feature id). */
    size?: { base: number; range: number };
    /** Shrink the radius so that `drawn` × radius stays clear of a mask kind (a crown off a roof); smaller than
     *  `min` and the placement is declined. */
    fit?: { mask: ExclusionMask['kind']; drawn: number; min: number };
    /** Placements sharing a group keep `apart` metres from each other, and stop at `groupCap`. */
    group?: string;
    apart?: number;
    groupCap?: number;
  };
  materialSlots: Record<string, MaterialSlot>;
  /** Which representation each distance uses: built derivatives, never hand-edited per parcel. */
  renderVariants: { near: string; mid: string; far: string; offline: string };
}
