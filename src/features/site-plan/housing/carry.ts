/**
 * House choices that outlive a re-solve (masterplan audit 2026-11-26: "a
 * solver rerun keeps explicit accepted assignments where still feasible; if
 * one conflicts, present the conflict").
 *
 * The engine numbers lots by position, so `sfv1-lot-3` after a re-solve need
 * not be the same piece of ground. A choice is therefore remembered with the
 * centre and area of the lot it was made on. On the next plan it goes back
 * onto the lot that contains that centre and is within 15% of that area,
 * re-checked through the same fit as a manual change. A hard lock also keeps
 * the saved model revision, variant and placement transform. If the new
 * solve cannot reproduce them, the edit is reported as a conflict and stays
 * remembered so the previous scheme can be restored.
 */
import type { Element } from '../../../engine/types';
import { createGroundFrame } from '../scene/frame';
import { authoredHomeModelFingerprint, authoredHomeName, authoredHomeRevision, findAuthoredHome, homeMirrorValue } from '../scene/homeRenderIdentity';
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
export function commitConcept(designId: string, houseId: string, elements: Element[], siteBoundary?: Element['geometry'] | null, maxHeightFt?: number | null, revision?: string):
  { ok: true; elements: Element[]; name: string } | { ok: false; reason: string } {
  const design = findAuthoredHome(designId, revision);
  if (!design) return { ok: false, reason: 'that concept study is not in the catalogue' };
  const base = withoutHomeParts(elements, houseId);
  const house = base.find(e => e.id === houseId);
  if (!house) return { ok: false, reason: 'that house is no longer on the plan — the scheme was redrawn' };
  const fit = placeHome(design, house, base, siteBoundary, maxHeightFt);
  if (!fit.placement) return { ok: false, reason: fit.reason ?? `${authoredHomeName(design)} does not fit this lot` };
  return { ok: true, elements: fit.placement.elements, name: authoredHomeName(design) };
}

/** One home for one lot. `revision` names an earlier release than the catalogue's under the same id (the home standing
 *  on a lot can be one, and can be applied to other lots); absent for the catalogue's own release. */
export interface ConceptRequest { designId: string; houseId: string; revision?: string | undefined }

/** Stage each proposed change on a temporary sheet. Any refusal rolls back the whole batch. */
export function commitConceptBatch(requests: readonly ConceptRequest[], elements: Element[],
  siteBoundary?: Element['geometry'] | null, maxHeightFt?: number | null, validate?: (request: ConceptRequest, staged: Element[]) => string | null):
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
    const next = commitConcept(request.designId, request.houseId, staged, siteBoundary, maxHeightFt, request.revision);
    if (!next.ok) return { ok: false, reason: next.reason };
    staged = next.elements;
    names.push(next.name);
  }
  return { ok: true, elements: staged, names };
}

/**
 * Like commitConceptBatch, but a lot whose home does not clear the full checks is skipped (and said why) instead of
 * refusing the whole batch: applying a 3D preview places every home that passes (owner, 12-08: "add the apply button";
 * on 0 Hills Ln one lot of 16 failed the stricter check and blocked the other 15). Each placement sees the homes placed
 * before it.
 */
export function commitConceptsWhereTheyFit(requests: readonly ConceptRequest[], elements: Element[],
  siteBoundary?: Element['geometry'] | null, maxHeightFt?: number | null, validate?: (request: ConceptRequest, staged: Element[]) => string | null):
  { elements: Element[]; applied: Array<{ designId: string; houseId: string }>; names: string[]; skipped: Array<{ houseId: string; reason: string }> } {
  const seen = new Set<string>();
  let staged = elements;
  const applied: Array<{ designId: string; houseId: string }> = [], names: string[] = [], skipped: Array<{ houseId: string; reason: string }> = [];
  for (const request of requests) {
    if (seen.has(request.houseId)) continue;
    seen.add(request.houseId);
    const reason = validate?.(request, staged);
    if (reason) { skipped.push({ houseId: request.houseId, reason }); continue; }
    const next = commitConcept(request.designId, request.houseId, staged, siteBoundary, maxHeightFt, request.revision);
    if (!next.ok) { skipped.push({ houseId: request.houseId, reason: next.reason }); continue; }
    staged = next.elements;
    applied.push(request);
    names.push(next.name);
  }
  return { elements: staged, applied, names, skipped };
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
  /** Absent on legacy ledgers. A hard lock without this evidence cannot be carried silently. */
  identity?: LockedHomeIdentity;
  lotLabel: string;
  /** centre and area of the lot the choice was made on, EPSG:3857 / ground sf */
  lotCentre: Pt;
  lotAreaSf: number;
}

