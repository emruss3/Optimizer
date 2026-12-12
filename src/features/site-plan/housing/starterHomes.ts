import type { Element } from '../../../engine/types';
import { WEST_HEIMAN_DESIGNS, WEST_HEIMAN_TYPE_DESIGNS } from './westHeimanDesigns';
import { parentLotOf } from './eligibility';
import { roofHeight } from './drawings';
import { findHome, OFFERED_HOME_IDS } from './originalDesigns';
import { BELMONT_V7 } from './portfolioPlacement';
import { placeHome, residentialHomes } from './placement';
import { authoredHomeName } from '../scene/homeRenderIdentity';

// These are authored, dimensioned-in-the-model concepts, NOT architect-issued plans. Keep the automatic
// solver independent of stock listings, the project's proposed studies and any geometry that hasn't cleared the
// same fit as Apply. In tiers (owner, 12-02: "Almost every house built today is 2 story with a garage"; 12-07: only the
// Middle Tennessee portfolio and West Heiman homes): two-story front-garage homes first, then side-load garages, then
// rear-loaded homes (placeHome refuses those without a mapped alley).
// Within a tier the design used least so far on the plan goes first, so a neighbourhood is not one house repeated.
const STARTER_TIERS: string[][] = [
  // only our Middle Tennessee portfolio and West Heiman homes (owner, 12-07: "Get rid of the houses that aren't in our
  // middle TN pack or Heiman"): two-story front-garage homes, widest first
  ['tn-middle-mj02-v1', 'tn-middle-mj01-v1', 'tn-middle-ga02-v1', 'tn-middle-gh02-v1'],
  // side-load garages with their own court
  ['tn-middle-br01-v1', 'tn-middle-ga01-v1', 'tn-middle-br02-v1'],
  // rear garages (placeHome refuses these without a mapped alley)
  ['tn-middle-gh01-v1', 'tn-middle-fr01-v1', 'tn-middle-fr02-v1', ...WEST_HEIMAN_TYPE_DESIGNS.map(h => h.id), ...WEST_HEIMAN_DESIGNS.map(h => h.id)],
];
const STARTERS = STARTER_TIERS.flat();
const tierOf = (id: string) => STARTER_TIERS.findIndex(t => t.includes(id));
/** Starter try-order (front-load first). SF-8 Fill all lots offers from this list. */
export const STARTER_DESIGN_ORDER: readonly string[] = STARTERS;
// about 50 ms a lot on a laptop: up to 24 lots are screened at solve time; larger plans in the background
const MAX_PILOT_LOTS = 24;

/** A lot with no home on it, in the homes schedule: the engine's pad is drawn, no home is chosen. */
export const PROVISIONAL_PAD = 'Empty · building pad only';

export function isProvisionalPad(element: Element): boolean {
  const p = element.properties;
  return element.type === 'building' && Boolean(p.house || p.singleFamilyHouse || p.townhome) && !p.housingDesignId;
}

export function isGeometryBackedHome(element: Element): boolean {
  return element.type === 'building' && !!findHome(element.properties.housingDesignId)
    && Array.isArray(element.properties.homeOrigin) && Array.isArray(element.properties.homeAxis);
}

/** Why a lot kept its engine footprint instead of a suggested starter home (audit eb378b1: every lot
 *  gets either a fit-supported home or a reason). */
export interface StarterReport { houseId: string; lot: string; placed: string | null; reason: string | null }

export type StarterResult = { elements: Element[]; report: StarterReport[]; skipped: string | null; deferred?: boolean };

type ScreeningMode = 'starter' | 'preview';

/** The parcel's recorded height limit: in feet, in stories, or both. A residential district often states it in stories
 *  only (Metro Nashville R6, 17.12.020A: 3 stories); a limit in stories screens a design by its number of floors
 *  (owner, 12-04: "OUr home designs should be loading, not random boxed houses" — with no limit in feet nothing was
 *  suggested and every lot showed generic massing). */
