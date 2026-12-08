import { pointInPolygon, type Pt } from '../scene/frame';
import type { UnitFit } from './unitStudy';

const len=(a:Pt,b:Pt)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const mix=(a:Pt,b:Pt,t:number):Pt=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
const turn=(a:Pt,b:Pt,c:Pt)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
function intersects(a:Pt,b:Pt,c:Pt,d:Pt) {
  if([0,1].some(i=>Math.max(a[i]!,b[i]!)+1e-6<Math.min(c[i]!,d[i]!)||
    Math.max(c[i]!,d[i]!)+1e-6<Math.min(a[i]!,b[i]!)))return false;
  return turn(a,b,c)*turn(a,b,d)<=1e-8&&turn(c,d,a)*turn(c,d,b)<=1e-8;
}

/** Study-only routes from sampled corners of occupiable rooms. Avoid drawn
 * partitions and never assume a path through an unmodeled door. Inset samples,
 * wall thickness and furniture keep this separate from an actual clearance check. */
export function traceUnitExitTravel(fit:UnitFit) {
  const perimeter=fit.perimeter??[[0,0],[fit.width,0],[fit.width,fit.depth],[0,fit.depth]];
  const inside=(p:Pt)=>pointInPolygon(p[0],p[1],[perimeter as Pt[]]);
  const clear=(a:Pt,b:Pt)=>[.05,.25,.5,.75,.95].every(t=>inside(mix(a,b,t)))&&
    !fit.partitions.some(([c,d])=>intersects(a,b,c,d));
  const start:Pt=[fit.entry[0],fit.entry[1]+.12];
  if(!inside(start))return null;
  const nodes:Pt[]=[start];
  const grid=new Map<string,number>();
  for(let x=.5;x<fit.width;x++)for(let y=.5;y<fit.depth;y++){
    const p:Pt=[x,y];if(inside(p)){grid.set(`${x}/${y}`,nodes.length);nodes.push(p);}
  }
  const edges:number[][]=nodes.map(()=>[]);
  const link=(i:number,j:number)=>{
    if(clear(nodes[i]!,nodes[j]!)){edges[i]!.push(j);edges[j]!.push(i);}
  };
  for(let i=1;i<nodes.length;i++){
    const [x,y]=nodes[i]!;
    for(const [dx,dy] of [[1,0],[0,1],[1,1],[-1,1]]) {
      const j=grid.get(`${x+dx!}/${y+dy!}`);if(j!=null)link(i,j);
    }
    if(len(start,nodes[i]!)<2.1)link(0,i);
  }
  const rooms=fit.roomRects.filter(r=>r.kind==='bed'||r.kind==='living'||r.kind==='kitchen');
  const targets=rooms.flatMap(({name,box:[x,y,w,h]})=>{
    const ix=Math.min(.35,w/3),iy=Math.min(.35,h/3);
    return ([[x+ix,y+iy],[x+ix,y+h-iy],[x+w-ix,y+iy],[x+w-ix,y+h-iy]] as Pt[]).map(p=>{
      const idx=nodes.length;
      nodes.push(p);edges.push([]);
      for(const [j,q] of nodes.entries())if(j<idx&&len(q,p)<2.1)link(idx,j);
      return {name,p,idx};
    });
  });
  const distance=nodes.map(()=>Infinity), previous=nodes.map(()=>-1);
  const queue:number[]=[0];
  distance[0]=len(start,fit.entry);
  while(queue.length){
    let k=0;
    for(let i=1;i<queue.length;i++)if(distance[queue[i]!]!<distance[queue[k]!]!)k=i;
    const i=queue.splice(k,1)[0]!;
    for(const j of edges[i]!) {
      const d=distance[i]!+len(nodes[i]!,nodes[j]!);
      if(d>=distance[j]!)continue;
      distance[j]=d;previous[j]=i;
      if(!queue.includes(j))queue.push(j);
    }
  }
  const samples=targets.map(t=>{
    if(!Number.isFinite(distance[t.idx]))return {room:t.name, at:t.p, distanceFt:null, points:[] as Pt[]};
    const points:Pt[]=[];
    for(let n=t.idx;n>=0;n=previous[n]!)points.push(nodes[n]!);
    points.push(fit.entry);
    return {room:t.name,at:t.p,distanceFt:distance[t.idx]!,points};
  });
  const longest=samples.reduce<(typeof samples)[number]|null>((best,row)=>
    row.distanceFt!=null&&row.distanceFt>(best?.distanceFt??-1)?row:best,null);
  return {samples,longest,unrouted:samples.filter(s=>s.distanceFt==null).length};
}
