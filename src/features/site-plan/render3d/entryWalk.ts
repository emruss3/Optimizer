import polygonClipping from 'polygon-clipping';
import { pointInPolygon } from '../scene/frame';
import type { ModeledEntry } from '../ui/architecture/kit';
import { distance, fitAnchoredWalk, fitSidewalk, PROTECTED_WALK_M, sampleWalk, sectionWalk, SITE_WALK_GRADE, towards, WALK_CROSS_GRADE,
  type FinishedWalk, type XY } from './walkGrading';

type Polygon = polygonClipping.Polygon;
type Paving = { polygon: Polygon; kind?: string };
export interface EntryCheck { id: string; state: 'connected' | 'blocked'; reason: string; walk?: FinishedWalk; landing?: FinishedWalk }
export interface EntryWalkingPlan { walks: FinishedWalk[]; entries: EntryCheck[]; frontageGaps: number }
export interface EntrySite {
  parcel: XY[];
  frontage: XY[];
  entries: { id: string; door: ModeledEntry }[];
  buildings: Paving[];
  hazards: Paving[];
  vehicles: Paving[];
}
const half=PROTECTED_WALK_M/2, landingM=PROTECTED_WALK_M+.06;
const axis=(p:XY,n:XY,t:number,b=0):XY=>[p[0]+n[0]*t-n[1]*b,p[1]+n[1]*t+n[0]*b];
const area=(p: Polygon) => p.reduce((s,r,i)=>s+(i?-1:1)*Math.abs(r.reduce((a,q,j)=>{
  const b=r[(j+1)%r.length]!;
  return a+q[0]*b[1]-q[1]*b[0];
},0))/2,0);
const ring=(pts:XY[])=>[...pts,pts[0]!];
const landArea=(door:ModeledEntry):Polygon=>[ring([axis(door.at,door.normal,.02,-half),axis(door.at,door.normal,landingM,-half),
  axis(door.at,door.normal,landingM,half),axis(door.at,door.normal,.02,half)])];
const overlaps=(a:Polygon,b:Polygon)=>polygonClipping.intersection(a,b).some(p=>area(p)>.004);

type Box = { minX:number; maxX:number; minY:number; maxY:number };
const boxOf=(poly:Polygon):Box=>{
  let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
  for(const r of poly) for(const q of r){ minX=Math.min(minX,q[0]); maxX=Math.max(maxX,q[0]); minY=Math.min(minY,q[1]); maxY=Math.max(maxY,q[1]); }
  return {minX,maxX,minY,maxY};
};
const inBox=(p:XY,b:Box,pad=0)=>p[0]>=b.minX-pad&&p[0]<=b.maxX+pad&&p[1]>=b.minY-pad&&p[1]<=b.maxY+pad;

/** Verify the *whole* concrete footprint, including the outside of bends;
 * a clear centerline is not a protected walk. */
const clearMesh=(walk:FinishedWalk, parcel:Polygon, obstacles:readonly Paving[]) =>
  walk.triangles.every(t=>{
    const [a,b,c]=t.pts.map(p=>[p[0],p[1]] as XY) as [XY,XY,XY];
    const shape=[ring([a,b,c])];
    return !polygonClipping.difference(shape,parcel).some(p=>area(p)>.004)
      && obstacles.every(o=>!overlaps(shape,o.polygon));
  });

/** Free metres along the door normal before a vehicle, building, hazard or the parcel edge.
 * A protected corridor needs the landing plus a clear start cell outside the drive. */
export function clearAlongNormal(
  at: XY, normal: XY, parcel: XY[], obstacles: readonly Paving[], maxM = 40,
): number {
  if(parcel.length<3)return 0;
  let clear=0;
  for(let d=.5;d<=maxM;d+=.5){
    const p=axis(at,normal,d);
    if(!pointInPolygon(...p,[parcel])||obstacles.some(o=>pointInPolygon(...p,o.polygon)))break;
    clear=d;
  }
  return clear;
}

/** Door illustration may favour the mapped street-facing facade only if its
 * landing fits outside the drive and a short clear run leaves the landing for a corridor.
 * Indices match the building's outside ring. */
