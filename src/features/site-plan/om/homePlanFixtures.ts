import type { HomeDesign, Point, Rect, Room } from '../housing/originalDesigns';
import { normal, horizontal, pointOn, roomProgram, type WallRun } from '../housing/drawings';

type Symbol = 'kitchen-cabinet'|'bed'|'sofa'|'chair'|'coffee-table'|'dining-table'|'desk'|'cabinet'|'tub'|'shower'|'toilet'|'vanity'|'laundry';
type Facing = 0|1;
interface Fitting { kind:Symbol; rect:Rect; facing:Facing }
const overlap = (a:Rect,b:Rect,gap=0) => a[0]<b[0]+b[2]+gap && b[0]<a[0]+a[2]+gap && a[1]<b[1]+b[3]+gap && b[1]<a[1]+a[3]+gap;
const round=(n:number)=>Number(n.toFixed(3));

/** Door and open-passage approaches on both sides of a shared wall. */
export function homePlanAccessClearances(walls:WallRun[]):Rect[] {
  return walls.flatMap(w=>w.cuts.filter(c=>!['window','garage'].includes(c.kind)).map(c=>{
    const [x,y]=pointOn(w,c.at);
    const half=c.width/2+.15;
    const travel=c.kind==='passage'?2.35:Math.max(c.width,2.8);
    const out=normal[w.face];
    const back=w.other ? travel : .1;
    return horizontal(w.face)
      ? [x-half,y-(out[1]>0?travel:back),half*2,travel+back] as Rect
      : [x-(out[0]>0?travel:back),y-half,travel+back,half*2] as Rect;
  }));
}

/** Illustrative fixtures at furniture-scale dimensions. Keep modeled openings and circulation clear. */
export function planRoomFittings(room:Room, openings:Rect[]):Fitting[] {
  const [x,y,w,d]=room.rect, name=room.name.trim(), objects:Fitting[]=[];
  const clearance=.38;
  const append=(kind:Symbol, rw:number,rd:number, anchors:('back'|'front'|'left'|'right'|'center')[], rotate=true) => {
    for(const anchor of anchors) for(const f of (rotate ? [0,1] : [0]) as Facing[]){
      const [a,b]=f?[rd,rw]:[rw,rd];
      if(a+2*clearance>w || b+2*clearance>d)continue;
      for(const off of [0,.22,-.22,.43,-.43]){
        let px=x+(w-a)/2+off*(w-a-2*clearance), py=y+(d-b)/2+off*(d-b-2*clearance);
        if(anchor==='front'||anchor==='back')py=anchor==='front'?y+clearance:y+d-b-clearance;
        if(anchor==='left'||anchor==='right')px=anchor==='left'?x+clearance:x+w-a-clearance;
        const r:Rect=[px,py,a,b];
        if(openings.some(c=>overlap(r,c,.10))||objects.some(o=>overlap(r,o.rect,.45)))continue;
        objects.push({kind,rect:r,facing:f}); return r;
      }
    }
    return null;
  };
  const onEdge=['back','right','left','front'] as const;
  const use=roomProgram(room);
  if(use==='bedroom'){
    append('bed', /primary|bedroom 1$/i.test(name)?5:4.5,6.65,[...onEdge]);
  }else if(use==='full-bath'||use==='half-bath'){
    if(use==='full-bath'){
      if(!/shower/i.test(name))append('tub',2.5,5,[...onEdge]);
      if(!objects.length)append('shower',2.65,2.8,[...onEdge]);
    }
    append('vanity',Math.min(3.5,w-1),1.7,['front','right','left','back']);
    append('toilet',1.48,2.28,['right','left','front','back']);
  }else if(/^kitchen\b/i.test(name)){
    // Long cabinet runs are selected from available room edges, never drawn across doors.
    const run=Math.min(10,Math.max(w,d)-1.15);
    const main=run>3 && append('kitchen-cabinet',run,2.05,[...onEdge]);
    if(!main)append('kitchen-cabinet',3.5,2.05,[...onEdge]);
  }else if(/^pantry\b/i.test(name)){
    if(Math.max(w,d)>4.5 && Math.min(w,d)>3)append('cabinet',Math.min(5,Math.max(w,d)-1),1.2,[...onEdge]);
  }else if(/^laundry\b/i.test(name)){
    append('laundry',2.35,2.30,[...onEdge]);
    append('laundry',2.35,2.30,[...onEdge]);
  }else if(/^(living(?: room)?|great room|family room|rec room|bonus room|loft|den|sitting room|game room)\b/i.test(name)
      && !/passage|hall|alcove|entry/i.test(name)){
    if(append('sofa',6.5,2.85,[...onEdge])){
      append('coffee-table',2.9,1.65,['center']);
      append('chair',2.25,2.35,['back','front','right','left']);
    }
  }else if(/^dining\b/i.test(name)){
    append('dining-table',6.3,5.2,['center',...onEdge]);
  }else if(/^(study|office)\b/i.test(name)){
    append('desk',4,2,[...onEdge]);
  }
  return objects;
}

