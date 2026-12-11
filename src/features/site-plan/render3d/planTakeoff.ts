/**
 * The quantities the pro forma is sent, measured on the plan's own grading (owner, 12-10: "The grading plan ... should
 * drive the sitework cost in the financials"): retaining-wall face, cut and fill, and the site takeoff (paving, curb,
 * walks, utilities, disturbed area, planting). One reading for the workspace and for the tie-out tests (NUM-12), so a
 * quantity cannot change for pricing alone.
 */
import type { SceneBuilding } from '../scene/types';
import type { MassingData } from '../ui/massingData';
import { disturbedForPricing, gradedEarthworkOnSite } from './gradingReport';
import { plantingTakeoff, planUtilities, siteTakeoff, type SiteTakeoff } from './siteTakeoff';
import { retainingWallTakeoff, type Grade } from './terrain';

export interface PlanTakeoff {
  face_sf: number;
  length_ft: number;
  earthwork_cy?: number;
  cut_cy?: number;
  fill_cy?: number;
  site?: SiteTakeoff | null;
}

type TakeoffBuilding = Pick<SceneBuilding, 'id' | 'use' | 'units' | 'pool'>;

/** `frontage`: the property line along the public street, in the model's local metres (planUtilities). `quantities` is
 *  null when the plan has no walls, no earth moved and no site takeoff. */
export function planTakeoff(data: MassingData, grade: Grade | null | undefined, buildings: ReadonlyArray<TakeoffBuilding>, frontage: Array<Array<[number, number]>>) {
  const walls = retainingWallTakeoff(grade?.walls);
  const earth = grade && data.terrain ? gradedEarthworkOnSite(data.terrain, grade.terrain, data.polygons, grade, data.parcelRing) : null;
  // cut and fill go separately: the pro forma prices the cut as excavation and the net import as borrow (owner, 12-08)
  const moved = earth ? Math.max(earth.cutCy, earth.fillCy) : 0;
  // the plan's own site quantities: the pro forma itemizes sitework from them (owner, 12-08: "Itemize from the plan")
  const utilities = grade ? planUtilities(data, grade, undefined, frontage, (id: string) => buildings.find(b => b.id === id && b.use === 'apartments')?.units?.value ?? null) : null;
  const siteQ = grade ? siteTakeoff(data, grade, utilities) : null;
  // the disturbed area of the same earthwork takeoff: the grading permit fee is priced on the part on the property and
  // in the street right-of-way the plan builds in, and the sod on the part on the property. Ground graded past the line
  // is a defect the Grading view reports, not a quantity to buy (site audit 12-10, GP-3: 1023 21st Ave N priced 202,554
  // sq ft on a 125,453 sq ft site)
  const disturbed = earth ? disturbedForPricing(earth) : null;
  const disturbedSf = disturbed ? disturbed.permitSf : null;
  // sod on the planted part of the disturbed ground, silt fence round the property (sitework priced separately)
  // the plan's pools (an apartment plan's pool allowance)
  const pools = new Set(buildings.flatMap(b => (b.pool?.status === 'included' ? [b.pool.id] : []))).size;
  const site = siteQ && disturbedSf != null ? { ...siteQ, disturbed_sf: disturbedSf, ...plantingTakeoff(siteQ, disturbed.plantedSf, siteQ.footprint_sf ?? 0, siteQ.perimeter_ft ?? 0), pools } : siteQ;
  const quantities: PlanTakeoff | null = walls.face_sf > 0 || moved > 0 || site
    ? { face_sf: walls.face_sf, length_ft: walls.length_ft,
        ...(moved > 0 && earth ? { earthwork_cy: moved, cut_cy: earth.cutCy, fill_cy: earth.fillCy } : {}), ...(site ? { site } : {}) }
    : null;
  return { walls, earth, moved, utilities, site, quantities };
}