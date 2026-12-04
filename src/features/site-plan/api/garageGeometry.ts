import type { Polygon } from 'geojson';
import clip, {type Polygon as ClipPolygon} from 'polygon-clipping';
import {createGroundFrame, ringArea, type Pt} from '../scene/frame';
import type {ParkingLevel, ParkingRamp} from './parkingFacility';

type ReservationKind = 'column'|'wall'|'core'|'pedestrian';
export interface GarageReservation { kind:ReservationKind; floorIndex:number; polygon:Polygon }
export interface AuthoredGarageRamp { fromIndex:number; toIndex:number; widthFt:number; centerline:number[][]; }
const finitePoint=(p:unknown):p is Pt=>Array.isArray(p)&&Number.isFinite(p[0])&&Number.isFinite(p[1]);
function validPolygon(g:unknown):g is Polygon {
  if(!g||typeof g!=='object')return false;
  const p=g as Polygon;
  return p.type==='Polygon'&&Array.isArray(p.coordinates)&&p.coordinates.length>0&&p.coordinates.every(r=>
    Array.isArray(r)&&r.length>=4&&r.every(finitePoint)&&r[0]![0]===r[r.length-1]![0]&&r[0]![1]===r[r.length-1]![1]);
}
export function readGarageDeckZones(raw:unknown,idPrefix:string):ParkingLevel[]|null {
  if(!Array.isArray(raw)||!raw.length||raw.length>60)return null;
  const seen=new Set<number>();
  const levels:ParkingLevel[]=[];
  for(const r of raw){
    if(!r||!Number.isInteger(r.index)||r.index===0||seen.has(r.index)||!Number.isFinite(r.elevationFt)
      ||typeof r.label!=='string'||!r.label.trim()||!validPolygon(r.slab))return null;
    seen.add(r.index);
    levels.push({id:`${idPrefix}-L${r.index<0?`B${-r.index}`:r.index}`,index:r.index,displayLabel:r.label.trim(),elevationFt:r.elevationFt,
      clearHeightFt:null,slab:r.slab,openings:[],stallIds:[],streetEntry:r.streetEntry===true,
      ...(typeof r.deckGroup==='string'&&r.deckGroup?{deckGroup:r.deckGroup}:{}),
      ...(Number.isInteger(r.candidateStalls)&&r.candidateStalls>=0?{candidateStalls:r.candidateStalls}:{})});
  }
  if(levels.filter(l=>l.streetEntry).length>1)return null;
  return levels.sort((a,b)=>a.elevationFt!-b.elevationFt!);
}
export function readGarageReservations(raw:unknown, floors:ParkingLevel[]):GarageReservation[] {
  if(!Array.isArray(raw))return [];
  return raw.flatMap(q=>q && ['column','wall','core','pedestrian'].includes(q.kind)
    && floors.some(l=>l.index===q.floorIndex)&&validPolygon(q.polygon)?[q as GarageReservation]:[]);
}
/** Validate the drafted ramp corridor against the modeled slab. This is a
 * geometric reservation, not a swept-path or code clearance test. */
export function readGarageRamps(raw:unknown, floors:ParkingLevel[], reservations:GarageReservation[]) {
  if(!Array.isArray(raw))return [];
  const result:Array<{ramp:ParkingRamp; footprints:Polygon[]}>=[];
  for(const [i,item] of raw.entries()){
    const line=item?.centerline;
    if(!Array.isArray(line)||line.length<2||!line.every(finitePoint)||!Number.isFinite(item.widthFt)||item.widthFt<=0)continue;
    const from=floors.find(l=>l.index===item.fromIndex),to=floors.find(l=>l.index===item.toIndex);
    if(!from?.slab||!to?.slab||from===to||from.elevationFt==null||to.elevationFt==null)continue;
    const rise=to.elevationFt-from.elevationFt;
    if(rise<=0)continue; // Geometry is always authored lower → upper.
    const frame=createGroundFrame(line[0]![0],line[0]![1]);
    const path=line.map(frame.toFeet);
    const segments=path.slice(1).map((q,j)=>({a:path[j]!,b:q,d:Math.hypot(q[0]-path[j]![0],q[1]-path[j]![1])}));
    const length=segments.reduce((n,s)=>n+s.d,0);
    if(length<=0||segments.some(s=>s.d<.01))continue;
    const open=[from.slab,to.slab].map(s=>s.coordinates.map(r=>r.map(frame.toFeet)) as ClipPolygon);
    const blockers=reservations.filter(r=>r.floorIndex===from.index||r.floorIndex===to.index)
      .map(r=>r.polygon.coordinates.map(ring=>ring.map(frame.toFeet)) as ClipPolygon);
    const half=item.widthFt/2;
    const rectangles=segments.map(({a,b,d}):Pt[]=>{
      const nx=-(b[1]-a[1])*half/d,ny=(b[0]-a[0])*half/d;
      return [[a[0]+nx,a[1]+ny],[b[0]+nx,b[1]+ny],[b[0]-nx,b[1]-ny],[a[0]-nx,a[1]-ny],[a[0]+nx,a[1]+ny]];
    });
    // An internal bend also reserves the local corner instead of pinching
    // the corridor down to coincident centerlines.
    for(const [x,y] of path.slice(1,-1))rectangles.push([[x-half,y-half],[x+half,y-half],[x+half,y+half],[x-half,y+half],[x-half,y-half]]);
    try{
      const split=!!from.deckGroup&&from.deckGroup===to.deckGroup;
      const blockersAt=(p:Pt,s:ClipPolygon)=>clip.intersection([[[p[0]-.05,p[1]-.05],[p[0]+.05,p[1]-.05],[p[0]+.05,p[1]+.05],[p[0]-.05,p[1]+.05],[p[0]-.05,p[1]-.05]]],s).length===0;
      if(split&&(blockersAt(path[0]!,open[0]!)||blockersAt(path[path.length-1]!,open[1]!)))continue;
      const deck=split?clip.union(open[0]!,open[1]!):null;
      if(rectangles.some(r=>(deck?clip.difference([r],deck).some(p=>Math.abs(ringArea(p[0]!))>.03)
          :open.some(s=>clip.difference([r],s).some(p=>Math.abs(ringArea(p[0]!))>.03)))
        ||blockers.some(s=>clip.intersection([r],s).some(p=>Math.abs(ringArea(p[0]!))>.03))))continue;
    }catch{continue;}
    let traveled=0;
    const centerlineFt=line.map(([x,y]:Pt,j:number)=>{
      if(j)traveled+=segments[j-1]!.d;
      return {x,y,zFt:from.elevationFt!+rise*traveled/length};
    });
    result.push({ramp:{id:`${from.id}-authored-ramp-${i+1}`,fromLevelId:from.id,toLevelId:to.id,
      lowerLandingFt:centerlineFt[0]!,upperLandingFt:centerlineFt[centerlineFt.length-1]!,
      gradePct:Math.round(rise/length*1000)/10,centerlineFt,widthFt:item.widthFt},
      footprints:rectangles.map(r=>({type:'Polygon',coordinates:[r.map(frame.fromFeet)]}))});
  }
  return result;
}
