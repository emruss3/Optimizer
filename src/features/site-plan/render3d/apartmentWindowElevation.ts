import type { Pt } from '../scene/frame';
import type { StudyPlate } from './unitStudy';

export function floorWindowSpans(plate: StudyPlate) {
  return plate.units.flatMap(u => {
    if (!u.fit || !u.roomToFloor) return [];
    const locate = u.roomToFloor;
    return (u.fit.windows ?? []).map(([a,b],i)=>{
      const x=(a[0]+b[0])/2, y=(a[1]+b[1])/2;
      const rooms=u.fit!.roomRects.filter(r=>x>=r.box[0]&&x<=r.box[0]+r.box[2]&&y>=r.box[1]&&y<=r.box[1]+r.box[3]+.01);
      return {
        key:`${u.key}:${i}`, unit:u.key, wrapped:!!u.fit!.perimeter,
        label: (rooms.find(r=>r.kind==='bed')??rooms.find(r=>r.kind==='living'))?.name??'Room',
        span:[locate(a),locate(b)] as [Pt,Pt],
      };
    });
  });
}

/** No independent bay spacing. Project the exact plan aperture onto its wall.
 * Artwork uses common concept sill/head heights, not a glazing specification. */
export function apartmentWindowElevations(plates: StudyPlate[]) {
  const ring=plates[0]?.footprint[0]?.[0];
  if (!ring || ring.length<4) return [];
  const windows=plates.map(floorWindowSpans);
  return ring.flatMap((a,i)=>{
    const b=ring[(i+1)%ring.length]!;
    const dx=b[0]-a[0], dy=b[1]-a[1], length=Math.hypot(dx,dy);
    if (length<1) return [];
    const offset=([x,y]:Pt)=>((x-a[0])*dx+(y-a[1])*dy)/length;
    const onWall=([x,y]:Pt)=>Math.abs(((x-a[0])*dy-(y-a[1])*dx)/length)<.18;
    const byFloor=windows.map(openings=>openings.flatMap(({span,...o})=>{
      if (!span.every(onWall)) return [];
      const [p,q]=span.map(offset);
      const x=Math.min(p!,q!), w=Math.abs(p!-q!);
      return x>=-.01&&x+w<=length+.01?[{...o,x,w}]:[];
    }));
    return byFloor.some(ops=>ops.length)?[{wall:i,length,byFloor}]:[];
  });
}
