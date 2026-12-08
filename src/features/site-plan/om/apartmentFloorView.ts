/** Orthographic exhibit built from the same floor and parking model as Building Stack. */
import type { DrawingScene, ScenePolygons } from '../scene/types';
import type { Pt } from '../scene/frame';
import { buildingLevels, garageOverlaidBy, type StackParking } from '../render3d/buildingStack';
import { makeUnitStudy } from '../render3d/unitStudy';
import type { OmFloorPlanPlate } from './omMedia';

export interface OmApartmentFloorView extends OmFloorPlanPlate {
  building: string;
  residential: number;
  parking: number;
  separateParking: number;
  hasTestFit: boolean;
}
const xml = (s: string) => s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]!));
const n = (v:number)=>v.toFixed(2);
const xy = ([x,y]:Pt)=>`${n(x)},${n(y)}`;
type Project = (point:Pt)=>Pt;
const path=(polys:ScenePolygons,p:Project)=>polys.flatMap(poly=>poly.map(r=>r.length?`M${r.map(pt=>xy(p(pt))).join('L')}Z`:'')).join('');
const projected=(polys:ScenePolygons,p:Project,fill:string,stroke:string,w:number, extra='')=>
  `<path d="${path(polys,p)}" fill="${fill}" stroke="${stroke}" stroke-width="${w}" fill-rule="evenodd" ${extra}/>`;
const line=(a:Pt,b:Pt,stroke:string,w:number, extra='')=>`<path d="M${xy(a)}L${xy(b)}" fill="none" stroke="${stroke}" stroke-width="${w}" ${extra}/>`;
const palette={ink:'#524927',accent:'#86684f',housing:'#f0e5cf',housingWall:'#b19a75',housingEdge:'#856e51',
  parking:'#dbe5de',parkingWall:'#a0b4a9',parkingEdge:'#5e786b',hall:'#cbbd9f',stair:'#ae8d75',elevator:'#768679'};
function bounds(points:Pt[]){
  return points.reduce((o,[x,y])=>({left:Math.min(o.left,x),right:Math.max(o.right,x),top:Math.min(o.top,y),bottom:Math.max(o.bottom,y)}),
    {left:Infinity,right:-Infinity,top:Infinity,bottom:-Infinity});
}
type Slab = ReturnType<typeof buildingLevels>[number];

