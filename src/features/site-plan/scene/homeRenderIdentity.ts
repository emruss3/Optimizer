import { portfolioMeasurement } from '../housing/portfolioMeasurement';
import { COMPACT_TERRACE_NAME, BELMONT_V1, BELMONT_V2, BELMONT_V3, BELMONT_V4, BELMONT_V5, BELMONT_V6, BELMONT_V7, CONAR_V1, CONAR_V2, CONAR_V3, CONAR_V4, DOGWOOD_V1, DOGWOOD_V2, DOGWOOD_V3, DOGWOOD_V4, DOGWOOD_V5, DOGWOOD_V6, DOGWOOD_V7, GLADEVIEW_V1, GLADEVIEW_V2, GLADEVIEW_V3, HARDEMAN_GARAGE_V1, HARDEMAN_GARAGE_V2, HARDEMAN_GARAGE_V3, HARDEMAN_GARAGE_V4, HARPETH_V1, HARPETH_V2, HARPETH_V3, HARPETH_V4, HARPETH_V5, LOCKWOOD_V1, LOCKWOOD_V2, LOCKWOOD_V3, LOCKWOOD_V4, LOCKWOOD_V5, PADDOCK_V1, PADDOCK_V2, PADDOCK_V3, STATION_CREEK_V1, STATION_CREEK_V2, STATION_CREEK_V3, WARWICK_V1, WARWICK_V2, WARWICK_V3, WARWICK_V4, WARWICK_V5, WARWICK_V6, WARWICK_V7 } from '../housing/portfolioPlacement';
import { WEST_HEIMAN_AG_REV2, WEST_HEIMAN_B2_REV2, WEST_HEIMAN_B2_REV3, WEST_HEIMAN_B2_REV4, WEST_HEIMAN_TYPE_REV1, WEST_HEIMAN_E2_REV2, WEST_HEIMAN_E2_REV3, WEST_HEIMAN_F2_REV1, WEST_HEIMAN_F2_REV2, WEST_HEIMAN_F2_REV3, WEST_HEIMAN_F2_REV4 } from '../housing/westHeimanDesigns';
import { findHome, originalCatalogHome, previousDetailedHome, previousFrontageHome, previousPilotHome, previousEnvelopeHome, previousDepthHome, previousRoofHome, previousMaterialHome, type HomeDesign } from '../housing/originalDesigns';

type Point = [number, number];
export type HomeRenderIdentity =
  | { status: 'plan-model'; design: HomeDesign; revision: string; modelFingerprint: string; mirror: 'none' | 'left-right'; origin: Point; axis: Point; studyReason?: string }
  | { status: 'schematic'; reason: string };

const point = (p: unknown): Point | null =>
  Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? [p[0], p[1]] : null;

/** Honor an explicit mesh revision before the stable ID suffix. Never silently substitute a saved revision. */
export const authoredHomeRevision = (home: HomeDesign): string => home.modelRevision ?? /-v(\d+)$/.exec(home.id)?.[1] ?? '1';

const fingerprints = new WeakMap<HomeDesign, string>();
export function authoredHomeModelFingerprint(home: HomeDesign): string {
  const cached = fingerprints.get(home);
  if (cached) return cached;
  let hash = 0x811c9dc5;
  // The compiler version must change when a rendering rule changes the authored shape.
  const compiler = home.levels.length > 1 && !home.rearLoadPrecedent ? 'house-mesh-v3:' : 'house-mesh-v2:';
  const source = compiler + JSON.stringify(home);
  for (let i = 0; i < source.length; i++) hash = Math.imul(hash ^ source.charCodeAt(i), 0x01000193);
  const value = (hash >>> 0).toString(16).padStart(8, '0');
  fingerprints.set(home, value);
  return value;
}

export function homeMirrorValue(p: Record<string, unknown>): unknown {
  return p.housingMirror ?? p.homeMirror ?? p.mirrored ?? 'none';
}