export type HeightLimit = number | { ft?: number | null; stories?: number | null } | null | undefined;
const limitParts = (l: HeightLimit): { ft: number | null; stories: number | null } => {
  const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
  if (typeof l === 'number' || l == null) return { ft: ok(l) ? l : null, stories: null };
  return { ft: ok(l.ft) ? l.ft : null, stories: ok(l.stories) ? l.stories : null };
};
/** Whether a limit is recorded at all, in either unit. */
export const hasHeightLimit = (l: HeightLimit): boolean => { const p = limitParts(l); return p.ft != null || p.stories != null; };

/** What the screening needs, or why it cannot run. */
function prepare(elements: Element[], siteBoundary: Element['geometry'] | null, limit: HeightLimit, _mode: ScreeningMode):
  { houses: Element[]; height: number | null; stories: number | null; heightVerified: boolean; candidates: ReturnType<typeof findHome>[] } | { skipped: string } {
  const { ft: height, stories } = limitParts(limit);
  if (!siteBoundary) return { skipped: 'the parcel boundary is not a single polygon, so no lot could be screened' };
  // SF-11: a missing height limit must not leave lots empty. When neither feet nor stories is
  // recorded, still suggest homes and mark each "height not verified" (manual choice always works).
  const heightVerified = height != null || stories != null;
  const fitsHeight=(design:NonNullable<ReturnType<typeof findHome>>) =>
    (height===null || roofHeight(design)<=height) && (stories===null || design.levels.length<=stories);
  const candidates = STARTERS.flatMap(id => {
    const design = findHome(id);
    return design && OFFERED_HOME_IDS.has(design.id) && fitsHeight(design) ? [design] : [];
  });
  // Keep the older small-lot geometry available only as a separately labeled
  // screened fallback, after trying every current design. Its ID stays pinned
  // to revision 7 so placement, drawings and pricing cannot jump to the estate.
  if (fitsHeight(BELMONT_V7)) candidates.push(BELMONT_V7);
  return { houses: residentialHomes(elements), height, stories, heightVerified, candidates };
}

/** Optional margin per design id (sale price minus cost). When present (engine `price_by_plan` is on), the starter
 *  picks the higher-margin home among those that fit, instead of widest-first. Absent → today's tier order. */
export type StarterMargins = ReadonlyMap<string, number> | Record<string, number>;

const marginOf = (id: string, margins: StarterMargins | null | undefined): number | null => {
  if (!margins) return null;
  // Map gets .get; plain Record is cast so TS does not keep ReadonlyMap in the indexable branch
  const v = margins instanceof Map ? margins.get(id) : (margins as Record<string, number>)[id];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
};

