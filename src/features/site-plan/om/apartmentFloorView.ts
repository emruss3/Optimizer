/** Floor-view exhibit only. Uses the same building, unit and parking geometry as Building Stack. */
import type { DrawingScene, ScenePolygons } from '../scene/types';
import type { Pt } from '../scene/frame';
import { garageOverlaidBy, type StackParking } from '../render3d/buildingStack';
import { makeUnitStudy, residentialStoryCount, type StudyPlate, type StudyUnit } from '../render3d/unitStudy';
import type { OmFloorPlanPlate } from './omMedia';

const xml = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]!));
const n = (v: number) => v.toFixed(3);
const p = ([x,y]: Pt) => `${n(x)} ${n(-y)}`;
const ring = (points: Pt[]) => points.length ? `M ${points.map(p).join(' L ')} Z` : '';
function shape(polys: ScenePolygons, fill: string, stroke: string, sw: number, extra = '') {
  return `<path d="${polys.flatMap(poly => poly.map(ring)).join(' ')}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" fill-rule="evenodd" ${extra}/>`;
}
function segment(a: Pt, b: Pt, color: string, w: number, extra = '') {
  return `<path d="M ${p(a)} L ${p(b)}" fill="none" stroke="${color}" stroke-width="${w}" ${extra}/>`;
}
function label(at: Pt, caption: string, size: number, fill = '#16332c', halo = '#fffdf7') {
  // Desktop office renderers do not consistently support SVG paint-order. A
  // separate foreground glyph keeps the key and room names readable there.
  const pos = `x="${n(at[0])}" y="${n(-at[1]+size*.32)}" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="${size}"`;
  const glyph = xml(caption);
  return `<text ${pos} fill="${halo}" stroke="${halo}" stroke-width="${size*.18}">${glyph}</text><text ${pos} fill="${fill}">${glyph}</text>`;
}
function svg(polygons: ScenePolygons, content: string, opts: { padding?: number } = {}) {
  const points = polygons.flat(2);
  if (!points.length) return null;
  const xs = points.map(v => v[0]), ys = points.map(v => -v[1]);
  const l = Math.min(...xs), r = Math.max(...xs), t = Math.min(...ys), b = Math.max(...ys);
  const pad = opts.padding ?? Math.max(4, Math.max(r-l,b-t)*.04);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(l-pad)} ${n(t-pad)} ${n(r-l+2*pad)} ${n(b-t+2*pad)}">${content}</svg>`;
}
function center(points: Pt[]): Pt {
  return [points.reduce((s,v)=>s+v[0],0)/points.length,points.reduce((s,v)=>s+v[1],0)/points.length];
}
const typeTag: Record<string,string> = { studio:'ST', '1br':'1B', '2br':'2B', '3br':'3B' };
const typeFill: Record<string,string> = { studio:'#f0dfb3', '1br':'#e5eddb', '2br':'#d1e6e3', '3br':'#e7dcee' };
const roomsFill: Record<string,string> = { bed:'#e7e3f2', bath:'#cfe3ed', entry:'#f7edda', storage:'#e9e8df', living:'#edf0d9', kitchen:'#e6e9c7', laundry:'#eeeeea' };

