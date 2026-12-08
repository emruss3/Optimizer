import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { portfolioPlanForRevision } from '../../../src/features/site-plan/housing/portfolioFloorPlans';
import { measureStudyFloor } from '../../../src/features/site-plan/housing/portfolioMeasurement';
import { coordinatedSlabs } from './coordinatedGeometry';

// Datums measured from the paired exterior, relative to its ground origin.
// The main floor meets the limestone thresholds; the upper sits above the
// 10.32-ft entry soffit and only inside the central two-story block.
const revision = '6';
const elevations = [.72, 10.65] as const;
const plan = portfolioPlanForRevision('br02',revision)!;
const floors = plan.floors.map((floor,i) => ({
  z:elevations[i],
  slabs:coordinatedSlabs(floor),
  ...measureStudyFloor(floor),
}));
const spec={slug:'br02',revision,floors};
const file=process.argv[2];
if (!file) throw Error('Output JSON path required');
writeFileSync(file, JSON.stringify({...spec,planFingerprint:createHash('sha256').update(JSON.stringify(spec)).digest('hex')},null,2));
