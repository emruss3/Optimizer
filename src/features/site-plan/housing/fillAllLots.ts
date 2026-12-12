/**
 * SF-8: fill lots from a target mix in one undoable batch.
 * Screening is placeHome (same as the starter / manual Apply). A lot that
 * nothing in the mix can take still gets the outside-mix home closest in
 * heated area to the mix that fits, and the report says so. Never leaves a
 * fillable lot empty to hit a mix.
 */
import type { Element } from '../../../engine/types';
import type { HomeDesign } from './originalDesigns';
import { findHome, HOME_DESIGNS, SELECTABLE_HOME_DESIGNS, isRetiredHomeDesign } from './originalDesigns';
import { program } from './drawings';
import { parentLotOf } from './eligibility';
import { placeHome, residentialHomes } from './placement';
import { isProvisionalPad } from './starterHomes';
import type { ConceptRequest } from './carry';

/**
 * Compact / narrow detached homes kept out of the Homes browse list (owner 12-07 pack
 * preference) but still legal to place when placeHome clears them. Max-units: a preference
 * never leaves a fillable lot empty — Fill offers these as outside-mix / optional targets.
 */
export const FILL_FALLBACK_DESIGN_IDS: readonly string[] = [
  'tn-cedar-run-cottage-v1',
  'tn-court-cottage-v1',
  'tn-pocket-cottage-v1',
  'tn-lockeland-cottage-v1',
  'tn-lantern-narrow-v1',
  'tn-briar-court-v1',
  'tn-linden-infill-v1',
  'tn-oakview-mews-v1',
];

/** Catalogue Fill screens against: the offered pack plus the eight Fill fallback cottages only. */
export function fillCatalogue(designs: readonly HomeDesign[]): HomeDesign[] {
  const byId = new Map<string, HomeDesign>();
  for (const d of designs) byId.set(d.id, d);
  for (const d of SELECTABLE_HOME_DESIGNS) byId.set(d.id, d);
  for (const id of FILL_FALLBACK_DESIGN_IDS) {
    const d = findHome(id) ?? HOME_DESIGNS.find(x => x.id === id);
    if (d) byId.set(d.id, d);
  }
  return [...byId.values()];
}

/** True when Fill may commit this design (offered, or an explicit Fill fallback cottage). */
export function isFillAllowedDesignId(designId: string): boolean {
  if (FILL_FALLBACK_DESIGN_IDS.includes(designId)) return true;
  return SELECTABLE_HOME_DESIGNS.some(d => d.id === designId);
}

/** Same predicate handleFillAllLots uses: retired and not a fallback → refuse. */
export function fillRefusesDesignId(designId: string): boolean {
  return isRetiredHomeDesign(designId) && !FILL_FALLBACK_DESIGN_IDS.includes(designId);
}

export type MixTarget = { designId: string; percent: number };

export type FillAllLotsOptions = {
  /** Target share by design (percents need not sum to 100; they are renormalized). */
  targets: readonly MixTarget[];
  /** When true (default), prefer not putting the same design on neighbouring lots. */
  noAdjacentRepeat?: boolean;
  /** Limit to these house pads; default is every detached provisional / replaceable pad. */
  houseIds?: readonly string[] | null;
  /** Include lots that already have a suggested/chosen home (replace). Default: empty pads only. */
  replaceExisting?: boolean;
  maxHeightFt?: number | null | undefined;
  maxStories?: number | null | undefined;
  siteBoundary?: Element['geometry'] | null | undefined;
};

export type FillLotReport = {
  houseId: string;
  lot: string;
  designId: string | null;
  designName: string | null;
  /** in-mix | outside-mix | skipped */
  kind: 'in-mix' | 'outside-mix' | 'skipped';
  reason: string | null;
};

export type FillAllLotsResult = {
  requests: ConceptRequest[];
  report: FillLotReport[];
  counts: Record<string, number>;
};

