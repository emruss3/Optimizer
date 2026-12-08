import clipping, { type MultiPolygon } from 'polygon-clipping';
import { polygonArea, type Pt } from '../scene/frame';
import type { StudyPlate } from './unitStudy';

type Row = {id:string; part:'unit'|'corridor'|'core'|'service'; ring:Pt[]};
const area=(m:MultiPolygon)=>m.reduce((sum,p)=>sum+polygonArea(p),0);
const occupied=(r:Pt[]):MultiPolygon=>[[r]];
const partitions=['unit','corridor','core','service'] as const;

/** Horizontal footprint in true ground feet. This is a gross allocation,
 * not rentable area. Unknown wall/shaft subdivisions remain unassigned. */
export function apartmentFloorArea(plate:StudyPlate, floorId:string) {
  const rows:Row[]=[
    ...plate.units.filter(u=>u.fit).map(u=>({id:`${floorId}:unit:${u.key}`,part:'unit' as const,ring:u.ring})),
    ...plate.corridors.flatMap(([a,b],i)=>{
      const len=Math.hypot(b[0]-a[0],b[1]-a[1]);
      if(len<=0||plate.corridorFt<=0)return [];
      const x=(a[1]-b[1])*plate.corridorFt/(2*len),y=(b[0]-a[0])*plate.corridorFt/(2*len);
      const ring:Pt[]=[[a[0]+x,a[1]+y],[b[0]+x,b[1]+y],[b[0]-x,b[1]-y],[a[0]-x,a[1]-y]];
      return [{id:`${floorId}:corridor:${i}`,part:'corridor' as const,ring}];
    }),
    ...plate.cores.map((ring,i)=>({id:`${floorId}:core:${i}`,part:'core' as const,ring})),
    ...plate.services.map((ring,i)=>({id:`${floorId}:service:${i}`,part:'service' as const,ring})),
  ];
  if(!plate.footprint.length)return null;
  // Work in the building frame so numerically identical shared edges meet.
  // Rotated bars can differ by a few ulps after the plan's round trip to feet.
  // Millifoot precision remains well below the ledger's area tolerances.
  const shell=plate.footprint[0]?.[0];
  if(!shell?.length)return null;
  const [ox,oy]=shell[0]!;
  const edge=shell.reduce((longest,a,i)=>{
    const b=shell[(i+1)%shell.length]!;
    const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
    return length>longest.length?{dx,dy,length}:longest;
  },{dx:0,dy:0,length:0});
  if(!edge.length)return null;
  const c=edge.dx/edge.length,s=edge.dy/edge.length;
  const snap=(n:number)=>Math.round(n*1000)/1000;
  const frame=([x,y]:Pt):Pt=>[snap((x-ox)*c+(y-oy)*s),snap((y-oy)*c-(x-ox)*s)];
  try{
    const footprint=clipping.union(plate.footprint.map(poly=>poly.map(r=>r.map(frame))));
    const originalGross=area(plate.footprint);
    if(Math.abs(originalGross-area(footprint))>Math.max(.1,originalGross*.00005))return null;
    const grossSf=area(footprint);
    if(!grossSf)return null;
    const issues:{id:string;reason:string;areaSf?:number}[]=plate.units.filter(u=>!u.fit)
      .map(u=>({id:`${floorId}:unit:${u.key}`,reason:u.reason??'Room fit missing'}));
    const categories={unit:0,corridor:0,core:0,service:0};
    const clippedByPart:Record<Row['part'],MultiPolygon[]>={unit:[],corridor:[],core:[],service:[]};
    const unitShapes:{id:string;shape:MultiPolygon}[]=[];
    for(const row of rows) {
      const framed=occupied(row.ring.map(frame));
      const shape=clipping.intersection(footprint,framed);
      const outside=area(framed)-area(shape);
      if(outside>.10)issues.push({id:row.id,reason:'Outside the gross floor boundary',areaSf:outside});
      if(shape.length) {
        clippedByPart[row.part].push(shape);
        if(row.part==='unit')unitShapes.push({id:row.id,shape});
      }
    }
    const union=(m:MultiPolygon[])=>m.length?clipping.union(m[0]!,...m.slice(1)):[];
    const nonUnits=union([...clippedByPart.corridor,...clippedByPart.core,...clippedByPart.service]);
    for(const u of unitShapes){
      const conflicts=union([nonUnits,...unitShapes.filter(p=>p!==u).map(p=>p.shape)]);
      const overlap=conflicts.length?area(clipping.intersection(u.shape,conflicts)):0;
      if(overlap>.10)issues.push({id:u.id,reason:'Overlaps another unit or reserved space',areaSf:overlap});
    }
    let used:MultiPolygon=[];
    // Account for core, services and circulation first so conflicting floor
    // area is not counted twice as both a home and committed common space.
    for(const type of ['core','service','corridor','unit'] as const){
      const next=union(clippedByPart[type]);
      categories[type]=next.length?area(used.length?clipping.difference(next,used):next):0;
      if(next.length)used=union([used,next].filter(x=>x.length));
    }
    const modeledSf=partitions.reduce((sum,key)=>sum+categories[key],0);
    return {grossSf,categories,unassignedSf:Math.max(0,grossSf-modeledSf),issues};
  } catch { return null; }
}

/** Compare only complete modeled floor sets with the same gross basis.
 * Parking, setbacks and unmodeled floor outlines are not backfilled. */
export function reconcileApartmentGross(floors:readonly (ReturnType<typeof apartmentFloorArea>)[],
  scheduledSf:number|null, expectedFloors:number) {
  const modeledSf=floors.reduce((sum,area)=>sum+(area?.grossSf??0),0);
  const complete=floors.length===expectedFloors&&expectedFloors>0&&floors.every(Boolean);
  const target=scheduledSf!=null&&Number.isFinite(scheduledSf)&&scheduledSf>0?scheduledSf:null;
  const deltaSf=complete&&target!=null?modeledSf-target:null;
  const toleranceSf=target==null?null:Math.max(10,target*.001);
  return {modeledSf,target,deltaSf,toleranceSf,
    status:deltaSf==null||toleranceSf==null?'unavailable' as const:
      Math.abs(deltaSf)<=toleranceSf?'within-tolerance' as const:'mismatch' as const};
}
