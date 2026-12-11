/**
 * Finished-surface heights above the draped ground lattice (metres).
 *
 * All grass/lawn sheets share these offsets with paved walks so a sidewalk laid
 * a few centimetres above a lawn stays above it everywhere after draping
 * (see latticeHeight / drape in terrain.ts). Values that used to sit within a
 * centimetre of each other (lot lawn 0.19 vs street walk 0.182–0.197) z-fought
 * on topo sites — sidewalks reading under the grass.
 */
export const GROUND = {
  /** Far underlay plate past the parcel. */
  underlay: -0.02,
  /** Inferred right-of-way asphalt between parcels. */
  streetGap: -0.005,
  /** Context-parcel lawn. */
  neighbourLawn: 0.03,
  /** Road verge outside the curb (inner / outer ribbon). */
  roadVergeInner: 0.05,
  roadVergeOuter: 0.09,
  /** Parcel lawn sheet. */
  parcelLawn: 0.12,
  /** Per-lot lawn sheet and mulch-bed edge. Must stay below streetWalk*. */
  lotLawn: 0.14,
  /** Display skins beneath finished reference contours, measured in the
   * same pavement-offset frame. Not a change to the proposed elevations. */
  referenceParcelLawn: 0.265,
  referenceLotLawn: 0.275,
  /** Greenspace / wetland ground cover (never above paved walks). */
  greenspace: 0.14,
  /** Street sidewalk: near curb → far edge (slopes up from the planting strip). */
  streetWalkNear: 0.22,
  streetWalkFar: 0.24,
  /** Plan walk ribbons (data.walks). */
  walkRibbon: 0.26,
  /** Optional centre planting strip on a walk ribbon. */
  walkStrip: 0.30,
  /** Extruded pavement polygons (drive, walk, parking). */
  pavement: 0.32,
  /** House approach paving follows the yard, rather than sitting on a slab one foot high. */
  homePavement: 0.169,
  homeDisplayPavement: 0.052,
  /** Parking stripes / review overlays sit above pavement. */
  stripe: 0.35,
} as const;

/** What the lifted parts' ground is lowered by against the grading plan (siteScene.ts): the lot lawn's lift plus an inch,
 *  so the lawn lies an inch below the plan's surface, where pads and graded walks are drawn, and paving within half an
 *  inch of it. */
export const GROUND_DATUM_M = GROUND.lotLawn + 0.025;

/** Clearance a paved walk must keep above any lawn sheet after draping. */
export const WALK_OVER_LAWN_M = GROUND.streetWalkNear - GROUND.lotLawn;

/** Paint on the single ground mesh (stall stripes, walk joints, a hazard hatch, the parcel line) lies this far over the
 *  mesh: 3/8 in. It is the one thing drawn off the grading plan there, because a line painted on a surface cannot share
 *  its height and still be seen; nothing that is ground is lifted (owner, 12-10: "the grading plane and the 3d model
 *  need ot match"). */
export const PAINT_OVER_GROUND_M = 0.0095;
