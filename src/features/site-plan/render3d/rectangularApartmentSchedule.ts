import type { Pt } from '../scene/frame';
import type { SceneBuilding } from '../scene/types';
import { apartmentFloorArea, reconcileApartmentGross } from './apartmentFloorArea';
import { apartmentWindowElevations, floorWindowSpans } from './apartmentWindowElevation';
import { conceptReturnStair, draftMultifamilyFloorRoutes, type ConceptReturnStairCriteria } from './multifamilyFloorRoutes';
import { fitStudyUnit, type StudyPlate } from './unitStudy';

const specs = [
  { type:'studio', label:'Studio', minWidth:13.5, minDepth:21 },
  { type:'1br', label:'1 bed', minWidth:22.5, minDepth:25 },
  { type:'2br', label:'2 beds', minWidth:33, minDepth:25 },
  { type:'3br', label:'3 beds', minWidth:49.5, minDepth:28.5 },
] as const;
type Run = {start:number; end:number; bank:0|1};
type Packing = {counts:number[]; runs:number[][]; used:number};
const sum = (a:number[])=>a.reduce((x,y)=>x+y,0);

/** Produce independent floor records inside one unchanged, simple rectangular
 * shell. This is a bounded project study, not a site or code solver. Missing
 * regulatory, discharge, structure and pricing evidence never becomes a pass. */
