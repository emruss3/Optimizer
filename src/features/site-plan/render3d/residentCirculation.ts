import type { Polygon } from 'geojson';
import type { ParkingFacility, ParkingLevel, ParkingPoint } from '../api/parkingFacility';
import type { DrawingScene } from '../scene/types';
import type { Pt } from '../scene/frame';

export interface ResidentRouteInput {
  id: string;
  garageIndex: number;
  buildingId: string;
  /** One-based physical building story, including any podium stories. */
  story: number;
  /** Both drawings use the same garage-grade datum. Never inferred. */
  sharedDatum: boolean;
  connection?: 'same-level' | 'core';
  garageWalk?: number[][];
  garageDoor?: number[];
  core?: { id:string; kind:'elevator'|'stair'; shaft:Polygon; garageLanding:number[]; buildingLanding:number[] };
  corridor?: number[][];
  unitDoor?: number[];
  unitLabel?: string;
}
export interface ResidentSegment { kind:'garage walk'|'core transfer'|'residential corridor'; points:ParkingPoint[] }
export interface ResidentCirculation {
  id:string;
  destination:string|null;
  arrival:{buildingId:string;levelId:string}|null;
  coreKind?: 'elevator'|'stair';
  coreFootprint?: Polygon;
  segments:ResidentSegment[];
  gap:{at:ParkingPoint;reason:string}|null;
  status:string;
  complete:boolean;
}
const EPS=.002;
const isPoint=(p:unknown):p is Pt=>Array.isArray(p)&&Number.isFinite(p[0])&&Number.isFinite(p[1]);
const cleanLine=(p:unknown):Pt[]=>Array.isArray(p)&&p.length>=2&&p.every(isPoint)?p:[];
const cross=(a:Pt,b:Pt)=>a[0]*b[1]-a[1]*b[0];
const sub=(a:Pt,b:Pt):Pt=>[a[0]-b[0],a[1]-b[1]];
const len=(a:Pt)=>Math.hypot(...a);
function classify(r:Pt[],p:Pt) {
  let inside=false;
  for(let i=0,j=r.length-1;i<r.length;j=i++){
    const a=r[j]!,b=r[i]!,d=sub(b,a),q=sub(p,a),l=len(d);
    if(l>EPS&&Math.abs(cross(d,q))/l<EPS&&q[0]*d[0]+q[1]*d[1]>=-EPS&&len(sub(p,b))<=l+EPS&&len(q)<=l+EPS)return 0;
    if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])inside=!inside;
  }
  return inside?1:-1;
}
const contained=(polys:Pt[][][],p:Pt)=>polys.some(([outer,...holes])=>outer&&classify(outer,p)>=0&&!holes.some(h=>classify(h,p)>0));
/** Split each segment at polygon boundaries, including openings, rather than
 * accepting endpoints on opposite sides of a courtyard or wall. */
function firstLineBreak(line:Pt[],polys:Pt[][][],blockers:Pt[][][]=[]):Pt|null {
  if(line.length<2)return line[0]??null;
  for(const [i,b] of line.slice(1).entries()){
    const a=line[i]!,d=sub(b,a),stops=[0,1];
    if(!contained(polys,a))return a;
    if(len(d)<EPS)continue;
    for(const rings of [...polys,...blockers])for(const ring of rings)for(let j=0;j<ring.length;j++){
      const r=ring[j]!,s=ring[(j+1)%ring.length]!,e=sub(s,r),div=cross(d,e);
      if(Math.abs(div)<EPS)continue;
      const q=sub(r,a),t=cross(q,e)/div,u=cross(q,d)/div;
      if(t>0&&t<1&&u>=0&&u<=1)stops.push(t);
    }
    stops.sort((a,b)=>a-b);
    for(let j=1;j<stops.length;j++){
      const mid=(stops[j-1]!+stops[j]!)/2, p:Pt=[a[0]+mid*d[0],a[1]+mid*d[1]];
      if(!contained(polys,p)||blockers.some(([outer,...holes])=>outer&&classify(outer,p)>0&&!holes.some(h=>classify(h,p)>=0))){
        const t=stops[j-1]!;
        return [a[0]+t*d[0],a[1]+t*d[1]];
      }
    }
  }
  const end=line[line.length-1]!;
  return contained(polys,end)?null:end;
}
const toPoint=([x,y]:Pt,zFt:number):ParkingPoint=>({x,y,zFt});
const same=(a:Pt,b:Pt)=>len(sub(a,b))<=1;
const validPolygon=(value:unknown):value is Polygon=>{
  const p=value as Polygon|undefined;
  return p?.type==='Polygon'&&Array.isArray(p.coordinates)&&p.coordinates.length>0&&p.coordinates.every(r=>Array.isArray(r)&&r.length>=4&&r.every(isPoint));
};
const polygonFeet=(poly:Polygon,scene:DrawingScene):Pt[][]=>poly.coordinates.map(r=>r.map(scene.frame.toFeet));