export function chooseEntryFace(
  walls: readonly { at: XY; normal: XY; length: number; index: number }[], parcel: XY[], frontage: XY[], obstacles: Paving[],
) {
  if(parcel.length<3||frontage.length<2)return undefined;
  const targets=sampleWalk(frontage,4).map(p=>p.at);
  const need=landingM+1;
  return walls.flatMap(w=>{
    if(w.length<3.9)return [];
    const candidates=targets.filter(t=>(t[0]-w.at[0])*w.normal[0]+(t[1]-w.at[1])*w.normal[1]>2);
    if(!candidates.length)return [];
    // The shown door can be offset within its middle bay. Test a wider
    // envelope than the minimum clear width before choosing the face.
    const clear=[-.85,0,.85].every(i=> {
      const landing=landArea({at:axis(w.at,w.normal,0,i),normal:w.normal,z:0});
      return !polygonClipping.difference(landing,[parcel]).some(p=>area(p)>.004)&&!obstacles.some(o=>overlaps(landing,o.polygon));
    });
    if(!clear)return [];
    const open=clearAlongNormal(w.at,w.normal,parcel,obstacles);
    // Prefer a face with room for the landing and a corridor start; a face that
    // opens straight into parking (451 Ponder Bldg 2 engine door) never connects.
    if(open<need)return [];
    return [{ index:w.index, distance:Math.min(...candidates.map(t=>distance(t,w.at))), open }];
  }).sort((a,b)=>b.open-a.open||a.distance-b.distance)[0]?.index;
}

/** Contiguous vehicle run along the frontage strip that may still carry the sidewalk
 * without a modeled apron: a driveway mouth, not a drive aisle or parking edge (~40 ft). */
export const DRIVEWAY_MOUTH_MAX_M = 12;

/** Max contiguous soft-drive centreline for a door walk: cross the aisle, do not ride it.
 * Wider than DRIVEWAY_MOUTH_MAX_M to cover a MF court aisle cross (~21 m on live 823c9300
 * Bldg 2); still rejects the old ~46 m lengthwise aisle ride. */
export const ENTRY_DRIVE_CROSS_MAX_M = 24;

/** Facade may keep chooseEntryFace over the engine door only when that face opens at least
 * this far past parking/buildings. Live 451 Ponder Bldg 3 face 2 is ~24 m clear; shorter
 * facade wins must not steal working engine doors (Bldg 1/2 soft-drive paths). */
export const ENTRY_FACE_CLEAR_OVERRIDE_M = 20;

/** Lower bound for the "landing fits, parking seals" engine-face band. Below this the
 * engine door is too tight for a corridor start and soft-drive may still connect it;
 * do not replace it with a long-open facade that burns the search budget (Bldg 1). */
export const ENTRY_FACE_SEAL_MIN_M = 2.5;

/** Vehicle kinds a door walk may cross (drive aisle / driveway), matching the frontage
 * strip's mouth policy. Parking stalls stay hard barriers — a protected corridor does not
 * run through a stall. Live 451 Ponder plan 823c9300: treating the single drive as a hard
 * barrier sealed every lawn path (0/3); with drives soft, two doors reach frontage. */
export function isCrossableDrive(kind: string | undefined): boolean {
  const k = (kind || '').toLowerCase();
  return k === 'drive' || k === 'driveway' || k === 'parking-aisle' || k === 'circulation';
}

