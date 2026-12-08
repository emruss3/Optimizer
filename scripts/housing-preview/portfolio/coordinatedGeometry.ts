/** Export the exact plan geometry consumed by the Blender builder. Run with vite-node. */
import { createHash } from 'node:crypto';
import { portfolioPlanForRevision, type Box, type StudyFloor } from '../../../src/features/site-plan/housing/portfolioFloorPlans';
import { WARWICK_GARAGE_ROOF } from '../../../src/features/site-plan/housing/warwickCoordinatedFloorPlan';
import { measureStudyFloor, planArea } from '../../../src/features/site-plan/housing/portfolioMeasurement';

const inside=(x:number,y:number,rects:readonly Box[]) => rects.some(([a,b,c,d])=>x>a&&x<c&&y>b&&y<d);
const rounded=(n:number)=>Math.round(n*100)/100;
export function coordinatedSlabs(floor:StudyFloor) {
  const garage=floor.rooms.filter(([, ,k])=>k==='garage').map(([,box])=>box);
  const other=floor.unconditioned??[];
  const porch=floor.porch??[];
  const cuts=[...floor.shell,...garage,...other,...porch];
  const xs=[...new Set(cuts.flatMap(([l,,r])=>[rounded(l),rounded(r)]))].sort((a,b)=>a-b);
  const ys=[...new Set(cuts.flatMap(([,f,,b])=>[rounded(f),rounded(b)]))].sort((a,b)=>a-b);
  const cells:{box:Box;use:'conditioned'|'garage'|'service'}[]=[];
  for(const [i,l] of xs.slice(0,-1).entries()) for(const [j,f] of ys.slice(0,-1).entries()) {
    const r=xs[i+1]!, b=ys[j+1]!, x=(l+r)/2, y=(f+b)/2;
    if (!inside(x,y,floor.shell) || inside(x,y,porch)) continue;
    cells.push({box:[l,f,r,b],use:inside(x,y,garage)?'garage':inside(x,y,other)?'service':'conditioned'});
  }
  return cells;
}

export const COORDINATED_FLOOR_LEVELS={
  gh01:[0,10.6,20.6],
  gh02:[0,11.7,22.5],
  mj01:[0,10.4,20.55],
} as const;

export function coordinatedGeometry(slug:keyof typeof COORDINATED_FLOOR_LEVELS, revision = '8') {
  const plan=portfolioPlanForRevision(slug,revision);
  if (!plan) throw Error(`No floor plan for ${slug} revision ${revision}`);
  const bands=slug==='gh02' && Number(revision)>=8 ? [0,11,21.4,31.8] as const : COORDINATED_FLOOR_LEVELS[slug];
  const floors=plan.floors.map((floor,i)=>{
    const {walls,unregisteredOpenings,conditionedSf,garageSf,otherUnconditionedSf}=measureStudyFloor(floor);
    if (unregisteredOpenings.length) throw Error(JSON.stringify({slug,i,unregisteredOpenings}));
    const slabs=coordinatedSlabs(floor);
    for(const [use,area] of [['conditioned',conditionedSf],['garage',garageSf],['service',otherUnconditionedSf]] as const) {
      if (Math.abs(planArea(slabs.filter(s=>s.use===use).map(s=>s.box))-area)>.01) throw Error(`${slug} ${i}: ${use} area`);
    }
    return {z:bands[i]!,top:bands[i+1]!,walls,slabs,openings:floor.openings,porches:floor.porch??[],conditionedSf,garageSf,otherUnconditionedSf};
  });
  const geo={slug,revision,floors,...(slug==='gh01' && Number(revision)>=8?{garageRoof:WARWICK_GARAGE_ROOF}:{})};
  return {...geo,planFingerprint:createHash('sha256').update(JSON.stringify(geo)).digest('hex')};
}