function unitCloseup(unit: StudyUnit) {
  const f = unit.fit;
  if (!f) return null;
  const outer: Pt[] = [[0,0],[0,f.depth],[f.width,f.depth],[f.width,0]];
  const rooms = f.roomRects.map(({ name, kind, box:[x,y,w,h] }) => {
    const r: Pt[] = [[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
    const size = Math.min(1.2, Math.max(.6,w/(Math.max(name.length,1)*.57)));
    return shape([[r]], roomsFill[kind] ?? '#f4f3eb','#e4e7df',.08) + label([x+w/2,y+h/2],name,size);
  }).join('');
  return svg([[outer]], rooms
    + f.partitions.map(([a,b])=>segment(a,b,'#253b34',.20)).join('')
    + f.openings.map(({a,b,kind})=>segment(a,b,kind === 'entry' ? '#2d785d' : '#9b825a',.22,'stroke-dasharray=".4 .24"')).join('')
    + (f.windows ?? []).map(([a,b])=>segment(a,b,'#3d7f99',.27)).join(''), { padding: 3 });
}

function typical(plate: StudyPlate) {
  // A narrow bar wastes most of the exhibit if it is drawn vertically.
  // Rotate its model coordinates as a rigid plan, and keep labels upright.
  const axis = plate.corridors.reduce<{dx:number;dy:number;len:number}>((best,[a,b])=>{
    const dx=b[0]-a[0], dy=b[1]-a[1], len=Math.hypot(dx,dy);
    return len>best.len ? {dx,dy,len} : best;
  },{dx:0,dy:0,len:0});
  const extents = (ps:Pt[])=>ps.reduce(([l,r,b,t],[x,y])=>[Math.min(l,x),Math.max(r,x),Math.min(b,y),Math.max(t,y)] as const,
    [Infinity,-Infinity,Infinity,-Infinity] as readonly [number,number,number,number]);
  const points = plate.footprint.flat(2);
  const [l,r,b,t] = extents(points);
  const cos = axis.len ? axis.dx/axis.len : 1, sin = axis.len ? axis.dy/axis.len : 0;
  const dir = cos<0 ? -1 : 1;
  const rotated = ([x,y]:Pt):Pt=>[dir*(cos*x+sin*y),dir*(-sin*x+cos*y)];
  const [rl,rr,rb,rt] = extents(points.map(rotated));
  const visible = (w:number,h:number)=>Math.min(8.46/Math.max(w,1),4.30/Math.max(h,1));
  const align = visible(rr-rl,rt-rb)>visible(r-l,t-b)*1.15;
  const project = align ? rotated : (point:Pt)=>point;
  const planShape = (polys:ScenePolygons,fill:string,stroke:string,w:number,extra='')=>
    shape(polys.map(poly=>poly.map(rr=>rr.map(project))),fill,stroke,w,extra);
  const planLabel = (p:Pt, caption:string)=>label(project(p),caption,4);
  const planSegment = (a:Pt,b:Pt,color:string,w:number)=>segment(project(a),project(b),color,w);
  const layouts = plate.units.map(u => {
    const fit = !!u.fit;
    const outline = planShape([[u.ring]],fit ? typeFill[u.type] ?? '#e9eee3' : '#f8f5ef','#4e6157',.60,fit?'':'stroke-dasharray="2 1.5"');
    const annexes = u.annexes.map(a=>planShape([[a]],'#f6ead7','#977542',.55,'stroke-dasharray="2 1"')).join('');
    const map = u.roomToFloor;
    const walls = u.fit && map ? u.fit.partitions.map(([a,b])=>planSegment(map(a),map(b),'#72847a',.35)).join('')
      + (u.fit.windows ?? []).map(([a,b])=>planSegment(map(a),map(b),'#3d7f99',.60)).join('')
      + u.fit.openings.filter(o=>o.kind==='entry').map(o=>planSegment(map(o.a),map(o.b),'#238052',.95)).join('') : '';
    return annexes + outline + walls + planLabel(center(u.ring),fit ? typeTag[u.type] ?? 'FIT' : 'O');
  }).join('');
  const cores = plate.cores.map((r,i) => {
    const elevator = plate.coreKinds[i] === 'elevator-bank';
    return planShape([[r]],elevator?'#a9c2dc':'#c4afd0','#475865',.65)+planLabel(center(r),elevator?'E':'S');
  }).join('');
  return svg(plate.footprint.map(poly=>poly.map(ring=>ring.map(project))),planShape(plate.footprint,'#f7f4e8','#34544a',1)
    + plate.corridors.map(([a,b])=>planSegment(a,b,'#c4ceca',plate.corridorFt)).join('')
    + layouts + plate.services.map(r=>planShape([[r]],'#dfd3b7','#7c7160',.5)+planLabel(center(r),'M')).join('') + cores);
}

/** Select one representative apartment plate, with a unit detail and parking inset if modeled. */
export function collectOmApartmentFloorView(scene: DrawingScene, parking: StackParking): OmFloorPlanPlate | null {
  const buildings = scene.buildings.filter(b=>b.use==='apartments')
    .sort((a,b)=>(b.units?.value ?? 0)-(a.units?.value ?? 0));
  for (const building of buildings) {
    const study = makeUnitStudy(building);
    if (!study) continue;
    const floor = typical(study);
    if (!floor) continue;
    const panel = (name:string,picture:string,x:number,y:number,w:number,h:number) =>
      `<text x="${x+12}" y="${y+23}" fill="#85674e" font-family="Arial,sans-serif" font-weight="700" font-size="22">${xml(name)}</text>` +
      picture.replace('<svg ',`<svg x="${x}" y="${y+34}" width="${w}" height="${h-38}" `);
    const unit = study.units.find(u=>u.fit && u.type==='2br') ?? study.units.find(u=>u.fit);
    const close = unit ? unitCloseup(unit) : null;
    const garage = garageOverlaidBy(building,parking.garages) ?? parking.garages[0];
    const level = garage?.facility.levels.find(l=>l.index>=0 && garage.levelPolygons[l.id]?.length)
      ?? garage?.facility.levels.find(l=>garage.levelPolygons[l.id]?.length);
    const slab = level && garage ? garage.levelPolygons[level.id] : null;
    const stalls = level && garage ? garage.facility.stalls.filter(s=>s.levelId===level.id && s.footprint?.length)
      .map(s=>[s.footprint!.map(scene.frame.toFeet)]) : [];
    const parkingView = slab ? svg(slab,shape(slab,'#e9ece5','#536b61',.9)+shape(stalls,'#cadbd2','#536b61',.4)) : null;
    const floorWidth = close && parkingView ? 860 : close || parkingView ? 980 : 1600;
    const floors = residentialStoryCount(building);
    const parkingName = level ? `Garage · ${level.displayLabel ?? (level.index < 0 ? `B${-level.index}` : `P${level.index}`)}` : 'Garage';
    const unitName = unit?.label ?? 'Representative unit';
    const floorView = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="480" viewBox="0 0 1600 480">`
      + panel(`Building ${building.tag} · Typical residential floor${floors>1?` (of ${floors} residential levels)`:''}`,floor,0,0,floorWidth,444)
      + (floorWidth<1600 ? `<path d="M ${floorWidth} 6 V 443" stroke="#d8d4ca" stroke-width="2"/>` : '')
      + (close ? panel(unitName,close,floorWidth+8,0,parkingView?350:610,444) : '')
      + (parkingView ? panel(parkingName,parkingView,close?1228:988,0,close?366:610,444) : '')
      + '</svg>';
    return {label:'Typical floor · S stair · E elevator bank · M service · O outline only',svg:floorView};
  }
  return null;
}
