import polygonClipping from 'polygon-clipping';
import { finishedWalkRings } from './walkGrading';
/**
 * The plan's own site quantities for the pro forma (owner, 12-08: asked whether the pro forma should itemize sitework
 * from the plan instead of a per-lot allowance, "Itemize from the plan"): paving, curb, sidewalk and the utilities
 * layout, all measured on the plan the 2D, the 3D, the Grading view and the Utilities view show. The engine prices them
 * (fn_site_cost behind p_plan.site_takeoff = 'plan'); storm drainage and street lights stay on its takeoff rules.
 */
import type { MassingData } from '../ui/massingData';
import { curbLength } from './curbLines';
import { accessAlongDrive, pathLengthFt } from './driveAccess';
import { serviceCorridors } from './serviceCorridor';
import { GRADED_KINDS, holesOfPolygon, type Grade } from './terrain';
import { utilitiesPlan, type UtilitiesPlan } from './utilitiesPlan';

const SQFT_PER_M2 = 10.7639;
const FT = 0.3048;
type P = [number, number];
const ringOf = (q: { polygon: number[][][] }): P[] => (q.polygon[0] ?? []).map(v => [v[0] ?? 0, v[1] ?? 0] as P);
const area = (r: P[]) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j]![0] * r[i]![1] - r[i]![0] * r[j]![1]; return Math.abs(a) / 2; };
const pathLength = (p: number[][]) => p.slice(1).reduce((t, q, i) => t + Math.hypot((q[0] ?? 0) - (p[i]![0] ?? 0), (q[1] ?? 0) - (p[i]![1] ?? 0)), 0);
/** The ground the model polygons take up, m², less what stands over it: polygons that overlap count once, and a hole
 *  (the island inside a loop street) is not part of its polygon. */
function groundArea(polygons: Array<{ polygon: number[][][] }>, over: Array<{ polygon: number[][][] }> = []): number {
  const shapes = (list: Array<{ polygon: number[][][] }>) => list.map(q => [ringOf(q), ...holesOfPolygon(q)]).filter(s => s[0]!.length >= 3);
  const net = (s: P[][]) => s.reduce((t, r, i) => t + (i ? -1 : 1) * area(r), 0);
  const drawn = shapes(polygons), cover = shapes(over);
  if (!drawn.length) return 0;
  try {
    const merged = polygonClipping.union(drawn[0]!, ...drawn.slice(1));
    return (cover.length ? polygonClipping.difference(merged, ...cover) : merged).reduce((t, s) => t + net(s), 0);
  } catch {
    // an outline the clipper cannot resolve: each polygon's own area, so the plan still gets a takeoff
    return drawn.reduce((t, s) => t + net(s), 0);
  }
}

export type SiteTakeoff = {
  pave_sf: number; curb_lf: number; sidewalk_sf: number;
  water_main_lf: number; water_service_lf: number; hydrants: number;
  sewer_main_lf: number; sewer_lateral_lf: number; manholes: number; conduit_lf: number;
  storm_pipe_lf: number; inlets: number; light_poles: number;
  /** the ground under the buildings and parking structures, SF, and the property line's length, ft: for the planting
   *  takeoff (not priced themselves) */
  footprint_sf?: number; perimeter_ft?: number;
  /** the Grading view's disturbed area, SF, when the earthwork is known: the grading permit fee is priced on it */
  disturbed_sf?: number;
  /** sod on the disturbed ground that is neither paved, walk nor building, SY; silt fence round the property, LF
   *  (owner, 12-09: sitework priced separately, so landscaping and erosion control are in the takeoff) */
  sod_sy?: number; silt_fence_lf?: number;
  /** water-quality bioretention media where the plan draws no pond, CY; the plan's pools (allowances, apartment plans) */
  bioretention_cy?: number; pools?: number;
};

/** A bioretention cell about this share of the impervious area it treats (the cost set's rule_bioretention_share), its
 *  media at the pond media depth (rule_pond_media_depth_ft, 2 ft). A water-quality allowance, not a detention design. */
export const BIORETENTION_SHARE = 0.05;
export const POND_MEDIA_DEPTH_FT = 2;

/** The parking lots and their aisles (an apartment plan's drives are its aisles; a house's driveway is not a lot). */
export const PARKING_KINDS = ['parking', 'parking-aisle', 'parking-bay', 'circulation', 'drive'];

/** Sod and silt fence from the disturbed area: what is not paved, walk or building is planted. */
export function plantingTakeoff(site: SiteTakeoff, disturbedSf: number, footprintSf: number, perimeterFt: number): Pick<SiteTakeoff, 'sod_sy' | 'silt_fence_lf'> {
  return { sod_sy: Math.round(Math.max(0, disturbedSf - site.pave_sf - site.sidewalk_sf - footprintSf) / 9), silt_fence_lf: Math.round(perimeterFt) };
}

/** Bioretention media for the impervious area (paving, walks and roofs) where the plan draws no pond, CY. */
export function bioretentionTakeoff(site: SiteTakeoff, footprintSf: number, pondDrawn: boolean): number {
  if (pondDrawn) return 0;
  return Math.round(((site.pave_sf + site.sidewalk_sf + footprintSf) * BIORETENTION_SHARE * POND_MEDIA_DEPTH_FT) / 27);
}