export function rectangularApartmentSchedule(building:SceneBuilding, input:{
  parentRevision:string; stair:ConceptReturnStairCriteria;
  lobbyWidthFt:number; maxHomesPerFloor?:number; mirrorBanks?:boolean;
}) {
  const n=building.floors.value, shell=building.polygons[0]?.[0], mix=building.unitMix;
  if (!input.parentRevision || building.use!=='apartments' || building.parkingLevels!==0 ||
    !Number.isInteger(n) || n<2 || n>5 || building.polygons.length!==1 || building.polygons[0]?.length!==1 ||
    !shell || !mix?.length || new Set(mix.map(m=>m.type)).size!==mix.length || mix.some(m=>
      !specs.some(s=>s.type===m.type) || !Number.isInteger(m.count) || m.count<0 || !Number.isFinite(m.avgSqft) || m.avgSqft<=0)) return null;
  const dist=(a:Pt,b:Pt)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  const dot=(a:Pt,b:Pt)=>a[0]*b[0]+a[1]*b[1];
  const delta=(a:Pt,b:Pt):Pt=>[a[0]-b[0],a[1]-b[1]];
  const ring=shell.length===5 && dist(shell[0]!,shell[4]!)<.005 ? shell.slice(0,4) : shell;
  if(ring.length!==4 || ring.some(p=>!p.every(Number.isFinite)))return null;
  const start=ring.reduce((j,a,i)=>dist(a,ring[(i+1)%4]!)>dist(ring[j]!,ring[(j+1)%4]!)?i:j,0);
  const [a,b,c,d]=[0,1,2,3].map(i=>ring[(start+i)%4]!) as [Pt,Pt,Pt,Pt];
  const length=dist(a,b), axis=delta(b,a);
  if(length<85 || length>230)return null;
  const u:Pt=[axis[0]/length,axis[1]/length];
  let v:Pt=[-u[1],u[0]];
  if(dot(delta(d,a),v)<0)v=[-v[0],-v[1]];
  const depth=Math.min(dot(delta(d,a),v),dot(delta(c,b),v));
  if(depth<54 || depth>90 || Math.abs(dot(delta(d,a),u))>.05 || Math.abs(dot(delta(c,b),u))>.05 ||
    Math.abs(dot(delta(d,a),v)-dot(delta(c,b),v))>.05)return null;
  const hall=Math.max(6,building.apartmentBrief?.corridorFt??0);
  const bank=(depth-hall)/2, far=bank+hall;
  const place=(x:number,y:number):Pt=>{
    const across=input.mirrorBanks?depth-y:y;
    return [a[0]+x*u[0]+across*v[0],a[1]+x*u[1]+across*v[1]];
  };
  const box=(x:number,y:number,w:number,h:number):Pt[]=>[place(x,y),place(x+w,y),place(x+w,y+h),place(x,y+h)];
  const bases=[0,...building.height.levelsFt.slice(0,-1)];
  const rises=building.height.levelsFt.map((top,i)=>top-bases[i]!);
  if(rises.length!==n || rises.some(r=>!Number.isFinite(r)||r<=0))return null;
  const controllingRiseFt=Math.max(...rises.slice(0,-1));
  const stair=conceptReturnStair(controllingRiseFt,input.stair);
  if(!stair||!Number.isFinite(input.lobbyWidthFt)||input.lobbyWidthFt<10||bank<stair.minimumBoxDepthFt+1)return null;
  const stairW=Math.max(9,stair.minimumBoxWidthFt+.5), stairD=stair.minimumBoxDepthFt+.5;
  const liftW=16, liftD=12, liftX=(length-liftW)/2;
  const cores=[box(0,bank-stairD,stairW,stairD),box(length-stairW,far,stairW,stairD),box(liftX,bank-liftD,liftW,liftD)];
  const corridors:StudyPlate['corridors']=[[place(0,depth/2),place(length,depth/2)]];
  const targets=specs.map(spec=>mix.find(m=>m.type===spec.type)?.count??0);
  const limit=Math.min(24,input.maxHomesPerFloor??Math.ceil(sum(targets)/n));
  if(!Number.isInteger(limit)||limit<1)return null;
  const avg=specs.map(spec=>mix.find(m=>m.type===spec.type)?.avgSqft??0);
  const widths=specs.map((spec,i)=>Math.ceil((Math.max(spec.minWidth,avg[i]!/bank)+.125)*20)/20);
  const windowBudget=specs.map((s,i)=>targets[i]!>0 && bank>=s.minDepth+.125 ? targets[i]! : 0);
  const choose=(runs:Run[], remaining:number[], leftFloors:number)=>{
    const desired=remaining.map(c=>c/leftFloors);
    let states=new Map<string,Packing>([['0,0,0,0',{counts:[0,0,0,0],runs:[],used:0}]]);
    const ranking=(p:Packing)=>{
      const distance=p.counts.reduce((s,c,i)=>s+Math.abs(c-desired[i]!),0);
      return sum(p.counts)*1000-distance*10+p.used*.001;
    };
    for(const run of runs){
      const options:number[][]=[];
      const row=[0,0,0,0];
      const fill=(i:number,left:number,count:number)=>{
        if(i===specs.length){options.push([...row]);return;}
        for(let k=0;k<=Math.min(remaining[i]!,limit-count)&&k*widths[i]!<=left+1e-7;k++){
          row[i]=k;fill(i+1,left-k*widths[i]!,count+k);
        }
      };
      fill(0,run.end-run.start,0);
      const next=new Map<string,Packing>();
      for(const p of states.values())for(const option of options){
        const counts=p.counts.map((c,i)=>c+option[i]!);
        if(sum(counts)>limit||counts.some((c,i)=>c>remaining[i]!))continue;
        const used=p.used+option.reduce((s,c,i)=>s+c*widths[i]!,0);
        if((next.get(counts.join(','))?.used??-1)<used)next.set(counts.join(','),{counts,runs:[...p.runs,option],used});
      }
      // Retain the best 512 partial schedules. This bounds work and does not
      // claim an exhaustive optimum across the whole building.
      states=new Map([...next].sort(([,a],[,b])=>ranking(b)-ranking(a)).slice(0,512));
    }
    return [...states.values()].sort((a,b)=>ranking(b)-ranking(a))[0];
  };
  const floors:StudyPlate[]=[];
  const remaining=[...windowBudget];
  for(let story=0;story<n;story++){
    const lobby=story===0?input.lobbyWidthFt:0;
    const runs:Run[]=[{start:stairW,end:liftX,bank:0},{start:liftX+liftW+lobby,end:length,bank:0},
      {start:0,end:length-stairW,bank:1}];
    if(runs.some(r=>r.end<r.start))return null;
    const packed=choose(runs,remaining,n-story);
    if(!packed||!sum(packed.counts))return null;
    const units:StudyPlate['units']=[];
    runs.forEach((run,i)=>{
      let x=run.start;
      for(const [j,k] of packed.runs[i]!.entries())for(let count=0;count<k;count++){
        const ring=box(x,run.bank===0?0:far,widths[j]!,bank);
        const spec=specs[j]!;
        units.push({key:units.length,type:spec.type,label:spec.label,ring,...fitStudyUnit(spec.type,ring,corridors,building.polygons,hall)});
        x+=widths[j]!;
      }
    });
    packed.counts.forEach((c,i)=>{remaining[i]!-=c;});
    floors.push({footprint:building.polygons,units,corridors,corridorFt:hall,cores,coreKinds:['stair','stair','elevator-bank'],
      services:lobby?[box(liftX+liftW,0,lobby,bank)]:[],serviceNames:lobby?['Entry lobby reservation']:[]});
  }
  const studyId=`${input.parentRevision}:frontage-fit:${building.id}:${input.mirrorBanks?"mirrored":"standard"}:${limit}:${input.lobbyWidthFt}`;
  const floorIds=floors.map((_,i)=>`${studyId}:story:${i+1}`);
  const floorAreas=floors.map((floor,i)=>apartmentFloorArea(floor,floorIds[i]!));
  const elevations=apartmentWindowElevations(floors);
  const unresolvedOpenings=floors.flatMap((floor,i)=>{
    const keys=new Set(elevations.flatMap(e=>e.byFloor[i]!.map(w=>w.key)));
    return floorWindowSpans(floor).filter(w=>!keys.has(w.key)).map(w=>`${floorIds[i]}:opening:${w.key}`);
  });
  const routes=floors.map((floor,i)=>draftMultifamilyFloorRoutes(floor,{floorId:floorIds[i]!,levelFt:bases[i]!,
    isDischargeFloor:i===0,controllingRiseFt,criteria:input.stair}));
  const units=floors.flatMap((floor,i)=>floor.units.map(u=>({id:`${floorIds[i]}:unit:${u.key}`,story:i+1,type:u.type,
    fitted:!!u.fit,reason:u.reason,windows:u.fit?.windows?.length??0})));
  return {parentRevision:input.parentRevision,studyId,
    targetHomes:sum(targets),modeledHomes:units.filter(u=>u.fitted).length,floors,floorIds,units,floorAreas,elevations,
    unresolvedOpenings,routes,gross:reconcileApartmentGross(floorAreas,building.grossSqFt?.value??null,n),
    heightBasis:building.height.note,controllingRiseFt,status:'unpriced-concept' as const,siteDischargeVerified:false as const};
}
