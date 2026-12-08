import { expect, it } from 'vitest';
import { measureStraightHall, screenAuthoredFloorEgress, type AuthoredFloorEgress } from './apartmentEgressGeometry';
import saved from './__fixtures__/meharry-option20-egress.json';
import type { Pt } from '../scene/frame';

it('measures the actual saved Meharry drawing on four floors without upgrading reservations to exits',()=>{
  const points=(x:number[][]):Pt[]=>x.map(p=>[p[0]!,p[1]!]);
  const result=measureStraightHall({
    footprint:points(saved.footprint),hall:points(saved.corridor) as [Pt,Pt],
    nominalWidthFt:saved.nominalWidthFt,stairReservations:saved.stairs.map(points),
    unitDoors:saved.doorOpenings.map(([a,b])=>[(a![0]!+b![0]!)/2,(a![1]!+b![1]!)/2]),
  })!;
  expect(saved.revision).toBe('7328defd');
  expect(saved.repeats).toBe(4);
  expect(saved.allFloorsIdentical).toBe(true);
  expect(result.connectedDoors).toBe(6);
  expect(result.lengthFt).toBeCloseTo(120.27,1);
  expect(result.projectedStairApproaches).toHaveLength(2);
  expect(result.verified).toBe(false);
  expect(result.separationFt).toBeCloseTo(60.54,1);
  expect(result.endBranchesFt?.map(n=>Math.round(n))).toEqual([30,30]);
  expect(result.longestDoorToStairReservationFt).toBeCloseTo(27.65,1);
});

it('uses drawn exit doors and route polylines, rejecting an overlength or unconfirmed discharge',()=>{
  const a:AuthoredFloorEgress={gradeStory:1,areaServed:[[0,0],[100,0],[100,50],[0,50]],exits:[
    {id:'A',door:[0,25],stairAndLandingChecked:true,dischargeChecked:true},
    {id:'B',door:[100,25],stairAndLandingChecked:true,dischargeChecked:true}],
    units:[{id:'1',paths:[{exitId:'A',points:[[40,25],[0,25]]}]}],
    deadEndsFt:[10],routeGeometryChecked:true,limits:{exitTravelFt:60,deadEndFt:20,separationFraction:.5}};
  expect(screenAuthoredFloorEgress(a,1,2).status).toBe('screened');
  const egressMissing={...a,exits:[{...a.exits[0]!,dischargeChecked:null},a.exits[1]!]};
  expect(screenAuthoredFloorEgress(egressMissing,1,2).status).toBe('review');
  const detour={...a,units:[{id:'1',paths:[{exitId:'A',points:[[40,25],[40,50],[0,50],[0,25]] as Pt[]}]}]};
  expect(screenAuthoredFloorEgress(detour,1,2)).toMatchObject({status:'reject',failures:['1 exit access travel']});
});
