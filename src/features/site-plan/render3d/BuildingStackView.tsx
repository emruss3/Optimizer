import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Element, SiteMetrics } from '../../../engine/types';
import type { DrawingScene, ScenePolygons } from '../scene/types';
import type { Pt } from '../scene/frame';
import { buildingLevels, buildStackParking, garageOverlaidBy, parkingStackLevel, type StackLevel } from './buildingStack';
import { reviewLevelData, type GarageReviewModel } from './garageReview';
import { makeUnitStudy } from './unitStudy';
import { DimensionedUnitPlan } from './UnitStudyView';

const ink = '#274039';
const button = 'rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm hover:bg-stone-100 aria-pressed:border-emerald-700 aria-pressed:bg-emerald-50';
type Project = (p: Pt) => Pt;
const path = (rings: Pt[][], project: Project) => rings.map(r => r.length ? 'M'+r.map(p => project(p).join(',')).join('L')+'Z' : '').join('');
const points = (pts: Pt[], project: Project) => pts.map(p => project(p).join(',')).join(' ');
const northUp: Project = ([x,y]) => [x,-y];
const area = (polygons: ScenePolygons, project: Project) => polygons.map(poly => path(poly,project)).join('');
function bounds(pts: Pt[]) {
  if (!pts.length) return {x:0,y:0,w:100,h:100};
  const x = Math.min(...pts.map(p=>p[0])), y=Math.min(...pts.map(p=>p[1]));
  return {x,y,w:Math.max(1, Math.max(...pts.map(p=>p[0]))-x),h:Math.max(1,Math.max(...pts.map(p=>p[1]))-y)};
}
function boxFor(pts: Pt[]) {
  const {x,y,w,h}=bounds(pts), pad=Math.max(w,h)*.065+4;
  return [x-pad,y-pad,w+2*pad,h+2*pad].join(' ');
}
function count(n: number|null) { return n == null ? 'Not evaluated' : n.toLocaleString(); }

