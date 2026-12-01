/**
 * House choices that outlive a re-solve (masterplan audit 2026-11-26: "a
 * solver rerun keeps explicit accepted assignments where still feasible; if
 * one conflicts, present the conflict").
 *
 * The engine numbers lots by position, so `sfv1-lot-3` after a re-solve need
 * not be the same piece of ground. A choice is therefore remembered with the
 * centre and area of the lot it was made on. On the next plan it goes back
 * onto the lot that contains that centre and is within 15% of that area,
 * re-checked through the same fit as a manual change. A choice whose lot is
 * gone, or whose plan no longer fits, is reported by lot and design — never
 * moved to another lot and never kept without the check — and stays
 * remembered, so going back to a plan where it fits puts it back.
 */
import type { Element } from '../../../engine/types';
import { applyStockDesignToHouse } from './apply';
import { housingDesignById } from './catalogue';
import { detachedHouses, parentLotOf, ringAreaSf } from './eligibility';
import { pointInPolygon, type Pt, type Setbacks } from './lotFit';
import { HOME_DESIGNS } from './originalDesigns';
import { placeHome, residentialHomes } from './placement';

/** The parts a concept placement adds for a house (porch, walk, pad, carriage house). */
export const homePartsOf = (houseId: string) => (e: Element) => e.id.startsWith(houseId + '-home-');

/** The plan with a house's concept parts taken off, ready for that house to be placed again. */
export function withoutHomeParts(elements: Element[], houseId: string): Element[] {
  const isPart = homePartsOf(houseId);
  return elements.filter(e => !isPart(e));
}

/**
 * Commit a concept placement on one house: the placement's plan, with any parts an earlier
 * concept left on that house removed first (placeHome was asked on the plan without them).
 */
export function commitConcept(designId: string, houseId: string, elements: Element[], siteBoundary?: Element['geometry'] | null, maxHeightFt?: number | null):
  { ok: true; elements: Element[]; name: string } | { ok: false; reason: string } {
  const design = HOME_DESIGNS.find(d => d.id === designId);
  if (!design) return { ok: false, reason: 'that concept study is not in the catalogue' };
  const base = withoutHomeParts(elements, houseId);
  const house = base.find(e => e.id === houseId);
  if (!house) return { ok: false, reason: 'that house is no longer on the plan — the scheme was redrawn' };
  const fit = placeHome(design, house, base, siteBoundary, maxHeightFt);
  if (!fit.placement) return { ok: false, reason: fit.reason ?? `${design.name} does not fit this lot` };
  return { ok: true, elements: fit.placement.elements, name: design.name };
}

/** Stage each proposed change on a temporary sheet. Any refusal rolls back the whole batch. */
export function commitConceptBatch(requests: readonly { designId: string; houseId: string }[], elements: Element[],
  siteBoundary?: Element['geometry'] | null, maxHeightFt?: number | null, validate?: (request: { designId: string; houseId: string }, staged: Element[]) => string | null):
  { ok: true; elements: Element[]; names: string[] } | { ok: false; reason: string } {
  if (!requests.length) return { ok: false, reason: 'choose at least one house lot' };
  const seen = new Set<string>();
  let staged = elements;
  const names: string[] = [];
  for (const request of requests) {
    if (seen.has(request.houseId)) return { ok: false, reason: 'a lot has more than one proposed assignment' };
    seen.add(request.houseId);
    const reason = validate?.(request, staged);
    if (reason) return { ok: false, reason };
    const next = commitConcept(request.designId, request.houseId, staged, siteBoundary, maxHeightFt);
    if (!next.ok) return { ok: false, reason: next.reason };
    staged = next.elements;
    names.push(next.name);
  }
  return { ok: true, elements: staged, names };
}

