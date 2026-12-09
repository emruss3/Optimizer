import { expect,it } from 'vitest';
import clipping from 'polygon-clipping';
import site from '../code/__fixtures__/meharry-option20-site.json';
import floor from '../code/__fixtures__/meharry-option20-egress.json';
import { frameForRings, pointInPolygon, type Pt } from '../scene/frame';
import type { SceneBuilding } from '../scene/types';
import { point2274To3857, type ParcelTopo } from '../api/parcelTopo';
import { gradeMassingSite, makeTerrain } from './terrain';
import { buildMassingData } from '../ui/massingData';
import type { Element } from '../../../engine/types';
import { meharryGradedDischarge } from './meharryGradedDischarge';
import { modelSiteDischarge } from './siteDischargeStudy';
import { compactApartmentRecoveryStudy } from './compactApartmentStudy';
import { buildingHeight } from '../scene/heights';
import { auditMeharryModeledEgress } from './meharryModeledEgressAudit';
import { dischargeProfileStudy } from './dischargeProfileStudy';

it('uses the captured Option 20 parcel and mapped frontage on its actual terrain grid',()=>{
  const a=25*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
  const pt=([x,y]:number[]):Pt=>[c*x!-s*y!,-s*x!-c*y!];
  const frame=frameForRings(site.parcel3857.flat())!;
  const drawn=site.parcelProjected.map(pt);
  const raw=site.parcel3857.flat(2).map(p=>frame.toFeet(p));
  for(const p of drawn)expect(Math.min(...raw.map(q=>Math.hypot(q[0]-p[0],q[1]-p[1])))).toBeLessThan(1);
  const topo:ParcelTopo={...site.topo,samples:site.topo.samples.map(([col,row,z])=>[col!,row!,z!])};
  const dem=makeTerrain(topo,p=>frame.toMeters(point2274To3857(p)))!;
  const b={id:'option20-footprint',use:'apartments', floors:{value:4}, height:buildingHeight('apartments',4),
    parkingLevels:0,polygons:[[floor.footprint.map(pt)]],
    unitMix:[{type:'studio',count:5,avgSqft:524},{type:'1br',count:21,avgSqft:695},{type:'2br',count:8,avgSqft:1097},{type:'3br',count:1,avgSqft:1501}]} as SceneBuilding;
  const alt=compactApartmentRecoveryStudy(b,site.revision)!;
  const base={
    parcel:[[drawn]],frontage:site.frontageProjected.map(pt),
    obstacles:[...b.polygons,...site.obstaclesProjected.map(p=>[p.map(pt)])],
    departures:alt.study.doorRoutes[0]!.stairDoors.flatMap(d=>d.exterior?[d.exterior]:[]),
    buildingId:b.id,
  };
  const result=modelSiteDischarge({
    ...base,ground:{at:([x,y])=>dem.outside(x*.3048,y*.3048)>0?null:{existing:dem.elevationFt(x*.3048,y*.3048),assumed:null},
      grading:null, padsFt:new Map(),source:dem.source},
  })!;
  expect(alt.study.fitted).toBe(35);
  expect(result.routes).toHaveLength(2);
  expect(result.routes.map(r=>r.walkingSurfaceScreen)).toEqual(['no-route','needs-redesign']);
  expect(result.routes[1]!.maxRunningPct).toBeCloseTo(18,1);
  expect(result.routes[1]!.maxCrossPct).toBeCloseTo(16.82,1);
  const element=(id:string,type:Element['type'],ring:Pt[]):Element=>({
    id,type,name:id,geometry:{type:'Polygon',coordinates:[ring.map(p=>frame.fromFeet(p))]},
    properties:type==='building'?{floors:4,use:'residential'}:{},metadata:{source:'ai-generated',createdAt:'2026-12-08T00:00:00Z',updatedAt:'2026-12-08T00:00:00Z'},
  });
  const elements=[element(b.id,'building',b.polygons[0]![0]!),
    ...site.obstaclesProjected.map((r,i)=>element(`site-${i}`,i<2?'parking':'circulation',r.map(pt)))];
  const data=buildMassingData(elements,{parcelRing:drawn.map(p=>frame.fromFeet(p)),topo});
  const grade=gradeMassingSite(data)!;
  const fromDrawn=(p:Pt)=>data.toLocal(frame.fromFeet(p));
  const graded=modelSiteDischarge({...base,ground:{source:grade.terrain.source,
    at:p=>{
      const [x=0,y=0]=fromDrawn(p);
      return grade.terrain.outside(x,y)>0?null:{existing:dem.elevationFt(p[0]*.3048,p[1]*.3048),
        assumed:grade.terrain.heightAt(x,y)/.3048};
    }, grading:grade.grading,
    padsFt:new Map([...grade.pads].map(([id,z])=>[id,z/.3048])),
  }})!;
  expect(graded.routes.map(r=>r.walkingSurfaceScreen)).toEqual(['no-route','needs-redesign']);
  expect(graded.routes[1]!.maxRunningPct).toBeGreaterThan(5);
  expect(graded.routes[1]!.maxCrossPct).toBeGreaterThan(100/48);
  const drives=site.obstaclesProjected.slice(2).map(r=>[r.map(pt)]);
  const crossingScreen=modelSiteDischarge({...base,obstacles:base.obstacles.slice(0,3),ground:null})!;
  const west=crossingScreen.routes[0]!;
  expect(west.path.slice(1).reduce((ft,p,i)=>ft+Math.hypot(p[0]-west.path[i]![0],p[1]-west.path[i]![1]),0)).toBeCloseTo(62.76,1);
  expect(west.stations.some(({at:[x,y]})=>drives.some(poly=>pointInPolygon(x,y,poly)))).toBe(true);
  const designInput={parcelId:'488278',revision:site.revision,frame,parcel:base.parcel,frontage:base.frontage,
    footprintsAndParking:base.obstacles.slice(0,3),drives,departures:base.departures};
  const design=meharryGradedDischarge(designInput)!;
  expect(design.sourceRevision).toBe('7328defd');
  expect(design.ffe).toBe(503);
  expect(design.routes.map(r=>r.issues)).toEqual([[],[]]);
  expect(design.routes.map(r=>r.clearWidthFt)).toEqual([5,5]);
  expect(design.routes.map(r=>r.crossing!==null)).toEqual([true,false]);
  expect(design.routes.map(r=>r.maxRunningPct)).toEqual([expect.closeTo(4.56,1),expect.closeTo(1.65,1)]);
  expect(design.routes.every(r=>r.stations[0]!.elevationFt===design.ffe)).toBe(true);
  expect(design.routes.map(r=>r.stations[r.stations.length-1]!.elevationFt)).toEqual([500,503.67]);
  expect(design.routes.map(r=>r.mappedStreetTie)).toEqual([15190,7710].map(centerlineId=>({
    street:'17th Avenue North',centerlineId,publicWayVerified:false,
  })));
  expect(alt.study.doorRoutes.map(r=>r!.checkUnitTravel().complete)).toEqual([9,9,9,8]);
  expect(alt.study.doorRoutes.reduce((n,r)=>n+r!.connectedToBoth,0)).toBe(35);
  const profileInput:Parameters<typeof dischargeProfileStudy>[0]={
    ...base,obstacles:base.obstacles.slice(0,3),drives,
    ground:{at:p=>dem.outside(p[0]*.3048,p[1]*.3048)>0?null:{existing:dem.elevationFt(p[0]*.3048,p[1]*.3048),assumed:null},
      grading:null,padsFt:new Map([[b.id,design.ffe]]),source:dem.source},
    walks:design.routes.map(r=>({id:r.id,path:r.path,allowCrossing:!!r.crossing})),
  };
  const continuousWalkStudy=dischargeProfileStudy(profileInput)!;
  expect(continuousWalkStudy).toMatchObject({verified:false,pricingAllowed:false});
  expect(continuousWalkStudy.commonFloorFt).toBe(503);
  expect(continuousWalkStudy.routes.every(r=>r.terrainComplete)).toBe(true);
  expect(continuousWalkStudy.routes[0]!.issues).toContain('Crossing overlaps the nominal frontage landing');
  expect(continuousWalkStudy.routes[1]!.issues).toEqual([]);
  const westCurb=design.routes[0]!.curbWork!;
  const afterCurbShift=dischargeProfileStudy({...profileInput,drives:clipping.difference(drives,[[westCurb]])})!;
  expect(afterCurbShift.routes.map(r=>r.issues)).toEqual([[],[]]);
  expect(afterCurbShift.routes.map(r=>r.maxRunningPct)).toEqual([expect.closeTo(3.75,1),expect.closeTo(1.15,1)]);
  expect(afterCurbShift.routes[0]!.crossingDetail).toMatchObject({toFt:expect.closeTo(77.19,1),vehicleProfileVerified:false});
  expect(afterCurbShift.routes[1]!.crossingDetail).toBeNull();
  expect(afterCurbShift.verified).toBe(false);

  console.info('Meharry walk profiles',JSON.stringify([continuousWalkStudy,afterCurbShift].map(study=>({ffe:study.commonFloorFt,
    routes:study.routes.map(r=>({grade:r.maxRunningPct,terrain:r.terrainComplete,tie:r.tieFt,
      adjustment:r.largestSampleCutFillFt,crossing:r.crossingDetail,issues:r.issues}))}))));
  const audit=auditMeharryModeledEgress(alt,graded,design);
  expect(audit).toMatchObject({target:35,allEntries:true,withInteriorTrace:35,withBothStairs:35,fullPassCount:0});
  expect(audit.levels.map(f=>f.units.length)).toEqual([9,9,9,8]);
  expect(audit.levels.every(f=>!f.issues.length&&f.stairs.length===2&&f.separationFt!>0)).toBe(true);
  const units=audit.levels.flatMap(f=>f.units);
  expect(units.every(u=>u.travelFt!=null&&u.commonPathFt!=null&&u.travelFt>=u.commonPathFt)).toBe(true);
  expect(audit.exits.map(e=>[e.baseline,e.proposed?.mappedStreetTie.publicWayVerified])).toEqual([
    ['no-route',false],['needs-redesign',false],
  ]);
  const incomplete=auditMeharryModeledEgress({...alt,study:{...alt.study,doorRoutes:[...alt.study.doorRoutes.slice(0,3),null]}},null,null);
  expect(incomplete).toMatchObject({allEntries:false,withBothStairs:27,fullPassCount:0,exits:[]});
  console.info('Meharry alternate modeled egress ledger',JSON.stringify({
    floors:audit.levels.map(f=>({floor:f.floor,units:f.units.length,nominalHallFt:f.nominalHallFt,
      maxOpeningFt:Math.max(...f.units.map(u=>u.openingFt)),minOpeningFt:Math.min(...f.units.map(u=>u.openingFt)),
      longestExitTravelFt:Math.max(...f.units.map(u=>u.travelFt??0)),
      longestCommonApproachFt:Math.max(...f.units.map(u=>u.commonPathFt??0)),
      exitDoorSeparationFt:f.separationFt,planDiagonalFt:f.diagonalFt,hallBranchesFt:f.hallBranchesFt})),
    fullPassCount:audit.fullPassCount,
  }));

  const demAt=([x,y]:Pt)=>dem.elevationFt(x*.3048,y*.3048);
  const adjustments=design.routes.map(r=>r.stations.map(n=>n.elevationFt-demAt(n.at)));
  expect(adjustments[0]![0]).toBeCloseTo(-5.56,1);
  expect(adjustments[1]![0]).toBeCloseTo(2.30,1);
  adjustments.forEach(r=>expect(Math.abs(r[r.length-1]!)).toBeLessThan(.2));
  expect(design.routes[0]!.totalFt).toBeCloseTo(89.31,0);
  expect(design.routes[1]!.totalFt).toBeCloseTo(73.83,0);
  expect(design.verified).toBe(false);
  expect(meharryGradedDischarge({...designInput,revision:'changed'})).toBeNull();
  expect(meharryGradedDischarge({...designInput,parcelId:'changed'})).toBeNull();
  const blocked=meharryGradedDischarge({...designInput,drives:[]})!;
  expect(blocked.routes[0]!.issues).toContain('Proposed crossing does not meet the captured driveway');
  expect(graded.verified).toBe(false);
  expect(result.verified).toBe(false);
});