type LockedHomeIdentity = {
  assetVersion: string;
  elevation: string;
  mirror: 'none' | 'left-right';
  /** Persisted for newly committed authored placements, in addition to the public asset revision. */
  modelFingerprint?: string;
} & (
  | { placement: 'frame'; origin3857: Pt; axis3857: Pt }
  | { placement: 'stock-footprint'; footprint3857: Pt[]; rotationDeg: number }
);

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

const point = (value: unknown): Pt | null =>
  Array.isArray(value) && value.length >= 2 && Number.isFinite(value[0]) && Number.isFinite(value[1])
    ? [value[0], value[1]] : null;

function identityFor(house: Element, designId: string, kind: 'stock' | 'concept', modelFingerprint?: string): LockedHomeIdentity | undefined {
  const p = house.properties;
  if (p.housingDesignId !== designId || typeof p.housingAssetVersion !== 'string' || !p.housingAssetVersion ||
      typeof p.housingElevation !== 'string' || !p.housingElevation) return undefined;
  const rawMirror = homeMirrorValue(p);
  const mirror = rawMirror === 'none' || rawMirror === false ? 'none'
    : rawMirror === 'left-right' || rawMirror === 'x' || rawMirror === true ? 'left-right' : null;
  if (!mirror) return undefined;
  const asset = {
    assetVersion: p.housingAssetVersion,
    elevation: p.housingElevation,
    mirror,
    ...(modelFingerprint ? { modelFingerprint } : {}),
  } as const;
  if (kind === 'concept') {
    const origin3857 = point(p.homeOrigin), axis3857 = point(p.homeAxis);
    if (!origin3857 || !axis3857 || Math.hypot(axis3857[0] - origin3857[0], axis3857[1] - origin3857[1]) < 0.01) return undefined;
    return { ...asset, placement: 'frame', origin3857, axis3857 };
  }
  const footprint3857 = ring(house);
  if (!footprint3857?.every(p => point(p)) || typeof p.housingRotationDeg !== 'number' || !Number.isFinite(p.housingRotationDeg)) return undefined;
  return { ...asset, placement: 'stock-footprint', footprint3857, rotationDeg: p.housingRotationDeg };
}

// Ignore only reprojection/serialization noise. Direction is semantic, so do
// not compare the arbitrary length of the authored model's direction vector.
const LOCK_POSITION_TOL_FT = 0.01;
const LOCK_BEARING_TOL_DEG = 0.01;
const angleDiff = (a: number, b: number) => Math.abs((((a - b + 180) % 360) + 360) % 360 - 180);
const withoutClosure = (r: Pt[]) => {
  const start = r[0], end = r[r.length - 1];
  return start && end && start[0] === end[0] && start[1] === end[1] ? r.slice(0, -1) : r;
};

function samePlacement(a: LockedHomeIdentity, b: LockedHomeIdentity): boolean {
  if (a.placement === 'frame' && b.placement === 'frame') {
    if (![a.origin3857, b.origin3857, a.axis3857, b.axis3857].every(p => point(p))) return false;
    const frame = createGroundFrame(...a.origin3857);
    const angle = (origin: Pt, axis: Pt) => {
      const [x, y] = frame.toFeet(origin), [ax, ay] = frame.toFeet(axis);
      return Math.hypot(ax - x, ay - y) >= 0.01 ? Math.atan2(ay - y, ax - x) * 180 / Math.PI : NaN;
    };
    return frame.distanceFt(a.origin3857, b.origin3857) <= LOCK_POSITION_TOL_FT &&
      angleDiff(angle(a.origin3857, a.axis3857), angle(b.origin3857, b.axis3857)) <= LOCK_BEARING_TOL_DEG;
  }
  if (a.placement === 'stock-footprint' && b.placement === 'stock-footprint') {
    if (!Array.isArray(a.footprint3857) || !Array.isArray(b.footprint3857)) return false;
    const aa = withoutClosure(a.footprint3857), bb = withoutClosure(b.footprint3857);
    if (aa.length < 3 || aa.length !== bb.length || ![...aa, ...bb].every(p => point(p)) ||
        !(angleDiff(a.rotationDeg, b.rotationDeg) <= LOCK_BEARING_TOL_DEG)) return false;
    const frame = createGroundFrame(...aa[0]!);
    return bb.some((_, offset) => [1, -1].some(winding => aa.every((p, index) =>
      frame.distanceFt(p, bb[(offset + index * winding + bb.length) % bb.length]!) <= LOCK_POSITION_TOL_FT)));
  }
  return false;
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
  const fingerprint = house.properties.housingAssignmentModelFingerprint;
  const identity = identityFor(house, designId, kind, typeof fingerprint === 'string' ? fingerprint : undefined);
  return {
    kind, scope, designId,
    lotLabel: saved?.lotLabel ?? ground.lot.name ?? ground.lot.id,
    lotCentre: saved?.lotCentre ?? ground.centre,
    lotAreaSf: saved?.lotAreaSf ?? ground.areaSf,
    lock: house.properties?.housingAssignmentLocked === true,
    ...(identity ? { identity } : {}),
    ...(house.properties?.housingAssignmentIntent === 'verified' || house.properties?.housingAssignmentIntent === 'study' ? { intent: house.properties.housingAssignmentIntent as 'verified' | 'study' } : {}),
  };
}

