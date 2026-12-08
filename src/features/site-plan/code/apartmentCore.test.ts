import { expect, it } from 'vitest';
import { screenCommonCorridor } from './apartmentCorridor';
import { nashvilleApartmentCode as profile, screenApartmentCore, type ApartmentCoreInput } from './apartmentCore';
import { planApartmentRecoveryTrials, rankApartmentRecovery, type ApartmentRecoveryCandidate } from './apartmentRecovery';

const make = (mixByStory = [8,9,9,9]): ApartmentCoreInput => ({
  profile, storiesAboveGrade:mixByStory.length, storiesBelowGrade:0,
  stories:mixByStory.map((dwellings,i)=>({gradeStory:i+1,dwellings,occupantLoad:41,
    proposedIndependentExits:1,farthestExitTravelFt:90,farthestUnitDoorToStairFt:18})),
  sprinkler:'13',rescueOpenings:true,localException:{
    insideUzo:true,onlySingleStairBuildingOnParcel:true,notBoardingHouse:true,protectionAndDischargeVerified:true,
  },
  verticalAccessibleRouteRequired:true,verticalAccessibleRouteVerified:true,coveredFha:true,adaApplies:true,
  proposedCars:[{accessible:true,stretcherCapableAndEmergencyAccessToAllFloors:true}],
});

it('rejects one stair for a 35-unit 4-story conventional apartment even inside the UZO',()=>{
  const result=screenApartmentCore(make());
  expect(result.singleStairEligible).toBe(false);
  expect(result.stories.every(s=>s.minimumExits===2&&s.status==='reject')).toBe(true);
  expect(result.stretcherRequired).toBe(true);
  expect(result.stretcher).toBe(true);
  expect(result.elevatorStatus).toBe('screened');
});
it('uses the local overlay for small upper floors only when supported by evidence',()=>{
  const r=make([4,4,4,4,4,4]);
  expect(screenApartmentCore(r).singleStairEligible).toBe(true);
  expect(screenApartmentCore({...r,profile:{...profile,local:null}}).singleStairEligible).toBe(false);
  expect(screenApartmentCore({...r,sprinkler:'13R'}).stories[3]!.singleExit).toBe(false);
  expect(screenApartmentCore({...r,localException:{...r.localException,insideUzo:null}}).stories[3]!.status).toBe('review');
  const tooLong={...r,stories:r.stories.map(s=>({...s,farthestUnitDoorToStairFt:21}))};
  expect(screenApartmentCore(tooLong).stories[3]!.status).toBe('reject');
  expect(screenApartmentCore({...r,profile:null}).stories[3]!.status).toBe('review');
});
it('does not conflate accessible passenger cars with the one stretcher car or count elevators as exits',()=>{
  const r=make();
  const oneBad={...r,proposedCars:[...r.proposedCars,{accessible:false,stretcherCapableAndEmergencyAccessToAllFloors:false}]};
  expect(screenApartmentCore(oneBad)).toMatchObject({accessibleCars:false,stretcher:true,elevatorStatus:'reject'});
  expect(screenApartmentCore({...r,proposedCars:[{accessible:true,stretcherCapableAndEmergencyAccessToAllFloors:null}]}).elevatorStatus).toBe('review');
  expect(screenApartmentCore({...r,verticalAccessibleRouteRequired:false,proposedCars:[]}).elevatorStatus).toBe('screened');
  expect(screenApartmentCore({...r,verticalAccessibleRouteVerified:null,proposedCars:[]}).elevatorStatus).toBe('review');
  expect(screenApartmentCore({...r,stories:r.stories.map(s=>({...s,occupantLoad:501}))}).stories[0]!.minimumExits).toBe(3);
});
it('ranks exact-count re-mix and expansion without silently counting speculative fit or using GSF as FAR',()=>{
  const a=make(), core={...a,stories:a.stories.map(s=>({...s,proposedIndependentExits:2}))};
  const mix={studio:5,'1br':21,'2br':8,'3br':1};
  const existing={ id:'current',mix,farAreaSf:32000,grossSf:32375,reachableStalls:49,requiredStalls:49,
    withinBuildableEnvelope:true,withinHeightAndCoverage:true,roomFit:false,circulationVerified:true,core,
    authoredEgress:core.stories.map(s=>({
      gradeStory:s.gradeStory,areaServed:[[0,0],[100,0],[100,60],[0,60]],
      exits:[{id:'west',door:[0,30],stairAndLandingChecked:true,dischargeChecked:true},
        {id:'east',door:[100,30],stairAndLandingChecked:true,dischargeChecked:true}],
      units:Array.from({length:s.dwellings},(_,i)=>({id:`unit-${i}`,paths:[{exitId:'west',points:[[20+i,30],[0,30]]}]})),
      deadEndsFt:[],limits:{exitTravelFt:200,deadEndFt:20,separationFraction:.5},routeGeometryChecked:true,
    })),
    commonCorridors:[{id:'hall', occupantsServed:50,narrowestFinishedClearIn:72,
      qualifiesForReducedEgressCapacity:false,doorSwings:[],accessibleRouteGeometry:true}] } satisfies ApartmentRecoveryCandidate;
  const remix={...existing,id:'remix',roomFit:true,mix:{...mix,'1br':23,'2br':6}};
  const widen={...existing,id:'widen',roomFit:true,farAreaSf:36000,grossSf:37150};
  const pending={...widen,id:'pending',circulationVerified:null};
  const out=rankApartmentRecovery(mix,32375,36500,[existing,pending,widen,remix],{'3br':1});
  expect(out.map(x=>[x.candidate.id,x.viable])).toEqual([['remix',true],['widen',true],['pending',false],['current',false]]);
  expect(rankApartmentRecovery(mix,32375,35500,[widen])[0]!.problems).toContain('Chargeable area within permitted FAR');
  expect(rankApartmentRecovery(mix,32375,null,[widen])[0]!.pending).toContain('Chargeable area within permitted FAR');
  const {authoredEgress,...reservationOnly}=remix;
  expect(rankApartmentRecovery(mix,32375,36500,[reservationOnly])[0]).toMatchObject({viable:false});
  expect(authoredEgress).toHaveLength(4);
});