/** Lot order along the street: by lot name number when present, else plan order. */
export function lotsAlongStreet(elements: Element[]): Element[] {
  const houses = residentialHomes(elements).filter(h => !h.properties.townhome);
  const num = (h: Element) => {
    const label = parentLotOf(h, elements)?.name ?? h.name ?? '';
    const m = label.match(/(\d+)/);
    return m ? Number(m[1]) : Number.POSITIVE_INFINITY;
  };
  return [...houses].sort((a, b) => num(a) - num(b) || a.id.localeCompare(b.id));
}

function renormalize(targets: readonly MixTarget[]): Array<{ designId: string; weight: number }> {
  const clean = targets
    .map(t => ({ designId: t.designId, weight: Math.max(0, Number(t.percent) || 0) }))
    .filter(t => t.designId && t.weight > 0 && findHome(t.designId));
  const sum = clean.reduce((s, t) => s + t.weight, 0);
  if (!sum) return [];
  return clean.map(t => ({ designId: t.designId, weight: t.weight / sum }));
}

function fits(
  design: HomeDesign,
  house: Element,
  plan: Element[],
  siteBoundary: Element['geometry'] | null | undefined,
  maxHeightFt: number | null | undefined,
  maxStories: number | null | undefined,
): { ok: true } | { ok: false; reason: string } {
  const fit = placeHome(design, house, plan, siteBoundary ?? null, maxHeightFt ?? null, maxStories ?? null);
  if (!fit.placement) return { ok: false, reason: fit.reason || 'does not fit' };
  return { ok: true };
}

/**
 * Build one ConceptRequest per fillable lot from the mix. Does not mutate the plan;
 * the caller commits with commitConceptsWhereTheyFit.
 */
