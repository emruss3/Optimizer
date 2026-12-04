import { useId, useMemo, useState } from 'react';
import type { Pt } from '../scene/frame';
import type { Rect, UnitFit } from './unitStudy';

type XYZ = [number, number, number];
type Face = { p: XYZ[]; fill: string; edge?: string };
const floorColor = { living:'#efeee4', bed:'#ecdfcf', bath:'#dce7e7', entry:'#efeee4', storage:'#e9e6de', kitchen:'#efe9db', laundry:'#dce7e7' };
const pts = (x:number,y:number,w:number,d:number,z:number): XYZ[] => [[x,y,z],[x+w,y,z],[x+w,y+d,z],[x,y+d,z]];
const mix = (hex:string,k:number) => '#'+[1,3,5].map(i=>Math.max(0,Math.min(255,Math.round(parseInt(hex.slice(i,i+2),16)*k))).toString(16).padStart(2,'0')).join('');

function buildFaces(fit:UnitFit) {
  const faces:Face[]=[];
  const box=(r:Rect,h:number,color:string,z=0,edge='#00000016')=>{
    const low=pts(...r,z), high=pts(...r,z+h);
    const side=[.82,.73,.89,.94];
    for(let i=0;i<4;i++)faces.push({p:[low[i]!,low[(i+1)%4]!,high[(i+1)%4]!,high[i]!],fill:mix(color,side[i]!),edge});
    faces.push({p:high,fill:color,edge});
  };
  const wall=([a,b]:[Pt,Pt],height:number,color:string)=>{
    const len=Math.hypot(b[0]-a[0],b[1]-a[1]), n=Math.ceil(len/1.45);
    for(let i=0;i<n;i++){
      const t=i/n, next=(i+1)/n;
      const u:Pt=[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
      const v:Pt=[a[0]+(b[0]-a[0])*next,a[1]+(b[1]-a[1])*next];
      const horizontal=Math.abs(b[1]-a[1])<.01;
      box(horizontal?[Math.min(u[0],v[0]),u[1]-.12,Math.abs(v[0]-u[0]),.24]:[u[0]-.12,Math.min(u[1],v[1]),.24,Math.abs(v[1]-u[1])],height,color,0,'none');
    }
  };
  // Base and floor layers are kept out of the painter sort. They can't cover
  // the taller details, even when the camera is turned.
  const ground:Face[]=[];
  const hw=fit.width,hd=fit.depth;
  const top=pts(0,0,hw,hd,-.03), low=pts(0,0,hw,hd,-.68);
  for(let i=0;i<4;i++)ground.push({p:[low[i]!,low[(i+1)%4]!,top[(i+1)%4]!,top[i]!],fill:'#646d64'});
  ground.push({p:top,fill:'#d7bc99'});
  for(const { kind, box:r } of fit.roomRects) ground.push({p:pts(...r,0),fill:floorColor[kind]});
  for(const [a,b] of fit.partitions) wall([a,b],2.7,'#f0ece0');
  const segments=(fit.windows??[]).map(([a,b])=>[a[0],b[0]] as const).sort((a,b)=>a[0]-b[0]);
  let cursor=0;
  for(const [a,b] of segments){
    if(a>cursor)wall([[cursor,hd],[a,hd]],.92,'#e8e3d7');
    if(b>a)box([a,hd-.12,b-a,.23],.3,'#b6cdc3',.66,'#769284');
    cursor=b;
  }
  if (cursor<hw)wall([[cursor,hd],[hw,hd]],.92,'#e8e3d7');
  return {ground,faces};
}

export default function UnitCutaway({fit}: {fit:UnitFit}) {
  const shadow=useId();
  const [turn,setTurn]=useState(0);
  const model=useMemo(()=>buildFaces(fit),[fit]);
  const yaw=[-31,31,149,-149][turn]! * Math.PI/180;
  const s=Math.sin(yaw), c=Math.cos(yaw);
  const axial=([x,y]:XYZ)=>-s*x+c*y;
  const project=([x,y,z]:XYZ)=>[c*x+s*y,axial([x,y,z])*.71-z*.88];
  const poly=(f:Face)=>f.p.map(v=>project(v).join(',')).join(' ');
  const p=pts(0,0,fit.width,fit.depth,0).map(project), xs=p.map(a=>a[0]!),ys=p.map(a=>a[1]!);
  const minX=Math.min(...xs),minY=Math.min(...ys),maxX=Math.max(...xs),maxY=Math.max(...ys);
  const sorted=[...model.faces].sort((a,b)=>{
    const average=(f:Face)=>f.p.reduce((n,p)=>n+axial(p)+p[2]*.34,0)/f.p.length;
    return average(a)-average(b);
  });
  return <div className="relative h-full w-full">
    <svg className="h-full w-full" viewBox={[minX-5,minY-8,maxX-minX+10,maxY-minY+13].join(' ')} role="img" aria-label="Labeled architectural room cutaway">
      <defs><filter id={shadow} x="-30%" width="160%" y="-30%" height="190%"><feGaussianBlur stdDeviation="1.3"/></filter></defs>
      <polygon points={p.map(a=>[a[0]!+1.25,a[1]!+1.8].join(',')).join(' ')} fill="#423626" opacity=".16" filter={`url(#${shadow})`}/>
      {model.ground.map((f,i)=><polygon key={'g'+i} points={poly(f)} fill={f.fill}/>)}
      {sorted.map((f,i)=><polygon key={i} points={poly(f)} fill={f.fill} stroke={f.edge??'none'} strokeWidth=".045" strokeLinejoin="round"/>)}
      {fit.roomRects.filter(r=>r.name).map(({name,kind,box:[x,y,w,d]},i)=>{
        const [cx,cy]=project([x+w/2,y+d/2,0.12]);
        const labelSize=Math.min(kind==='storage'?0.78:1.02,Math.max(w,d)*.92/(name.length*.56));
        return <text key={i} x={cx} y={cy} dominantBaseline="middle" textAnchor="middle" fontSize={labelSize} fontWeight="650"
          paintOrder="stroke" stroke="#f7f8f4" strokeWidth=".17" fill="#243c48">{name}</text>;
      })}
    </svg>
    <button type="button" className="absolute right-0 top-0 rounded border border-[#a3afa2] bg-[#f5f0e7] px-2.5 py-1.5 text-xs font-semibold" onClick={()=>setTurn(v=>(v+1)%4)}>Rotate view</button>
  </div>;
}