export interface HomeAssignment {
  /** stock: a publisher plan (housing catalogue); concept: an original concept study */
  kind?: 'stock' | 'concept';
  /** hard lock: a re-solve that cannot keep it is a conflict to resolve, not a quiet carry */
  lock?: boolean;
  /** Attached homes map to their original solver pad rather than the shared row's lot. */
  scope?: 'attached' | 'detached';
  intent?: 'verified' | 'study';
  designId: string;
  lotLabel: string;
  /** centre and area of the lot the choice was made on, EPSG:3857 / ground sf */
  lotCentre: Pt;
  lotAreaSf: number;
}

export interface CarryResult {
  elements: Element[];
  kept: Array<{ lotLabel: string; designId: string }>;
  lost: Array<{ lotLabel: string; designId: string; reason: string; locked?: boolean }>;
  /** the assignments to remember from here: kept ones re-read off the new plan, and the ones
   *  not kept left as they were, so a return to a plan where they fit restores them */
  next: HomeAssignment[];
}

function ring(el: Element): Pt[] | null {
  const c = (el.geometry as { coordinates?: number[][][] } | undefined)?.coordinates?.[0];
  return Array.isArray(c) && c.length >= 3 ? c.map(p => [Number(p[0]), Number(p[1])] as Pt) : null;
}
function centre(r: Pt[]): Pt {
  const pts = r.length > 3 ? r.slice(0, -1) : r;
  return pts.reduce<Pt>((s, p) => [s[0] + p[0] / pts.length, s[1] + p[1] / pts.length], [0, 0]);
}

/** The assignment ground is the lot, or the individual solver pad for an attached home. */
function groundFor(house: Element, elements: Element[]) {
  const lot = house.properties?.townhome ? house : parentLotOf(house, elements);
  const r = lot ? ring(lot) : null;
  return lot && r ? { lot, ring: r, centre: centre(r), areaSf: ringAreaSf(r) } : null;
}

export function assignmentFor(houseId: string, elements: Element[], designId: string, kind: 'stock' | 'concept' = 'stock'): HomeAssignment | null {
  const house = elements.find(e => e.id === houseId);
  if (!house) return null;
  const ground = groundFor(house, elements);
  if (!ground) return null;
  const scope = house.properties?.townhome ? 'attached' : 'detached';
  const saved = scope === 'attached' ? house.properties.housingAssignmentGround as Pick<HomeAssignment, 'lotCentre' | 'lotAreaSf' | 'lotLabel'> | undefined : undefined;
  return {
    kind, scope, designId,
    lotLabel: saved?.lotLabel ?? ground.lot.name ?? ground.lot.id,
    lotCentre: saved?.lotCentre ?? ground.centre,
    lotAreaSf: saved?.lotAreaSf ?? ground.areaSf,
    lock: house.properties?.housingAssignmentLocked === true,
    ...(house.properties?.housingAssignmentIntent === 'verified' || house.properties?.housingAssignmentIntent === 'study' ? { intent: house.properties.housingAssignmentIntent as 'verified' | 'study' } : {}),
  };
}

/** Persist lock on the actual element and keep the pre-edit attached pad baseline. */
export function stampHomeAssignment(elements: Element[], houseId: string, source: Element[], lock: boolean, intent?: 'verified' | 'study'): Element[] {
  const house = source.find(e => e.id === houseId);
  const basis = house?.properties?.townhome ? assignmentFor(houseId, source, '', 'concept') : null;
  return elements.map(e => e.id !== houseId ? e : {
    ...e,
    properties: {
      ...e.properties,
      housingAssignmentLocked: lock,
      housingAssignmentIntent: intent,
      ...(basis ? { housingAssignmentGround: { lotCentre: basis.lotCentre, lotAreaSf: basis.lotAreaSf, lotLabel: basis.lotLabel } } : {}),
    },
  });
}

/**
 * The choices a plan already carries (a reopened saved plan): every residential home whose
 * design was placed by a change — a stock plan (it records its lot) or a concept study.
 */