export function planFillAllLots(
  elements: Element[],
  catalogue: readonly HomeDesign[],
  opts: FillAllLotsOptions,
): FillAllLotsResult {
  const mix = renormalize(opts.targets);
  const mixIds = new Set(mix.map(m => m.designId));
  const noAdj = opts.noAdjacentRepeat !== false;
  const along = lotsAlongStreet(elements);
  const scope = opts.houseIds?.length ? new Set(opts.houseIds) : null;
  const targets = along.filter(h => {
    if (scope && !scope.has(h.id)) return false;
    if (h.properties.housingAssignmentLocked === true) return false;
    if (opts.replaceExisting) return true;
    return isProvisionalPad(h) || !h.properties.housingDesignId;
  });

  const counts: Record<string, number> = Object.fromEntries(mix.map(m => [m.designId, 0]));
  const report: FillLotReport[] = [];
  const requests: ConceptRequest[] = [];
  // Weighted mean heated sf of the mix — outside-mix picks rank by closeness to this.
  const mixHeated = (() => {
    let sum = 0, w = 0;
    for (const m of mix) {
      const d = findHome(m.designId);
      if (!d) continue;
      sum += program(d).heated * m.weight;
      w += m.weight;
    }
    return w > 0 ? sum / w : null;
  })();
  const heatedOf = (id: string) => {
    const d = findHome(id) ?? catalogue.find(x => x.id === id);
    return d ? program(d).heated : Number.POSITIVE_INFINITY;
  };
  // Last design placed on a prior target lot — kept across skips so empty pads
  // between fills still count as neighbours for the no-repeat rule.
  let prevDesign: string | null = null;

  for (let i = 0; i < targets.length; i++) {
    const house = targets[i]!;
    const lot = parentLotOf(house, elements)?.name ?? house.name ?? house.id;
    if (!parentLotOf(house, elements)?.properties.homeSetbacksFt) {
      report.push({ houseId: house.id, lot, designId: null, designName: null, kind: 'skipped', reason: 'the lot carries no recorded setbacks to screen against' });
      continue;
    }

    const need = (id: string) => {
      const w = mix.find(m => m.designId === id)?.weight ?? 0;
      const placed = counts[id] ?? 0;
      const ideal = w * (Object.values(counts).reduce((a, b) => a + b, 0) + 1);
      return ideal - placed;
    };

    const tryOrder = (ids: string[], requireAdj: boolean): { design: HomeDesign; outside: boolean } | null => {
      const ranked = [...ids].sort((a, b) => {
        const inMixA = mixIds.has(a) ? 0 : 1;
        const inMixB = mixIds.has(b) ? 0 : 1;
        if (inMixA !== inMixB) return inMixA - inMixB;
        if (mixIds.has(a) && mixIds.has(b)) {
          const d = need(b) - need(a);
          if (d) return d;
          return a.localeCompare(b);
        }
        // Outside the mix: closest heated area to the mix average.
        if (mixHeated != null) {
          const da = Math.abs(heatedOf(a) - mixHeated);
          const db = Math.abs(heatedOf(b) - mixHeated);
          if (da !== db) return da - db;
        }
        return a.localeCompare(b);
      });
      for (const id of ranked) {
        if (requireAdj && noAdj && prevDesign && id === prevDesign) continue;
        const design = findHome(id) ?? catalogue.find(d => d.id === id);
        if (!design) continue;
        const check = fits(design, house, elements, opts.siteBoundary, opts.maxHeightFt, opts.maxStories);
        if (check.ok) return { design, outside: !mixIds.has(id) };
      }
      return null;
    };

    const mixList = mix.map(m => m.designId);
    const outsideList = catalogue.map(d => d.id).filter(id => !mixIds.has(id));

    const withAdj =
      tryOrder(mixList, true)
      ?? tryOrder(outsideList, true);
    const pick = withAdj ?? tryOrder([...mixList, ...outsideList], false);
    const relaxedAdj = !withAdj && !!pick;

    if (!pick) {
      report.push({
        houseId: house.id,
        lot,
        designId: null,
        designName: null,
        kind: 'skipped',
        reason: mixList.length
          ? 'nothing in the mix fits (and no outside-mix home cleared either)'
          : 'no suggested home fits the lot',
      });
      continue;
    }

    const { design, outside } = pick;
    requests.push({ designId: design.id, houseId: house.id });
    if (mixIds.has(design.id)) counts[design.id] = (counts[design.id] ?? 0) + 1;
    const reasons = [
      outside ? 'nothing in the mix fits; closest outside-mix home by heated area that clears' : null,
      relaxedAdj ? 'same home as the neighbour: nothing else cleared' : null,
    ].filter(Boolean);
    report.push({
      houseId: house.id,
      lot,
      designId: design.id,
      designName: design.name,
      kind: outside ? 'outside-mix' : 'in-mix',
      reason: reasons.length ? reasons.join('; ') : null,
    });
    prevDesign = design.id;
  }

  return { requests, report, counts };
}

/** Human summary: "placed N of M; K lots: <dominant skip reason>". */
export function fillAllLotsSummary(result: FillAllLotsResult): string {
  const placed = result.report.filter(r => r.kind !== 'skipped').length;
  const total = result.report.length;
  const skipped = result.report.filter(r => r.kind === 'skipped');
  const outside = result.report.filter(r => r.kind === 'outside-mix').length;
  const parts = [`placed ${placed} of ${total}`];
  if (outside) parts.push(`${outside} outside the mix`);
  if (skipped.length) {
    // Prefer the most common concrete reason over a generic "nothing in the mix fits".
    const byReason = new Map<string, number>();
    for (const row of skipped) {
      const key = row.reason?.trim() || 'nothing in the mix fits';
      byReason.set(key, (byReason.get(key) ?? 0) + 1);
    }
    const top = [...byReason.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]!;
    const label = top[0].replace(/\s*\(and no outside-mix home cleared either\)\s*$/i, '').trim();
    parts.push(`${skipped.length} lot${skipped.length === 1 ? '' : 's'}: ${label}`);
  }
  return parts.join('; ');
}
