import { pointInPolygon, type Pt } from '../scene/frame';
import type { ScenePolygons } from '../scene/types';
import type { SectionGround } from '../scene/sheetSvg';

const d=(a:Pt,b:Pt)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const lerp=(a:Pt,b:Pt,t:number):Pt=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
const inAreas=(p:Pt,ps:ScenePolygons)=>ps.some(poly=>pointInPolygon(p[0],p[1],poly));

interface SiteDischargeInput {
  parcel:ScenePolygons;
  obstacles:ScenePolygons;
  frontage:Pt[];
  departures:readonly {id:string;door:Pt;outside:Pt}[];
  ground:SectionGround|null;
  buildingId:string;
  /** Optional crossing concept: keep the final landing out of the drive and discourage walking along it. */
  crossingPavement?:ScenePolygons;
}
const sample=(a:Pt,b:Pt,step:number)=>{
  const count=Math.max(1,Math.ceil(d(a,b)/step));
  return Array.from({length:count+1},(_,i)=>lerp(a,b,i/count));
};

/** Searches the recorded parcel and frontage, avoiding buildings and
 * selected obstacles. Routes and grades are schematic, not a sidewalk or
 * public-way certification. No frontage/terrain is invented. */
export function modelSiteDischarge(input:SiteDischargeInput) {
  const {parcel,obstacles,frontage,departures,ground,buildingId}=input;
  if(!parcel.length||!frontage.slice(1).some((p,i)=>d(p,frontage[i]!)>.01))return null;
  const coords=parcel.flat(2), step=4;
  const minX=Math.min(...coords.map(p=>p[0])), maxX=Math.max(...coords.map(p=>p[0]));
  const minY=Math.min(...coords.map(p=>p[1])), maxY=Math.max(...coords.map(p=>p[1]));
  if((maxX-minX)*(maxY-minY)>900000)return null;
  const usable=(p:Pt)=>inAreas(p,parcel)&&!inAreas(p,obstacles);
  const clear=(a:Pt,b:Pt)=>{
    const len=d(a,b);
    if(len<.01)return usable(a);
    const x=2*(a[1]-b[1])/len, y=2*(b[0]-a[0])/len;
    return sample(a,b,.8).every(p=>usable(p)&&usable([p[0]+x,p[1]+y])&&usable([p[0]-x,p[1]-y]));
  };
  const z=(p:Pt)=>{
    const at=ground?.at(p);
    const value=ground?.grading?at?.assumed:at?.existing;
    return value!=null&&Number.isFinite(value)?value:null;
  };
  const weighted=(a:Pt,b:Pt)=>{
    const za=z(a),zb=z(b),span=d(a,b);
    const onPavement=input.crossingPavement?.length
      ? sample(a,b,1).filter(p=>inAreas(p,input.crossingPavement!)).length/sample(a,b,1).length : 0;
    return span+(za==null||zb==null?0:15*Math.max(0,Math.abs(za-zb)-span*.05))+span*onPavement*4;
  };
  const graph=new Map<string,Pt>();
  for(let x=minX+2;x<maxX;x+=step)for(let y=minY+2;y<maxY;y+=step){
    if(usable([x,y]))graph.set(`${Math.round((x-minX-2)/step)}/${Math.round((y-minY-2)/step)}`,[x,y]);
  }
  const targets=frontage.slice(1).flatMap((b,i)=>sample(frontage[i]!,b,4));
  const finish=new Map<string,Pt>();
  for(const [k,p] of graph){
    // Near the mapped frontage, allow the final short tie across the parcel line.
    const q=targets.filter(q=>d(p,q)<=(input.crossingPavement?.length?10:7)).sort((a,b)=>d(p,a)-d(p,b)).find(q=>{
      if(!sample(p,q,.8).every((s,i,arr)=>!inAreas(s,obstacles)&&(i>=arr.length-2||inAreas(s,parcel))))return false;
      if(!input.crossingPavement?.length)return true;
      const dist=d(p,q);
      if(dist<5)return false;
      const dx=(q[1]-p[1])/dist*2,dy=(p[0]-q[0])/dist*2;
      return sample(lerp(q,p,5/dist),q,.5).every(s=>[s,[s[0]+dx,s[1]+dy],[s[0]-dx,s[1]-dy]]
        .every(t=>!inAreas(t as Pt,input.crossingPavement!)));
    });
    if(q)finish.set(k,q);
  }
  const terminalUsed:Pt[]=[];
  const routes=departures.map(exit=>{
    // The threshold itself may be on the footprint boundary. The remaining
    // connector cannot jump a drive, wall, or another footprint to reach the grid.
    const connector=sample(exit.door,exit.outside,.4).slice(1).every(usable);
    const initial=connector?[...graph].filter(([,p])=>d(p,exit.outside)<=8&&clear(exit.outside,p)):[];
    const best=new Map(initial.map(([k,p])=>[k,d(p,exit.outside)]));
    const queue=new Set(best.keys());
    const prev=new Map<string,string>();
    let end:string|undefined;
    while(queue.size){
      let k:string|undefined;
      for(const q of queue)if(k==null||best.get(q)!<best.get(k)!)k=q;
      if(k==null)break;
      queue.delete(k);
      const terminal=finish.get(k);
      if(terminal&&terminalUsed.every(t=>d(t,terminal)>5)){end=k;break;}
      const [i,j]=k.split('/').map(Number);
      for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1],[1,-1],[-1,1]]){
        const next=`${i!+dx!}/${j!+dy!}`, p=graph.get(next), here=graph.get(k)!;
        if(!p||!clear(here,p))continue;
        const length=best.get(k)!+weighted(here,p);
        if(length>=(best.get(next)??Infinity))continue;
        best.set(next,length);prev.set(next,k);queue.add(next);
      }
    }
    if(!end)return {id:exit.id,path:[] as Pt[],stations:[] as {at:Pt;gradeFt:number|null}[],maxRunningPct:null,maxCrossPct:null,thresholdDeltaFt:null};
    const terminal=finish.get(end)!;terminalUsed.push(terminal);
    const reverse:Pt[]=[terminal];
    for(let k:string|undefined=end;k;k=prev.get(k))reverse.push(graph.get(k)!);
    const path=[exit.door,exit.outside,...reverse.reverse()];
    const knots=path.slice(1).flatMap((b,i)=>sample(path[i]!,b,2).slice(i===0?0:1));
    const stations=knots.map(at=>({at,gradeFt:z(at)}));
    let maxRunningPct=0,maxCrossPct=0, complete=stations.every(p=>p.gradeFt!=null), crossComplete=true;
    for(let i=1;i<stations.length;i++){
      const a=stations[i-1]!,b=stations[i]!,gap=d(a.at,b.at);
      if(gap<.01)continue;
      if(a.gradeFt!=null&&b.gradeFt!=null)maxRunningPct=Math.max(maxRunningPct,100*Math.abs(b.gradeFt-a.gradeFt)/gap);
      else complete=false;
      const mid=lerp(a.at,b.at,.5), x=2*(a.at[1]-b.at[1])/gap, y=2*(b.at[0]-a.at[0])/gap;
      const l=z([mid[0]+x,mid[1]+y]),r=z([mid[0]-x,mid[1]-y]);
      if(l==null||r==null)crossComplete=false;else maxCrossPct=Math.max(maxCrossPct,100*Math.abs(l-r)/4);
    }
    const pad=ground?.padsFt.get(buildingId), doorGrade=z(exit.door);
    return {id:exit.id,path,stations,maxRunningPct:complete?maxRunningPct:null,maxCrossPct:crossComplete?maxCrossPct:null,
      thresholdDeltaFt:pad!=null&&Number.isFinite(pad)&&doorGrade!=null?doorGrade-pad:null};
  });
  return {routes:routes.map(r=>({
    ...r,
    // Compare against the ordinary walking-surface screen only. Ramps,
    // landings, abrupt transitions, and the public way still need evidence.
    walkingSurfaceScreen: !r.path.length ? 'no-route' as const
      : (r.maxRunningPct??0)>5||(r.maxCrossPct??0)>100/48||Math.abs(r.thresholdDeltaFt??0)>1/24 ? 'needs-redesign' as const
      : r.maxRunningPct==null||r.maxCrossPct==null||r.thresholdDeltaFt==null ? 'unmeasured' as const : 'within-sampled-limits' as const,
  })),groundSource:ground?.source??null,verified:false as const};
}