/** The homes the utilities serve: every house, every lot pad and every townhome, provisional ones included. A townhome
 *  with no design chosen is drawn as a pad like a house lot's, and was left out: a 32-townhome plan read "0 homes"
 *  (site audit 12-10, LIVE-5, TH-2). */
export function utilityHomes(data: MassingData, grade: Grade, label: (id: string) => string, unitsOf: (id: string) => number | null = () => null) {
  return data.polygons.filter(q => q.building && q.id && (!q.siteSurface || q.detached || q.townhome || /-pad-\d+$/.test(String(q.id))))
    .map(q => ({ id: String(q.id), label: label(String(q.id)), ring: ringOf(q), floorM: grade.pads.get(String(q.id)) ?? null, units: unitsOf(String(q.id)) }))
    .filter(h => h.ring.length >= 3);
}

/** The utilities layout of the graded plan. `frontage`: the property line along the public street (local metres), where an
 *  infill home's services reach the public mains when the map carries no street centreline. */
export function planUtilities(data: MassingData, grade: Grade, label: (id: string) => string = id => id, frontage: P[][] = [],
  /** an apartment building's dwellings, by building id: its services are sized on them (null for a house or townhome) */
  unitsOf: (id: string) => number | null = () => null): UtilitiesPlan | null {
  if (!data.terrain) return null;
  const profiles = grade.profiles ?? [];
  const existingStreets = [...(data.roads ?? []).map(r => r.path.map(p => [p[0] ?? 0, p[1] ?? 0] as P)), ...frontage].filter(l => l.length >= 2);
  // A plan with no designed street (a townhome plan: its alleys and streets are drawn as pavement, with no centreline)
  // still has somewhere for its mains: down the middle of that pavement, at the grading plan's heights, tied to the
  // public street. A street or alley taken from the map is there already and gets no new main.
  const corridors = profiles.length ? [] : serviceCorridors({
    paving: data.polygons.filter(q => !q.building && !q.mappedRoad && q.id && (q.mappedAlley || ['street', 'alley', 'road'].includes(q.kind ?? '')))
      .map(q => ({ id: String(q.id), shape: [ringOf(q), ...holesOfPolygon(q)], court: PARKING_KINDS.includes(q.kind ?? '') })).filter(q => q.shape[0]!.length >= 3),
    existing: existingStreets,
    buildings: data.polygons.filter(q => q.building).map(ringOf).filter(r => r.length >= 3),
    heightAt: (x, y) => grade.terrain.heightAt(x, y),
  });
  const homes = utilityHomes(data, grade, label, unitsOf);
  const singleLot = !profiles.length && !corridors.length && homes.length === 1
    && (data.lots?.length ?? 0) <= 1 && /^sfv1-pad-\d+$/.test(homes[0]!.id);
  // one-lot / infill with a drawn driveway to the public street: services follow that driveway (LIVE-8)
  const driveways = data.polygons
    .filter(q => !q.building && (q.kind === 'driveway' || q.kind === 'drive' || q.privateDrive) && !String(q.id ?? '').startsWith('illustration:'))
    .map(ringOf).filter(r => r.length >= 3);
  const accessPaths = (!profiles.length && homes.length >= 1 && driveways.length && existingStreets.length
    && !(singleLot && data.vehicleAccessBreak))
    ? homes.flatMap(h => {
      const a = accessAlongDrive({ home: h, driveways, existingStreets, frontage, drawnLengthOnly: singleLot });
      return a ? [{ home: a.home, path: a.path }] : [];
    })
    : [];
  const plan = utilitiesPlan({
    profiles,
    streets: data.polygons.filter(q => !q.building && ['street', 'alley', 'road'].includes(q.kind ?? '')).map(ringOf).filter(r => r.length >= 3),
    homes,
    zeroFt: data.terrain.zeroFt,
    ponds: data.polygons.filter(q => !q.building && (q.kind === 'pond' || q.stormwaterRole)).map(ringOf).filter(r => r.length >= 3),
    // Without a traced drive, a straight line to the nearest street can cross held land (0 Martingale Dr).
    // Do not turn that distance into three priced services. The normal unmeasured site allowance applies.
    existingStreets: singleLot && !accessPaths.length ? [] : existingStreets,
    parking: data.polygons.filter(q => !q.building && PARKING_KINDS.includes(q.kind ?? '')).map(ringOf).filter(r => r.length >= 3),
    ...(corridors.length ? { corridors } : {}),
    ...(accessPaths.length ? { accessPaths } : {}),
  });
  if (singleLot) plan.singleDriveFt = accessPaths[0] ? pathLengthFt(accessPaths[0].path) : null;
  return plan;
}

/** The plan's site quantities, in feet: paving area (streets, alleys, drives, parking, a townhome's garage apron), curb and
 *  gutter along the plan's curb lines, every walk drawn, and the utilities takeoff. Null only where the plan draws
 *  nothing for the utilities to follow or serve (no designed street, no alley or street to run a main in, no home that
 *  reaches a main): the pro forma then uses its per-lot allowance and says so. */
