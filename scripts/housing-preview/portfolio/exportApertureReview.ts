/** Export current model coordinates for the independent Blender aperture probe. */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { PORTFOLIO_PLACEMENT_DESIGNS } from '../../../src/features/site-plan/housing/portfolioPlacement';
import { portfolioPlanForRevision, type StudyOpening } from '../../../src/features/site-plan/housing/portfolioFloorPlans';
import { planWalls, portfolioMeasurement, type PlanWall } from '../../../src/features/site-plan/housing/portfolioMeasurement';

const args=process.argv.slice(2);
const [output,flag,slug,candidateRevision,mesh]=args;
if (!output?.endsWith('.json') || (args.length!==1 && (args.length!==5 || flag!=='--candidate'))) {
  throw Error('Usage: exportApertureReview.ts OUTPUT.json [--candidate SLUG REVISION MODEL.glb]');
}
const homes=flag
  ? PORTFOLIO_PLACEMENT_DESIGNS.filter(h=>h.exteriorAsset?.slug===slug).map(h=>({
      ...h, modelRevision:candidateRevision,
      exteriorAsset:{...h.exteriorAsset!,sha256:createHash('sha256').update(readFileSync(mesh)).digest('hex')},
    }))
  : PORTFOLIO_PLACEMENT_DESIGNS;
if (flag && (homes.length!==1 || !portfolioPlanForRevision(slug,candidateRevision))) {
  throw Error(`Candidate ${slug} revision ${candidateRevision} has no registered plan`);
}
const all=homes.map(home=>{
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
  return {slug:asset.slug,revision,name:home.name,sha256:asset.sha256,conditionedSf:takeoff.conditionedSf,
    storyCount:plan.floors.length,openingCount:openings.length,openings};
});
writeFileSync(output,JSON.stringify(all,null,2)+'\n');