interface Props {
  scene: DrawingScene;
  elements: Element[];
  metrics: SiteMetrics | null;
  parcelRing: number[][] | null;
  frontageLine: number[][] | null;
  selectedId?: string | null | undefined;
  title: string;
  onClose: () => void;
  reviewModel?: GarageReviewModel;
  parkingFloorId?: string | null;
  onParkingFloorChange?: (id:string)=>void;
  onShowIn3D?: (id:string)=>void;
}
export default function BuildingStackView({scene,elements,metrics,parcelRing,frontageLine,selectedId,title,onClose,reviewModel,parkingFloorId,onParkingFloorChange,onShowIn3D}: Props) {
  const {supply, garages} = useMemo(() => reviewModel??buildStackParking(scene,elements,metrics,parcelRing,frontageLine),[reviewModel,scene,elements,metrics,parcelRing,frontageLine]);
  const buildings = useMemo(() => scene.buildings.filter(b=>b.use==='apartments'),[scene.buildings]);
  const [id,setId]=useState(selectedId);
  const [floor,setFloor]=useState<string|null>(parkingFloorId??null);
  const [tab,setTab]=useState<'stack'|'plan'|'section'>(parkingFloorId?'plan':'stack');
  const [gap,setGap]=useState(18);
  const [unit,setUnit]=useState<number|null>(null);
  const [stall,setStall]=useState<string|null>(null);
  const [routes,setRoutes]=useState(false);
  const [arrivalRoute,setArrivalRoute]=useState<string|null>(null);
  const [tightPlan,setTightPlan]=useState(false);
  const [isolate,setIsolate]=useState(false);
  const [facing,setFacing]=useState(1);
  const dialog=useRef<HTMLDialogElement>(null);
  const figure=useRef<SVGSVGElement>(null);
  const titleId=useId();
  useEffect(()=>{const el=dialog.current; el?.showModal(); return ()=>{if(el?.open)el.close();};},[]);
  const building=buildings.find(b=>b.id===id)??buildings[0];
  const garage=building && garageOverlaidBy(building,garages);
  const levels=building ? buildingLevels(building,garage||null) : [];
  const separate=garages.filter(g=>g!==garage).flatMap(g=>g.facility.levels.map(l=>parkingStackLevel(g,l,'Separate garage · ')));
  const level=[...levels,...separate].find(l=>l.id===floor)??levels.find(l=>l.label.startsWith('P1'))??levels.find(l=>l.kind==='parking')??levels[0]??separate[0];
  const plate=useMemo(()=>building ? makeUnitStudy(building):null,[building]);
  const pick=(l:StackLevel)=>{setFloor(l.id);setUnit(null);setStall(null);setArrivalRoute(null);if(l.kind==='parking')onParkingFloorChange?.(l.id);};
  const fit=plate?.units.find(u=>u.key===unit)?.fit;
  const facility=level?.garage?.facility;
  const parkingLevel=facility?.levels.find(l=>l.id===level?.id);
  const stalls=facility?.stalls.filter(s=>s.levelId===level?.id&&!!s.footprint)??[];
  const parkingDetails=facility&&parkingLevel&&level?.garage?reviewLevelData({facility,level:parkingLevel,garageId:level.garage.feature.id,residentRoutes:level.garage.residentRoutes[parkingLevel.id]??[]}):null;
  const arrivalDetails=level?.kind==='housing'&&arrivalRoute?garages.flatMap(g=>Object.values(g.residentRoutes).flat())
    .find(r=>r.id===arrivalRoute&&r.arrival?.buildingId===building?.id&&r.arrival?.levelId===level.id):undefined;
  const selectedStall=stalls.find(s=>s.id===stall);
  const xy=(p:{x:number;y:number})=>scene.frame.toFeet([p.x,p.y]);

  const siteFeatures=scene.features.filter(f=>['street','drive','parking'].includes(f.role) && f.styleRole!=='garage');
  const parcel=scene.parcel?.polygons??[];
  const site=parcel.length ? parcel : (building?.polygons ?? level?.polygons ?? []);
  const siteBounds=bounds(site.flat(2));
  // Road context is frequently citywide. Retain the nearby portions and clip
  // in SVG instead of zooming out to the end of every street.
  const margin=Math.max(siteBounds.w,siteBounds.h)*.22+35;
  const frontage=(reviewModel?reviewModel.frontageLine:frontageLine)?.map(p=>scene.frame.toFeet(p))??[];
  const roads=scene.context.roads.flatMap((r)=>r.path.slice(1).flatMap((b,i)=>{
    const a=r.path[i]!;
    const inside = ([x,y]:Pt)=>x>=siteBounds.x-margin&&x<=siteBounds.x+siteBounds.w+margin&&y>=siteBounds.y-margin&&y<=siteBounds.y+siteBounds.h+margin;
    const mid:Pt=[(a[0]+b[0])/2,(a[1]+b[1])/2];
    return inside(a)||inside(b)||inside(mid) ? [{a,b,name:r.name}] : [];
  }));
  const iso=(z:number):Project=>([x,y])=>[facing*(x+.46*y), facing*(.22*x-.49*y)-z];
  const indexOf=(l:StackLevel)=>levels.indexOf(l);
  const renderSite=(project:Project)=><g>
    <path d={area(parcel,project)} fill="#eeeee4" stroke="#889d89" strokeWidth=".8"/>
    {roads.map(({a,b},i)=><polyline key={i} points={points([a,b],project)} stroke="#c0c8c3" strokeWidth="8"/>)}
    {!!frontage.length&&<polyline points={points(frontage,project)} stroke="#788f81" strokeDasharray="4 2" fill="none"/>}
    {siteFeatures.map(f=><path key={f.id} d={area(f.polygons,project)} fillRule="evenodd" fill={f.role==='parking'?'#b9d6ca':'#d5dad4'} stroke="#a0ada3" strokeWidth=".6"/>)}
    {scene.buildings.filter(b=>b.id!==building?.id).map(b=><path key={b.id} d={area(b.polygons,project)} fillRule="evenodd" fill="#d8d4c6" stroke="#a2a69b" strokeWidth=".6"/>)}
    {garages.filter(g=>g!==garage).map(g=><path key={g.feature.id} d={area(g.feature.polygons,project)} fillRule="evenodd" fill="#9bb3b4" stroke="#61777a" strokeWidth=".7"/>)}
    {roads.find(r=>r.name)&&(()=>{const r=roads.find(r=>r.name)!;const p=project(r.a);return <text x={p[0]} y={p[1]-4} fontSize="6" fill={ink}>{r.name}</text>;})()}
  </g>;
  const deck=(l:StackLevel,z:number)=>{
    const hi=level?.id===l.id, proj=iso(z), roof=iso(z-3);
    const supporting=l.kind==='parking';
    const all=l.polygons.flat(2).map(proj);
    const anchor=all.reduce<Pt|null>((right,pt)=>!right||pt[0]>right[0]?pt:right,null);
    return <g key={l.id} data-stack-level={l.id} onClick={()=>pick(l)} className="cursor-pointer" opacity={hi?1:.76}>
      {l.polygons.map(([ring],i)=>ring?.map((a,j)=>{
        const b=ring[(j+1)%ring.length]!;
        return <polygon key={i+'-'+j} points={[proj(a),proj(b),roof(b),roof(a)].map(p=>p.join(',')).join(' ')} fill={supporting?'#668689':'#b49a78'}/>;
      }))}
      <path d={area(l.polygons,proj)} fillRule="evenodd" fill={supporting?(hi?'#87b3b4':'#aac1c2'):(hi?'#efcea1':'#e6dbc5')} stroke={hi?'#166f59':'#6f7e73'} strokeWidth={hi?1.9:.8}/>
      {!supporting&&plate?.units.map(u=><path key={u.key} d={path([u.ring],proj)} fill="none" stroke="#887a67" strokeWidth=".55"/>)}
      {supporting&&l.garage?.facility.stalls.filter(s=>s.levelId===l.id&&s.footprint).map(s=><path key={s.id} d={path([s.footprint!.map(p=>scene.frame.toFeet(p))],proj)} fill="#e1edeb" stroke="#6b8b87" strokeWidth=".5"/>)}
      {anchor&&gap>5&&<g pointerEvents="none">
        <line x1={anchor[0]} x2={anchor[0]+10} y1={anchor[1]} y2={anchor[1]} stroke="#71847b" strokeWidth=".65"/>
        <text x={anchor[0]+13} y={anchor[1]+1.8} fill={ink} fontSize="5.7" fontWeight={hi?700:500}>{l.label.split(' · ')[0]}</text>
      </g>}
    </g>;
  };
  const residentDiagram=(r:NonNullable<NonNullable<typeof parkingDetails>['residentRoute']>, kind:'garage walk'|'residential corridor', project:Project, z:number|null|undefined)=>{
    const gap=r.gap?.at;
    const marker=gap&&z!=null&&Math.abs((gap.zFt??z)-z)<.1?project(xy(gap)):null;
    return <g data-testid="stack-resident-route" pointerEvents="none">
      {r.segments.filter(s=>s.kind===kind).map((s,i)=><polyline key={i} points={points(s.points.map(xy),project)} fill="none" stroke="#8328ab" strokeWidth="2.4"/>)}
      {marker&&<g><circle data-testid="stack-resident-gap" cx={marker[0]} cy={marker[1]} r="3" fill="#fff" stroke="#b72f3e" strokeWidth="1.8"/><title>{r.gap?.reason}</title></g>}
    </g>;
  };
  const parkingPaths=(project:Project)=> {
    if(!facility || !level) return null;
    if(!parkingDetails)return null;
    const {aisles,access,ramps,reservations}=parkingDetails;
    const joins=(a:string,b:string)=>facility.drivingGraph.edges.some(([u,v])=>(u===a&&v===b)||(u===b&&v===a));
    const curb=access.find(a=>a.kind==='curb'&&!a.assumed&&a.atFt);
    const aisle=aisles.find(a=>selectedStall&&joins(a.id,selectedStall.id));
    const portal=aisle&&curb&&access.find(a=>a.kind==='portal'&&joins(curb.id,a.id)&&joins(a.id,aisle.id));
    const snap=(p:Pt,a:Pt,b:Pt):Pt=>{
      const dx=b[0]-a[0],dy=b[1]-a[1], d=dx*dx+dy*dy;
      const t=d?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/d)):0;
      return [a[0]+dx*t,a[1]+dy*t];
    };
    const line=aisle?.centerlineFt.map(xy);
    const portalPt=portal?.atFt&&xy(portal.atFt);
    const stallPt=selectedStall?.centroidFt&&xy(selectedStall.centroidFt);
    const highlight=curb?.atFt&&portalPt&&stallPt&&line?.[0]&&line[1]
      ? [xy(curb.atFt),portalPt,snap(portalPt,line[0],line[1]),snap(stallPt,line[0],line[1]),stallPt] : null;
    return <g>
      {aisles.map(a=><g key={a.id}>
        <polyline points={points(a.centerlineFt.map(xy),project)} stroke="#a3bdb7" strokeWidth={a.widthFt??24} fill="none"/>
        <polyline points={points(a.centerlineFt.map(xy),project)} stroke="#edf3ee" strokeWidth=".9" strokeDasharray="6 3" fill="none"/>
      </g>)}
      {stalls.map(s=><path key={s.id} data-stack-stall={s.id} onClick={()=>setStall(s.id)} className="cursor-pointer"
        d={path([s.footprint!.map(p=>scene.frame.toFeet(p))],project)} fill={s.id===stall?'#76b9a6':'#d9e7e2'} stroke="#5e8279" strokeWidth=".7"><title>{s.id}</title></path>)}
      {reservations.map((r,i)=><path key={i} d={path(r.polygon.coordinates.map(ring=>ring.map(p=>scene.frame.toFeet(p))),project)} fill={r.kind==='pedestrian'?'#f3e0af':'#b9a176'} stroke="#7d6649" strokeWidth=".9" fillRule="evenodd"><title>Reserved {r.kind}</title></path>)}
      {ramps.map(r=><g key={r.id}><polyline points={points(r.centerlineFt.map(xy),project)} stroke="#69b4cb" strokeWidth={r.widthFt??2} opacity=".5" fill="none"/>
        <polyline points={points(r.centerlineFt.map(xy),project)} stroke="#285965" strokeWidth="1.5" strokeDasharray="4 3" fill="none"><title>Modeled ramp · {r.gradePct}% geometric slope</title></polyline></g>)}
      {access.map(a=>{const [x,y]=project(xy(a.atFt!));return <g key={a.id}><circle cx={x} cy={y} r="3" fill={a.kind==='portal'?'#285965':'#237552'}/><text x={x+4} y={y-4} fontSize="6" fill={ink}>{a.kind==='portal'?'Garage portal':'Frontage connection'}</text></g>;})}
      {routes&&<>
        {parkingDetails.residentRoute&&residentDiagram(parkingDetails.residentRoute,'garage walk',project,parkingLevel?.elevationFt)}
        {(parkingLevel?.streetEntry??parkingLevel?.index===1)&&reviewModel?.streetBreak&&<polyline data-testid="stack-access-break"
          points={points([reviewModel.streetBreak.from,reviewModel.streetBreak.to].map(p=>scene.frame.toFeet(p)),project)}
          stroke="#c03d36" strokeWidth="2" strokeDasharray="3 3" fill="none"><title>Missing street connection</title></polyline>}

        {highlight&&<polyline data-testid="garage-stall-access-graph" points={points(highlight,project)} stroke="#17664e" strokeWidth="2.1" strokeDasharray="3 4" fill="none"/>}
        {!highlight&&facility.drivingGraph.edges.map(([a,b])=>{
          const from=access.find(p=>p.id===a)?.atFt, to=access.find(p=>p.id===b)?.atFt;
          if(!from||!to) return null;
          // A graph edge has no swept path. It is only a diagnostic link.
          return <polyline key={a+'-'+b} points={points([xy(from),xy(to)],project)} stroke="#17664e" strokeWidth="2" strokeDasharray="2 4" fill="none"/>;
        })}
      </>}
    </g>;
  };
  const stackLevels=(isolate&&level?.polygons.length?[level]:[...levels]).sort((a,b)=>a.baseFt-b.baseFt);
  const displayedZ=(l:StackLevel)=>isolate?l.baseFt:l.baseFt+gap*indexOf(l);
  const canvasPoints=[...site.flat(2).map(iso(0)),...stackLevels.flatMap(l=>l.polygons.flat(2).map(iso(displayedZ(l))))];
  const planPoints=(level?.kind==='parking' && !tightPlan ? [...site.flat(2),...(level.polygons.flat(2)),...(facility?.accessPoints.filter(a=>a.atFt&&!a.assumed).map(a=>xy(a.atFt!))??[])] : (level?.polygons.flat(2)??[])).map(northUp);
  const sectionWidth=Math.max(20, bounds(building?.polygons.flat(2)??[]).w);
  const minBase=Math.min(0,...levels.map(l=>l.baseFt));
  const top=building?.height.aboveGradeFt??10;
  const sectionPoints:Pt[]=[[-10,-top-14],[sectionWidth+58,-minBase+16]];
  function download() {
    const svg=figure.current;
    if(!svg)return;
    const copy=svg.cloneNode(true) as SVGSVGElement;
    copy.setAttribute('xmlns','http://www.w3.org/2000/svg');
    copy.setAttribute('width','1200');
    copy.setAttribute('height','720');
    const name=document.createElementNS('http://www.w3.org/2000/svg','title');
    name.textContent=`${title} · ${tab} · ${scene.identity.schemeId} · ${scene.identity.planRevision}`;
    copy.prepend(name);
    const [,y,w,h]=copy.getAttribute('viewBox')!.split(' ').map(Number);
    const x=+copy.getAttribute('viewBox')!.split(' ')[0]!;
    if(y!=null&&w!=null&&h!=null) {
      const foot=document.createElementNS('http://www.w3.org/2000/svg','text');
      foot.setAttribute('x',String(x+3));foot.setAttribute('y',String(y+h+6));
      foot.setAttribute('font-size','5');foot.setAttribute('fill',ink);
      foot.textContent=`${title} · ${scene.identity.schemeId} · revision ${scene.identity.planRevision} · concept`;
      copy.setAttribute('viewBox',[x,y,w,h+11].join(' '));copy.append(foot);
    }
    const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)],{type:'image/svg+xml'}));
    const a=document.createElement('a');a.href=url;a.download=`building-${tab}.svg`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <dialog ref={dialog} aria-labelledby={titleId} onCancel={e=>{e.preventDefault();onClose();}} onKeyDown={e=>{if(e.key==='Escape')e.stopPropagation();}} className="m-auto h-[min(94dvh,940px)] w-[min(97vw,1450px)] max-h-none max-w-none rounded-xl bg-[#f8f8f2] p-0 text-[#243d35] shadow-2xl backdrop:bg-black/60">
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 bg-[#223731] px-5 py-4 text-white">
        <div><p className="text-xs uppercase tracking-widest text-emerald-200">Multifamily · scheme review</p><h2 id={titleId} className="text-xl font-semibold">Building stack</h2><p className="text-sm text-stone-200">{title}</p></div>
        <button type="button" className="rounded border border-white/50 px-3 py-2 text-sm" onClick={onClose}>Back to site</button>
      </header>
      <div className="flex flex-wrap gap-2 border-b border-stone-300 px-4 py-2">
        {(['stack','plan','section'] as const).map((t,i)=><button key={t} type="button" className={button} aria-pressed={tab===t} onClick={()=>setTab(t)}>{['Stack','Floor plan','Section'][i]}</button>)}
        {tab==='stack'&&<>
          <label className="flex items-center gap-2 px-2 text-sm">Floor spacing <input type="range" min="0" max="45" value={gap} onChange={e=>setGap(+e.currentTarget.value)}/></label>
          <button type="button" className={button} onClick={()=>setFacing(-facing)}>Opposite side</button>
          <button type="button" className={button} aria-pressed={isolate} onClick={()=>setIsolate(!isolate)}>Isolate floor</button>
          <button type="button" className={button} onClick={()=>{setFacing(1);setGap(18);setIsolate(false);}}>Reset view</button>
        </>}
        {tab==='plan'&&facility&&<>
          <button type="button" className={button} aria-pressed={routes} onClick={()=>setRoutes(!routes)}>Access links</button>
          <button type="button" className={button} aria-pressed={tightPlan} onClick={()=>setTightPlan(!tightPlan)}>Zoom to garage</button>
        </>}
        {tab==='plan'&&parkingDetails?.residentRoute?.arrival&&<button type="button" className={button} onClick={()=>{
          const r=parkingDetails.residentRoute!;
          setId(r.arrival!.buildingId);setFloor(r.arrival!.levelId);setArrivalRoute(r.id);setUnit(null);setStall(null);
        }}>Show residential arrival</button>}
        {parkingLevel&&onShowIn3D&&<button type="button" className={button} onClick={()=>onShowIn3D(parkingLevel.id)}>Show this level in 3D</button>}
        <button type="button" className={button+' ml-auto'} onClick={download} disabled={tab==='plan'&&!!fit}>Export view</button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto sm:flex sm:overflow-hidden">
        <aside className="space-y-4 border-b border-stone-300 bg-white p-4 sm:w-64 sm:shrink-0 sm:overflow-y-auto sm:border-b-0 sm:border-r">
          <label className="block text-sm font-semibold">Apartment building
            <select className="mt-1 block w-full rounded border px-2 py-1 text-sm" value={building?.id??''} onChange={e=>{setId(e.target.value);setFloor(null);setUnit(null);setStall(null);setArrivalRoute(null);}}>
              {buildings.map(b=><option key={b.id} value={b.id}>{b.display.title}</option>)}
            </select>
          </label>
          <dl className="grid grid-cols-[1fr_auto] gap-1 text-xs"><dt>Surface stalls · plan</dt><dd>{count(supply.drawnSurface)}</dd><dt>Structured stalls · engine</dt><dd>{count(supply.structuredAuthoritative)}</dd><dt>Parking required</dt><dd>{count(supply.codeRequired)}</dd>
            {reviewModel&&<><dt>Mapped frontage</dt><dd>{reviewModel.frontageSource==='mapped'?'Mapped':'Unavailable'}</dd></>}
            {facility&&!facility.schematic&&facility.counts.candidate!=null&&<>
              <dt>Selected garage · claim</dt><dd>{count(facility.counts.candidate)}</dd>
              <dt>Selected garage · drawn</dt><dd>{count(facility.counts.placed)}</dd>
            </>}
          </dl>
          {!garages.length&&<p className="text-xs font-semibold">No structured parking in this scheme.</p>}
          <div className="grid gap-1" aria-label="Levels">
            {[...levels].reverse().concat(separate).map(l=><button className={button+' text-left'} key={l.id} type="button" aria-pressed={level?.id===l.id} onClick={()=>{pick(l);setTab('plan');}}>{l.label}</button>)}
          </div>
          {level?.kind==='housing'&&tab==='plan'&&plate&&<label className="block text-xs font-semibold">Apartment module
            <select className="mt-1 block w-full rounded border p-1" value={unit??''} onChange={e=>setUnit(e.target.value===''?null:+e.target.value)}>
              <option value="">Full floor plate</option>
              {plate.units.map(u=><option key={u.key} value={u.key}>{u.label} · {u.key+1}{u.fit?'':' · No fit'}</option>)}
            </select>
          </label>}
          {tab==='plan'&&!!stalls.length&&<label className="block text-xs font-semibold">Garage stall
            <select className="mt-1 block w-full rounded border p-1" value={stall??''} onChange={e=>setStall(e.target.value||null)}>
              <option value="">All stalls</option>{stalls.map((s,i)=><option key={s.id} value={s.id}>Stall {i+1}</option>)}
            </select>
          </label>}
        </aside>
        <section aria-label="Building drawing" className="flex min-h-[29rem] min-w-0 flex-1 flex-col sm:min-h-0">
          <div className="border-b border-stone-200 px-4 py-2 text-sm">
            <strong>{tab==='stack'?'Site and floor stack':tab==='section'?'Vertical diagram':level?.label??'No floor selected'}</strong>
            {tab==='plan'&&level?.kind==='housing'&&<p>{plate?'Representative apartment plate. Story-specific layouts are not modeled.':arrivalDetails?'Only the documented arrival is shown. The rest of this floor is not modeled.':'Floor plan not modeled.'}</p>}
            {tab==='plan'&&level?.kind==='parking'&&<p>{facility?.schematic || !facility ? 'Garage layout not modeled.' : `${stalls.length} stalls drawn${parkingLevel?.candidateStalls==null?'':` / ${parkingLevel.candidateStalls} reported for this level`} · concept layout. ${(parkingLevel?.streetEntry??parkingLevel?.index===1)===false?'Inter-level access not evaluated.':facility.counts.reachable==null?'Street-to-garage access not evaluated.':`${facility.counts.reachable} graph-linked stalls in this garage.`}`}</p>}
            {tab==='plan'&&parkingDetails&&<p>{parkingDetails.status} {routes&&parkingDetails.residentStatus}</p>}
            {tab==='plan'&&arrivalDetails&&<p>{arrivalDetails.status}</p>}
            {selectedStall&&tab==='plan'&&<p>Selected stall · {selectedStall.reachable==null?'Reachability not evaluated':selectedStall.reachable?'Linked in the access graph':'Not linked in the access graph'}</p>}
          </div>
          <div className="relative min-h-[22rem] flex-1">
            <div className="absolute inset-2 sm:inset-4">
            {tab==='plan'&&level?.kind==='housing'&&unit!=null ? (fit?<DimensionedUnitPlan fit={fit} showFixtures={false}/>:<p className="p-4 text-sm">{plate?.units.find(u=>u.key===unit)?.reason??'Room fit not available.'}</p>) :
              <svg ref={figure} className="h-full w-full" role="img" aria-label={tab==='stack'?'Exploded building with site parking':tab==='section'?'Building level elevation diagram':level?.kind==='parking'?'Selected garage plan':'Representative residential floor plan'}
                viewBox={boxFor(tab==='stack'?canvasPoints:tab==='section'?sectionPoints:planPoints)} fill={ink}>
                {tab==='stack'&&<>
                  {renderSite(iso(0))}
                  {stackLevels.map(l=>deck(l,displayedZ(l)))}
                </>}
                {tab==='section'&&<>
                  <line x1="-10" y1="0" x2={sectionWidth+5} y2="0" stroke="#476458" strokeDasharray="3 2"/>
                  {levels.map((l,i)=>{
                    const y=-l.baseFt, topY=-(levels[i+1]?.baseFt??top);
                    return <g key={l.id}><rect x="0" y={topY} width={sectionWidth} height={Math.max(1,y-topY)} fill={l.kind==='parking'?'#afc6c6':'#eadcc4'} stroke="#71847b" strokeWidth=".7"/>
                      <text x="5" y={topY+(y-topY)*.7} fontSize="6">{l.label}</text><text x={sectionWidth+4} y={y} fontSize="5">{l.baseFt.toFixed(1)} ft</text></g>;
                  })}
                </>}
                {tab==='plan'&&level?.kind==='parking'&&<>
                  {renderSite(northUp)}
                  <path d={area(level.polygons,northUp)} fillRule="evenodd" fill="#b8cdca" stroke="#496d6a" strokeWidth="1"/>
                  {parkingPaths(northUp)}
                </>}
                {tab==='plan'&&level?.kind==='housing'&&plate&&<>
                  <path d={area(plate.footprint,northUp)} fillRule="evenodd" fill="#eae5d7" stroke="#49665a" strokeWidth="1"/>
                  {plate.cores.map((c,i)=><path key={i} d={path([c],northUp)} fill="#aabcb7" stroke="#546c64" strokeWidth=".7"><title>Reserved core zone · type and connection not modeled</title></path>)}
                  {plate.corridors.map((c,i)=><polyline key={i} points={points(c,northUp)} fill="none" stroke="#6c8f78" strokeWidth="1" strokeDasharray="3 2"/>)}
                  {plate.units.map(u=>{const b=bounds(u.ring.map(northUp));return <g key={u.key} className="cursor-pointer" onClick={()=>setUnit(u.key)}><path d={path([u.ring],northUp)} fill={u.fit?'#f0dec1':'#e7e6df'} stroke="#867961" strokeWidth=".65"/><text x={b.x+b.w/2} y={b.y+b.h/2} textAnchor="middle" fontSize="4">{u.label}</text></g>;})}
                  {arrivalDetails&&residentDiagram(arrivalDetails,'residential corridor',northUp,level.baseFt)}
                </>}
                {tab==='plan'&&level?.kind==='housing'&&!plate&&arrivalDetails&&<>
                  <path d={area(level.polygons,northUp)} fillRule="evenodd" fill="#eae5d7" stroke="#49665a" strokeWidth="1"/>
                  {residentDiagram(arrivalDetails,'residential corridor',northUp,level.baseFt)}
                </>}
              </svg>}
            </div>
          </div>
          <footer className="border-t border-stone-200 px-4 py-2 text-xs leading-relaxed text-stone-700">
            {tab==='section'?'Diagram only. Heights share a relative building grade, not a surveyed datum. Transfer structure and vehicle clearance are not verified.'
              :tab==='plan'&&level?.kind==='parking'?'Concept parking modules. Swept paths, obstructions, accessible stalls and resident connections are not verified. Dashed access links show graph connectivity, not a drivable alignment.'
              :'Concept review. Only the selected scheme is shown. Repeated apartment plates are representative, not individual floor drawings.'}
          </footer>
        </section>
      </div>
    </div>
  </dialog>;
}
