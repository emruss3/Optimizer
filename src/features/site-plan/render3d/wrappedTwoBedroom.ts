import clipping from 'polygon-clipping';
import { pointInPolygon, polygonArea, type Pt } from '../scene/frame';
import type { ScenePolygons } from '../scene/types';
import { fitStudyUnit, type StudyUnit, type UnitFit } from './unitStudy';

/** Exact window segments in the room plan, accepted only when each bedroom
 * and the living space have their own opening on the enclosing exterior. */
export function roomWindowAccess(fit: UnitFit) {
  const needsWindow = fit.roomRects.filter(({kind,box}) =>
    kind === 'bed' || (kind === 'living' && Math.abs(box[1] + box[3] - fit.depth) < .02));
  return needsWindow.map(({name,kind,box:[x,y,w,h]}) => ({
    name, kind,
    window: fit.windows?.find(([a,b]) =>
      [a,b].every(p => p[0] >= x && p[0] <= x+w && p[1] >= y && p[1] <= y+h+.01) &&
      Math.abs(a[1] - fit.depth) < .01 && Math.abs(b[1] - fit.depth) < .01 && Math.abs(a[0] - b[0]) >= 3,
    ),
  }));
}

interface WrapInput {
  bodyWidth: number;
  depth: number;
  wingWidth: number;
  wingDepth: number;
  toFloor: (p: Pt) => Pt;
  footprint: ScenePolygons;
  corridors: StudyUnitCorridors;
  corridorFt: number;
  reserved: Pt[][];
  areaSf: number;
}
type StudyUnitCorridors = Array<[Pt, Pt]>;

/** A 1BR base with an exterior bedroom wing past the shaft, accessed
 * from living space. The wing does not connect to the corridor or shaft. */
export function wrappedTwoBedroom({
  bodyWidth:w, depth:d, wingWidth:b, wingDepth:h, toFloor,
  footprint, corridors, corridorFt, reserved, areaSf,
}: WrapInput): Omit<StudyUnit,'key'> | null {
  if (b < 10.5 || h < 11 || w < 23 || d < 25) return null;
  const body: Pt[]=[[0,0],[w,0],[w,d],[0,d]];
  const source=fitStudyUnit('1br',body.map(toFloor),corridors,footprint,corridorFt);
  if (!source.fit || !source.roomToFloor) return null;
  // The base template may reverse its x axis to express corridor entry.
  // Only use it if the given frame opens the wing on its living side.
  const origin = source.roomToFloor([0,0]), required = toFloor([0,0]);
  if (Math.hypot(origin[0]-required[0],origin[1]-required[1])>.001 ||
      Math.abs(source.fit.width-w)>.001 || Math.abs(source.fit.depth-d)>.001) return null;
  const perimeter: Pt[]=[[0,0],[w,0],[w,d-h],[w+b,d-h],[w+b,d],[0,d]];
  const ring = perimeter.map(toFloor);
  const closed = (r: Pt[]) => [...r, r[0]!];
  try {
    if (clipping.difference([closed(ring)], footprint).some(p=>polygonArea(p)>.01) ||
      reserved.some(r=>clipping.intersection([closed(ring)],[closed(r)]).some(p=>polygonArea(p)>.01))) return null;
  } catch { return null; }
  if (polygonArea([ring])+.001 < areaSf) return null;
  const base=source.fit;
  const from=d-8, to=from+3, mid=(from+to)/2;
  const fit: UnitFit = {
    ...base, width:w+b, perimeter, outside:[[0,d],[w+b,d]],
    roomRects:[...base.roomRects,{name:'Bedroom 2',kind:'bed',box:[w,d-h,b,h]}],
    partitions:[
      ...base.partitions.filter(([a,b])=>!(Math.abs(a[0]-w)<.001&&Math.abs(b[0]-w)<.001)),
      [[w,0],[w,from]],[[w,to],[w,d]],[[w,d-h],[w+b,d-h]],[[w+b,d-h],[w+b,d]],
    ],
    openings:[...base.openings,{a:[w,from],b:[w,to],kind:'interior',pocket:true}],
    furniture:[...base.furniture,{kind:'bed',box:[w+(b-5)/2,d-8,5,6.65]}],
    branches:[...(base.branches??[]),[[w-4,mid],[w,mid],[w+b/2,mid]]],
    windows:[...(base.windows??[]),[[w+b/2-3,d],[w+b/2+3,d]]],
  };
  const access=roomWindowAccess(fit);
  const inside=(p:Pt)=>footprint.some(poly=>pointInPolygon(p[0],p[1],poly));
  if (access.filter(r=>r.kind==='bed').length!==2 || !access.some(r=>r.kind==='living') ||
    access.some(r=>!r.window || [.1,.5,.9].some(t=>{
      const [a,b]=r.window!;
      const x=a[0]+(b[0]-a[0])*t;
      return !inside(toFloor([x,d-.25])) || inside(toFloor([x,d+.25]));
    }))) return null;
  return {type:'2br',label:'2 beds · wraps lift',ring,fit,reason:null,roomToFloor:toFloor};
}