export function assignmentsFromElements(elements: Element[]): HomeAssignment[] {
  const out: HomeAssignment[] = [];
  for (const h of residentialHomes(elements)) {
    const p = h.properties ?? {};
    const id = typeof p.housingDesignId === 'string' ? p.housingDesignId : null;
    if (!id || p.housingPlacementStatus !== 'placed' || (p.housingAssignmentSource === 'starter' || p.housingAssignmentSource === 'recorded' || p.housingPlacementKind === 'recorded')) continue;
    const concept = HOME_DESIGNS.some(d => d.id === id);
    if (!concept && typeof p.lotId !== 'string') continue; // a stamp without a placement, not a choice
    const a = assignmentFor(h.id, elements, id, concept ? 'concept' : 'stock');
    if (a) out.push(a);
  }
  return out;
}

/** Put remembered choices back only when their geometric match is one-to-one. */
export function carryAssignments(assignments: HomeAssignment[], elements: Element[], setbacks: Setbacks, maxHeightFt?: number | null,
  siteBoundary?: Element['geometry'] | null, scope: 'attached' | 'detached' = 'detached', allowStock: (designId: string) => boolean = () => true,
  validateConcept?: (assignment: HomeAssignment, houseId: string, elements: Element[]) => string | null): CarryResult {
  let els = elements;
  const kept: CarryResult['kept'] = [];
  const lost: CarryResult['lost'] = [];
  const next: HomeAssignment[] = [];
  const ground = (scope === 'attached' ? residentialHomes(elements).filter(h => h.properties.townhome) : detachedHouses(elements))
    .map(house => ({ house, ground: groundFor(house, elements) }));
  const matches = assignments.map(a => (a.scope ?? 'detached') !== scope ? [] : ground.filter(candidate => {
    const g = candidate.ground;
    return !!g && pointInPolygon(a.lotCentre, g.ring) && a.lotAreaSf > 0 && Math.abs(g.areaSf - a.lotAreaSf) / a.lotAreaSf <= 0.15;
  }));
  const claims = new Map<string, number>();
  for (const [one, ...rest] of matches) if (one && rest.length === 0) claims.set(one.house.id, (claims.get(one.house.id) ?? 0) + 1);
  assignments.forEach((a, i) => {
    if ((a.scope ?? 'detached') !== scope) { next.push(a); return; }
    const fail = (reason: string) => {
      lost.push({ lotLabel: a.lotLabel, designId: a.designId, reason, locked: !!a.lock });
      next.push(a);
    };
    const name = housingDesignById(a.designId)?.planNumber ?? a.designId;
    const targets = matches[i] ?? [];
    const target = targets[0];
    if (!target) { fail(`the lot that carried ${name} is not on this plan`); return; }
    if (targets.length > 1 || (claims.get(target.house.id) ?? 0) > 1) {
      fail('the replat did not provide a unique match for this lot; choose the home again on the new plan');
      return;
    }
    const house = target.house;
    if (a.kind !== 'concept' && !allowStock(a.designId)) { fail('the stock plan is not cleared for placement'); return; }
    const validation = a.kind === 'concept' ? validateConcept?.(a, house.id, els) : null;
    if (validation) { fail(validation); return; }
    const res = a.kind === 'concept'
      ? (() => { const c = commitConcept(a.designId, house.id, els, siteBoundary, maxHeightFt); return c.ok ? { ok: true as const, elements: c.elements, lotLabel: target.ground?.lot.name ?? a.lotLabel } : c; })()
      : applyStockDesignToHouse({ designId: a.designId, houseId: house.id, elements: els, setbacks });
    if (!res.ok) { fail(res.reason); return; }
    els = stampHomeAssignment(res.elements, house.id, elements, !!a.lock, a.intent);
    kept.push({ lotLabel: res.lotLabel, designId: a.designId });
    const again = assignmentFor(house.id, els, a.designId, a.kind ?? 'stock');
    if (again) next.push(again);
  });
  return { elements: els, kept, lost, next };
}
