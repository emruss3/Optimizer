import clip, { type Pair, type Polygon as ClipPolygon } from 'polygon-clipping';
import type { Polygon } from 'geojson';
import type { ParkingAisle, ParkingPoint, ParkingStall } from './parkingFacility';
import { createGroundFrame, type Pt } from '../scene/frame';

export interface ConnectedGarageLayout {
  stalls: ParkingStall[];
  aisles: ParkingAisle[];
  edges: Array<[string, string]>;
}
const empty = (): ConnectedGarageLayout => ({stalls:[],aisles:[],edges:[]});
const W=9, D=18, A=24, BAY=2*D+A;
const area=(ring:Pair[])=>Math.abs(ring.reduce((sum,[x,y],i)=>{
  const [u,v]=ring[(i+1)%ring.length]!;
  return sum+x*v-y*u;
},0))/2;

export function connectedGarageLayout(slab:Polygon, want:number, levelId:string, zFt:number, exclusions:Polygon[]=[]): ConnectedGarageLayout {
  const first=slab.coordinates[0]?.[0];
  if(!first||!Number.isFinite(first[0])||!Number.isFinite(first[1])||want<1)return empty();
  const frame=createGroundFrame(first[0]!,first[1]!);
  const rings=slab.coordinates.map(r=>r.map(frame.toFeet));
  const outer=rings[0]!;
  const segments=outer.slice(1).map((b,i)=>{
    const a=outer[i]!;
    return {dx:b[0]-a[0],dy:b[1]-a[1],len:Math.hypot(b[0]-a[0],b[1]-a[1])};
  }).sort((a,b)=>b.len-a.len);
  const major=segments[0];
  if(!major?.len)return empty();
  const ux=major.dx/major.len, uy=major.dy/major.len;
  const rect=(l:number,b:number,r:number,t:number):Pair[]=>[[l,b],[r,b],[r,t],[l,t],[l,b]];
  function trial(xDir:number,yDir:number,bandBias:number,crossBias:number) {
    const toGrid=([x,y]:Pt):Pair=>[x*xDir+y*yDir,-x*yDir+y*xDir];
    const toMap=([x,y]:Pair)=>frame.fromFeet([x*xDir-y*yDir,x*yDir+y*xDir]);
    const point=(x:number,y:number):ParkingPoint=>{
      const [px,py]=toMap([x,y]); return {x:px,y:py,zFt};
    };
    const plate=rings.map(r=>r.map(toGrid)) as ClipPolygon;
    const exclusionsInGrid=exclusions.map(p=>p.coordinates.map(r=>r.map(q=>toGrid(frame.toFeet(q)))) as ClipPolygon);
    const exclusionsWithBounds=exclusionsInGrid.map(p=>{
      const xs=p[0]!.map(q=>q[0]),ys=p[0]!.map(q=>q[1]);
      return {p,l:Math.min(...xs),r:Math.max(...xs),b:Math.min(...ys),t:Math.max(...ys)};
    });
    const xx=plate[0]!.map(p=>p[0]), yy=plate[0]!.map(p=>p[1]);
    const x0=Math.min(...xx), x1=Math.max(...xx), y0=Math.min(...yy), y1=Math.max(...yy);
    const nx=Math.floor((x1-x0-2)/W);
    if(nx<1||y1-y0<A+D)return {layout:empty(),score:0};
    const startX=x0+(x1-x0-nx*W)/2;
    const column=(i:number)=>startX+i*W;
    const inside=(test:Pair[])=>{
      try {
        if(clip.difference([test],plate).some(p=>area(p[0]!)>0.01))return false;
        const [l,b]=test[0]!,[r,t]=test[2]!;
        return !exclusionsWithBounds.some(e=>e.r>l&&e.l<r&&e.t>b&&e.b<t&&clip.intersection([test],e.p).some(p=>area(p[0]!)>0.01));
      }
      catch {return false;}
    };
    const bands:number[]=[];
    const n=Math.floor((y1-y0)/BAY);
    if(!n) bands.push(bandBias<.5?y1-D-A/2:y0+D+A/2);
    else {
      const slack=y1-y0-n*BAY;
      for(let i=0;i<n;i++)bands.push(y0+slack*bandBias+(i+.5)*BAY);
    }
    // A three-cell (27 ft) cross aisle is left unstriped. Open only those
    // portions whose full width fits inside the slab, including around voids.
    const cross=Math.max(0,Math.min(nx-3,Math.round((nx-3)*crossBias)));
    const reserve=bands.length>1&&nx>=7;
    const layout=empty();
    const rowAisles:Array<{id:string;row:number;start:number;end:number}>=[];
    for(const [row,y] of bands.entries()){
      let i=0;
      while(i<nx){
        if(!inside(rect(column(i),y-A/2,column(i+1),y+A/2))){i++;continue;}
        const start=i++;
        while(i<nx&&inside(rect(column(i),y-A/2,column(i+1),y+A/2)))i++;
        const end=i;
        const id=`${levelId}-aisle-${row}-${start}`;
        const placed:ParkingStall[]=[];
        if(end-start>=2) for(let c=start;c<end;c++){
          if(reserve&&c>=cross&&c<cross+3)continue;
          for(const side of [-1,1]){
            const a=y+side*A/2, b=a+side*D;
            const footprint=rect(column(c),Math.min(a,b),column(c+1),Math.max(a,b));
            if(!inside(footprint))continue;
            const stallId=`${id}-stall-${c}-${side<0?'S':'N'}`;
            placed.push({id:stallId,class:'standard',levelId,centroidFt:point(column(c)+W/2,(a+b)/2),reachable:null,footprint:footprint.map(toMap)});
          }
        }
        if(!placed.length)continue;
        layout.aisles.push({id,levelId,centerlineFt:[point(column(start),y),point(column(end),y)],widthFt:A});
        rowAisles.push({id,row,start,end});
        layout.stalls.push(...placed);
        for(const stall of placed)layout.edges.push([id,stall.id]);
      }
    }
    if(reserve) for(let r=0;r+1<bands.length;r++){
      const a=rowAisles.find(x=>x.row===r&&x.start<=cross&&x.end>=cross+3);
      const b=rowAisles.find(x=>x.row===r+1&&x.start<=cross&&x.end>=cross+3);
      const lo=bands[r]!,hi=bands[r+1]!;
      if(!a||!b||!inside(rect(column(cross),lo,column(cross+3),hi)))continue;
      const id=`${levelId}-cross-${r}`;
      layout.aisles.push({id,levelId,centerlineFt:[point(column(cross+1.5),lo),point(column(cross+1.5),hi)],widthFt:27});
      layout.edges.push([a.id,id],[id,b.id]);
    }
    const adj=new Map<string,string[]>();
    for(const [a,b] of layout.edges){
      adj.set(a,[...(adj.get(a)??[]),b]);adj.set(b,[...(adj.get(b)??[]),a]);
    }
    const stallIds=new Set(layout.stalls.map(s=>s.id));
    const seen=new Set<string>();
    const components:Array<{ids:Set<string>;n:number}>=[];
    for(const start of adj.keys()){
      if(seen.has(start))continue;
      const ids=new Set([start]), queue=[start];
      seen.add(start);
      for(let i=0;i<queue.length;i++)for(const n of adj.get(queue[i]!)??[])if(!seen.has(n)){
        seen.add(n);ids.add(n);queue.push(n);
      }
      components.push({ids,n:queue.filter(id=>stallIds.has(id)).length});
    }
    // Only count modules served by the largest continuous internal network.
    // They are not counted as street-reachable until a portal and frontage link exist.
    const best=components.sort((a,b)=>b.n-a.n)[0];
    if(!best)return {layout:empty(),score:0};
    const stalls=layout.stalls.filter(s=>best.ids.has(s.id)).slice(0,want);
    const keep=new Set([...layout.aisles.filter(a=>best.ids.has(a.id)).map(a=>a.id),...stalls.map(s=>s.id)]);
    return {layout:{stalls,aisles:layout.aisles.filter(a=>keep.has(a.id)),edges:layout.edges.filter(([a,b])=>keep.has(a)&&keep.has(b))},score:stalls.length};
  }
  let best={layout:empty(),score:0};
  for(const [x,y] of [[ux,uy],[-uy,ux]] as Pt[]) for(const offset of [.5,0,1]) for(const cross of [.5,.12,.88]){
    const next=trial(x,y,offset,cross);
    if(next.score>best.score)best=next;
    if(best.score===want)return best.layout;
  }
  return best.layout;
}
