import type { HomeDesign } from './originalDesigns';
import { portfolioPlanForRevision, type Box, type StudyFloor, type StudyOpening } from './portfolioFloorPlans';

export type PlanWall = { axis: 'x' | 'y'; at: number; start: number; end: number; lengthFt: number; side: 'front' | 'rear' | 'left' | 'right' };
const rounded = (n: number) => Math.round(n * 100) / 100 || 0;
const inside = (x: number, y: number, boxes: readonly Box[]) =>
  boxes.some(([a,b,c,d]) => a < x && x < c && b < y && y < d);
const cuts = (boxes: readonly Box[], i: 0 | 1) => [...new Set(boxes.flatMap(b => [b[i], b[i + 2]!]).map(rounded))].sort((a,b) => a-b);

/** Orthogonal area by cells, so touching or overlapping sketch regions never double count. */
export function planArea(include: readonly Box[], exclude: readonly Box[] = []): number {
  const xs = cuts([...include, ...exclude], 0), ys = cuts([...include, ...exclude], 1);
  let area = 0;
  for (let i=1; i<xs.length; i++) for (let j=1; j<ys.length; j++) {
    const [a,b,c,d] = [xs[i-1]!,ys[j-1]!,xs[i]!,ys[j]!];
    const x=(a+c)/2, y=(b+d)/2;
    if (inside(x,y,include) && !inside(x,y,exclude)) area += (c-a)*(d-b);
  }
  return rounded(area);
}

/** Returns just the solid shell perimeter (not the edges between its component boxes). */
export function planWalls(shell: readonly Box[], open: readonly Box[] = []): PlanWall[] {
  const xs = cuts([...shell, ...open], 0), ys = cuts([...shell, ...open], 1);
  const occupied = (x: number, y: number) => inside(x,y,shell) && !inside(x,y,open);
  const walls: PlanWall[] = [];
  function append(axis: PlanWall['axis'], side: PlanWall['side'], at: number, start: number, end: number) {
    const existing = walls.find(r => r.axis===axis && r.side===side && r.at===at && r.end===start);
    if (existing) { existing.end=end; existing.lengthFt=rounded(end-existing.start); }
    else walls.push({axis, side, at, start, end, lengthFt:rounded(end-start)});
  }
  const outward = (a: readonly number[], k: number, step: -1 | 1) =>
    (a[k]!+(a[k+step] ?? a[k]!+step))/2;
  xs.forEach((x,i) => {
    for (let j=1;j<ys.length;j++) {
      const a=ys[j-1]!,b=ys[j]!,y=(a+b)/2;
      const left=occupied(outward(xs,i,-1),y), right=occupied(outward(xs,i,1),y);
      if (left!==right) append('y',left?'right':'left',x,a,b);
    }
  });
  ys.forEach((y,j) => {
    for (let i=1;i<xs.length;i++) {
      const a=xs[i-1]!,b=xs[i]!,x=(a+b)/2;
      const front=occupied(x,outward(ys,j,-1)), rear=occupied(x,outward(ys,j,1));
      if (front!==rear) append('x',front?'rear':'front',y,a,b);
    }
  });
  return walls;
}

/** Flag schematic apertures that are not drawn on a wall run. Exterior GLB coordinates are
 * checked separately. A registration warning does not turn an allowance into a verified area. */
export function unregisteredPlanOpenings(openings: readonly StudyOpening[], walls: readonly PlanWall[]): StudyOpening[] {
  return openings.filter(o => o.kind!=='proposed' && !walls.some(w =>
    w.axis===(o.axis ?? 'x') && Math.abs(w.at-o.y)<=.08 && w.start<=o.x1+.08 && w.end>=o.x2-.08));
}

export function measureStudyFloor(floor: StudyFloor) {
  const outdoor=floor.porch ?? [];
  const garage=floor.garage ?? floor.rooms.filter(([,,kind]) => kind==='garage').map(([,box]) => box);
  const nonconditioned=[...garage,...(floor.unconditioned ?? [])];
  const enclosedSf=planArea(floor.shell,outdoor);
  const conditionedSf=planArea(floor.shell,[...outdoor,...nonconditioned]);
  const garageSf=rounded(enclosedSf-planArea(floor.shell,[...outdoor,...garage]));
  const walls=planWalls(floor.shell,outdoor);
  return {
    label:floor.label, enclosedSf, conditionedSf,
    garageSf,
    otherUnconditionedSf:rounded(enclosedSf-conditionedSf-garageSf),
    outdoorSf:planArea(outdoor),
    walls, unregisteredOpenings:unregisteredPlanOpenings(floor.openings,walls),
  };
}

/** Use only the authored plan paired to this exact exterior revision. Never borrow a listing
 * total, silently substitute a later revision, or infer floor area from a roof/lot envelope. */
const cache = new WeakMap<HomeDesign, ReturnType<typeof measurePortfolio>>();
export function portfolioMeasurement(home: HomeDesign) {
  if (cache.has(home)) return cache.get(home) ?? null;
  const result=measurePortfolio(home);
  cache.set(home,result);
  return result;
}

function measurePortfolio(home: HomeDesign) {
  const asset=home.exteriorAsset;
  const study=asset && portfolioPlanForRevision(asset.slug,home.modelRevision ?? '1');
  if (!asset || !study) return null;
  const floors=study.floors.map(measureStudyFloor);
  const [main]=study.floors;
  const [first]=floors;
  const modelBoxes=home.volumes.map(({rect:[x,y,w,d]}):Box => [x,y,rounded(x+w),rounded(y+d)]);
  const detached=asset.detachedGarage ? (main.accessory ?? []).map(a=>a.box) : [];
  const detachedGarageSf=planArea(detached);
  const houseBoxes=asset.detachedGarage ? modelBoxes.slice(0,-1) : modelBoxes;
  const modelGroundPadSf=planArea(houseBoxes);
  const planOutsidePad=planArea(main.shell,houseBoxes);
  const padOutsidePlan=planArea(houseBoxes,main.shell);
  const footprintDifferenceSf=rounded(planOutsidePad+padOutsidePlan);
  const sum=(key:'conditionedSf'|'enclosedSf'|'garageSf'|'otherUnconditionedSf'|'outdoorSf') =>
    rounded(floors.reduce((n,f)=>n+f[key],0));
  return {
    revision:String(study.revision), floors, detachedGarageSf, modelGroundPadSf, footprintDifferenceSf,
    conditionedSf:sum('conditionedSf'), enclosedHouseSf:sum('enclosedSf'),
    attachedGarageSf:sum('garageSf'), otherUnconditionedSf:sum('otherUnconditionedSf'), outdoorSf:sum('outdoorSf'),
    totalEnclosedSf:rounded(sum('enclosedSf')+detachedGarageSf),
    beds:study.beds ?? study.floors.flatMap(f=>f.rooms).filter(([,,kind])=>kind==='sleep').length,
    mainEnclosedSf:first!.enclosedSf,
  };
}