function trace(raw:ResidentRouteInput,scene:DrawingScene,facility:ParkingFacility,level:ParkingLevel):ResidentCirculation {
  const segments:ResidentSegment[]=[];
  const z=level.elevationFt;
  let arrival:ResidentCirculation['arrival']=null;
  let coreKind:ResidentCirculation['coreKind'];
  let coreFootprint:Polygon|undefined;
  const last=()=>{const pts=segments[segments.length-1]?.points;return pts?.[pts.length-1]??null;};
  const fail=(reason:string, at:ParkingPoint|null=last()):ResidentCirculation=>({id:raw.id,segments,complete:false,destination:null,arrival,...(coreKind&&coreFootprint?{coreKind,coreFootprint}:{}),gap:at?{at,reason}:null,status:reason});
  const walk=cleanLine(raw.garageWalk);
  const door=isPoint(raw.garageDoor)?raw.garageDoor:null;
  if(!level.slab||z==null||!walk.length||!door)return fail('Garage walking route or pedestrian door not modeled.');
  const knownDoor=toPoint(door,z);
  if(!same(scene.frame.toFeet(door),scene.frame.toFeet(walk[0]!)))return fail('Garage walk does not meet the recorded pedestrian door.',knownDoor);
  const floor=[polygonFeet(level.slab,scene)];
  const walkFt=walk.map(scene.frame.toFeet);
  const x=walkFt.map(p=>p[0]),y=walkFt.map(p=>p[1]);
  const bx=[Math.min(...x),Math.max(...x)],by=[Math.min(...y),Math.max(...y)];
  const barriers=(facility.reservations??[]).filter(r=>r.floorIndex===level.index&&(r.kind==='wall'||r.kind==='column')).map(r=>polygonFeet(r.polygon,scene));
  for(const s of facility.stalls)if(s.levelId===level.id&&s.footprint){
    const ring=s.footprint.map(scene.frame.toFeet);
    const sx=ring.map(p=>p[0]),sy=ring.map(p=>p[1]);
    if(Math.max(...sx)>=bx[0]!&&Math.min(...sx)<=bx[1]!&&Math.max(...sy)>=by[0]!&&Math.min(...sy)<=by[1]!)barriers.push([ring]);
  }
  const garageBreak=firstLineBreak(walkFt,floor,barriers);
  if(garageBreak)return fail('Garage walk leaves the slab or crosses a drawn stall or obstruction.',toPoint(scene.frame.fromFeet(garageBreak),z));
  segments.push({kind:'garage walk',points:walk.map(p=>toPoint(p,z))});
  const b=scene.buildings.find(b=>b.id===raw.buildingId&&b.use==='apartments');
  const walkEnd=scene.frame.toFeet(walk[walk.length-1]!);
  const core=raw.core;
  if(raw.connection!=='same-level'&&(!core?.id||(core.kind!=='elevator'&&core.kind!=='stair')||!isPoint(core.garageLanding)||!isPoint(core.buildingLanding)||!validPolygon(core.shaft)))
    return fail('Garage walk shown. The stair or elevator connection is missing.');
  if(!b||!Number.isInteger(raw.story)||raw.story<=b.parkingLevels||raw.story>b.height.levelsFt.length)
    return fail('The residential building or story for this route is not modeled.');
  if(raw.sharedDatum!==true)return fail('Garage and residential elevations do not have a documented shared datum.');
  const targetZ=raw.story===1?0:b.height.levelsFt[raw.story-2]!;
  let upper=walkEnd;
  if(raw.connection==='same-level'){
    if(Math.abs(targetZ-z)>.1)return fail('The source marks a same-level route, but the floor elevations differ.');
    if(!contained(b.polygons,walkEnd))return fail('The same-level walk does not reach the residential floor.');
  }else if(core&&isPoint(core.garageLanding)&&isPoint(core.buildingLanding)){
    const lower=scene.frame.toFeet(core.garageLanding);
    upper=scene.frame.toFeet(core.buildingLanding);
    if(!same(walkEnd,lower))return fail('Garage walk stops short of the recorded core landing.');
    const shaft=[polygonFeet(core.shaft,scene)];
    if(targetZ<z||!contained(floor,lower)||!contained(b.polygons,upper)||firstLineBreak([lower,upper],shaft))
      return fail('Recorded core landings do not line up with the modeled floors or shaft.');
    coreKind=core.kind;
    coreFootprint=core.shaft;
    segments.push({kind:'core transfer',points:[toPoint(core.garageLanding,z),toPoint(core.buildingLanding,targetZ)]});
  }
  arrival={buildingId:b.id,levelId:`${b.id}-story-${raw.story}`};
  const corridor=cleanLine(raw.corridor);
  if(!corridor.length)return fail('Residential arrival shown. The corridor is not modeled.');
  if(!same(upper,scene.frame.toFeet(corridor[0]!)))return fail('The residential corridor does not meet the recorded arrival point.');
  const corridorBreak=firstLineBreak(corridor.map(scene.frame.toFeet),b.polygons);
  if(corridorBreak)return fail('The residential corridor leaves the building outline or crosses an opening.',toPoint(scene.frame.fromFeet(corridorBreak),targetZ));
  segments.push({kind:'residential corridor',points:corridor.map(p=>toPoint(p,targetZ))});
  if(!isPoint(raw.unitDoor)||typeof raw.unitLabel!=='string'||!raw.unitLabel.trim())return fail('Corridor shown. The apartment door is not modeled.');
  if(!same(scene.frame.toFeet(raw.unitDoor),scene.frame.toFeet(corridor[corridor.length-1]!)))return fail('The corridor stops short of the recorded apartment door.');
  return {id:raw.id,segments,complete:true,destination:raw.unitLabel,arrival,...(coreKind&&coreFootprint?{coreKind,coreFootprint}:{}),gap:null,status:`Modeled route to ${raw.unitLabel}. Accessibility and egress are not verified.`};
}
export function residentCirculationForGarage(raw:unknown,scene:DrawingScene,facility:ParkingFacility):Record<string,ResidentCirculation[]> {
  const perLevel:Record<string,ResidentCirculation[]>={};
  if(facility.schematic||!Array.isArray(raw))return perLevel;
  for(const candidate of raw.slice(0,150)){
    if(!candidate||typeof candidate.id!=='string'||!candidate.id.trim())continue;
    const level=facility.levels.find(l=>l.index===candidate.garageIndex);
    if(!level)continue;
    const bucket=perLevel[level.id]??(perLevel[level.id]=[]);
    if(!bucket.some(r=>r.id===candidate.id))bucket.push(trace(candidate as ResidentRouteInput,scene,facility,level));
  }
  Object.values(perLevel).forEach(a=>a.sort((x,y)=>Number(y.complete)-Number(x.complete)||y.segments.length-x.segments.length));
  return perLevel;
}
