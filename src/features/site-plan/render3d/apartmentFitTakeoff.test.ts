import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { seedFamilyPlanToElements, type SeedFamilyResponse } from '../api/generateMfPlan';
import { financialsPlan } from '../api/planFinancials';
import { buildDrawingScene } from '../scene/buildScene';
import { apartmentFitTakeoff } from './apartmentFitTakeoff';
import { makeGroundFloorStudy, makeUnitStudy, leasingBuildingId, residentialStoryCount, scheduledHomes } from './unitStudy';

it('prices only the room fits shown on residential stories and respects the site program cap', () => {
  const store=JSON.parse(readFileSync(resolve(__dirname,'../../../../scripts/visual-battery/fixtures/mock_store.json'),'utf8')) as Record<string, SeedFamilyResponse|SeedFamilyResponse[]>;
  const entry=store['rpc:fn_generate_mf_site_plan_v2:469303:multifamily']!;
  const {elements}=seedFamilyPlanToElements(Array.isArray(entry)?entry[0]!:entry);
  const scene=buildDrawingScene({parcelId:'469303',schemeId:'test',elements})!;
  const draft=apartmentFitTakeoff(scene,1000)!;
  expect(draft.canPrice).toBe(true);
  expect(draft.units).toBeGreaterThan(0);
  expect(draft.programGap).toBe(1000-draft.units);
  expect(draft.ledger.reduce((sum, row) => sum + row.fitted, 0)).toBe(draft.units);
  expect(new Set(draft.ledger.map(row => row.id)).size).toBe(draft.ledger.length);
  expect(draft.ledger.filter(row => row.basis === 'ground-floor').map(row => row.building)).toEqual([...new Set(draft.ledger.map(row => row.building))]);
  expect(draft.ledger.every(row => row.basis !== 'unavailable' && row.fittedModuleSf <= row.footprintSf)).toBe(true);
  expect(draft.ledger.every(row => row.fitted + Object.values(row.rejected).reduce((sum, n) => sum + n, 0) === row.outlines)).toBe(true);
  const parking = {...scene,buildings:[{...scene.buildings[0]!,parkingLevels:scene.buildings[0]!.floors.value}]};
  expect(apartmentFitTakeoff(parking,1000)).toMatchObject({ units: 0, ledger: [], canPrice: false });
  // the ground floor gives homes to the lobby, the leasing office and the amenity; the floors above repeat the typical plate
  const leasing=leasingBuildingId(scene.buildings), homes=scheduledHomes(scene.buildings);
  expect(draft.units).toBe(scene.buildings.reduce((n,b)=>n+(residentialStoryCount(b)-1)*(makeUnitStudy(b)?.units.filter(u=>u.fit).length??0)
    +(makeGroundFloorStudy(b,{leasing:b.id===leasing,siteHomes:homes})?.units.filter(u=>u.fit).length??0),0));
  expect(Object.values(draft.mix).reduce((a,b)=>a+b,0)).toBe(draft.units);
  expect(financialsPlan({kind:'mf',units:draft.units,gsf:260000,stalls:119})).toMatchObject({metrics:{units:draft.units,stalls:119}});
  expect(apartmentFitTakeoff(scene,draft.units-1)?.canPrice).toBe(false);
  const missing={...scene,buildings:[...scene.buildings,{...scene.buildings[0]!,unitMix:null}]};
  expect(apartmentFitTakeoff(missing,1000)?.canPrice).toBe(false);
});