function frontageWalks(site:EntrySite, baseline:(x:number,y:number)=>number,
  crossing:(x:number,y:number)=>number|null):{walks:FinishedWalk[];gaps:number}{
  const {parcel,frontage,vehicles,buildings,hazards}=site;
  const points=sampleWalk(frontage,1);
  if(points.length<2||parcel.length<3)return {walks:[],gaps:0};
  // Reserve the strip just inside the mapped frontage. No sidewalk is drawn
  // in a road lane or on a parcel selected merely because it was nearby.
  const doc=(at:XY,i:number)=>{
    const a=points[Math.max(0,i-1)]!.at,b=points[Math.min(points.length-1,i+1)]!.at;
    const length=distance(a,b);
    const n:XY=[(a[1]-b[1])/length,(b[0]-a[0])/length];
    const contours=[axis(at,n,1.15), axis(at,n,-1.15)];
    return contours.find(q=>pointInPolygon(...q,[parcel]))??null;
  };
  const line=points.map((p,i)=>doc(p.at,i));
  // Classify each strip sample: ok (lawn or apron-tied vehicle), mouth (short
  // driveway without apron), or gap (building/hazard/off-parcel/long aisle).
  type Kind = 'ok' | 'mouth' | 'gap';
  const kind: Kind[] = line.map(q=>{
    if(!q||!pointInPolygon(...q,[parcel])||contains(q,[...buildings,...hazards]))return 'gap';
    if(!contains(q,vehicles)||crossing(...q)!=null)return 'ok';
    return 'mouth';
  });
  for(let i=0;i<kind.length;){
    if(kind[i]!=='mouth'){i++;continue;}
    let j=i, runM=0;
    while(j<kind.length&&kind[j]==='mouth'){
      if(j>i&&line[j-1]&&line[j])runM+=distance(line[j-1]!,line[j]!);
      j++;
    }
    // A run longer than a driveway mouth is a drive aisle / parking edge: gap it.
    if(runM>DRIVEWAY_MOUTH_MAX_M)for(let k=i;k<j;k++)kind[k]='gap';
    i=j;
  }
  const groups:XY[][]=[];let group:XY[]=[];
  const emit=()=>{if(group.length>1)groups.push(group);group=[];};
  for(let i=0;i<line.length;i++){
    const q=line[i];
    if(!q||kind[i]==='gap'){emit();continue;}
    group.push(q);
  }
  emit();
  let unsupported=groups.length===1&&groups[0]?.length===line.length?0:Math.max(1,groups.length-1);
  const walks=groups.flatMap((g,i)=>{
    // Prefer a modeled apron/drive crossing height when the grade plan has one;
    // otherwise hold the public baseline so entry walks and the strip share a datum.
    const datum=(x:number,y:number)=>crossing(x,y)??baseline(x,y);
    const profile=fitSidewalk(g,datum);
    const w=sectionWalk(`mapped-frontage-${i+1}`,'frontage',profile,PROTECTED_WALK_M,datum);
    if(!w){unsupported++;return [];}
    // Never use profile smoothing to sneak a walk across an incompatible
    // driveway. Retain the good portion on either side of a missing tie.
    const supported = (deck: FinishedWalk, t: FinishedWalk['triangles'][number]) => {
      const pts=t.pts.map(p=>[p[0],p[1]] as XY) as [XY,XY,XY],shape=[ring(pts)];
      if(polygonClipping.difference(shape,[parcel]).some(p=>area(p)>.025))return false;
      if([...hazards,...buildings].some(o=>overlaps(shape,o.polygon)))return false;
      return !vehicles.some(v=>polygonClipping.intersection(shape,v.polygon).some(poly=>area(poly)>.005&&
        poly[0]!.some(p=>{
          // Apron when present; else baseline on a short driveway mouth only
          // (long aisles were already gapped in kind[]).
          const old=crossing(...p)??baseline(...p), proposed=deck.heightAt(...p);
          return proposed==null||Math.abs(old-proposed)>.022;
        })));
    };
    const segments:boolean[]=[];
    for(let j=0;j<w.triangles.length;j+=2) {
      segments.push(w.triangles.slice(j,j+2).every(t=>supported(w,t)));
    }
    if(segments.every(Boolean))return [w];
    unsupported++;
    const parts:FinishedWalk[]=[];
    for(let j=0;j<segments.length;){
      if(!segments[j]){j++;continue;}
      let k=j+1;while(segments[k])k++;
      // Retest the open ends, whose cross sections may have changed.
      const part=sectionWalk(`${w.id}-${j}`,'frontage',profile.slice(j,k+1),PROTECTED_WALK_M,datum);
      if(part&&part.stations.length>=3&&part.triangles.every(t=>supported(part,t)))parts.push(part);
      j=k;
    }
    return parts;
  });
  return {walks,gaps:unsupported};
}

const contains=(p:XY,polys:readonly Paving[])=>polys.some(o=>pointInPolygon(...p,o.polygon));