/** Each physical floor gets its own slab and key. Test-fit interiors may repeat; no new unit program is created. */
export function collectOmApartmentFloorView(scene:DrawingScene,parking:StackParking):OmApartmentFloorView|null {
  const building=scene.buildings.filter(b=>b.use==='apartments' && b.polygons.flat(2).length>2)
    .sort((a,b)=>(b.units?.value??0)-(a.units?.value??0))[0];
  if(!building)return null;
  const garage=garageOverlaidBy(building,parking.garages);
  const plate=makeUnitStudy(building);
  const levels=buildingLevels(building,garage);
  const residential=levels.filter(l=>l.kind==='housing').length;
  const laidOut=levels.filter(l=>l.polygons.flat(2).length>2);
  if(!laidOut.length)return null;
  const parkingCount=laidOut.filter(l=>l.kind==='parking').length;

  const edges=plate?.corridors.length ? plate.corridors : building.polygons.flatMap(([ring])=>
    (ring??[]).slice(1).map((b,i)=>[ring![i]!,b] as [Pt,Pt]));
  const axis=edges.reduce((best,[a,b])=>{
    const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
    return length>best.length?{angle:Math.atan2(dy,dx),length}:best;
  },{angle:0,length:0});
  const rotation=-axis.angle+.33, c=Math.cos(rotation),s=Math.sin(rotation);
  const oblique=([x,y]:Pt,tilt:number):Pt=>[c*x-s*y,-(s*x+c*y)*tilt];
  const flat=laidOut.flatMap(l=>l.polygons.flat(2));
  const box=bounds(flat.map(p=>oblique(p,1)));
  const width=box.right-box.left,height=box.bottom-box.top;
  // Limit the projected plate depth relative to the floor separation so the next plate remains visible.
  const tilt=Math.max(.14,Math.min(.49,width/(Math.max(1,height)*(laidOut.length*.67+1))));
  const scale=Math.min(1000/Math.max(1,width),245/Math.max(1,height*tilt));
  const plateDepth=height*tilt*scale;
  const storyStep=Math.min(109,(570-plateDepth)/Math.max(1,laidOut.length-1));
  const heightOverlays=laidOut.map((l,i)=>i===0 ? 0 : (laidOut[i-1]!.baseFt===l.baseFt?0:storyStep));
  const layerY=heightOverlays.reduce<number[]>((steps,next,i)=>steps.concat((steps[i-1]??0)+next),[]);
  const verticalExtent=(layerY[layerY.length-1]??0)+plateDepth;
  const yTop=(666-verticalExtent)/2;
  function projection(index:number,drop=0):Project{
    return point=>{
      const [x,y]=oblique(point,tilt);
      return [72+(x-box.left)*scale,yTop+(y-box.top*tilt)*scale+(layerY[layerY.length-1]??0)-layerY[index]!+drop];
    };
  }
  function detail(l:Slab,p:Project,index:number) {
    if(l.kind==='parking'){
      const stalls=l.garage?.facility.stalls.filter(stall=>stall.levelId===l.id&&stall.footprint?.length)
        .map(stall=>[stall.footprint!.map(scene.frame.toFeet)])??[];
      return projected(stalls,p,'#bdcfc3',palette.parkingEdge,.5);
    }
    if(!plate)return '';
    return plate.corridors.map(([a,b])=>line(p(a),p(b),palette.hall,Math.max(2,plate.corridorFt*scale*tilt))).join('')
      + plate.units.map(u=>projected([[u.ring]],p,u.fit?'#f8efdb':'none',palette.housingEdge,.72,
        u.fit?'':'stroke-dasharray="4 3"')).join('')
      + (index===laidOut.length-1?plate.units.flatMap(u=>u.fit&&u.roomToFloor?u.fit.partitions.map(([a,b])=>
        line(p(u.roomToFloor!(a)),p(u.roomToFloor!(b)),palette.housingEdge,.52)):[]).join(''):'')
      + plate.cores.map((r,i)=>projected([[r]],p,plate.coreKinds[i]==='elevator-bank'?palette.elevator:palette.stair,palette.ink,.88)).join('')
      + plate.services.map(r=>projected([[r]],p,'#c8bb9d',palette.housingEdge,.75)).join('');
  }
  const slabGraphics=laidOut.map((l,i)=>{
    const pk=l.kind==='parking',p=projection(i),below=projection(i,9);
    const edges=l.polygons.flatMap(poly=>poly.flatMap(r=>r.map((a,j)=>{
      const b=r[(j+1)%r.length]!;
      return `<polygon points="${[p(a),p(b),below(b),below(a)].map(xy).join(' ')}" fill="${pk?palette.parkingWall:palette.housingWall}"/>`;
    }))).join('');
    return `<g data-floor="${xml(l.label)}">${edges}${projected(l.polygons,p,pk?palette.parking:palette.housing,pk?palette.parkingEdge:palette.housingEdge,1.45)}
      ${detail(l,p,i)}</g>`;
  }).join('');
  const columns=laidOut.map((l,i)=>{
    const p=projection(i);
    const a=l.polygons.flat(2).map(p).reduce((q,r)=>r[0]>q[0]?r:q);
    const short=l.label.split(' · ')[0]!;
    // Split decks retain a common height in the drawing but get separate callouts.
    const stackY=yTop+plateDepth*.47+(layerY[layerY.length-1]??0)-layerY[i]!;
    return {a,short,stackY,pk:l.kind==='parking'};
  }).sort((a,b)=>a.stackY-b.stackY);
  const labelSpacing=Math.min(37,555/Math.max(1,columns.length-1));
  const targetYs=columns.map((col,i)=>i?Math.max(col.stackY,columns[i-1]!.stackY+labelSpacing):col.stackY);
  for(let i=1;i<targetYs.length;i++)targetYs[i]=Math.max(targetYs[i]!,targetYs[i-1]!+labelSpacing);
  const overflow=Math.max(0,(targetYs[targetYs.length-1]??0)-632);
  const labels=columns.map(({a,short,pk},i)=>{
    const y=targetYs[i]!-overflow;
    const ink=pk?palette.parkingEdge:palette.housingEdge;
    return `<path d="M${xy(a)} L1110,${n(y)} H1150" stroke="${ink}" stroke-width="1.3" fill="none"/>
      <circle cx="${n(a[0])}" cy="${n(a[1])}" r="3.8" fill="${ink}"/>
      <text x="1162" y="${n(y+6)}" font-family="Arial, sans-serif" font-size="${Math.max(13,Math.min(22,labelSpacing*.61))}" font-weight="700" fill="${palette.ink}">${xml(short)}</text>`;
  }).join('');
  return {
    building:building.tag,residential,parking:parkingCount,hasTestFit:!!plate,
    separateParking:garage?0:parking.garages.reduce((n,g)=>n+g.facility.levels.length,0),
    label:`Building ${building.tag} · Exploded floor-by-floor view`,
    svg:`<svg xmlns="http://www.w3.org/2000/svg" width="1290" height="670" viewBox="0 0 1290 670"><title>Building ${xml(building.tag)} exploded floor-by-floor view</title>${slabGraphics}${labels}</svg>`,
  };
}
