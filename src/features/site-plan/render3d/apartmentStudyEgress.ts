import { measureStraightHall } from '../code/apartmentEgressGeometry';
import { screenCommonCorridor } from '../code/apartmentCorridor';
import {
  exitAccessTravelLimits,
  measureCorridorExitTravel,
  sprinklerForApartmentHomes,
  type CorridorTravelMeasure,
  type ExitAccessTravelLimits,
} from '../code/apartmentExitTravel';
import type { StudyPlate } from './unitStudy';
import type { Pt } from '../scene/frame';

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function stairApproachesOnHall(plate: StudyPlate): Pt[] {
  const half = plate.corridorFt / 2;
  return plate.cores.flatMap((ring, i) => {
    if (plate.coreKinds[i] !== 'stair' || ring.length < 2) return [];
    const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length;
    const cy = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    // Nearest corridor projection of the core centre — same station the floorplate
    // raise loop measures, so the stack panel and stair add agree. (A face
    // midpoint can latch onto the wrong bar at a U junction and overstate travel.)
    let best: { at: Pt; d: number } | null = null;
    for (const [a, b] of plate.corridors) {
      const len = dist(a, b);
      if (len < 1) continue;
      const t = Math.max(
        0,
        Math.min(1, ((cx - a[0]) * (b[0] - a[0]) + (cy - a[1]) * (b[1] - a[1])) / (len * len)),
      );
      const at: Pt = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const d = dist([cx, cy], at);
      if (!best || d < best.d) best = { at, d };
    }
    if (best && best.d <= 20) return [best.at];
    // Fallback: a face midpoint on the corridor; else the ring centroid.
    for (const [a, b] of plate.corridors) {
      const len = dist(a, b);
      if (len < 1) continue;
      const v: Pt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      const n: Pt = [-v[1], v[0]];
      const along = (p: Pt) => (p[0] - a[0]) * v[0] + (p[1] - a[1]) * v[1];
      const across = (p: Pt) => (p[0] - a[0]) * n[0] + (p[1] - a[1]) * n[1];
      for (let j = 0; j < ring.length; j++) {
        const p = ring[j]!, q = ring[(j + 1) % ring.length]!;
        if (dist(p, q) <= 1) continue;
        if (Math.abs(Math.abs(across(p)) - half) > 0.2 || Math.abs(Math.abs(across(q)) - half) > 0.2) continue;
        if (Math.sign(across(p)) !== Math.sign(across(q))) continue;
        if (along(p) < -0.2 || along(p) > len + 0.2 || along(q) < -0.2 || along(q) > len + 0.2) continue;
        return [[(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] as Pt];
      }
    }
    return [[cx, cy] as Pt];
  });
}

function unitDoorPoints(plate: StudyPlate): Pt[] {
  const fitted = plate.units.flatMap(u =>
    u.fit && u.roomToFloor ? [u.roomToFloor(u.fit.entry)] : [],
  );
  if (fitted.length) return fitted;
  // Concept plate without fitted doors: use the unit centre as a hall approach proxy.
  return plate.units.map(u => {
    const cx = u.ring.reduce((s, p) => s + p[0], 0) / Math.max(1, u.ring.length);
    const cy = u.ring.reduce((s, p) => s + p[1], 0) / Math.max(1, u.ring.length);
    return [cx, cy] as Pt;
  });
}

export interface ApartmentStudyEgress {
  nominalWidthFt: number;
  connectedDoors: number;
  separationFt: number | null;
  endBranchesFt: number[] | null;
  longestDoorToStairReservationFt: number | null;
  clearance: ReturnType<typeof screenCommonCorridor>;
  pending: string[];
  /** Network travel against IBC Table 1017.2 (MF-6). Null when the plate has no corridors. */
  networkTravel: CorridorTravelMeasure | null;
  limits: ExitAccessTravelLimits;
  /** Homes this typical plate lost to stairs added for travel (from computeFloorplate). */
  homesCostOnPlate: number | null;
  stairsPlaced: number;
  minExitStairs: number | null;
}

/** Read the generated geometry, never fill evidence gaps with a code default. */
export function apartmentStudyEgress(plate: StudyPlate): ApartmentStudyEgress | null {
  if (!plate.corridors.length || !plate.footprint[0]?.[0]) return null;

  const homes = plate.units.length;
  const limits = plate.exitTravel?.limits
    ?? exitAccessTravelLimits(sprinklerForApartmentHomes(Math.max(homes, 3)));
  const unitDoors = unitDoorPoints(plate);
  const approaches = stairApproachesOnHall(plate);
  // Prefer the floorplate raise-loop measure when present so the stack panel and
  // stair density agree (junction rings can project onto the wrong bar).
  const networkTravel = plate.exitTravel?.measure
    ?? measureCorridorExitTravel({
      corridors: plate.corridors,
      unitDoors,
      stairApproaches: approaches,
      limits,
    });

  const clearance = screenCommonCorridor({
    id: 'common hall',
    occupantsServed: null,
    narrowestFinishedClearIn: null,
    qualifiesForReducedEgressCapacity: null,
    doorSwings: null,
    accessibleRouteGeometry: null,
  });
  const pending = [
    'Actual stair doors, stairs and landings',
    'Exit discharge to public way',
    'Complete in-unit travel, route capacity and accessible clearances',
  ];

  const stairsPlaced = plate.coreKinds.filter(k => k === 'stair').length;
  const base = {
    clearance,
    pending,
    networkTravel,
    limits,
    homesCostOnPlate: plate.exitTravel?.homesCostOnPlate ?? null,
    stairsPlaced,
    minExitStairs: plate.exitTravel?.minExitStairs ?? null,
  };

  // Keep the straight-hall evidence when there is exactly one corridor.
  if (plate.corridors.length === 1) {
    const measured = measureStraightHall({
      footprint: plate.footprint.flat(2),
      hall: plate.corridors[0]!,
      nominalWidthFt: plate.corridorFt,
      stairReservations: plate.cores.filter((_, i) => plate.coreKinds[i] === 'stair'),
      unitDoors,
    });
    if (measured) {
      return {
        ...measured,
        ...base,
        longestDoorToStairReservationFt:
          networkTravel?.worstTravelFt ?? measured.longestDoorToStairReservationFt,
        endBranchesFt: networkTravel?.deadEndsFt.length
          ? networkTravel.deadEndsFt
          : measured.endBranchesFt,
      };
    }
  }

  // Multi-corridor (podium U / ring): network measurement only.
  if (!networkTravel) return null;
  const stairPts = approaches;
  const separationFt = stairPts.length === 2 ? dist(stairPts[0]!, stairPts[1]!) : null;
  return {
    nominalWidthFt: plate.corridorFt,
    connectedDoors: networkTravel.connectedDoors,
    separationFt,
    endBranchesFt: networkTravel.deadEndsFt.length ? networkTravel.deadEndsFt : null,
    longestDoorToStairReservationFt: networkTravel.worstTravelFt,
    ...base,
  };
}