class Queue {
  a:{i:number;cost:number}[]=[];
  push(i:number,cost:number){let n=this.a.length;this.a.push({i,cost});while(n){const p=(n-1)>>1;if(this.a[p]!.cost<=cost)break;this.a[n]=this.a[p]!;n=p;}this.a[n]={i,cost};}
  pop(){const at=this.a[0], last=this.a.pop();if(!last||!this.a.length)return at;let i=0;while(i*2+1<this.a.length){let c=i*2+1;if(c+1<this.a.length&&this.a[c+1]!.cost<this.a[c]!.cost)c++;if(this.a[c]!.cost>=last.cost)break;this.a[i]=this.a[c]!;i=c;}this.a[i]=last;return at;}
}
const offsets=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1],[1,-1],[-1,1]] as const;
/** Door-search wall clock per site, ms (after the mapped frontage strip is built). 451 Ponder Pl (12-09): on a steep
 *  site every corridor failed the slope check, so each door searched the full 18,000-point grid and the page froze.
 *  Doors not reached within the budget get a usable fallback when one exists, never a hang. The strip is not charged
 *  against this clock (GRD-8 follow-up): charging it starved the connectable door on live under main-thread load. */
export const ENTRY_WALK_BUDGET_MS = 2500;
/** Extra time after the search budget for the timeout fallback (GRD-8). The search `over()` clock stays expired;
 *  fallback tries use this grace so a corridor or perimeter walk can still finish. */
export const ENTRY_WALK_FALLBACK_GRACE_MS = 250;
/** Per-door A* pop cap (SPD-9 hang guard). 451 Ponder Bldg 3 connects in ~300 pops at 1.9 m step; the cap is well
 *  above that so a connectable door finishes, while a sealed steep site cannot run the full grid. */
export const ENTRY_WALK_MAX_POPS = 8_000;

function designRoute(id:string, path: XY[], entryZ:number, endZ:number, ground:(x:number,y:number)=>number, receiving: FinishedWalk) {
  const stations=sampleWalk(path,.65);
  const last=stations[stations.length-1];
  if(!last)return null;
  const turns=stations.filter(p=>p.turn).map(p=>p.s);
  const allowance=[0];
  for(let i=1;i<stations.length;i++){
    const a=stations[i-1]!.s,b=stations[i]!.s;
    const flat=b<=landingM+.001 || a>=last.s-.85 || turns.some(s=>a<s+.75&&b>s-.75);
    allowance.push(allowance[i-1]!+(flat?0:(b-a)));
  }
  const run=allowance[allowance.length-1]!;
  if(Math.abs(entryZ-endZ)>SITE_WALK_GRADE*.97*run)return null;
  const linear = allowance.map(a => entryZ + (endZ-entryZ) * (run ? a/run : 0));
  const fitted = fitAnchoredWalk(stations.map(p => ground(...p.at)), allowance, entryZ, endZ, SITE_WALK_GRADE*.97);
  const profiles = fitted ? [fitted, linear] : [linear];
  let best: FinishedWalk | null = null;
  for (const heights of profiles) {
    const profile = stations.map((p,i)=>({at:p.at,z:heights[i]!}));
    const w = sectionWalk(id,'entry',profile,PROTECTED_WALK_M,ground,receiving.heightAt);
    if(!w||w.maxCrossPct>WALK_CROSS_GRADE*100+.02||w.maxRunningPct>SITE_WALK_GRADE*100+.02||w.maxAdjustmentM>1.8)continue;
    // Reject an apparent connection if the two ribbons do not share a
    // finished datum to within 10 mm throughout the join.
    const mismatched = w.triangles.slice(-10).some(t =>
      [...t.pts, t.pts.reduce((a,b)=>[a[0]+b[0]/3,a[1]+b[1]/3,a[2]+b[2]/3],[0,0,0])].some(p => {
        const z=receiving.heightAt(p[0]!,p[1]!);
        return z!=null&&Math.abs(z-p[2]!)>.01;
      }));
    if (!mismatched && (!best || w.maxAdjustmentM < best.maxAdjustmentM)) best = w;
  }
  return best;
}

/** Grades the concept between model thresholds and mapped frontage. Door walks may
 * cross a drive / aisle (sidewalk-at-a-driveway) but not parking stalls, and never invent
 * a crossing where no drive or apron is drawn. */
