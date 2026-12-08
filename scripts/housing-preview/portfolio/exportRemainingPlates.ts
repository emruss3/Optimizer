import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { portfolioPlanForRevision } from '../../../src/features/site-plan/housing/portfolioFloorPlans';
import { measureStudyFloor } from '../../../src/features/site-plan/housing/portfolioMeasurement';
import { coordinatedSlabs } from './coordinatedGeometry';

// Authored deck datums, registered to the previously released exteriors.
// Where no full upper plate existed, the story datum is a design input.
const editions = {
  br01:[6,7,.80,10.5], fr01:[6,7,1.69,10.5], fr02:[4,5,3.11,10.5],
  ga01:[5,6,1.50,10.5], mj02:[5,6,.62,10.5], ga02:[5,6,.50,11.10],
} as const;
const file=process.argv[2];
if (!file) throw new Error('Provide a JSON output path');
writeFileSync(file,JSON.stringify(Object.fromEntries(Object.entries(editions).map(([slug,[prior,revision,...z]])=>{
  const plan=portfolioPlanForRevision(slug,String(revision))!;
  const floors=plan.floors.map((floor,i)=>({z:z[i],slabs:coordinatedSlabs(floor),...measureStudyFloor(floor)}));
  const spec={slug,prior,revision,floors};
  return [slug,{...spec,planFingerprint:createHash('sha256').update(JSON.stringify(spec)).digest('hex')}];
})),null,2));
