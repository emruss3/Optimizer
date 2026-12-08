import type { Box, StudyFloor, StudyRoom } from './portfolioFloorPlans';

export type PartitionRun = { horizontal: boolean; fixed: number; lo: number; hi: number };
export type PlanPartition = {
  rooms: readonly [string, string];
  edge: PartitionRun;
  kind: 'wall' | 'door' | 'cased' | 'open';
  walls: PartitionRun[];
  opening?: PartitionRun;
  /** The room on the lower-coordinate side of the partition receives the swing. */
  swingBefore?: boolean;
};

const near = (a: number, b: number) => Math.abs(a - b) < .011;
const eps = .011;

function commonBoundary(a: Box, b: Box): PartitionRun | null {
  const [x, y, X, Y] = a;
  const [u, v, U, V] = b;
  if (near(Y, v) || near(y, V)) {
    const lo = Math.max(x, u), hi = Math.min(X, U);
    if (hi-lo > eps) return { horizontal: true, fixed: near(Y,v) ? Y : y, lo, hi };
  }
  if (near(X, u) || near(x, U)) {
    const lo = Math.max(y, v), hi = Math.min(Y, V);
    if (hi-lo > eps) return { horizontal: false, fixed: near(X,u) ? X : x, lo, hi };
  }
  return null;
}

/** A common boundary must be long enough for a door and two jambs to be a room link. */
export function sharedEdge(a: Box, b: Box): PartitionRun | null {
  const edge = commonBoundary(a,b);
  return edge && edge.hi-edge.lo > 3.25 ? edge : null;
}

const key = (a: string, b: string) => JSON.stringify([a,b].sort());
const privateRoom = (room: StudyRoom) => room[2] === 'sleep' || room[2] === 'service' || room[2] === 'garage';

/** Activity-zone rectangles locate room labels and dimensions. They are not walls.
 * Emit only physical wall runs between adjacent spaces. Open activity zones have no
 * partition at all. Enclosed rooms keep the wall even when there is an access door. */
export function portfolioPartitions(floor: Pick<StudyFloor, 'rooms' | 'links' | 'openConnections'>): PlanPartition[] {
  const directed = new Map(floor.links.map(([a,b]) => [key(a,b),b]));
  const opens = new Set(floor.openConnections?.map(([a,b]) => key(a,b)));
  const partitions: PlanPartition[] = [];

  for (const [index,a] of floor.rooms.entries()) for (const b of floor.rooms.slice(index+1)) {
    const edge = commonBoundary(a[1],b[1]);
    if (!edge) continue;
    const id = key(a[0],b[0]);
    const target = directed.get(id);
    const rooms = [a[0],b[0]] as const;
    if (!target || edge.hi-edge.lo <= 3.25) {
      partitions.push({ rooms, edge, kind:'wall', walls:[edge] });
    } else if (opens.has(id) && a[2]==='day' && b[2]==='day') {
      partitions.push({ rooms, edge, kind:'open', walls:[] });
    } else {
      const swing = privateRoom(a) || privateRoom(b);
      const receiving = privateRoom(a) !== privateRoom(b) ? (privateRoom(a) ? a : b) : (a[0]===target ? a : b);
      const width = Math.min(swing ? 3 : 4.25, edge.hi-edge.lo-.26);
      const opening = { ...edge, lo:(edge.lo+edge.hi-width)/2, hi:(edge.lo+edge.hi+width)/2 };
      const swingBefore = near(edge.fixed,receiving[1][edge.horizontal ? 3 : 2]);
      partitions.push({
        rooms, edge, kind:swing ? 'door' : 'cased', opening,
        walls:[{...edge,hi:opening.lo},{...edge,lo:opening.hi}],
        ...(swing ? { swingBefore } : {}),
      });
    }
  }
  return partitions;
}

/** Close any residual interior edge of a private room where the adjacent floor is
 * unlabeled. Do not duplicate a true exterior line or a room-to-room partition. */
export function privateRoomReturns(floor: StudyFloor): PartitionRun[] {
  const within = (x: number,y: number, boxes: readonly Box[]) =>
    boxes.some(([l,f,r,b])=>x>l && x<r && y>f && y<b);
  const rectangles = [...floor.shell, ...(floor.porch ?? []), ...floor.rooms.map(([,b])=>b)];
  const results: PartitionRun[] = [];
  for (const room of floor.rooms.filter(privateRoom)) {
    const [l,f,r,b]=room[1];
    const sides = [
      {horizontal:true,fixed:f,lo:l,hi:r,dir:-1},
      {horizontal:true,fixed:b,lo:l,hi:r,dir:1},
      {horizontal:false,fixed:l,lo:f,hi:b,dir:-1},
      {horizontal:false,fixed:r,lo:f,hi:b,dir:1},
    ];
    for (const {horizontal,fixed,lo,hi,dir} of sides) {
      const cuts=[...new Set([lo,hi,...rectangles.flatMap(rect=>horizontal
        ? [rect[0],rect[2]] : [rect[1],rect[3]]).filter(v=>v>lo && v<hi)])].sort((a,b)=>a-b);
      const runs: PartitionRun[]=[];
      for (let i=1;i<cuts.length;i++) {
        const a=cuts[i-1]!,z=cuts[i]!,mid=(a+z)/2, across=fixed+dir*.015;
        const [x,y]=horizontal ? [mid,across] : [across,mid];
        if (!within(x,y,floor.shell) || within(x,y,floor.porch ?? []) ||
            floor.rooms.some(other=>other!==room && within(x,y,[other[1]]))) continue;
        const previous=runs[runs.length-1];
        if (previous && near(previous.hi,a)) previous.hi=z;
        else runs.push({horizontal,fixed,lo:a,hi:z});
      }
      results.push(...runs);
    }
  }
  return results;
}