export function siteTakeoff(data: MassingData, grade: Grade, plan: UtilitiesPlan | null = planUtilities(data, grade)): SiteTakeoff | null {
  if (!plan || (!(grade.profiles?.length) && !plan.sewer.laterals.length && !plan.sewer.mains.length)) return null;
  // What stands over the ground: the buildings, and a parking structure's plate (the paved polygon the model lists in a
  // structure with the buildings on it). A garage's floor is the structure's own slab, and paving drawn under a building
  // is not laid on the site. Site audit 12-10 (owner: "They should all tie out together"), 1023 21st Ave N: the 74,798
  // sq ft podium garage plate, 61,211 sq ft of it under the apartments and the rest under the deck courtyard, was taken
  // off as site asphalt, and the bioretention counted that ground once as roof and again as paving.
  const inStructure = new Set((data.structures ?? []).flat());
  const paved = data.polygons.filter(q => !q.building && GRADED_KINDS.includes(q.kind ?? ''));
  const covered = data.polygons.filter(q => q.building || (inStructure.has(q.id ?? '') && paved.includes(q)));
  const footprintM2 = groundArea(covered);
  const perimeterM = data.parcelRing && data.parcelRing.length >= 3 ? data.parcelRing.reduce((t, p, i, r) => { const q = r[(i + 1) % r.length]!; return t + Math.hypot((q[0] ?? 0) - (p[0] ?? 0), (q[1] ?? 0) - (p[1] ?? 0)); }, 0) : 0;
  // A townhome's garage apron and the walk to its door are drawn with the home, not as plan polygons (site audit 12-10,
  // NUM-6: "the alley, guest stalls, walks and utilities are not taken off"). The apron is the home's driveway, so it is
  // paving, as a house lot's driveway is; the walk is a walk. Each is counted once where it laps the alley or another walk.
  const townhomes = new Set(data.polygons.filter(q => q.building && q.townhome && q.id).map(q => String(q.id)));
  const approach = (kind: 'apron' | 'walk') => townhomes.size
    ? (data.slabs ?? []).filter(s => s.approach?.kind === kind && townhomes.has(s.id)).map(s => ({ polygon: s.polygon })) : [];
  const aprons = approach('apron');
  // less the holes: the island inside a loop street is lawn (4701 Bowfield: 106,101 SF taken off as paving)
  const open = paved.filter(q => !covered.includes(q));
  const paveM2 = groundArea([...open, ...aprons], covered);
  // the curb the 3D draws, foot for foot (owner, 12-10: "The streets need to have curbs/gutters"): it was two per public
  // street centre line, so an apartment plan's drives and parking courts were priced with 0 ft of curb
  const curbM = curbLength(data.curbs);
  const finished = grade.finishedWalks ?? [];
  const finishedIds = new Set(finished.map(w => w.id));
  const managedEntries = new Set(grade.entries?.map(e => e.id) ?? []);
  const exact = finished.map(finishedWalkRings);
  // Landings can overlap at their receiving sidewalk. Union the modeled deck footprints
  // so the tie-in is not bought twice. Legacy ribbons that remain rendered still carry area.
  const union = exact[0] ? polygonClipping.union(exact[0], ...exact.slice(1)) : [];
  const gradedWalkM2 = union.reduce((total, poly) => total + poly.reduce((s, r, i) => s + (i ? -1 : 1) * area(r), 0), 0);
  const doorWalkM2 = groundArea(approach('walk'), [...covered, ...open, ...aprons, ...exact.map(rings => ({ polygon: rings }))]);
  const walkM2 = gradedWalkM2 + doorWalkM2 + (data.walks ?? [])
    .filter(w => !w.strip && !finishedIds.has(w.id ?? '') && !(finished.length && managedEntries.has(String(w.id).replace(/:\d+$/, ''))))
    .reduce((t, w) => t + pathLength(w.path) * w.widthM, 0);
  const q = plan.quantities;
  return {
    pave_sf: Math.round(paveM2 * SQFT_PER_M2), curb_lf: Math.round(curbM / FT), sidewalk_sf: Math.round(walkM2 * SQFT_PER_M2),
    water_main_lf: q.waterMainLf, water_service_lf: q.waterServiceLf, hydrants: q.hydrants,
    sewer_main_lf: q.sewerMainLf, sewer_lateral_lf: q.sewerLateralLf, manholes: q.manholes, conduit_lf: q.conduitLf,
    storm_pipe_lf: q.stormPipeLf, inlets: q.inlets, light_poles: q.lights,
    footprint_sf: Math.round(footprintM2 * SQFT_PER_M2), perimeter_ft: Math.round(perimeterM / FT),
    bioretention_cy: bioretentionTakeoff({ pave_sf: Math.round(paveM2 * SQFT_PER_M2), sidewalk_sf: Math.round(walkM2 * SQFT_PER_M2) } as SiteTakeoff, footprintM2 * SQFT_PER_M2,
      data.polygons.some(q => !q.building && (q.kind === 'pond' || !!q.stormwaterRole))),
  };
}