/** The screening, one lot at a time: yields after each lot so a long plan can run in slices. */
function* screen(
  elements: Element[],
  siteBoundary: Element['geometry'],
  prep: { houses: Element[]; height: number | null; stories: number | null; heightVerified: boolean; candidates: ReturnType<typeof findHome>[] },
  mode: ScreeningMode,
  margins?: StarterMargins | null,
): Generator<StarterResult | undefined, StarterResult> {
  const { houses, height, stories, heightVerified } = prep;
  const candidates = prep.candidates.filter((d): d is NonNullable<typeof d> => !!d);
  const lotName = (h: Element, plan: Element[]) => parentLotOf(h, plan)?.name ?? h.name ?? h.id;
  let plan = elements;
  const report: StarterReport[] = [];
  const used = new Map<string, number>();
  let previewPublished = false;
  for (const house of houses) {
    if (!isProvisionalPad(house) || (mode === 'preview' && house.properties.housingAssignmentLocked === true)) { report.push({ houseId: house.id, lot: lotName(house, plan), placed: null, reason: null }); continue; }
    if (house.properties.townhome) { report.push({ houseId: house.id, lot: lotName(house, plan), placed: null, reason: 'an attached townhome pad: the suggested homes are detached' }); continue; }
    if (!parentLotOf(house, plan)?.properties.homeSetbacksFt) { report.push({ houseId: house.id, lot: lotName(house, plan), placed: null, reason: 'the lot carries no recorded setbacks to screen against' }); continue; }
    let first: string | null = null, placed: string | null = null;
    // the engine's own pick for this lot first (it chose it for the lot's size), then higher margin when priced
    // (SF-5), else the tiers, least used first / widest first
    const engineId = typeof house.properties.engineDesignId === 'string' ? house.properties.engineDesignId : null;
    const order = [...candidates].sort((a, b) => {
      const byBelmont = Number(a===BELMONT_V7) - Number(b===BELMONT_V7);
      if (byBelmont) return byBelmont;
      const byEngine = (a.id === engineId ? -1 : 0) - (b.id === engineId ? -1 : 0);
      if (byEngine) return byEngine;
      const ma = marginOf(a.id, margins), mb = marginOf(b.id, margins);
      if (ma != null && mb != null && ma !== mb) return mb - ma;
      if (ma != null && mb == null) return -1;
      if (ma == null && mb != null) return 1;
      return tierOf(a.id) - tierOf(b.id)
        || (used.get(a.id) ?? 0) - (used.get(b.id) ?? 0)
        || STARTERS.indexOf(a.id) - STARTERS.indexOf(b.id);
    });
    for (const design of order) {
      // the name follows the release placed (the compact fallback is the Belmont model's revision 7, not the catalogue's
      // three-story Belmont Terrace); placeHome writes the same name on the lot
      const designName=authoredHomeName(design);
      const fit = placeHome(design, house, plan, siteBoundary, height, stories);
      if (!fit.placement) { first ??= `${designName}: ${fit.reason}`; continue; }
      // placeHome requires a mapped approach; the permit gate alone requires explicit frontage evidence.
      const evidence = fit.placement.evidence;
      if (mode === 'preview' && !(evidence?.setbacksRecorded && evidence.siteBoundaryChecked)) {
        first ??= 'Recorded setbacks or parcel-boundary checks are incomplete.';
        continue;
      }
      const fitReason = mode === 'preview'
        ? '3D preview only. Screened against drawn lot geometry and mapped access. Not assigned or verified for construction.'
        : heightVerified
          ? 'Suggested concept. Screened against the drawn lot, recorded setbacks, mapped access and the height limit. Grading and architectural sheets are not verified.'
          : 'Suggested concept. Height not verified: no height limit is recorded for this parcel. Screened against the drawn lot, recorded setbacks and mapped access. Grading and architectural sheets are not verified.';
      plan = fit.placement.elements.map(e => e.id !== house.id ? e : {
        ...e,
        properties: {
          ...e.properties,
          housingAssignmentSource: mode === 'preview' ? 'preview' : 'starter',
          ...(mode === 'preview' ? { housingAssignmentIntent: 'study' } : {}),
          ...(mode === 'starter' && !heightVerified ? { housingHeightVerified: false } : {}),
          housingFitReason: fitReason,
          housingPreviousEnginePlan: house.properties.housePlan,
        },
      });
      placed = designName;
      used.set(design.id, (used.get(design.id) ?? 0) + 1);
      break;
    }
    report.push({ houseId: house.id, lot: lotName(house, plan), placed, reason: placed ? null : candidates.length ? `no suggested home fits (${first ?? 'none cleared'})` : heightVerified ? 'no suggested home is under the height limit' : 'no suggested home fits the lot' });
    // Paint the first usable model quickly, then refresh in batches rather than rebuilding 3D per lot.
    const publish = mode === 'preview' && ((!previewPublished && placed != null) || report.length % 24 === 0);
    if (publish && placed) previewPublished = true;
    yield publish ? { elements: plan, report: [...report], skipped: null } : undefined;
  }
  return { elements: plan, report, skipped: null };
}

