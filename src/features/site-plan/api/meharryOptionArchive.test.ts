import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { frontageLinesInPlanFrame } from './accessFinding';
import { parcelRingInCanvasMeters, seedFamilyPlanToElements, type SeedFamilyResponse } from './generateMfPlan';
import { planRevision } from '../scene/buildScene';
import recovered from './fixtures/meharry-option20-recovered.json';

it('reconstructs the original Meharry frontage drawing with the captured plan revision',()=>{
  const store=JSON.parse(readFileSync('scripts/visual-battery/fixtures/mock_store.json','utf8'));
  const parcel=store['rpc:get_parcel_by_id:488278:'][0];
  const frontage=store['rpc:fn_parcel_frontage:488278:'];
  const {elements,metrics}=seedFamilyPlanToElements(recovered as unknown as SeedFamilyResponse,{
    parcelRing:parcelRingInCanvasMeters(parcel.geometry),frontageLines:frontageLinesInPlanFrame(frontage),
  });
  expect(metrics).toMatchObject({totalUnits:35,totalBuiltSF:32375,stallsProvided:49});
  expect(elements.filter(el=>el.type==='building')).toHaveLength(1);
  expect(planRevision(elements,{units:metrics?.totalUnits??null,stalls:metrics?.stallsDrawn??metrics?.stallsProvided??null,
    status:metrics?.parkingStatus??null})).toBe('7328defd');
});
