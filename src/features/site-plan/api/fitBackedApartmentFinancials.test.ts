import { expect,it,vi } from 'vitest';
import { fetchFitBackedApartmentFinancials, type FitBackedPricingRequest, type PricingFetcher } from './planFinancials';
import { nashvilleApartmentCode as profile } from '../code/apartmentCore';
import type { ApartmentRecoveryCandidate } from '../code/apartmentRecovery';

const ok:ApartmentRecoveryCandidate={
  id:'another-layout-revision',mix:{'1br':6},farAreaSf:7400,grossSf:7600,
  reachableStalls:8,requiredStalls:8,withinBuildableEnvelope:true,withinHeightAndCoverage:true,roomFit:true,circulationVerified:true,
  core:{profile,storiesAboveGrade:1,storiesBelowGrade:0,stories:[{
    gradeStory:1,dwellings:6,occupantLoad:55,proposedIndependentExits:2,farthestExitTravelFt:35,farthestUnitDoorToStairFt:20,
  }],sprinkler:'13',rescueOpenings:true,localException:{insideUzo:false,onlySingleStairBuildingOnParcel:false,
    notBoardingHouse:true,protectionAndDischargeVerified:null},verticalAccessibleRouteRequired:false,
    verticalAccessibleRouteVerified:true,coveredFha:true,adaApplies:null,proposedCars:[]},
  commonCorridors:[{id:'lobby-hall',occupantsServed:55,narrowestFinishedClearIn:60,
    qualifiesForReducedEgressCapacity:false,doorSwings:[],accessibleRouteGeometry:true}],
  authoredEgress:[{gradeStory:1,areaServed:[[0,0],[100,0],[100,50],[0,50]],
    exits:[{id:'east',door:[100,25],stairAndLandingChecked:true,dischargeChecked:true},
      {id:'west',door:[0,25],stairAndLandingChecked:true,dischargeChecked:true}],
    units:Array.from({length:6},(_,i)=>({id:`door-${i}`,paths:[{exitId:'west',points:[[30+i,25],[0,25]]}]})),
    deadEndsFt:[8],limits:{deadEndFt:20,exitTravelFt:100,separationFraction:.5},routeGeometryChecked:true}],
};
const input:FitBackedPricingRequest={fid:123,candidate:ok,sourceRevision:'base-revision',candidateRevision:ok.id,
  activeRevision:ok.id,preferred:ok.mix,currentGrossSf:7500,allowedFarAreaSf:8000};
const rpc=()=>vi.fn<PricingFetcher>().mockResolvedValue({available:true,units:6});

it('does not send a layout with a measured undersized hall to the pricing RPC',async()=>{
  const fetcher=rpc();
  const candidate={...ok,commonCorridors:[{...ok.commonCorridors![0]!,narrowestFinishedClearIn:40}]};
  expect(await fetchFitBackedApartmentFinancials({...input,candidate},{},fetcher))
    .toMatchObject({available:false,reason:expect.stringContaining('Finished corridor clear width')});
  expect(fetcher).not.toHaveBeenCalled();
});
it('rejects missing discharge even when the takeoff and base revision price normally',async()=>{
  const fetcher=rpc();
  const floor=ok.authoredEgress![0]!;
  const candidate={...ok,authoredEgress:[{...floor,exits:floor.exits.map(e=>({...e,dischargeChecked:null}))}]};
  const result=await fetchFitBackedApartmentFinancials({...input,candidate},{},fetcher);
  expect(result).toMatchObject({available:false,reason:expect.stringContaining('discharge to the public way')});
  expect(fetcher).not.toHaveBeenCalled();
});
it('sends only a viable and active separate revision',async()=>{
  const fetcher=rpc();
  expect(await fetchFitBackedApartmentFinancials({...input,activeRevision:'wrong'},{},fetcher))
    .toMatchObject({available:false});
  expect(fetcher).not.toHaveBeenCalled();
  expect(await fetchFitBackedApartmentFinancials(input,{},fetcher)).toMatchObject({available:true,units:6});
  expect(fetcher).toHaveBeenCalledWith(123,{metrics:{units:6,gsf:7600,stories:1,stalls:8},plan_revision:ok.id},{});
});
