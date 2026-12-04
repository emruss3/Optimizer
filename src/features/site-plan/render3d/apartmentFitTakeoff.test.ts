import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { seedFamilyPlanToElements, type SeedFamilyResponse } from '../api/generateMfPlan';
import { financialsPlan } from '../api/planFinancials';
import { buildDrawingScene } from '../scene/buildScene';
import { apartmentFitTakeoff } from './apartmentFitTakeoff';
import { makeUnitStudy, residentialStoryCount } from './unitStudy';

it('prices only the room fits shown on residential stories and respects the site program cap', () => {
  const store=JSON.parse(readFileSync(resolve(__dirname,'../../../../scripts/visual-battery/fixtures/mock_store.json'),'utf8')) as Record<string, SeedFamilyResponse|SeedFamilyResponse[]>;
  const entry=store['rpc:fn_generate_mf_site_plan_v2:469303:multifamily']!;
  const {elements}=seedFamilyPlanToElements(Array.isArray(entry)?entry[0]!:entry);
  const scene=buildDrawingScene({parcelId:'469303',schemeId:'test',elements})!;
  const draft=apartmentFitTakeoff(scene,1000)!;
  expect(draft.canPrice).toBe(true);
  expect(draft.units).toBeGreaterThan(0);
  expect(draft.units).toBe(scene.buildings.reduce((n,b)=>n+residentialStoryCount(b)*(makeUnitStudy(b)?.units.filter(u=>u.fit).length??0),0));
  expect(Object.values(draft.mix).reduce((a,b)=>a+b,0)).toBe(draft.units);
  expect(financialsPlan({kind:'mf',units:draft.units,gsf:260000,stalls:119})).toMatchObject({metrics:{units:draft.units,stalls:119}});
  expect(apartmentFitTakeoff(scene,draft.units-1)?.canPrice).toBe(false);
  const missing={...scene,buildings:[...scene.buildings,{...scene.buildings[0]!,unitMix:null}]};
  expect(apartmentFitTakeoff(missing,1000)?.canPrice).toBe(false);
});