export function designEntryWalking(site:EntrySite,pads:ReadonlyMap<string,number>,ground:(x:number,y:number)=>number,
  publicGround:(x:number,y:number)=>number,crossing:(x:number,y:number)=>number|null,
  budgetMs=ENTRY_WALK_BUDGET_MS,maxPops=ENTRY_WALK_MAX_POPS,
  /** Soft aisle crossing (GRD-8). Off when a parcel-line court tie needs an unstepped ramp (468 Ponder). */
  softDrives=true):EntryWalkingPlan{
  // Strip first, then door search. Measured on p659512: strip ~0.8 s, connectable door ~300 pops.
  // Charging the strip against the door clock left near-zero search time on a busy live main thread
  // (all three doors reported "No protected corridor"). SPD-9 hang guard is the per-door pop cap.
  const now=()=>typeof performance!=='undefined'?performance.now():Date.now();
  const {walks:front, gaps:frontageGaps}=frontageWalks(site,publicGround,crossing);
  const walks=[...front], entries:EntryCheck[]=[];
  const {parcel,buildings,hazards,vehicles,frontage}=site;
  if(parcel.length<3||!site.entries.length)return {walks,entries,frontageGaps};

  // Nearest door to mapped frontage first so a long far-door search cannot burn the
  // shared budget before a nearby door that can connect (451 Ponder Bldg 3).
  const doorOrder=[...site.entries].sort((a,b)=>{
    if(frontage.length<1)return 0;
    const da=Math.min(...frontage.map(f=>distance(f,a.door.at)));
    const db=Math.min(...frontage.map(f=>distance(f,b.door.at)));
    return da-db;
  });

  // Parking (and buildings/hazards) stay hard. When softDrives is on, drives are
  // soft so a corridor can cross the aisle (live 823c9300). Grade crossings to the
  // modeled apron/plane so the ribbon does not float at survey through pavement.
  // Soft free is for a short cross only — A* and acceptWalk reject riding the aisle
  // past ENTRY_DRIVE_CROSS_MAX_M (cross, don't ride).
  const softVehicles=softDrives?vehicles.filter(v=>isCrossableDrive(v.kind)):[];
  const hardVehicles=softDrives?vehicles.filter(v=>!isCrossableDrive(v.kind)):vehicles;
  const barriers=[...buildings,...hazards,...hardVehicles], limit=[parcel];
  const barrierBoxes=barriers.map(o=>boxOf(o.polygon));
  const softBoxes=softVehicles.map(o=>boxOf(o.polygon));
  const containsFast=(p:XY,list:readonly Paving[],boxes:readonly Box[])=>
    list.some((o,i)=>inBox(p,boxes[i]!,0.05)&&pointInPolygon(...p,o.polygon));
  const pointFree=(p:XY)=>pointInPolygon(...p,limit)&&!containsFast(p,barriers,barrierBoxes);
  const onSoftDrive=(p:XY)=>containsFast(p,softVehicles,softBoxes);
  const driveRunOk=(walk:FinishedWalk)=>{
    if(!softVehicles.length)return true;
    const pts=walk.stations.map(s=>s.at);
    let run=0,maxRun=0,on=false;
    for(let i=0;i<pts.length;i++){
      if(onSoftDrive(pts[i]!)){
        if(on&&i>0)run+=distance(pts[i-1]!,pts[i]!);
        else run=0;
        on=true;
        maxRun=Math.max(maxRun,run);
      }else{on=false;run=0;}
    }
    return maxRun<=ENTRY_DRIVE_CROSS_MAX_M;
  };
  const acceptWalk=(w:FinishedWalk)=>clearMesh(w,limit,barriers)&&driveRunOk(w);
  const routeGround=(x:number,y:number)=>crossing(x,y)??ground(x,y);
  const clearance=half+.12;
  const wideFree=(p:XY)=>pointFree(p)&&Array.from({length:8},(_,i)=>i*Math.PI/4).every(a=>
    pointFree([p[0]+clearance*Math.cos(a),p[1]+clearance*Math.sin(a)]));
  const spanClear=(a:XY,b:XY)=>Array.from({length:Math.max(2,Math.ceil(distance(a,b)/.54))+1},(_,i)=>
    towards(a,b,i/Math.max(2,Math.ceil(distance(a,b)/.54)))).every(wideFree);
  const minX=Math.min(...parcel.map(p=>p[0])),minY=Math.min(...parcel.map(p=>p[1]));
  const step=1.9, nx=Math.ceil((Math.max(...parcel.map(p=>p[0]))-minX)/step)+1, ny=Math.ceil((Math.max(...parcel.map(p=>p[1]))-minY)/step)+1;
  const graph: XY[] = front.length&&nx*ny<18000?Array.from({length:nx*ny},(_,i)=>[minX+(i%nx)*step,minY+Math.floor(i/nx)*step]):[];
  // one answer per pair of grid points, shared by every door (each check samples 9 points every 0.54 m)
  const spanMemo=new Map<number,boolean>();
  const gridSpan=(i:number,j:number)=>{
    const k=i<j?i*graph.length+j:j*graph.length+i;
    let v=spanMemo.get(k);
    if(v===undefined){v=spanClear(graph[i]!,graph[j]!);spanMemo.set(k,v);}
    return v;
  };
  // Terminal filter is strip follow-on setup, not door search: do it before the door clock.
  const terminal=front.flatMap(w=>w.stations.filter((_,i)=>i%3===1&&i>1&&i<w.stations.length-2).filter(p=>wideFree(p.at)).map(p=>({...p,receiving:w})));

  const searchStarted=now();
  const deadline=searchStarted+budgetMs;
  const fallbackDeadline=deadline+ENTRY_WALK_FALLBACK_GRACE_MS;
  let timedOut=false;
  const over=()=>{ if(now()>deadline){timedOut=true;return true;} return false; };
  /** Fallback runs after the search clock; do not reuse `over()` or every try exits immediately. */
  const fallbackOver=()=>now()>fallbackDeadline;
  // Lazy free (SPD-9): test a grid point only when the search reaches it.
  const freeMemo=new Uint8Array(graph.length); // 0 unknown, 1 free, 2 blocked
  const freeAt=(i:number)=>{
    const known=freeMemo[i]!;
    if(known)return known===1;
    if(over())return false;
    const ok=wideFree(graph[i]!);
    freeMemo[i]=ok?1:2;
    return ok;
  };

  /** Timeout corridor / perimeter walk (GRD-8). Uses the fallback grace clock, not the expired search `over()`. */
  const tryFallback=(id:string, door:ModeledEntry, z:number, start:XY):FinishedWalk|null=>{
    if(!terminal.length)return null;
    const ordered=[...terminal].sort((a,b)=>distance(start,a.at)-distance(start,b.at));
    for(const t of ordered.slice(0,8)){
      if(fallbackOver())break;
      if(!spanClear(start,t.at))continue;
      const w=designRoute(`protected-${id}-timeout`,[door.at,start,t.at],z,t.z,routeGround,t.receiving);
      if(w&&acceptWalk(w))return w;
    }
    // Perimeter fallback: walk out along the door normal then sideways to the nearest frontage station.
    const nearest=ordered[0];
    if(!nearest)return null;
    const out=axis(door.at,door.normal,Math.min(6,landingM+4));
    for(const mid of [out, towards(start,nearest.at,.5)]){
      if(fallbackOver())break;
      if(!spanClear(start,mid)||!spanClear(mid,nearest.at))continue;
      const w=designRoute(`protected-${id}-perimeter`,[door.at,start,mid,nearest.at],z,nearest.z,routeGround,nearest.receiving);
      if(w&&acceptWalk(w))return w;
    }
    return null;
  };

  const acceptPartial=(id:string, door:ModeledEntry, z:number, start:XY, landing:FinishedWalk|null,
    stop:'budget'|'pops'|'reserve'='budget')=>{
    const partial=tryFallback(id,door,z,start);
    if(partial){
      walks.push(partial);
      entries.push({id,state:'connected',reason:'Partial: protected walk from the timeout corridor or perimeter fallback after the search budget ended.',walk:partial,...(landing?{landing}:{})});
      return;
    }
    const reason=stop==='pops'
      ? 'Partial: the protected-walk search hit the step budget on this entrance; no usable corridor was finished.'
      : stop==='reserve'
        ? 'Partial: the protected-walk search hit this entrance\'s time reserve; no usable corridor was finished.'
        : 'Partial: the protected-walk search ran out of time on this site; no usable corridor was finished.';
    if(landing){entries.push({id,state:'blocked',reason,landing});walks.push(landing);}
    else entries.push({id,state:'blocked',reason});
  };

  if(over()) {
    timedOut=true;
    for(const {id,door} of doorOrder) {
      const startZ=pads.get(id);
      if(startZ==null){entries.push({id,state:'blocked',reason:'No model threshold elevation.'});continue;}
      const z=startZ+door.z, start=axis(door.at,door.normal,landingM);
      const landing=sectionWalk(`landing-${id}`,'entry',[{at:door.at,z},{at:start,z}],PROTECTED_WALK_M);
      if(!landing||!clearMesh(landing,limit,barriers)){
        entries.push({id,state:'blocked',reason:'The door landing intersects vehicle pavement, a building or the site limit.',...(landing?{landing}:{})});
        continue;
      }
      acceptPartial(id,door,z,start,landing);
    }
    const byIdEarly=new Map(entries.map(e=>[e.id,e]));
    return {walks,entries:site.entries.map(e=>byIdEarly.get(e.id)!).filter(Boolean),frontageGaps};
  }

  let doorsLeft=doorOrder.length;
  for(const {id,door} of doorOrder) {
    const startZ=pads.get(id);
    const reject=(reason:string,landing?:FinishedWalk,walk?:FinishedWalk)=>entries.push({id,state:'blocked',reason,...(landing?{landing}:{}),...(walk?{walk}:{})});
    if(startZ==null){reject('No model threshold elevation.');doorsLeft--;continue;}
    const z=startZ+door.z, start=axis(door.at,door.normal,landingM);
    const landing=sectionWalk(`landing-${id}`,'entry',[{at:door.at,z},{at:start,z}],PROTECTED_WALK_M);
    if(!landing||!clearMesh(landing,limit,barriers)){reject('The door landing intersects vehicle pavement, a building or the site limit.');doorsLeft--;continue;}
    const fail=(reason:string,walk?:FinishedWalk)=>{reject(reason,landing,walk);walks.push(landing); if(walk)walks.push(walk);};
    if(!terminal.length||!graph.length){fail('No clear tie to a modeled walk along mapped public frontage.');doorsLeft--;continue;}
    if(timedOut||over()){
      timedOut=true;
      acceptPartial(id,door,z,start,landing);
      doorsLeft--;
      continue;
    }
    // Leave a short reserve for each remaining door; the active door may use the rest.
    const reserveMs=Math.max(0, doorsLeft-1)*350;
    const doorDeadline=Math.min(deadline, Math.max(now()+200, deadline-reserveMs));
    const doorOver=()=>now()>doorDeadline||over();
    const scores=new Float64Array(graph.length).fill(Infinity), from=new Int32Array(graph.length).fill(-1);
    const softRunAt=new Float64Array(graph.length).fill(0), q=new Queue();
    for(let i=0;i<graph.length;i++)if(freeAt(i)&&distance(start,graph[i]!)<step*2.1&&spanClear(start,graph[i]!)){
      const seedRun=onSoftDrive(start)&&onSoftDrive(graph[i]!)?distance(start,graph[i]!):0;
      if(seedRun>ENTRY_DRIVE_CROSS_MAX_M)continue;
      scores[i]=distance(start,graph[i]!);softRunAt[i]=seedRun;q.push(i,scores[i]!);
    }
    let found:FinishedWalk|null=null;
    let reachedFrontage = false;
    let triedGradeProfile = false;
    let shortestRunGapM = Infinity;
    let pops=0;
    // Per-door stop only — do not set site timedOut here (lead #618): a sealed nearest door
    // that hits its pop cap or reserve must not skip later doors that still have budget.
    let doorStopped: 'pops'|'reserve'|null=null;
    for(let v=q.pop();v&&!found;v=q.pop()){
      // Wall clock every pop (SPD-9 / #573): one near-frontage pop can take 20–300 ms.
      // Door reserve is checked every 256 pops so profile tries on the active door can finish.
      if(over()){timedOut=true;break;}
      if(++pops>maxPops){doorStopped='pops';break;}
      if((pops&255)===0&&doorOver()){
        if(over()){timedOut=true;break;}
        doorStopped='reserve';break;
      }
      const {i,cost}=v;
      if(cost!==scores[i])continue;
      const here=graph[i]!;
      for(const t of terminal){
        if(over())break;
        if(distance(here,t.at)>step*1.7||!spanClear(here,t.at))continue;
        reachedFrontage = true;
        const path:XY[]=[];
        for(let j=i;j>=0;j=from[j]!)path.push(graph[j]!);
        path.push(start);path.reverse();
        path.push(t.at);
        const runM = path.reduce((s,p,k)=>s+(k?distance(path[k-1]!,p):0),0);
        const runGapM = Math.abs(t.z-z)/SITE_WALK_GRADE - runM;
        if(runGapM>0) {
          shortestRunGapM = Math.min(shortestRunGapM, runGapM);
          continue;
        }
        triedGradeProfile = true;
        // Open stretches can run straight. Keep mandatory landing and
        // preserve extra run where the grade budget needs it.
        const shortcut:XY[]=[start];
        for(let a=0;a<path.length-1;){
          let b=path.length-1;
          while(b>a+1&&!spanClear(path[a]!,path[b]!))b--;
          shortcut.push(path[b]!);a=b;
        }
        for(const p of [shortcut,path.filter((b,j)=>j===0||j===path.length-1||Math.abs(
          (b[0]-path[j-1]![0])*(path[j+1]![1]-b[1])-(b[1]-path[j-1]![1])*(path[j+1]![0]-b[0]))>.015)]){
          const w=designRoute(`protected-${id}`,[door.at,...p],z,t.z,routeGround,t.receiving);
          if(w&&acceptWalk(w)){found=w;break;}
        }
        if(found)break;
      }
      if(found)break;
      const ix=i%nx,iy=Math.floor(i/nx);
      for(const [dx,dy] of offsets){
        const x=ix+dx,y=iy+dy;
        if(x<0||x>=nx||y<0||y>=ny)continue;
        const j=x+y*nx;
        if(!freeAt(j)||!gridSpan(i,j))continue;
        const p=graph[j]!;
        const run=distance(here,p), rise=Math.max(0,Math.abs(ground(...here)-ground(...p))-run*SITE_WALK_GRADE);
        // Contiguous soft-drive run: cross the aisle, do not expand along it.
        let nextSoft=0;
        if(onSoftDrive(p)){
          nextSoft=onSoftDrive(here)?softRunAt[i]!+run:0;
          if(nextSoft>ENTRY_DRIVE_CROSS_MAX_M)continue;
        }
        const score=cost+run+rise*7+nextSoft*2;
        if(score>=scores[j]!)continue;
        scores[j]=score;from[j]=i;softRunAt[j]=nextSoft;q.push(j,score);
      }
    }
    if(found){walks.push(found);entries.push({id,state:'connected',reason:'Protected concept walk from the modeled door to the mapped frontage walk.',walk:found});}
    else if (timedOut) {
      acceptPartial(id,door,z,start,landing,'budget');
    } else if (doorStopped) {
      acceptPartial(id,door,z,start,landing,doorStopped);
    } else if (!reachedFrontage) {
      fail('No protected corridor from this landing reached the modeled frontage. Rework the drive, footprint or entrance location.');
    } else if (!triedGradeProfile && Number.isFinite(shortestRunGapM)) {
      const extra = Math.ceil(shortestRunGapM / .3048);
      fail(`The sampled protected corridors are too short for the elevation change. Even the closest attempt needs at least ${extra} more ft of sloped run before level turns and tie-ins. Study a different entrance elevation or alignment.`);
    } else {
      fail('A protected corridor reached the frontage, but none of the tested profiles fit the slope, earthwork and sidewalk tie-in limits. Rework the entry level or regrade the corridor.');
    }
    doorsLeft--;
  }
  // Search nearest-frontage first for the shared budget; emit in the site's entry
  // order so callers (studies, Grading list) keep stable A/B labels.
  const byId=new Map(entries.map(e=>[e.id,e]));
  return {walks,entries:site.entries.map(e=>byId.get(e.id)!).filter(Boolean),frontageGaps};
}
