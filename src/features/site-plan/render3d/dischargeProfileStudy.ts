import clipping, { type MultiPolygon } from 'polygon-clipping';
import { pointInPolygon, polygonArea, type Pt } from '../scene/frame';
import type { ScenePolygons } from '../scene/types';
import type { SectionGround } from '../scene/sheetSvg';

type Walk={id:string;path:Pt[];allowCrossing:boolean};
type Station={at:Pt;distanceFt:number;existingFt:number|null;proposedFt:number|null};
const width=4;
const levelLength=5;
const maxRisePerFoot=.045;
const distance=(a:Pt,b:Pt)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const xy=(a:Pt,b:Pt,t:number):Pt=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
const sumArea=(p:MultiPolygon)=>p.reduce((n,g)=>n+polygonArea(g),0);
const inside=(p:Pt,r:ScenePolygons)=>r.some(poly=>pointInPolygon(p[0],p[1],poly));
const segmentGap=(p:Pt,a:Pt,b:Pt)=>{
  const dx=b[0]-a[0],dy=b[1]-a[1],sq=dx*dx+dy*dy;
  const t=sq?Math.min(1,Math.max(0,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/sq)):0;
  return distance(p,xy(a,b,t));
};

interface Input {
  walks: Walk[];
  parcel:ScenePolygons;
  frontage:Pt[];
  obstacles:ScenePolygons;
  drives:ScenePolygons;
  ground:SectionGround|null;
  buildingId:string;
}

/** Estimate spot grades and draw the part of the proposed walk occupying a
 * drive. Screening defaults are a design brief, not a jurisdictional ruling.
 * No grades are filled in outside terrain coverage, and a crossing remains
 * a vehicle conflict until it is designed jointly with the drive. */
