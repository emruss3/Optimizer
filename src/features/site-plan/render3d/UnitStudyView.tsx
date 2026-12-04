import UnitCutaway from './UnitCutaway';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Pt } from '../scene/frame';
import type { SceneBuilding } from '../scene/types';
import { makeUnitStudy, type StudyPlate, type UnitFit } from './unitStudy';

const ink='#243c48';
const path=(ring:Pt[])=>'M'+ring.map(p=>p.join(',')).join('L')+'Z';
const fmt=(n:number)=>n.toLocaleString('en-US',{maximumFractionDigits:1});
const button='rounded border border-white/20 px-3 py-1.5 text-xs font-semibold text-stone-100 hover:bg-white/10 disabled:opacity-40';

function PlateMap({plate, selected, onPick}:{plate:StudyPlate;selected:number;onPick:(key:number)=>void}) {
  const pts=plate.footprint.flat(2);
  const minX=Math.min(...pts.map(p=>p[0])), maxX=Math.max(...pts.map(p=>p[0]));
  const minY=Math.min(...pts.map(p=>p[1])), maxY=Math.max(...pts.map(p=>p[1]));
  const pad=Math.max(maxX-minX,maxY-minY)*0.055+1;
  return <svg className="mx-auto block h-40 w-full sm:h-48" role="img" aria-label="Typical apartment floor plate" viewBox={[`${minX-pad}`,`${-maxY-pad}`,maxX-minX+pad*2,maxY-minY+pad*2].join(' ')}>
    <g transform="scale(1 -1)">
      {plate.footprint.map((p,i)=><path key={i} d={p.map(path).join('')} fill="#364640" stroke="#83948a" strokeWidth="1.2" fillRule="evenodd"/>)}
      {plate.services.map((p,i)=><path key={i} d={path(p)} fill="#8799a8" stroke="#374953" strokeWidth=".8"><title>Service space reservation</title></path>)}
      {plate.cores.map((p,i)=><path key={i} d={path(p)} fill={plate.coreKinds[i]==='elevator-bank'?'#9baee1':'#ab96c5'} stroke="#172821" strokeWidth=".8"><title>{plate.coreKinds[i]==='elevator-bank'?'Grouped elevator bank':'Stair'} reservation</title></path>)}
      {plate.corridors.map(([a,b],i)=><path key={i} d={`M${a.join(',')}L${b.join(',')}`} stroke="#a7c9b4" strokeWidth="1.1" strokeDasharray="3 2" opacity=".7"/>)}
      {plate.units.flatMap(u=>u.annexes.map((ring,i)=><path key={`annex-${u.key}-${i}`} d={path(ring)} fill="#627e6f" stroke="#b2e6c6" strokeWidth=".8" strokeDasharray="2 1"><title>Optional unit expansion area</title></path>))}
      {plate.units.map(u=><path key={u.key} d={path(u.ring)} data-study-module={u.key} className="cursor-pointer hover:opacity-80"
        fill={u.key===selected?'#b2e6c6':u.fit?'#627e6f':'#354640'} stroke={u.key===selected?'#e5f5d8':'#80928a'}
        strokeWidth={u.key===selected?1.9:0.6} onClick={()=>onPick(u.key)}><title>{u.label} #{u.key+1}{u.fit?' · template available':' · no verified fit'}</title></path>)}
    </g>
  </svg>;
}

export function DimensionedUnitPlan({fit, showFixtures = true}:{fit:UnitFit;showFixtures?:boolean}) {
  const {width:w,depth:d}=fit;
  const gray='#6a766c';
  return <svg className="block h-full min-h-0 w-full" viewBox={[-4,-5,w+8,d+10].join(' ')} role="img" aria-label="Dimensioned room plan">
    <text x={w/2} y="-2.8" textAnchor="middle" fill={gray} fontSize=".72" letterSpacing=".18">TYPICAL CORRIDOR</text>
    <text x={w/2} y={d+3.5} textAnchor="middle" fill={gray} fontSize=".72" letterSpacing=".18">EXTERIOR SIDE</text>
    <g fill="none" stroke="#aba394" strokeWidth=".07">
      <path d={`M0 ${d+1.55}H${w}M0 ${d+1.05}v1M${w} ${d+1.05}v1`}/>
      <path d={`M-1.55 0V${d}M-2 0h.9M-2 ${d}h.9`}/>
    </g>
    <g fill={gray} fontSize=".65" textAnchor="middle"><text x={w/2} y={d+1.37}>{fmt(w)} ft</text><text x="-1.95" y={d/2} transform={`rotate(-90,-1.95,${d/2})`}>{fmt(d)} ft</text></g>
    <rect x="0" y="0" width={w} height={d} fill="#fff"/>
    {/* Context only. Fixed kitchens and utility fixtures use a faint line;
        movable furniture never appears in the drawing. */}
    <g fill="#f3f6f6" stroke="#91a1a6" strokeWidth=".055" aria-hidden="true">
      {showFixtures&&fit.furniture.filter(f=>['kitchen','range','fridge','sink','vanity','wc','tub','shower','washer'].includes(f.kind)).map(({box:[x,y,w,d],kind},i)=>
        kind==='wc'?<ellipse key={i} cx={x+w/2} cy={y+d/2} rx={w*.4} ry={d*.43}/>:
          <rect key={i} x={x} y={y} width={w} height={d} rx={kind==='tub'?.22:.04}/>)}
    </g>
    <path d={`M0 ${d}H${w}`} stroke={fit.windows?ink:'#739795'} strokeWidth=".35"/>
    {fit.windows?.map(([a,b],i)=><g key={i}><path d={`M${a.join(',')}L${b.join(',')}`} stroke="#95b8ad" strokeWidth=".41"/><path d={`M${a.join(',')}L${b.join(',')}`} stroke="#eaf3ed" strokeWidth=".105"/></g>)}
    {fit.partitions.map(([a,b],i)=><path key={i} d={`M${a.join(',')}L${b.join(',')}`} stroke={ink} strokeWidth=".30" strokeLinecap="square"/>)}
    {fit.openings.map(({a,b,kind,swing:hand,pocket},i)=>{
      const horizontal=a[1]===b[1], l=Math.hypot(b[0]-a[0],b[1]-a[1]);
      const swing:Pt=horizontal?[a[0],a[1]+(hand==='up'?-l:l)]:[a[0]+(hand==='right'?l:-l),a[1]];
      if(pocket)return <path key={i} d={`M${a[0]+(horizontal?0:.16)},${a[1]+(horizontal?.16:0)} L${b[0]+(horizontal?0:.16)},${b[1]+(horizontal?.16:0)}`} stroke="#61756a" strokeWidth=".085" strokeDasharray=".33 .19"/>;
      return <path key={i} d={`M${a.join(',')}L${swing.join(',')} A${l},${l} 0 0 ${hand==='right'||hand==='up'?1:0} ${b.join(',')}`}
        stroke={kind==='entry'?'#27624e':'#77877a'} strokeWidth=".085" fill="none"/>;
    })}
    {fit.roomRects.map(({name,kind,box:[x,y,w,d]},i)=>{
      if(!name)return null;
      const ty=kind==='kitchen'?y+d*.92:y+d*.48;
      const size=Math.min(.82, w/(name.length*.58+1));
      return <g key={i} textAnchor="middle" paintOrder="stroke" stroke="#fff" strokeWidth=".18">
        <text x={x+w/2} y={ty} fontSize={size} fontWeight="650" letterSpacing=".04" fill={ink}>{name}</text>
        {(kind==='bed'||((name==='Living'||name==='Dining')&&fit.windows))&&<text x={x+w/2} y={ty+.85} fontSize=".55" fill="#4b6154">{fmt(w)} × {fmt(d)} ft</text>}
      </g>;
    })}
  </svg>;
}

export default function UnitStudyView({buildings,selectedId,onClose}:{buildings:SceneBuilding[];selectedId?:string|null|undefined;onClose:()=>void}) {
  const candidates=useMemo(()=>buildings.filter(b=>b.use==='apartments'&&b.unitMix?.length),[buildings]);
  const [id,setId]=useState(selectedId);
  const chosen=candidates.find(b=>b.id===id)??candidates[0];
  const plate=useMemo(()=>chosen?makeUnitStudy(chosen):null,[chosen]);
  const [requested,setRequested]=useState<number|null>(null);
  const [view,setView]=useState<'plan'|'cutaway'>('plan');
  const current=plate?.units.find(u=>u.key===requested)??plate?.units.find(u=>u.fit)??plate?.units[0];
  const cutaway=!!current?.fit?.windows?.length&&view==='cutaway';
  const supported=plate?.units.filter(u=>u.fit).length??0;
  const dlg=useRef<HTMLDialogElement>(null), title=useId();
  useEffect(()=>{const el=dlg.current;el?.showModal();return ()=>{if(el?.open)el.close();};},[]);
  return <dialog ref={dlg} aria-labelledby={title} onCancel={e=>{e.preventDefault();onClose();}} onKeyDown={e=>{if(e.key==='Escape')e.stopPropagation();}}
    className="m-auto h-[min(92dvh,950px)] w-[min(96vw,1350px)] max-h-none max-w-none overflow-hidden rounded-xl border border-white/15 bg-[#192821] p-0 text-stone-100 shadow-2xl backdrop:bg-black/60">
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/15 px-5 py-4">
        <div><p className="text-[10px] font-semibold uppercase tracking-[.20em] text-emerald-200">Multifamily · concept review</p><h2 id={title} className="text-xl font-semibold">Unit test fit</h2></div>
        <div className="flex flex-wrap gap-2">
          {candidates.length>1&&<select className={button+' bg-[#24372e]'} aria-label="Apartment building" value={chosen?.id??''} onChange={e=>{setId(e.target.value);setRequested(null);}}>{candidates.map(b=><option key={b.id} value={b.id}>{b.display.title} · {b.name}</option>)}</select>}
          <button type="button" className={button} onClick={onClose}>Back to site</button>
        </div>
      </header>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto sm:flex-row sm:overflow-hidden">
        <aside className="w-full shrink-0 border-b border-white/10 bg-[#22332b] p-4 sm:w-72 sm:overflow-y-auto sm:border-b-0 sm:border-r">
          <p className="text-sm font-semibold">{chosen?.display.title??'No apartment building'}</p>
          <p className="mt-1 text-xs text-stone-300">Representative residential plate</p>
          {plate&&current&&<>
            <PlateMap plate={plate} selected={current.key} onPick={setRequested}/>
            <label className="block text-xs text-stone-300">Unit module
              <select className={button+' mt-1.5 block w-full bg-[#182821]'} value={current.key} onChange={e=>setRequested(Number(e.target.value))}>
                {plate.units.map(u=><option key={u.key} value={u.key}>{String(u.key+1).padStart(2,'0')} · {u.label}{u.fit?'':' · no template fit'}</option>)}
              </select>
            </label>
            <div className="mt-4 flex items-baseline gap-2 border-t border-white/10 pt-4"><span className="text-3xl font-medium text-emerald-100">{supported}<span className="text-lg text-stone-400"> / {plate.units.length}</span></span><span className="text-xs text-stone-300">modules fit a template</span></div>
            <p className="mt-4 text-xs leading-relaxed text-stone-300">The plate and unit mix are modeled. A template only draws where the footprint has corridor frontage, exterior exposure, and room for the layout.</p>
          </>}
        </aside>
        <section aria-label="Unit drawing" className="flex min-h-[36rem] min-w-0 flex-1 flex-col bg-[#fafbfa] text-[#243c48] sm:min-h-0">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#d8d3c6] px-5 py-3">
            <div><p className="text-[10px] font-semibold uppercase tracking-[.17em] text-[#3c6b56]">Concept interior</p><p className="font-semibold">{current ? current.label+' · Module '+String(current.key+1).padStart(2,'0') : 'No plate to review'}</p>
              {current?.fit&&<p className="mt-0.5 text-[11px] font-medium text-[#496058]">
                {Math.round(current.fit.width*current.fit.depth).toLocaleString()} sq ft modeled area · {current.fit.roomRects.filter(r=>r.kind==='bath').length} {current.fit.roomRects.filter(r=>r.kind==='bath').length===1?'bath':'baths'}
              </p>}
              {!!current?.fit?.facadeInsetFt&&<p className="mt-0.5 text-[11px] text-[#52635a]">Exterior inset {fmt(current.fit.facadeInsetFt*12)} in to stay inside the modeled plate.</p>}</div>
            {current?.fit&&<div className="flex flex-wrap gap-2">
              {!!current.fit.windows?.length&&<button type="button" className="rounded border border-[#a3afa2] px-2.5 py-1.5 text-xs font-semibold hover:bg-[#e0eadd]" aria-pressed={cutaway} onClick={()=>setView(cutaway?'plan':'cutaway')}>{cutaway?'Dimensioned plan':'Room cutaway'}</button>}
            </div>}
          </div>
          <div className="relative min-h-0 flex-1">
            <div className="absolute inset-3 flex items-center justify-center sm:inset-5">
              {current?.fit?(cutaway?<UnitCutaway fit={current.fit}/>:<DimensionedUnitPlan fit={current.fit}/>):<p className="max-w-xs rounded border border-[#ccc4b3] bg-[#fcf9f1] px-5 py-4 text-center text-sm">{current?.reason??'This building does not have a residential plate available for unit studies.'}</p>}
            </div>
          </div>
          <p className="border-t border-[#d8d3c6] px-5 py-3 text-xs text-[#52635a]">Concept room layout. Walls, openings, and dimensions are modeled, not verified construction drawings.</p>
        </section>
      </div>
    </div>
  </dialog>;
}