function trimHead(kind:Symbol) {
  const rim='<rect x=".05" y=".05" width=".90" height=".90" rx=".08"/>';
  if(kind==='bed')return rim+'<path d="M.05 .30H.95 M.50 .09V.24" fill="none"/><rect x=".13" y=".09" width=".29" height=".15" rx=".04"/><rect x=".58" y=".09" width=".29" height=".15" rx=".04"/>';
  if(kind==='sofa')return rim+'<path d="M.06 .31H.94 M.15 .31V.91 M.85 .31V.91 M.5 .31V.91" fill="none"/>';
  if(kind==='dining-table')return '<rect x=".14" y=".23" width=".72" height=".54" rx=".1"/>'+[.25,.55].map(a=>`<rect x="${a}" y=".025" width=".20" height=".18" rx=".035"/><rect x="${a}" y=".795" width=".20" height=".18" rx=".035"/>`).join('');
  if(kind==='cabinet'||kind==='kitchen-cabinet'){
    const doors='<path d="M.27 .05V.95 M.53 .05V.95 M.77 .05V.95" fill="none"/>';
    return rim+doors+(kind==='kitchen-cabinet'
      ? '<rect x=".32" y=".20" width=".16" height=".60" rx=".045" fill="#eaf0ed"/><circle cx=".40" cy=".48" r=".025" fill="none"/>'
      : '');
  }
  if(kind==='toilet')return '<rect x=".18" y=".06" width=".64" height=".25" rx=".05"/><ellipse cx=".50" cy=".57" rx=".34" ry=".35"/><ellipse cx=".50" cy=".60" rx=".20" ry=".26" fill="none"/>';
  if(kind==='vanity')return rim+'<ellipse cx=".5" cy=".57" rx=".27" ry=".25" fill="none"/>';
  if(kind==='tub')return rim+'<rect x=".15" y=".13" width=".7" height=".74" rx=".23" fill="none"/>';
  if(kind==='shower')return rim+'<path d="M.07 .07L.94 .94 M.07 .94L.94 .07" fill="none"/><circle cx=".5" cy=".5" r=".09"/>';
  if(kind==='laundry')return rim+'<circle cx=".50" cy=".55" r=".31" fill="none"/>';
  if(kind==='desk')return rim+'<path d="M.33 .09V.92" fill="none"/>';
  return rim;
}

export function roomFurnishingSvg(home:HomeDesign, level:number, room:Room, sy:(v:number)=>number, openings:Rect[]):string {
  const [x,y,w,d]=room.rect;
  if(home.levels.length>1 && /\bstairs?\b/i.test(room.name) && Math.min(w,d)>=2.5 && Math.max(w,d)>=4.5){
    const horizontal=w>d;
    const length=Math.min(13.5,Math.max(w,d)-1.3);
    const width=Math.min(3.55,Math.min(w,d)-.8);
    const run=([p,q]:Point):Point=>horizontal
      ? [x+(w-length)/2+p*length,sy(y+(d-width)/2+q*width)]
      : [x+(w-width)/2+q*width,sy(y+(d-length)/2+p*length)];
    const pt=(a:Point)=>run(a).map(round).join(',');
    const edges=[[-.02,0],[1.02,0],[1.02,1],[-.02,1]] as Point[];
    const steps=Math.min(14,Math.max(4,Math.round(length/.86)));
    const treads=Array.from({length:steps},(_,i)=>{
      const p=(i+1)/(steps+1);
      return `<path d="M${pt([p,0])}L${pt([p,1])}"/>`;
    }).join('');
    const direction=level===0?'UP':level===home.levels.length-1?'DN':'UP / DN';
    const a=level===home.levels.length-1?.79:.21,b=level===home.levels.length-1?.21:.79;
    const [tx,ty]=run([.5,.5]);
    return `<g data-fixture="stair" fill="none" stroke="#796746" stroke-width=".11"><title>${direction} · schematic stair run</title>
      <polygon points="${edges.map(pt).join(' ')}" fill="#e6dbbc"/>${treads}
      <path d="M${pt([a,.5])}L${pt([b,.5])}M${pt([b+(a-b)*.19,.37])}L${pt([b,.5])}L${pt([b+(a-b)*.19,.63])}" stroke-width=".16"/>
      <text x="${round(tx)}" y="${round(ty-.28)}" text-anchor="middle" font-size=".62" fill="#55472d" stroke="#e6dbbc" stroke-width=".25" paint-order="stroke">${direction}</text></g>`;
  }
  return planRoomFittings(room,openings).map(({kind,rect:[a,b,c,d],facing})=>{
    const fill=kind.endsWith('cabinet')?'#d4bc92':/tub|shower|vanity|toilet|laundry/.test(kind)?'#eef4ef':'#dccdb6';
    const transform=facing?`translate(${round(a+c)},${round(sy(b+d))}) rotate(90) scale(${round(d)},${round(c)})`
      :`translate(${round(a)},${round(sy(b+d))}) scale(${round(c)},${round(d)})`;
    return `<g data-fixture="${kind}" transform="${transform}" fill="${fill}" stroke="#70614c" stroke-width=".026"><title>Illustrative ${kind.replace('-',' ')}</title>${trimHead(kind)}</g>`;
  }).join('');
}