export function dischargeProfileStudy(i:Input) {
  if(i.walks.length!==2 || i.frontage.length<2 || !i.parcel.length)return null;
  const existing=(p:Pt)=>{
    const z=i.ground?.at(p)?.existing;
    return z!=null&&Number.isFinite(z)?z:null;
  };
  const models=i.walks.map(w=>{
    const path=w.path.filter((p,j)=>p.every(Number.isFinite)&&(!j||distance(p,w.path[j-1]!)>.01));
    const errors=new Set<string>();
    if(path.length!==w.path.length&&w.path.some(p=>!p.every(Number.isFinite)))errors.add('Invalid path coordinates');
    if(path.length<2)errors.add('No drawn route');
    let lengthFt=0;
    const points:{at:Pt;s:number}[]=path.length?[{at:path[0]!,s:0}]:[];
    const strip:ScenePolygons=[];
    for(let j=1;j<path.length;j++){
      const a=path[j-1]!,b=path[j]!,len=distance(a,b),n=Math.ceil(len/1);
      const x=-(b[1]-a[1])/len*width/2,y=(b[0]-a[0])/len*width/2;
      const plus=(p:Pt,k:number):Pt=>[p[0]+x*k,p[1]+y*k];
      const poly:Pt[]=[plus(a,1),plus(b,1),plus(b,-1),plus(a,-1),plus(a,1)];
      strip.push([poly]);
      for(let k=1;k<=n;k++){
        const at=xy(a,b,k/n),s=lengthFt+len*k/n;
        points.push({at,s});
      }
      lengthFt+=len;
    }
    const tie=path.at(-1), start=path[0];
    const tieFt=tie?existing(tie):null;
    if(!tie||Math.min(...i.frontage.slice(1).map((b,k)=>segmentGap(tie,i.frontage[k]!,b)))>.25)
      errors.add('Mapped frontage tie is missing');
    if(tieFt==null)errors.add('No ground sample at the mapped tie');
    if(lengthFt<=2*levelLength)errors.add('Route too short for the study landings');
    const step=Math.max(0,lengthFt-2*levelLength)*maxRisePerFoot;
    // Round joint coordinates in a translated frame before clipping. Route
    // legs are nominal strips, not a swept wheelchair path or bend clearance.
    const origin=start??[0,0];
    const local=(p:Pt):Pt=>p.map((n,k)=>Math.round((n-origin[k]!)*1000)/1000) as Pt;
    const global=(p:Pt):Pt=>[p[0]+origin[0],p[1]+origin[1]];
    const toLocal=(p:ScenePolygons)=>p.map(poly=>poly.map(r=>r.map(local)));
    let crossing:ScenePolygons=[];
    try{
      const walk=strip.length?clipping.union(toLocal(strip)):[];
      if(walk.length){
        const noBuild=toLocal(i.obstacles);
        if(noBuild.length&&sumArea(clipping.intersection(walk,noBuild))>.1)errors.add('Walk strip overlaps a building, stall or site hold');
        if(points.some(p=>p.s<lengthFt-3&&!inside(p.at,i.parcel)))errors.add('Walk leaves parcel before frontage');
        const paved=toLocal(i.drives);
        const cut=paved.length?clipping.intersection(walk,paved):[];
        if(sumArea(cut)>.1){
          if(!w.allowCrossing)errors.add('Unexpected drive overlap');
          crossing=cut.map(poly=>poly.map(r=>r.map(global)));
        }else if(w.allowCrossing)errors.add('Proposed crossing does not reach drawn pavement');
      }
    }catch{errors.add('Walk or crossing footprint could not be resolved');}
    return {id:w.id,path,lengthFt,points,strip,crossing,errors,tie,tieFt,step,doorFt:start?existing(start):null};
  });
  const [a,b]=models;
  if(a?.tie&&b?.tie&&distance(a.tie,b.tie)<5)for(const r of models)r.errors.add('Separate mapped ties were not demonstrated');
  const known=models.every(r=>r.tieFt!=null&&r.doorFt!=null);
  const low=known?Math.max(...models.map(r=>r.tieFt!-r.step)):null;
  const high=known?Math.min(...models.map(r=>r.tieFt!+r.step)):null;
  const pad=i.ground?.padsFt.get(i.buildingId);
  const desired=known?(pad!=null&&Number.isFinite(pad)?pad:models.reduce((n,r)=>n+r.doorFt!,0)/models.length):null;
  const ffe=low!=null&&high!=null&&desired!=null&&low<=high?Math.max(low,Math.min(high,desired)):null;
  const routes=models.map(r=>{
    const heightAt=(s:number)=>{
      if(ffe==null||r.tieFt==null||r.lengthFt<=2*levelLength)return null;
      const t=Math.max(0,Math.min(1,(s-levelLength)/(r.lengthFt-2*levelLength)));
      return ffe+(r.tieFt-ffe)*t;
    };
    const stationAt=(s:number):Pt|null=>{
      const head=r.points[0],tail=r.points.at(-1);
      if(!head||!tail)return null;
      if(s<=0)return head.at;
      if(s>=tail.s)return tail.at;
      const j=r.points.findIndex(p=>p.s>=s);
      const a=r.points[j-1]!, b=r.points[j]!;
      return xy(a.at,b.at,(s-a.s)/(b.s-a.s));
    };
    const nearestStation=(p:Pt)=>{
      let best={s:0,gap:Infinity};
      for(let i=1;i<r.points.length;i++){
        const a=r.points[i-1]!,b=r.points[i]!;
        const dx=b.at[0]-a.at[0],dy=b.at[1]-a.at[1];
        const t=Math.max(0,Math.min(1,((p[0]-a.at[0])*dx+(p[1]-a.at[1])*dy)/(dx*dx+dy*dy)));
        const gap=distance(p,xy(a.at,b.at,t));
        if(gap<best.gap)best={s:a.s+t*(b.s-a.s),gap};
      }
      return best.s;
    };
    const landingStart=Math.max(0,r.lengthFt-levelLength);
    const tieApproach=stationAt(landingStart);
    const sidewalkTie=r.tie&&tieApproach?{
      at:r.tie, approach:tieApproach, landingFt:r.lengthFt-landingStart, modelElevationFt:r.tieFt,
      publicSidewalkVerified:false as const,
    }:null;
    const crossStations=r.crossing.flat(2).map(nearestStation);
    const crossingDetail=crossStations.length?{
      fromFt:Math.min(...crossStations),toFt:Math.max(...crossStations),
      surfaceSf:sumArea(r.crossing),
      entryFt:heightAt(Math.min(...crossStations)),exitFt:heightAt(Math.max(...crossStations)),
      vehicleProfileVerified:false as const,
    }:null;
    if(crossingDetail&&crossingDetail.toFt>landingStart-.1)
      r.errors.add('Crossing overlaps the nominal frontage landing');

    if(!known)r.errors.add('Ground coverage does not establish a shared threshold');
    else if(ffe==null)r.errors.add('One shared threshold cannot tie both routes within the trial slope');

    const stations:Station[]=r.points.map(p=>({at:p.at,distanceFt:p.s,existingFt:existing(p.at),proposedFt:heightAt(p.s)}));
    const terrainComplete=stations.length>1&&stations.every(p=>p.existingFt!=null);
    if(!terrainComplete)r.errors.add('Ground coverage is incomplete along this walk');
    const worstDelta=stations.reduce<number|null>((n,p)=>p.existingFt==null||p.proposedFt==null?n:
      Math.max(n??0,Math.abs(p.existingFt-p.proposedFt)),null);
    return {id:r.id,path:r.path,strip:r.strip,crossing:r.crossing,crossingDetail,sidewalkTie,lengthFt:r.lengthFt,stations,tieFt:r.tieFt,
      maxRunningPct:ffe==null||r.tieFt==null||r.lengthFt<=2*levelLength?null:
        100*Math.abs(r.tieFt-ffe)/(r.lengthFt-2*levelLength),
      largestSampleCutFillFt:worstDelta,terrainComplete,
      issues:[...r.errors]};
  });
  return {routes,commonFloorFt:ffe,clearWidthFt:width,nominalCrossfallPct:1,source:i.ground?.source??null,
    verified:false as const,pricingAllowed:false as const};
}
