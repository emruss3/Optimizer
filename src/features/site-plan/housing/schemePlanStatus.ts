/**
 * Catalogue match ≠ selected placement (Bowfield audit: 31/31 matches, 0 placements).
 * Stable lot IDs preferred over pad index for assignments.
 */
import type { Element } from '../../../engine/types';
import { detachedHouses, parentLotOf } from './eligibility';
import { residentialHomes } from './placement';
import { homeStateOf, homeStateSummary, homeStateText, placementStateFromHouse, type HomeState, type PlacementState } from './planStates';
import { HOME_DESIGNS } from './originalDesigns';
import { placedHome } from '../scene/homeRenderIdentity';
import { housingDesignById } from './catalogue';

export interface LotPlanStatus {
  /** Stable lot key: lotId property, else house id — never array index alone. */
  lotKey: string;
  houseId: string;
  lotLabel: string;
  /** Engine catalogue match by size/bedrooms (housePlan / floorplanId without a placed design). */
  catalogueMatch: boolean;
  matchPlan: string | null;
  placement: PlacementState;
  /** Empty, Suggested, Chosen or Locked: the one word every screen uses for the lot's home. */
  state: HomeState;
  /** The state as printed, with its note where it has one ("Chosen · on the recorded plan"). */
  stateText: string;
  selectedDesignId: string | null;
  selectedDesignName: string | null;
}

export interface SchemePlanCounts {
  lots: number;
  catalogueMatches: number;
  selectedPlacements: number;
  provisionalPads: number;
  recordedIllustrative: number;
  rows: LotPlanStatus[];
}

function lotKeyOf(house: Element, elements: Element[]): string {
  const lotId = house.properties?.lotId;
  if (typeof lotId === 'string' && lotId.length) return lotId;
  const lot = parentLotOf(house, elements);
  if (lot?.id) return lot.id;
  return house.id;
}

function isSelectedPlacement(p: Record<string, unknown>): boolean {
  return (
    typeof p.housingDesignId === 'string' &&
    (p.housingPlacementStatus === 'placed' ||
      p.housingPlacementStatus === 'schematic' ||
      p.housingAssignmentSource === 'recorded' ||
      p.housingAssignmentSource === 'starter' ||
      p.housingAssignmentSource === 'manual')
  );
}

/** Per-lot match vs placement for an SF scheme (or Lanes reference block). */
export function schemePlanStatus(elements: Element[]): SchemePlanCounts {
  const houses = residentialHomes(elements);
  const rows: LotPlanStatus[] = houses.map((h) => {
    const p = (h.properties ?? {}) as Record<string, unknown>;
    const placement = placementStateFromHouse(p);
    const selected = isSelectedPlacement(p);
    const designId = typeof p.housingDesignId === 'string' ? p.housingDesignId : null;
    // the release on the lot, by id and revision: its name is the one the schedule, 3D and pricing use (placedHome)
    const concept = placedHome(p);
    const stock = designId && !concept ? housingDesignById(designId) : undefined;
    const matchPlan =
      typeof p.housePlan === 'string'
        ? p.housePlan
        : typeof p.floorplanId === 'string'
          ? p.floorplanId
          : null;
    const catalogueMatch = selected || matchPlan != null;
    return {
      lotKey: lotKeyOf(h, elements),
      houseId: h.id,
      lotLabel: parentLotOf(h, elements)?.name ?? h.name ?? h.id,
      catalogueMatch,
      matchPlan: selected ? (concept?.name ?? stock?.planNumber ?? matchPlan) : matchPlan,
      placement,
      state: homeStateOf(p),
      stateText: homeStateText(p),
      selectedDesignId: selected ? designId : null,
      selectedDesignName: selected
        ? (concept?.name ?? stock?.planNumber ?? (typeof p.housePlan === 'string' ? p.housePlan : null))
        : null,
    };
  });
  return {
    lots: rows.length,
    catalogueMatches: rows.filter((r) => r.catalogueMatch).length,
    selectedPlacements: rows.filter((r) => r.selectedDesignId != null && r.placement !== 'pad').length,
    provisionalPads: rows.filter((r) => r.placement === 'pad').length,
    recordedIllustrative: rows.filter((r) => r.placement === 'recorded').length,
    rows,
  };
}

export interface BatchProposalRow {
  lotKey: string;
  houseId: string;
  lotLabel: string;
  proposedDesignId: string;
  proposedLabel: string;
  source: 'engine-match' | 'recorded-type' | 'eligible-stock';
  note: string;
}

export function proposeBatchFromMatches(
  elements: Element[],
  opts?: {
    recordedTypeDesigns?: Record<string, string>;
    stockByHouse?: Map<string, { designId: string; planNumber: string }>;
  },
): BatchProposalRow[] {
  const status = schemePlanStatus(elements);
  const out: BatchProposalRow[] = [];
  for (const row of status.rows) {
    if (row.selectedDesignId) continue;
    const house = elements.find((e) => e.id === row.houseId);
    const recordedType = house?.properties?.recordedType;
    const typeKey = typeof recordedType === 'string' ? recordedType : null;
    const typed = typeKey && opts?.recordedTypeDesigns?.[typeKey];
    if (typed) {
      const standIn = !['B', 'E', 'F'].includes(typeKey!);
      out.push({
        lotKey: row.lotKey,
        houseId: row.houseId,
        lotLabel: row.lotLabel,
        proposedDesignId: typed,
        proposedLabel: HOME_DESIGNS.find((d) => d.id === typed)?.name ?? typed,
        source: 'recorded-type',
        note: standIn
          ? `Stand-in for recorded type ${typeKey} (no catalogue sheet)`
          : `Recorded type ${typeKey} → catalogue study (illustrative until fit recheck)`,
      });
      continue;
    }
    const stock = opts?.stockByHouse?.get(row.houseId);
    if (stock) {
      out.push({
        lotKey: row.lotKey,
        houseId: row.houseId,
        lotLabel: row.lotLabel,
        proposedDesignId: stock.designId,
        proposedLabel: stock.planNumber,
        source: 'eligible-stock',
        note: 'Eligible stock fit on this lot — propose for review, not auto-applied',
      });
      continue;
    }
    if (row.catalogueMatch && row.matchPlan) {
      out.push({
        lotKey: row.lotKey,
        houseId: row.houseId,
        lotLabel: row.lotLabel,
        proposedDesignId: row.matchPlan,
        proposedLabel: HOME_DESIGNS.find(d => d.id === row.matchPlan)?.name ?? row.matchPlan,
        source: 'engine-match',
        note: 'Engine catalogue match by size/bedrooms — not a placed home until Apply',
      });
    }
  }
  return out;
}

/** The plan's homes by state, in the four words every screen uses. It read "42 of 43 lots have a catalogue match · 38
 *  selected placements · 5 provisional pads" (owner, 12-10: "it feels very clunky"). */
export function matchPlacementSummary(counts: SchemePlanCounts): string {
  return homeStateSummary(counts.rows.map(r => r.state));
}

export function detachedLotKeys(elements: Element[]): string[] {
  return detachedHouses(elements).map((h) => lotKeyOf(h, elements));
}
