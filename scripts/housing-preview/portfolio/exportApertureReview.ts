/** Export current model coordinates for the independent Blender aperture probe. */
import { writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { roomEnvelopeSchedule } from './roomEnvelopeSchedule';
import { PORTFOLIO_PLACEMENT_DESIGNS } from '../../../src/features/site-plan/housing/portfolioPlacement';
import { portfolioPlanForRevision, type StudyOpening } from '../../../src/features/site-plan/housing/portfolioFloorPlans';
import { planWalls, portfolioMeasurement, type PlanWall } from '../../../src/features/site-plan/housing/portfolioMeasurement';

const output=process.argv.slice(2).find(arg=>arg.endsWith('.json'));
if (!output) throw Error('Usage: vite-node scripts/housing-preview/portfolio/exportApertureReview.ts OUTPUT.json');
const all=PORTFOLIO_PLACEMENT_DESIGNS.map(home=>{
  const asset=home.exteriorAsset!, revision=home.modelRevision??'1';
  const plan=portfolioPlanForRevision(asset.slug,revision)!;
  const takeoff=portfolioMeasurement(home)!;
  const openings=plan.floors.flatMap((floor,i)=>{
    const z=home.heights.slice(0,i).reduce((sum,h)=>sum+h,0);
    const aperture=(a:StudyOpening, walls:PlanWall[], index:number, accessory?:string)=>{
      const wall=walls.find(w=>w.axis===(a.axis??'x')&&Math.abs(w.at-a.y)<=.08&&w.start<=a.x1+.08&&w.end>=a.x2-.08);
      if(!wall) throw Error(`${asset.slug} floor ${i} aperture ${index} has no scheduled wall`);
      return {...a,i,index,z,height:home.heights[i],side:wall.side,...(accessory?{accessory}:{})};
    };
    return [
      ...floor.openings.filter(a=>a.kind!=='proposed').map((a,index)=>aperture(a,takeoff.floors[i]!.walls,index)),
      ...(floor.accessory??[]).flatMap(a=>a.openings.map((o,index)=>aperture(o,planWalls([a.box]),index,a.label))),
    ];
  });
  const roomFloors=roomEnvelopeSchedule(home,plan);
  return {slug:asset.slug,revision,name:home.name,sha256:asset.sha256,conditionedSf:takeoff.conditionedSf,
    storyCount:plan.floors.length,openingCount:openings.length,openings,
    roomFloors,
    roomScheduleSha256:createHash('sha256').update(JSON.stringify(roomFloors)).digest('hex'),
    wallRuns:takeoff.floors.flatMap((floor,i)=>floor.walls.map(wall=>({
      ...wall,i,z:home.heights.slice(0,i).reduce((sum,h)=>sum+h,0),height:home.heights[i],
    }))),
  };
});
writeFileSync(output,JSON.stringify(all,null,2)+'\n');
