import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { lngLat4326ToMercator3857 } from '../../../utils/reproject';
import { point2274To3857, type ParcelTopo } from '../api/parcelTopo';
import { frameForRings, pointInPolygon, type Pt } from '../scene/frame';
import type { ScenePolygons } from '../scene/types';
import { makeTerrain } from './terrain';
import { modelSiteDischarge } from './siteDischargeStudy';

type Footprint = { type:'Polygon'; coordinates:Pt[][] } |
  { type:'MultiPolygon'; coordinates:Pt[][][] };
type Shape = { geom_2274:Footprint };
interface RecordedPlan {
  buildings:Shape[];
  parking:{bays:Shape[];garage?:Shape};
  drives:Shape[];
  metrics:{units:number};
}
const capture = JSON.parse(readFileSync(resolve('scripts/visual-battery/fixtures/mock_store.json'),'utf8')) as Record<string,unknown>;
const read = <T,>(rpc:string,id:number,suffix='') => {
  const key = [`rpc:${rpc}:${id}${suffix}`,`rpc:${rpc}:${id}${suffix}:`].find(k=>k in capture);
  return (key?capture[key]:null) as T|null;
};
const project = (g:Footprint,f:(p:Pt)=>Pt):ScenePolygons=>
  (g.type==='Polygon'?[g.coordinates]:g.coordinates).map(poly=>poly.map(ring=>ring.map(f)));
const replay = (id:number) => {
  const row=read<[{geometry:Footprint;address:string}]>('get_parcel_by_id',id)![0];
  const plan=read<RecordedPlan>('fn_generate_mf_site_plan_v2',id,':multifamily')!;
  const arc=read<{primary:{geom_2274:{coordinates:Pt[]}}|null;n_segments:number}>('fn_parcel_frontage',id)!;
  const topo=read<ParcelTopo>('fn_parcel_topo',id);
  const projected=project(row.geometry,lngLat4326ToMercator3857);
  const frame=frameForRings(projected.flat())!;
  const parcel=projected.map(poly=>poly.map(ring=>ring.map(frame.toFeet)));
  const sitePoint=(p:Pt)=>frame.toFeet(point2274To3857(p));
  const place=(s:Shape)=>project(s.geom_2274,sitePoint);
  const building=place(plan.buildings[0]!);
  const massing=plan.buildings.flatMap(place);
  const parking=[...(plan.parking.bays??[]),...(plan.parking.garage?[plan.parking.garage]:[])].flatMap(place);
  const drives=plan.drives.flatMap(place);
  const frontage=arc.primary?.geom_2274.coordinates.map(sitePoint)??[];
  const dem=topo?makeTerrain(topo,p=>frame.toMeters(point2274To3857(p))):null;
  return {row,plan,arc,topo,dem,parcel,building,massing,parking,drives,frontage};
};

// The captured plans contain building envelopes, not as-designed exit doors.
// Two fixed geometric probes exercise the site search without claiming egress.
const envelopeProbes=(building:ScenePolygons)=>{
  const ring=building[0]![0]!;
  const candidates=ring.slice(1).flatMap((b,i)=>{
    const a=ring[i]!, length=Math.hypot(b[0]-a[0],b[1]-a[1]);
    if(length<14)return [];
    const door:Pt=[(a[0]+b[0])/2,(a[1]+b[1])/2];
    const normal:Pt=[3*(a[1]-b[1])/length,3*(b[0]-a[0])/length];
    const outside=[1,-1].map((k):Pt=>[door[0]+normal[0]*k,door[1]+normal[1]*k])
      .find(p=>!building.some(poly=>pointInPolygon(p[0],p[1],poly)));
    return outside?[{door,outside}]:[];
  }).sort((a,b)=>a.door[0]-b.door[0]);
  return [{id:'west-probe',...candidates[0]!},{id:'east-probe',...candidates.at(-1)!}];
};

it.each([
  [660125,'5525 MT VIEW RD',24,626,['no-route','no-route'],[true,true]],
  [553450,'2600 W HEIMAN ST',73,873,['no-route','no-route'],[true,true]],
  [469303,'535 MAIN ST',131,819,['needs-redesign','no-route'],[false,true]],
] as const)('screens recorded site %i with its terrain and mapped primary frontage', (id,address,units,samples,status,crossings)=>{
  const {row,plan,topo,dem,parcel,building,massing,parking,drives,frontage}=replay(id);
  expect(row.address).toBe(address);
  expect(plan.metrics.units).toBe(units);
  expect(topo?.samples).toHaveLength(samples);
  expect(dem?.source).toContain('USGS 3DEP');
  expect(frontage.length).toBeGreaterThan(1);
  expect(parking.length).toBeGreaterThan(0);
  expect(drives.length).toBeGreaterThan(0);
  const departures=envelopeProbes(building);
  expect(departures[0]!.door).not.toEqual(departures[1]!.door);
  const ground={
    source:dem!.source,grading:null,padsFt:new Map<string,number>(),
    at:([x,y]:Pt)=>dem!.outside(x*.3048,y*.3048)>0?null:{existing:dem!.elevationFt(x*.3048,y*.3048),assumed:null},
  };
  const result=modelSiteDischarge({parcel,obstacles:[...massing,...parking,...drives],frontage,departures,ground,buildingId:`recorded-${id}`})!;
  expect(result.routes.map(r=>r.walkingSurfaceScreen)).toEqual(status);
  expect(result.verified).toBe(false);
  for(const r of result.routes)expect(r.thresholdDeltaFt).toBeNull();
  const alternate=modelSiteDischarge({parcel,obstacles:[...massing,...parking],frontage,departures,ground,buildingId:`recorded-${id}`})!;
  expect(alternate.routes.map(r=>r.walkingSurfaceScreen)).toEqual(['needs-redesign','needs-redesign']);
  expect(alternate.routes.map(r=>r.stations.some(({at:[x,y]})=>drives.some(poly=>pointInPolygon(x,y,poly)))))
    .toEqual(crossings);
  expect(alternate.verified).toBe(false);
});

it('does not invent a street connection for the captured candidate with no mapped frontage',()=>{
  const {row,plan,arc,parcel,building,massing,frontage}=replay(669046);
  expect(row.address).toBe('1200 W H DAVIS DR');
  expect(plan.metrics.units).toBe(57);
  expect(arc.n_segments).toBe(0);
  expect(modelSiteDischarge({parcel,obstacles:massing,frontage,departures:envelopeProbes(building),ground:null,buildingId:'669046'})).toBeNull();
});
