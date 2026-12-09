import type { RoutePoint } from '../code/egressNetwork';
import type { Pt } from '../scene/frame';
import type { compactApartmentRecoveryStudy } from './compactApartmentStudy';
import type { meharryGradedDischarge } from './meharryGradedDischarge';
import type { modelSiteDischarge } from './siteDischargeStudy';

type Recovery = NonNullable<ReturnType<typeof compactApartmentRecoveryStudy>>;
type Site = NonNullable<ReturnType<typeof modelSiteDischarge>>;
type Design = NonNullable<ReturnType<typeof meharryGradedDischarge>>;

const distance = (a: RoutePoint, b: RoutePoint) =>
  Math.hypot(a[0] - b[0], a[1] - b[1], (a[2] ?? 0) - (b[2] ?? 0));

function sharedApproachFt(a: readonly RoutePoint[], b: readonly RoutePoint[]) {
  let ft = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (distance(a[i]!, b[i]!) > .001) break;
    if (i > 0) ft += distance(a[i - 1]!, a[i]!);
  }
  return ft;
}

/** Read-only ledger for the alternate mix. Measurements do not substitute for
 * unstated sprinkler, capacity, finished width, swing, or accessibility design. */
export function auditMeharryModeledEgress(recovery: Recovery, site: Site | null, design: Design | null) {
  const target = recovery.study.target;
  const levels = recovery.study.floors.map((plate, i) => {
    const draft = recovery.study.doorRoutes[i];
    const checked = draft?.checkUnitTravel();
    const rooms = new Map(checked?.interior.map(r => [r.id, r.route]));
    const doorPaths = new Map(draft?.routes.map(r => [r.unitId, r.paths]));
    const units = (draft?.unitDoors ?? []).map(d => {
      const interior = rooms.get(d.id);
      const paths = doorPaths.get(d.id) ?? [];
      const bothStairs = paths.length === 2 && new Set(paths.map(p => p.target)).size === 2;
      const interiorFt = interior?.samples.length && interior.unrouted === 0 ? interior.longest?.distanceFt ?? null : null;
      const travelFt = interiorFt == null || !paths.length ? null : interiorFt + Math.min(...paths.map(p => p.distanceFt));
      const commonPathFt = bothStairs && interiorFt != null ? interiorFt + sharedApproachFt(paths[0]!.points, paths[1]!.points) : null;
      return { id: d.id, openingFt: distance(d.doorEnds[0], d.doorEnds[1]), interiorFt, travelFt, commonPathFt, bothStairs };
    });
    const stairs = draft?.stairDoors ?? [];
    const points: Pt[] = plate.footprint.flat(2);
    const diagonalFt = points.reduce((m, p) => Math.max(m, ...points.map(q => distance(p, q))), 0);
    const separationFt = stairs.length === 2 ? distance(stairs[0]!.door, stairs[1]!.door) : null;
    return {
      floor: i + 1, drawnUnits: plate.units.length, units, nominalHallFt: plate.corridorFt,
      hallBranchesFt: draft?.hallEndBranchesFt ?? null, diagonalFt, separationFt,
      stairs: stairs.map(s => ({ door: s.door, trialWidthFt: s.dimensions.clearWidthFt, trialLandingFt: s.dimensions.landingFt })),
      issues: draft?.issues ?? ['No floor route draft'],
    };
  });
  const units = levels.flatMap(f => f.units);
  const allEntries = units.length === target && new Set(units.map(u => u.id)).size === target;
  const exits = (site?.routes ?? []).map(r => ({
    id: r.id,
    baseline: r.walkingSurfaceScreen,
    proposed: design?.routes.find(departure => departure.id === r.id) ?? null,
  }));
  const pending = [
    'Finished corridor and door clearances, swing conflicts, headroom and occupant-load basis',
    'Sprinkler and occupancy assumptions for common path, travel, remoteness and corridor dead ends',
    'Continuous rated stair geometry and accessible routes between stories',
    'Designed crossing, threshold and surface grade transitions, and both continuous sidewalk connections',
  ];
  return {
    target, allEntries, levels, exits, pending,
    withInteriorTrace: units.filter(u => u.interiorFt != null).length,
    withBothStairs: units.filter(u => u.bothStairs).length,
    // Existing evidence has no complete accessible or protected discharge
    // graph. It must never promote a candidate on access centerlines alone.
    fullPassCount: 0,
  };
}
