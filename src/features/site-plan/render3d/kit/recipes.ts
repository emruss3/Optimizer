// The first kit: assemblies authored once and placed by rule (photoreal environment order, step 2). Materials are at
// real scale and come from the render kit already in use (Poly Haven, CC0): no new paid dependency.
import type { AssemblyRecipe } from './recipe';

export const KIT_VERSION = 'env-kit-1';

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

/** A street tree in a lawn strip along the curb: tree pit, root flare and a canopy. */
export const STREET_TREE: AssemblyRecipe = {
  id: 'street-tree', version: '1',
  source: 'authored in-repo, trees from the Poly Haven render kit', license: 'CC0 assets; in-repo authoring',
  requiredFeatureRoles: ['curb'],
  anchorNames: ['along'],
  localTransforms: [{ part: 'tree', at: [0, 1.3], size: [3, 3] }, { part: 'pit', at: [0, 1.3], size: [1.2, 1.2] }],
  constraints: { footprint: [-0.6, 0.7, 0.6, 1.9], supportSamples: 3, maxRiseM: 0.3, exclusionMasks: ['paving', 'garage-sweep', 'door-clearance', 'drainage', 'protected'], clearanceM: 0.3 },
  materialSlots: { pit: { realScaleM: [1, 1], maps: ['kit:mulch'], colorSpace: 'srgb', roughness: 0.95 } },
  renderVariants: { near: 'street-tree:cards+trunk', mid: 'street-tree:instanced', far: 'street-tree:billboard', offline: 'street-tree:mesh' },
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

export const ENV_KIT: AssemblyRecipe[] = [ENTRY_BED, STREET_TREE, ENTRY_SHRUBS];
