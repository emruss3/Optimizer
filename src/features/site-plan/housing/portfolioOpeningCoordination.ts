import type { StudyFloor, StudyOpening, StudyRoom } from './portfolioFloorPlans';
import { planWalls, type PlanWall } from './portfolioMeasurement';
import { portfolioPartitions } from './portfolioPartitions';

const TOL = .08;

/** A scheduled opening belongs to the room against the interior face of its
 * exterior wall. A window crossing a real partition is not a room match. */
function containsAtInteriorFace(opening: StudyOpening, wall: PlanWall, [, [left, front, right, rear]]: StudyRoom) {
  const coordinate = wall.side === 'front' ? front : wall.side === 'rear' ? rear :
    wall.side === 'left' ? left : right;
  const [lo, hi] = wall.axis === 'x' ? [left, right] : [front, rear];
  return Math.abs(coordinate - wall.at) <= TOL && opening.x1 >= lo - TOL && opening.x2 <= hi + TOL;
}

function findWall(opening: StudyOpening, walls: readonly PlanWall[]) {
  return walls.find(w => w.axis === (opening.axis ?? 'x') && Math.abs(w.at - opening.y) <= TOL &&
    w.start <= opening.x1 + TOL && w.end >= opening.x2 - TOL);
}

export function portfolioOpeningCoordination(floor: StudyFloor) {
  const walls = planWalls(floor.shell, floor.porch);
  const connections = portfolioPartitions(floor).filter(p => p.kind === 'open').map(p => p.rooms);
  const assigned = [
    ...floor.openings.filter(o => o.kind !== 'proposed').map(opening => {
      const wall = findWall(opening, walls);
      const owners = wall ? floor.rooms.filter(room => containsAtInteriorFace(opening, wall, room)) : [];
      const room = owners[0];
      const valid = owners.length === 1 && room &&
        (opening.kind === 'garage' ? room[2] === 'garage' : opening.kind !== 'entry' || room[2] !== 'garage');
      return {opening, side: wall?.side, room: valid ? room[0] : undefined};
    }),
    ...(floor.accessory ?? []).flatMap(garage => garage.openings.filter(o => o.kind !== 'proposed').map(opening => {
      const wall = findWall(opening, planWalls([garage.box]));
      return {opening, side: wall?.side, room: wall ? garage.label : undefined};
    })),
  ];
  const glazed = assigned.filter(a => a.room && (a.opening.kind === 'window' || a.opening.motion === 'slide'));
  const directLight = new Set(glazed.map(a => a.room));
  const sharedLight = new Set(directLight);
  // Only an intentionally open partition shares a window. A closed door or
  // a cased hall connector does not turn an interior bedroom into a lit room.
  for (let i=0; i<connections.length; i++) for (const [a,b] of connections) {
    if (sharedLight.has(a) || sharedLight.has(b)) { sharedLight.add(a); sharedLight.add(b); }
  }
  const bedrooms = floor.rooms.filter(([, ,kind]) => kind === 'sleep').map(([name]) => name);
  return {
    assigned,
    bedroomsWithoutWindow: bedrooms.filter(name => !directLight.has(name)),
    occupiedZonesWithoutGlazing: floor.rooms.filter(([, ,kind]) => kind === 'day')
      .map(([name]) => name).filter(name => !sharedLight.has(name)),
    bedroomCount: bedrooms.length,
  };
}
