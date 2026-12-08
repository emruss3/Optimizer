import { sharedEdge } from './PortfolioPlanDiagram';
import { expect, it } from 'vitest';
import { measureStudyFloor, planArea } from './portfolioMeasurement';
import { WARWICK_REDESIGN_STUDY } from './warwickRedesignStudy';
import { WARWICK_FLOOR_PLAN } from './warwickPortfolioFloorPlan';

it('adds real conditioned floor shell rather than editing a pro forma input or counting the garage', () => {
  const {main,upper,sizes,referenceListedSf}=WARWICK_REDESIGN_STUDY;
  const [a,b]=sizes;
  expect(a!.conditionedSf).toBeCloseTo(3153.4);
  expect(b!.conditionedSf).toBeCloseTo(2238.18);
  expect(Math.abs(a!.conditionedSf+b!.conditionedSf-referenceListedSf)).toBeLessThan(10);
  expect(a!.garageSf).toBe(measureStudyFloor(WARWICK_FLOOR_PLAN.floors[0]).garageSf);
  expect(planArea(upper.shell,main.shell)).toBe(0);
  expect(main.courts).toEqual(WARWICK_FLOOR_PLAN.floors[0].courts);
  expect(main.openings.filter(o=>o.kind==='garage')).toEqual(WARWICK_FLOOR_PLAN.floors[0].openings.filter(o=>o.kind==='garage'));
  expect(main.rooms.find(r=>r[2]==='stair')?.[1]).toEqual(upper.rooms.find(r=>r[2]==='stair')?.[1]);
  expect(main.rooms.filter(r=>r[2]==='sleep')).toHaveLength(2);
  expect(upper.rooms.filter(r=>r[2]==='sleep')).toHaveLength(3);
  for (const f of [main,upper]) {
    expect(f.rooms.every(([,b])=>planArea([b],f.shell)===0)).toBe(true);
    const roomMap=new Map(f.rooms.map(([name,box])=>[name,box]));
    for (const [from,to] of f.links) expect(sharedEdge(roomMap.get(from)!,roomMap.get(to)!), from+' / '+to).not.toBeNull();
    const reachable=new Set([f.rooms[0]![0]]);
    f.rooms.forEach(()=>f.links.forEach(([from,to])=>{
      if (reachable.has(from)||reachable.has(to)) { reachable.add(from); reachable.add(to); }
    }));
    expect(reachable.size).toBe(f.rooms.length);
    const boxes=f.rooms.map(([,b])=>b);
    expect(planArea(boxes)).toBeCloseTo(boxes.reduce((n,b)=>n+planArea([b]),0));
  }
});
