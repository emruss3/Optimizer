/**
 * Collect revision media for Callington-class OM decks:
 * massing still + site plan already on OmDeckInput; home floor plans and
 * catalogue elevations when concept designs are assigned on the sheet.
 * Never invent marketing photography — only catalogue / revision assets.
 */
import { findHome } from '../housing/originalDesigns';
import { authoredHomeRevision, findAuthoredHome } from '../scene/homeRenderIdentity';
import { hasPhotorealElevation, photorealElevationSrc } from '../housing/elevationAssets';
import { floorPlanSvg } from './floorPlanSvg';

export interface OmFloorPlanPlate {
  label: string;
  /** Raw SVG markup (not a data URL). */
  svg: string;
  home?: { id: string; name: string; level: number; levelName: string };
}

export interface OmElevationPlate {
  label: string;
  /** Public path or data URL — resolved to data URL before PPTX write. */
  src: string;
}

interface PlacedHomeRef { id: string; revision?: string }

export interface OmMediaCollectInput {
  /** Committed placements can name a previous catalog version. */
  designs?: PlacedHomeRef[];
  /** Unique home design ids assigned on the sheet (concept catalogue). */
  designIds?: string[] | null;
  /** Cap plates so the deck stays readable. */
  maxDesigns?: number;
}

/** Build floor-plan + elevation plates from assigned concept design ids. */
export function collectOmHomeMedia(input: OmMediaCollectInput): {
  floorPlans: OmFloorPlanPlate[];
  elevations: OmElevationPlate[];
} {
  const max = input.maxDesigns ?? 4;
  const seen = new Set<string>();
  const floorPlans: OmFloorPlanPlate[] = [];
  const elevations: OmElevationPlate[] = [];

  const designs: PlacedHomeRef[] = input.designs ?? (input.designIds ?? []).map(id => ({ id }));
  for (const { id, revision } of designs) {
    if (seen.size >= max) break;
    const home = findAuthoredHome(id, revision);
    if (!home) continue;
    const key = `${id}@${authoredHomeRevision(home)}`;
    if (seen.has(key)) continue;
    seen.add(key);

    for (let level = 0; level < home.levels.length; level++) {
      const svg = floorPlanSvg(home, level);
      if (!svg) continue;
      const levelName = home.levels[level]?.name ?? `Level ${level + 1}`;
      floorPlans.push({
        label: home.levels.length > 1 ? `${home.name} · ${levelName}` : home.name,
        svg,
        home: { id: revision ? key : home.id, name: revision ? `${home.name} · V${revision}` : home.name, level, levelName },
      });
    }

    if (hasPhotorealElevation(home.id) && (!revision || home === findHome(home.id))) {
      elevations.push({
        label: `${home.name} · front`,
        src: photorealElevationSrc(home.id, 'front'),
      });
    }
  }

  return { floorPlans, elevations };
}

/** Only active, committed placements contribute illustrations. */
export function placedOmHomeRefs(elements: Array<{ properties?: Record<string, unknown> }>): PlacedHomeRef[] {
  const refs = new Map<string, PlacedHomeRef>();
  for (const { properties: p } of elements) {
    const id = p?.housingDesignId;
    if (typeof id !== 'string' || !id || p?.housingPlacementStatus !== 'placed' || p.housingNeedsRecheck === true
      || p.housingAssignmentSource === 'recorded' || p.housingPlacementKind === 'recorded') continue;
    const revision = typeof p.housingAssetVersion === 'string' ? p.housingAssetVersion : undefined;
    refs.set(`${id}@${revision ?? ''}`, revision ? { id, revision } : { id });
  }
  return [...refs.values()];
}

/** Unique design ids from element `housingDesignId` properties. */
export function designIdsFromElements(
  elements: Array<{ properties?: Record<string, unknown> }> | null | undefined,
): string[] {
  if (!elements?.length) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const e of elements) {
    const id = e.properties?.housingDesignId;
    if (typeof id !== 'string' || !id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

async function urlToDataUrl(src: string): Promise<string | null> {
  if (src.startsWith('data:')) return src;
  try {
    const res = await fetch(src);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/** Resolve elevation public paths to data URLs for pptxgenjs (browser). */
export async function resolveElevationDataUrls(
  plates: OmElevationPlate[],
): Promise<OmElevationPlate[]> {
  const out: OmElevationPlate[] = [];
  for (const p of plates) {
    const data = await urlToDataUrl(p.src);
    if (data) out.push({ label: p.label, src: data });
  }
  return out;
}
