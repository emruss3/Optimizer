/**
 * The pictures an institutional deck is laid out around, taken for the project in hand: views of the project's own
 * 3D model and maps of its own location. Each has a slot on a slide whose proportions it is taken at, so none is
 * stretched or reused where another belongs. A picture that could not be taken is absent, and its slide falls back
 * to the next best one or leaves the slot plain.
 *
 * The model views are drawings of the massing model. When the user asks, they can be repainted as photographs by an
 * image model (om/omImpressions); those are marked `ai` and the deck discloses them once.
 */

export interface OmShot {
  /** A data URL. */
  src: string;
  /** Pixels. */
  w: number;
  h: number;
  /** What the picture is, for the caption under it. */
  caption?: string;
  /** Whose imagery or map it is, where it is not the project's own model. */
  credit?: string;
  /** A model view taken from the ground rather than the air. */
  eyeLevel?: boolean;
  /**
   * An AI impression (om/omImpressions): the model view repainted as a photograph by an image model. The layout is
   * the plan's; materials, planting, sky and surroundings are invented. The deck discloses the use of AI imagery once.
   */
  ai?: boolean;
}

export interface OmHeroPack {
  /** Title slide, full bleed: the three-quarter aerial of what is built. */
  cover?: OmShot | null;
  /** Property overview, right bleed: a higher aerial from another side, upright. */
  portrait?: OmShot | null;
  /** Capital budget, left strip: a close, low view of the main building, upright. */
  strip?: OmShot | null;
  /** Site today and proposed: eye level from the street. */
  street?: OmShot | null;
  /** A second wide view: another place on the street, or a low aerial. */
  approach?: OmShot | null;
  /** Proposed design: the model from four sides. */
  views?: OmShot[];
  /** Development plan: a high aerial that reads as a plan with depth. */
  concept?: OmShot | null;
  /** The site as it is: aerial imagery with the parcel outlined. */
  today?: OmShot | null;
  /** Location, right half: the branded locator map with 2 and 5 mile rings. */
  locator?: OmShot | null;
  /** Rent comparables: the subject and its numbered comps. */
  compMap?: OmShot | null;
}

export type OmShotSlot = 'cover' | 'portrait' | 'strip' | 'wide' | 'view' | 'concept' | 'today' | 'locator' | 'compMap';

/** The pixel size each slot is taken at: the slot's proportions on the 13.333 x 7.5 sheet at roughly 240 px / inch. */
export const OM_SHOT_PX: Record<OmShotSlot, { w: number; h: number }> = {
  cover: { w: 2400, h: 1350 },
  portrait: { w: 1020, h: 1620 },
  strip: { w: 820, h: 1704 },
  wide: { w: 1760, h: 800 },
  view: { w: 1168, h: 776 },
  concept: { w: 1816, h: 1000 },
  today: { w: 1472, h: 800 },
  locator: { w: 1600, h: 1800 },
  compMap: { w: 1400, h: 1400 },
};

/**
 * The compass side an aerial camera stands on, from the model's aerial azimuth (render3d/still): at 0 the camera is
 * south of the site looking north, at 90 it is east of it, at 180 north, at 270 west.
 */
export function compassSide(azimuthDeg: number): string {
  const names = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
  const bearing = (((180 - azimuthDeg) % 360) + 360) % 360;
  return names[Math.round(bearing / 45) % 8]!;
}

/** True when any model view in the pack is an AI impression. */
export function packHasImpressions(pack: OmHeroPack | null | undefined): boolean {
  if (!pack) return false;
  return [pack.cover, pack.street, pack.approach, pack.concept, pack.portrait, pack.strip, ...(pack.views ?? [])].some(s => !!s?.ai);
}

/** True when the pack holds at least one picture. */
export function heroPackHasAny(pack: OmHeroPack | null | undefined): boolean {
  if (!pack) return false;
  return !!(pack.cover || pack.portrait || pack.strip || pack.street || pack.approach || pack.concept
    || pack.today || pack.locator || pack.compMap || pack.views?.length);
}

/** What was attached to the published package, including an optional stand-in. */
const MODEL_SLOTS = ['cover', 'portrait', 'strip', 'street', 'approach', 'concept'] as const;
export function omModelViewCount(pack: OmHeroPack | null | undefined) {
  return MODEL_SLOTS.filter(k => !!pack?.[k]).length + (pack?.views?.length ?? 0);
}

export function omMediaManifest(pack: OmHeroPack | null | undefined, fallback: boolean) {
  const modelSlots = MODEL_SLOTS.filter(k => !!pack?.[k]);
  const maps = (['today', 'locator', 'compMap'] as const).filter(k => !!pack?.[k]);
  const angles = pack?.views?.length ?? 0;
  const basis = packHasImpressions(pack) ? 'including illustrative AI views' : 'model-derived';
  const views = modelSlots.length || angles ? `${modelSlots.join(', ') || 'no primary views'} · ${angles} side angles (${basis})`
    : fallback ? 'one fallback model still' : 'no model views';
  return `Media manifest · ${views} · maps: ${maps.join(', ') || 'none'}.`;
}