/** Find the current catalog model or the exact archived revision a saved placement names. */
export function findAuthoredHome(id: unknown, revision?: unknown): HomeDesign | undefined {
  const current = findHome(id);
  if (revision == null || (current && authoredHomeRevision(current) === revision)) return current;
  if (id === STATION_CREEK_V1.id && revision === '1') return STATION_CREEK_V1;
  if (id === STATION_CREEK_V2.id && revision === '2') return STATION_CREEK_V2;
  if (id === STATION_CREEK_V3.id && revision === '3') return STATION_CREEK_V3;
  if (id === GLADEVIEW_V1.id && revision === '1') return GLADEVIEW_V1;
  if (id === GLADEVIEW_V2.id && revision === '2') return GLADEVIEW_V2;
  if (id === GLADEVIEW_V3.id && revision === '3') return GLADEVIEW_V3;
  if (id === BELMONT_V1.id && revision === '1') return BELMONT_V1;
  if (id === BELMONT_V2.id && revision === '2') return BELMONT_V2;
  if (id === BELMONT_V3.id && revision === '3') return BELMONT_V3;
  if (id === BELMONT_V4.id && revision === '4') return BELMONT_V4;
  if (id === BELMONT_V5.id && revision === '5') return BELMONT_V5;
  if (id === BELMONT_V6.id && revision === '6') return BELMONT_V6;
  if (id === BELMONT_V7.id && revision === '7') return BELMONT_V7;
  if (id === LOCKWOOD_V1.id && revision === '1') return LOCKWOOD_V1;
  if (id === LOCKWOOD_V2.id && revision === '2') return LOCKWOOD_V2;
  if (id === LOCKWOOD_V3.id && revision === '3') return LOCKWOOD_V3;
  if (id === LOCKWOOD_V4.id && revision === '4') return LOCKWOOD_V4;
  if (id === LOCKWOOD_V5.id && revision === '5') return LOCKWOOD_V5;
  if (id === CONAR_V1.id && revision === '1') return CONAR_V1;
  if (id === CONAR_V2.id && revision === '2') return CONAR_V2;
  if (id === CONAR_V3.id && revision === '3') return CONAR_V3;
  if (id === CONAR_V4.id && revision === '4') return CONAR_V4;
  if (id === WARWICK_V1.id && revision === '1') return WARWICK_V1;
  if (id === WARWICK_V2.id && revision === '2') return WARWICK_V2;
  if (id === WARWICK_V3.id && revision === '3') return WARWICK_V3;
  if (id === WARWICK_V4.id && revision === '4') return WARWICK_V4;
  if (id === WARWICK_V5.id && revision === '5') return WARWICK_V5;
  if (id === WARWICK_V6.id && revision === '6') return WARWICK_V6;
  if (id === WARWICK_V7.id && revision === '7') return WARWICK_V7;
  if (id === DOGWOOD_V1.id && revision === '1') return DOGWOOD_V1;
  if (id === DOGWOOD_V2.id && revision === '2') return DOGWOOD_V2;
  if (id === DOGWOOD_V3.id && revision === '3') return DOGWOOD_V3;
  if (id === DOGWOOD_V4.id && revision === '4') return DOGWOOD_V4;
  if (id === DOGWOOD_V5.id && revision === '5') return DOGWOOD_V5;
  if (id === DOGWOOD_V6.id && revision === '6') return DOGWOOD_V6;
  if (id === DOGWOOD_V7.id && revision === '7') return DOGWOOD_V7;
  if (id === HARDEMAN_GARAGE_V1.id && revision === '1') return HARDEMAN_GARAGE_V1;
  if (id === HARDEMAN_GARAGE_V2.id && revision === '2') return HARDEMAN_GARAGE_V2;
  if (id === HARDEMAN_GARAGE_V4.id && revision === '4') return HARDEMAN_GARAGE_V4;
  if (id === HARDEMAN_GARAGE_V3.id && revision === '3') return HARDEMAN_GARAGE_V3;
  if (id === HARPETH_V1.id && revision === '1') return HARPETH_V1;
  if (id === HARPETH_V2.id && revision === '2') return HARPETH_V2;
  if (id === HARPETH_V3.id && revision === '3') return HARPETH_V3;
  if (id === HARPETH_V4.id && revision === '4') return HARPETH_V4;
  if (id === HARPETH_V5.id && revision === '5') return HARPETH_V5;
  if (id === PADDOCK_V1.id && revision === '1') return PADDOCK_V1;
  if (id === PADDOCK_V2.id && revision === '2') return PADDOCK_V2;
  if (id === PADDOCK_V3.id && revision === '3') return PADDOCK_V3;
  const previous = typeof id === 'string' ? originalCatalogHome(id) : undefined;
  if (previous && authoredHomeRevision(previous) === revision) return previous;
  const detailed = typeof id === 'string' ? previousDetailedHome(id) : undefined;
  if (detailed && authoredHomeRevision(detailed) === revision) return detailed;
  const frontage = typeof id === 'string' ? previousFrontageHome(id) : undefined;
  if (frontage && authoredHomeRevision(frontage) === revision) return frontage;
  const pilot = typeof id === 'string' ? previousPilotHome(id) : undefined;
  if (pilot && authoredHomeRevision(pilot) === revision) return pilot;
  const envelope = typeof id === 'string' ? previousEnvelopeHome(id) : undefined;
  if (envelope && authoredHomeRevision(envelope) === revision) return envelope;
  const depth = typeof id === 'string' ? previousDepthHome(id) : undefined;
  if (depth && authoredHomeRevision(depth) === revision) return depth;
  const material = typeof id === 'string' ? previousMaterialHome(id) : undefined;
  if (material && authoredHomeRevision(material) === revision) return material;
  const roof = typeof id === 'string' ? previousRoofHome(id) : undefined;
  if (roof && authoredHomeRevision(roof) === revision) return roof;
  return [WEST_HEIMAN_B2_REV2, WEST_HEIMAN_B2_REV3, WEST_HEIMAN_B2_REV4, WEST_HEIMAN_E2_REV2, WEST_HEIMAN_E2_REV3, WEST_HEIMAN_F2_REV1, WEST_HEIMAN_F2_REV2, WEST_HEIMAN_F2_REV3, WEST_HEIMAN_F2_REV4, ...WEST_HEIMAN_TYPE_REV1, ...WEST_HEIMAN_AG_REV2].find(
    h => h.id === id && authoredHomeRevision(h) === revision,
  );
}