it('trials keep exactly the target count, respect locked units and test supplied alternate envelopes',()=>{
  const m={ one:12,two:5,three:1 };
  const trials=planApartmentRecoveryTrials(m,{three:{min:1,max:1}},
    [{id:'current',current:true},{id:'north-extension',current:false}],2,6);
  expect(trials.slice(0,2)).toEqual([{envelopeId:'current',mix:m},{envelopeId:'north-extension',mix:m}]);
  expect(trials).toHaveLength(6);
  expect(trials.every(t=>Object.values(t.mix).reduce((a,b)=>a+b,0)===18&&t.mix.three===1)).toBe(true);
});

it('measures corridor clearance from occupancy and refuses a pinch point or door encroachment',()=>{
  const a={id:'hall',occupantsServed:49,narrowestFinishedClearIn:42,
    qualifiesForReducedEgressCapacity:false,doorSwings:[],accessibleRouteGeometry:true};
  expect(screenCommonCorridor(a).requiredIn).toBe(36);
  expect(screenCommonCorridor({...a,occupantsServed:50})).toMatchObject({requiredIn:44,failures:['Finished corridor clear width']});
  expect(screenCommonCorridor({...a,occupantsServed:300}).requiredIn).toBe(60);
  expect(screenCommonCorridor({...a,occupantsServed:300,qualifiesForReducedEgressCapacity:true}).requiredIn).toBe(45);
  expect(screenCommonCorridor({...a,doorSwings:[{fullyOpenIntrusionIn:8,leastRemainingDuringSwingIn:32}]}).failures).toHaveLength(1);
  expect(screenCommonCorridor({...a,doorSwings:null,accessibleRouteGeometry:null}).pending).toHaveLength(2);
});