/** Runs only on fresh SF-v1 solves, after explicit assignments have been carried.
 * Non-matches keep the surveyed/solver geometry and legacy IDs for traceability.
 * The screening is the same as manual selection's: placeHome against the drawn lot, its recorded
 * setbacks, mapped access and the recorded height limit when one exists. Without a recorded limit
 * homes are still suggested and marked height-not-verified (SF-11).
 * A plan larger than `syncLots` is left for placeStarterHomesInBackground (deferred: true).
 * When `margins` is set (from the engine's price-by-plan answer), higher-margin homes are tried first. */
export function placeStarterHomesWithReport(
  elements: Element[],
  siteBoundary: Element['geometry'] | null,
  maxHeightFt: HeightLimit,
  syncLots = MAX_PILOT_LOTS,
  margins?: StarterMargins | null,
): StarterResult {
  const prep = prepare(elements, siteBoundary, maxHeightFt, 'starter');
  if ('skipped' in prep) return { elements, report: [], skipped: prep.skipped };
  if (prep.houses.length > syncLots) return { elements, report: [], skipped: null, deferred: true };
  const run = screen(elements, siteBoundary!, prep, 'starter', margins);
  for (;;) { const r = run.next(); if (r.done) return r.value; }
}

/** The same screening for a plan of any size, in slices of about 12 ms so the page stays responsive
 *  (owner, 11-27: "We want houses on all plans"). Resolves null when `isCurrent` turns false between
 *  slices (a new solve, a home change, another parcel): the result would no longer match the plan. */
export async function placeStarterHomesInBackground(
  elements: Element[],
  siteBoundary: Element['geometry'] | null,
  maxHeightFt: HeightLimit,
  isCurrent: () => boolean,
  sliceMs = 12,
  margins?: StarterMargins | null,
): Promise<StarterResult | null> {
  return screenInBackground(elements, siteBoundary, maxHeightFt, isCurrent, sliceMs, 'starter', undefined, margins);
}

/** Fits real catalogue geometry for a disposable visual study, even when legal height is unknown.
 * A known height still constrains fit. This result must never be committed to plan output. */
export function previewStarterHomesInBackground(
  elements: Element[],
  siteBoundary: Element['geometry'] | null,
  maxHeightFt: HeightLimit,
  isCurrent: () => boolean,
  sliceMs = 12,
  onProgress?: (partial: StarterResult) => void,
): Promise<StarterResult | null> {
  return screenInBackground(elements, siteBoundary, maxHeightFt, isCurrent, sliceMs, 'preview', onProgress);
}

async function screenInBackground(
  elements: Element[],
  siteBoundary: Element['geometry'] | null,
  maxHeightFt: HeightLimit,
  isCurrent: () => boolean,
  sliceMs: number,
  mode: ScreeningMode,
  onProgress?: (partial: StarterResult) => void,
  margins?: StarterMargins | null,
): Promise<StarterResult | null> {
  if (!isCurrent()) return null;
  const prep = prepare(elements, siteBoundary, maxHeightFt, mode);
  if ('skipped' in prep) return { elements, report: [], skipped: prep.skipped };
  const run = screen(elements, siteBoundary!, prep, mode, margins);
  for (;;) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    for (;;) {
      const r = run.next();
      if (r.done) return isCurrent() ? r.value : null;
      if (r.value && onProgress && isCurrent()) onProgress(r.value);
      if ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0 > sliceMs) break;
    }
    await new Promise(res => setTimeout(res, 0));
    if (!isCurrent()) return null;
  }
}

export function placeStarterHomes(
  elements: Element[],
  siteBoundary: Element['geometry'] | null,
  maxHeightFt: HeightLimit,
  margins?: StarterMargins | null,
): Element[] {
  return placeStarterHomesWithReport(elements, siteBoundary, maxHeightFt, MAX_PILOT_LOTS, margins).elements;
}