/** The name a home goes by on every screen. A design id names the catalogue's current release; an earlier release kept
 *  as its own product has its own name (the Belmont model's revision 7 is the Compact Terrace). */
export const authoredHomeName = (home: HomeDesign): string => home === BELMONT_V7 ? COMPACT_TERRACE_NAME : home.name;

/** One key per house: the design id and its model revision. Two releases of one id are two different houses. */
export const authoredHomeKey = (home: HomeDesign): string => `${home.id}@${authoredHomeRevision(home)}`;

export interface PlacedHome {
  /** The exact release standing on the lot: its floor plan, model, beds and area all come from this object. */
  design: HomeDesign;
  name: string;
  revision: string;
  /** False when the lot holds an earlier release than the one the catalogue offers under the same id. */
  current: boolean;
}

/**
 * The one home on a lot (owner, 12-10: "Run a full audit on the 2d/3d design, floor plans, and financials. They should all
 * tie out together"). 2400 W Heiman St: 16 homes read "Belmont Terrace" on the plan, opened a three-story, five-bedroom
 * floor plan, were priced as "Compact Terrace (two-story)" with 2 bedrooms and 1,364 sf, and drew as the two-story model.
 * The lot stores a design id and a model revision; the id alone finds the catalogue's current release, which for a home
 * placed from an earlier release is a different house. Every screen that names, draws, measures or prices the home on a
 * lot reads it here, by id and revision together.
 */
export function placedHome(p: Record<string, unknown> | null | undefined): PlacedHome | null {
  if (!p || typeof p.housingDesignId !== 'string') return null;
  const released = findHome(p.housingDesignId);
  const design = findAuthoredHome(p.housingDesignId, typeof p.housingAssetVersion === 'string' ? p.housingAssetVersion : undefined) ?? released;
  if (!design) return null;
  return { design, name: authoredHomeName(design), revision: authoredHomeRevision(design), current: design === released };
}

/** Exactness is about the selected authored model, not an assertion of as-built or permit accuracy. */
export function resolveHomeRender(p: Record<string, unknown>): HomeRenderIdentity | null {
  if (typeof p.housingDesignId !== 'string' && typeof p.housePlan !== 'string') return null;
  const schematic = (reason: string): HomeRenderIdentity => ({ status: 'schematic', reason });
  const design = findAuthoredHome(p.housingDesignId, p.housingAssetVersion);
  if (!design && findHome(p.housingDesignId)) return schematic('The selected authored model revision is unavailable.');
  if (!design) return schematic('No authored 3D geometry is available for this plan.');
  const revision = authoredHomeRevision(design);
  if (p.housingAssetVersion !== revision) return schematic('The selected authored model revision is unavailable.');
  const recorded = p.housingPlacementKind === 'recorded' || p.housingAssignmentSource === 'recorded';
  if (p.housingPlacementStatus === 'unplaced' || (p.housingPlacementStatus === 'schematic' && !recorded))
    return schematic('The home has no resolved authored placement.');
  if (p.housingElevation != null && p.housingElevation !== 'Original')
    return schematic('The selected alternate elevation has not been modeled.');
  const rawMirror = homeMirrorValue(p);
  if (rawMirror !== 'none' && rawMirror !== 'left-right' && rawMirror !== 'x' && rawMirror !== true && rawMirror !== false)
    return schematic('The selected mirroring mode is not supported.');
  const origin = point(p.homeOrigin), axis = point(p.homeAxis);
  const length = origin && axis ? Math.hypot(axis[0] - origin[0], axis[1] - origin[1]) : Number.NaN;
  if (!origin || !axis || !Number.isFinite(length) || length < 0.01)
    return schematic('The house placement frame is missing or invalid.');
  const recordedHandUnresolved = recorded && p.hand === 'reversed' && (rawMirror === 'none' || rawMirror === false);
  return {
    status: 'plan-model', design, revision, modelFingerprint: authoredHomeModelFingerprint(design), origin, axis,
    ...(recorded ? { studyReason: 'Recorded reference placement. The model and lot fit are not verified against the governing source documents.' + (recordedHandUnresolved ? ' The recorded reversed handing is not reflected here.' : '') }
      : p.housingAssignmentIntent === 'study' ? { studyReason: 'Concept study. The model and lot fit are not verified.' } : {}),
    mirror: rawMirror === 'left-right' || rawMirror === 'x' || rawMirror === true ? 'left-right' : 'none',
  };
}

export function resolvePlacedPortfolioMeasurement(properties: Record<string, unknown>) {
  if (properties.housingPlacementStatus !== 'placed') return null;
  const identity = resolveHomeRender(properties);
  return identity?.status === 'plan-model' ? portfolioMeasurement(identity.design) : null;
}
