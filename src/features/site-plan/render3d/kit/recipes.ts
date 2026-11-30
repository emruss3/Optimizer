// The first kit: assemblies authored once and placed by rule (photoreal environment order, step 2). Materials are at
// real scale and come from the render kit already in use (Poly Haven, CC0): no new paid dependency.
import type { AssemblyRecipe } from './recipe';

export const KIT_VERSION = 'env-kit-2';

/** A planting bed either side of a front entry walk, at the door: mulch, edging and low shrubs. */
export const ENTRY_BED: AssemblyRecipe = {
  id: 'entry-bed', version: '1',
  source: 'authored in-repo (Parcel Proforma), shrubs from the Poly Haven render kit', license: 'CC0 assets; in-repo authoring',
  requiredFeatureRoles: ['entry-walk'],
  anchorNames: ['door-left', 'door-right'],
  localTransforms: [
    { part: 'mulch', at: [0.9, 0.0], size: [1.8, 0.9] },
    { part: 'edging', at: [0.9, -0.47], size: [1.8, 0.06] },
    { part: 'shrub', at: [0.45, 0.05], size: [0.6, 0.6] },
    { part: 'shrub', at: [1.35, 0.05], size: [0.6, 0.6] },
  ],
  // its own frame: x along the walk from the door, y away from the walk
  constraints: { footprint: [0, -0.5, 1.8, 0.5], supportSamples: 3, maxRiseM: 0.15, exclusionMasks: ['paving', 'door-clearance', 'drainage', 'protected'], clearanceM: 0.05 },
  materialSlots: { mulch: { realScaleM: [2, 2], maps: ['kit:mulch'], colorSpace: 'srgb', roughness: 0.95 } },
  renderVariants: { near: 'entry-bed:mesh', mid: 'entry-bed:instanced', far: 'entry-bed:omit', offline: 'entry-bed:mesh-rich' },
};

const ft = (n: number) => n * 0.3048;
/** The model draws a crown this many times the canopy radius (render3d/siteScene). */
export const CROWN_DRAWN = 1.4;
/** At most this many trees on one plan. */
export const TREE_CAP = 420;
const TREE_RULES = {
  // a point footprint: a tree stands on its trunk, its crown is kept off roofs by `fit`
  footprint: [0, 0, 0, 0] as [number, number, number, number], supportSamples: 2, maxRiseM: 0.3,
  fit: { mask: 'building' as const, drawn: CROWN_DRAWN, min: ft(6) },
  group: 'tree', groupCap: TREE_CAP,
};
const TREE_PARTS = [{ part: 'tree', at: [0, 0] as [number, number], size: [ft(24), ft(24)] as [number, number] }];
const TREE_VARIANTS = { near: 'tree:cards+trunk', mid: 'tree:instanced', far: 'tree:billboard', offline: 'tree:mesh' };
const TREE_SOURCE = { source: 'authored in-repo (scene/landscape), trees from the Poly Haven render kit', license: 'CC0 assets; in-repo authoring' };

/**
 * Street trees in the planting strip outside a plan's own street, every 42 ft, both sides (formerly
 * scene/landscape.ts). Inside the parcel, clear of buildings and paving, 24 ft from other trees.
 */
export const STREET_TREE: AssemblyRecipe = {
  id: 'street-tree', version: '2', ...TREE_SOURCE,
  requiredFeatureRoles: ['street-edge', 'curb'],
  anchorNames: ['along'],
  localTransforms: TREE_PARTS,
  constraints: {
    ...TREE_RULES, exclusionMasks: ['building', 'paving', 'garage-sweep', 'door-clearance', 'drainage', 'protected'], clearanceM: ft(2.5),
    spacing: ft(42), offset: ft(4), within: 'container', size: { base: ft(9), range: ft(3) }, apart: ft(24),
  },
  materialSlots: {},
  renderVariants: TREE_VARIANTS,
};

/** One or two yard trees on each lot, 9 ft in from its line, 11 ft clear of the house and the pavement. */
export const YARD_TREE: AssemblyRecipe = {
  id: 'yard-tree', version: '1', ...TREE_SOURCE,
  requiredFeatureRoles: ['lot'],
  anchorNames: ['scatter'],
  localTransforms: TREE_PARTS,
  constraints: {
    ...TREE_RULES, exclusionMasks: ['building', 'paving', 'garage-sweep', 'door-clearance', 'drainage', 'protected'], clearanceM: ft(11),
    scatter: { want: 1, extraChance: 0.6, tries: 28, edgeClear: ft(9) }, size: { base: ft(10), range: ft(5) }, apart: ft(22),
  },
  materialSlots: {},
  renderVariants: TREE_VARIANTS,
};

/** On a site with no lots: a planted edge 9 ft inside the property line, every 36 ft. */
export const EDGE_TREE: AssemblyRecipe = {
  id: 'edge-tree', version: '1', ...TREE_SOURCE,
  requiredFeatureRoles: ['property-line'],
  anchorNames: ['along'],
  localTransforms: TREE_PARTS,
  constraints: {
    ...TREE_RULES, exclusionMasks: ['building', 'paving', 'garage-sweep', 'door-clearance', 'drainage', 'protected'], clearanceM: ft(5),
    spacing: ft(36), offset: -ft(9), within: 'container', size: { base: ft(9), range: ft(4) }, apart: ft(22),
  },
  materialSlots: {},
  renderVariants: TREE_VARIANTS,
};

/**
 * Low plants on clear ground either side of an authored home's front entry (formerly render3d/frontGarden.ts, PR
 * #243): four spots in the door's frame (x out from the door, y to the side), each kept inside its own lot, clear of
 * buildings, hazards, paving, walks, roads and approaches, and of each other.
 */
export const ENTRY_SHRUBS: AssemblyRecipe = {
  id: 'entry-shrubs', version: '1',
  source: 'authored in-repo (frontGarden, PR #243), shrubs from the Poly Haven render kit', license: 'CC0 assets; in-repo authoring',
  requiredFeatureRoles: ['building-front'],
  anchorNames: ['threshold'],
  localTransforms: [
    { part: 'shrub', at: [0.78, -1.38], size: [0.64, 0.64] },
    { part: 'shrub', at: [1.08, 1.48], size: [0.58, 0.58] },
    { part: 'shrub', at: [0.80, -2.34], size: [0.46, 0.46] },
    { part: 'shrub', at: [0.93, 2.42], size: [0.44, 0.44] },
  ],
  constraints: {
    footprint: [0.5, -2.7, 1.4, 2.7], supportSamples: 2, maxRiseM: 0.4,
    exclusionMasks: ['building', 'hazard', 'paving'], clearanceM: 0.14, partwise: true, within: 'container',
  },
  materialSlots: {},
  renderVariants: { near: 'shrub:cards', mid: 'shrub:instanced', far: 'shrub:omit', offline: 'shrub:mesh' },
};

export const ENV_KIT: AssemblyRecipe[] = [ENTRY_BED, STREET_TREE, YARD_TREE, EDGE_TREE, ENTRY_SHRUBS];
