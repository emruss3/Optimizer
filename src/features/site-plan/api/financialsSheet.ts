/**
 * The plan as the pro forma reads it: the homes, floor area, stalls and site quantities on the sheet, in the shape
 * `financialsPlan` turns into the pricing request and the workbook's inputs start from. One builder for the workspace
 * and for the tie-out tests (NUM-12), so a figure cannot change for pricing alone.
 */
import type { Element, SiteMetrics } from '../../../engine/types';
import { housePricingTakeoff } from '../housing/pricingTakeoff';
import type { PlanTakeoff } from '../render3d/planTakeoff';
import { productOf } from './planFeedback';
import type { SfV1Summary } from './sfV1Plan';
import type { ThV3Summary } from './thV3Plan';

export interface FinancialsSheetInput {
  elements: Element[];
  metrics: Pick<SiteMetrics, 'totalUnits' | 'totalBuiltSF' | 'stallsProvided' | 'garageLevelStalls'> | null | undefined;
  /** the subdivision summary, when its lots are on the sheet */
  sfV1Summary: SfV1Summary | null;
  /** the townhome summary, when its homes are on the sheet */
  thV3Summary: ThV3Summary | null;
  /** townhome geometry is on the sheet, with or without a summary */
  townhomeGeometryOnSheet: boolean;
  lineage: { floors?: number | null; generatorVersion?: string | null } | null | undefined;
  /** the parcel's mapped acreage, for a lot of record carrying one drawn house */
  mappedAcres: number | null;
  /** the takeoff measured on this plan's grading, or null when it was measured on another revision */
  takeoff: PlanTakeoff | null;
}

export function financialsSheetOf({ elements, metrics, sfV1Summary, thV3Summary, townhomeGeometryOnSheet, lineage, mappedAcres, takeoff }: FinancialsSheetInput) {
  // retaining walls and earthwork measured from the plan's own grading
  const walls = takeoff
    ? { ...(takeoff.face_sf > 0 ? { retainingWallSf: takeoff.face_sf, retainingWallLf: takeoff.length_ft } : {}),
        ...(takeoff.earthwork_cy ? { earthworkCy: takeoff.earthwork_cy } : {}),
        ...(takeoff.cut_cy != null && takeoff.fill_cy != null ? { earthworkCutCy: takeoff.cut_cy, earthworkFillCy: takeoff.fill_cy } : {}),
        ...(takeoff.site ? { siteTakeoff: takeoff.site } : {}) }
    : {};
  if (sfV1Summary) return { kind: 'sf' as const, units: sfV1Summary.lots, siteAcres: sfV1Summary.siteAcres, streetFt: sfV1Summary.streetFt, houseInventory: housePricingTakeoff(elements, sfV1Summary.lots), ...(sfV1Summary.earthworkCy ? { earthworkCy: sfV1Summary.earthworkCy } : {}), ...walls };
  if (thV3Summary) return { kind: 'th' as const, units: thV3Summary.homes, siteAcres: thV3Summary.siteAcres, streetFt: thV3Summary.streetFt, unitWidthFt: thV3Summary.unitWFt, houseInventory: housePricingTakeoff(elements, thV3Summary.homes), ...walls };
  // A lot of record can carry one drawn house without a subdivision lot.
  // Its seed reports gross floor area, not conditioned SF for for-sale pricing.
  if (elements.some(e => e.id.startsWith('sfseed-bldg-') && e.type === 'building' && e.properties.singleFamilyHouse === true)) {
    return { kind: 'sf' as const, units: 1, siteAcres: mappedAcres, houseInventory: housePricingTakeoff(elements, 1), ...walls };
  }
  if (townhomeGeometryOnSheet || productOf(lineage?.generatorVersion) === 'townhome') return null;
  if (metrics?.totalUnits && metrics.totalBuiltSF) return { kind: 'mf' as const, units: metrics.totalUnits, gsf: metrics.totalBuiltSF, stories: lineage?.floors ?? null, stalls: metrics.stallsProvided ?? null, ...(metrics.garageLevelStalls?.length ? { garageLevels: metrics.garageLevelStalls.map(l => ({ label: l.label, drawn: l.drawn, sqFt: l.sqFt ?? null })) } : {}), generatorVersion: lineage?.generatorVersion ?? null, ...walls };
  return null;
}