/** Persist lock on the actual element and keep the pre-edit attached pad baseline. */
export function stampHomeAssignment(elements: Element[], houseId: string, source: Element[], lock: boolean, intent?: 'verified' | 'study'): Element[] {
  const house = source.find(e => e.id === houseId);
  const basis = house?.properties?.townhome ? assignmentFor(houseId, source, '', 'concept') : null;
  return elements.map(e => {
    if (e.id !== houseId) return e;
    const design = findAuthoredHome(e.properties.housingDesignId, e.properties.housingAssetVersion);
    const fingerprint = design && e.properties.housingAssetVersion === authoredHomeRevision(design)
      ? authoredHomeModelFingerprint(design) : undefined;
    return {
      ...e,
      properties: {
        ...e.properties,
        housingAssignmentLocked: lock,
        housingAssignmentIntent: intent,
        housingAssignmentModelFingerprint: fingerprint,
        ...(basis ? { housingAssignmentGround: { lotCentre: basis.lotCentre, lotAreaSf: basis.lotAreaSf, lotLabel: basis.lotLabel } } : {}),
      },
    };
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
    if (!id || p.housingPlacementStatus !== 'placed' || (p.housingAssignmentSource === 'starter' || p.housingAssignmentSource === 'preview' || p.housingAssignmentSource === 'recorded' || p.housingPlacementKind === 'recorded')) continue;
    const concept = HOME_DESIGNS.some(d => d.id === id);
    if (!concept && typeof p.lotId !== 'string') continue; // a stamp without a placement, not a choice
    const a = assignmentFor(h.id, elements, id, concept ? 'concept' : 'stock');
    if (a) out.push(a);
  }
  return out;
}

/** Migrate only an unambiguous, still-placed legacy lock from its saved drawing.
 *  Never manufacture identity from the current catalog or drop ledger-only conflicts. */
export function restoreHomeAssignments(elements: Element[], ledger?: readonly HomeAssignment[] | null): HomeAssignment[] {
  if (ledger == null) return assignmentsFromElements(elements);
  if (!ledger.some(a => a.lock && !a.identity)) return [...ledger];
  const placed = assignmentsFromElements(elements).filter(a => a.lock && a.identity);
  const matches = ledger.map(a => placed.filter(candidate => {
    const origin = point(a.lotCentre), other = point(candidate.lotCentre);
    if (!origin || !other || !Number.isFinite(a.lotAreaSf) || !Number.isFinite(candidate.lotAreaSf)) return false;
    return a.designId === candidate.designId &&
      (a.scope ?? 'detached') === (candidate.scope ?? 'detached') &&
      (!a.kind || a.kind === candidate.kind) && (!a.intent || a.intent === candidate.intent) &&
      a.lotLabel === candidate.lotLabel &&
      createGroundFrame(...origin).distanceFt(origin, other) <= LOCK_POSITION_TOL_FT &&
      a.lotAreaSf > 0 && Math.abs(a.lotAreaSf - candidate.lotAreaSf) <= 0.01;
  }));
  const claims = new Map<HomeAssignment, number>();
  // A candidate mentioned by any other ledger row is not an independent source.
  for (const list of matches) for (const candidate of list) claims.set(candidate, (claims.get(candidate) ?? 0) + 1);
  return ledger.map((a, i) => {
    const list = matches[i]!;
    const candidate = list[0];
    if (!a.lock || a.identity || list.length !== 1 || !candidate?.identity || claims.get(candidate) !== 1) return a;
    return { ...a, ...(candidate.kind && !a.kind ? { kind: candidate.kind } : {}), identity: candidate.identity };
  });
}

/** Put remembered choices back only when their geometric match is one-to-one. */
export function carryAssignments(assignments: HomeAssignment[], elements: Element[], setbacks: Setbacks, maxHeightFt?: number | null,
  siteBoundary?: Element['geometry'] | null, scope: 'attached' | 'detached' = 'detached', allowStock: (designId: string) => boolean = () => true,
  validateConcept?: (assignment: HomeAssignment, houseId: string, elements: Element[]) => string | null, mode?: 'recovery'): CarryResult {
  let els = elements;
  const kept: CarryResult['kept'] = [];
  const lost: CarryResult['lost'] = [];
  const next: HomeAssignment[] = [];
  const ground = (scope === 'attached' ? residentialHomes(elements).filter(h => h.properties.townhome) : detachedHouses(elements))
    .map(house => ({
      house, ground: groundFor(house, elements),
      original: mode === 'recovery' ? assignmentFor(house.id, elements, '', 'concept') : null,
    }));
  const matches = assignments.map(a => (a.scope ?? 'detached') !== scope ? [] : ground.filter(candidate => {
    // A reload targets the identical base. A concave lot's centre can lie outside its own ring,
    // and a townhome already placed on a pad can have a different footprint from that pad.
    if (mode === 'recovery') {
      const original = candidate.original;
      return !!original && a.lotAreaSf > 0 && a.lotAreaSf === original.lotAreaSf
        && a.lotCentre[0] === original.lotCentre[0] && a.lotCentre[1] === original.lotCentre[1];
    }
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
    const kind = a.kind ?? 'stock';
    // A soft choice may follow the catalogue on a re-solve. A reload must keep the chosen release.
    const preserveRevision = a.lock || (mode === 'recovery' && !!a.identity);
    const savedRevision = preserveRevision ? a.identity?.assetVersion : undefined;
    const authored = kind === 'concept' ? findAuthoredHome(a.designId, savedRevision) : undefined;
    const fingerprint = authored ? authoredHomeModelFingerprint(authored) : undefined;
    if (preserveRevision) {
      if (!a.identity) { fail('the locked home has no saved revision, variant and placement identity; choose it again to confirm the change'); return; }
      const choice = a.lock ? 'locked house' : 'saved house';
      const availableRevision = authored ? authoredHomeRevision(authored) : kind === 'stock' ? housingDesignById(a.designId)?.assetVersion : null;
      if (availableRevision !== a.identity.assetVersion) {
        const current = kind === 'concept' ? findAuthoredHome(a.designId) : undefined;
        const alternative = availableRevision ?? (current && authoredHomeRevision(current));
        fail(`the ${choice} requires saved model revision ${a.identity.assetVersion}; ${alternative ? `revision ${alternative} is not a substitute` : 'that revision is unavailable'}`);
        return;
      }
      if (a.identity.modelFingerprint && a.identity.modelFingerprint !== fingerprint) {
        fail(`the ${choice} model differs from the saved model fingerprint`);
        return;
      }
    }
    const validation = a.kind === 'concept' ? validateConcept?.(a, house.id, els) : null;
    if (validation) { fail(validation); return; }
    const res = a.kind === 'concept'
      ? (() => { const c = commitConcept(a.designId, house.id, els, siteBoundary, maxHeightFt, savedRevision); return c.ok ? { ok: true as const, elements: c.elements, lotLabel: target.ground?.lot.name ?? a.lotLabel } : c; })()
      : applyStockDesignToHouse({ designId: a.designId, houseId: house.id, elements: els, setbacks });
    if (!res.ok) { fail(res.reason); return; }
    if (a.lock && a.identity) {
      const placed = res.elements.find(e => e.id === house.id);
      const actual = placed && identityFor(placed, a.designId, kind, fingerprint);
      if (!actual || actual.assetVersion !== a.identity.assetVersion || actual.elevation !== a.identity.elevation || actual.mirror !== a.identity.mirror) {
        fail('the new solve cannot reproduce the locked house elevation or handing');
        return;
      }
      if (!samePlacement(a.identity, actual)) {
        fail('the new solve would move or rotate the locked house away from its saved placement');
        return;
      }
    }
    els = stampHomeAssignment(res.elements, house.id, elements, !!a.lock, a.intent);
    kept.push({ lotLabel: res.lotLabel, designId: a.designId });
    const again = assignmentFor(house.id, els, a.designId, a.kind ?? 'stock');
    if (again) next.push(again);
  });
  return { elements: els, kept, lost, next };
}
