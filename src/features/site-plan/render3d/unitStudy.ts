import clipping from 'polygon-clipping';
import { computeFloorplate, DEFAULT_CORRIDOR_M, SERVICE_PROGRAM, type ConceptCoreKind } from '../../../components/site-planner/unitLayout';
import { pointInPolygon, polygonArea, type Pt } from '../scene/frame';
import { fitThreeBedroom } from './threeBedroomStudy';
import type { SceneBuilding, ScenePolygons } from '../scene/types';

export type Rect = [x: number, y: number, width: number, depth: number];
type RoomKind = 'living' | 'bed' | 'bath' | 'entry' | 'storage' | 'kitchen' | 'laundry';
type FurnitureKind = 'bed' | 'sofa' | 'table' | 'kitchen' | 'tub' | 'vanity' | 'wc' | 'wardrobe' | 'washer' | 'range' | 'fridge' | 'sink' | 'chair' | 'shower';
export interface StudyUnit {
  key: number; type: string; label: string; ring: Pt[];
  fit: UnitFit | null;
  reason: string | null;
  /** Room coordinates mapped back into the exact unit module. */
  roomToFloor?: (p: Pt) => Pt;
}
export interface UnitFit {
  width: number; depth: number; entry: Pt; outside: [Pt, Pt];
  facadeInsetFt: number;
  /** Nonrectangular modules retain their actual room-plan perimeter. */
  perimeter?: Pt[];
  roomRects: Array<{ name: string; kind: RoomKind; box: Rect }>;
  partitions: Array<[Pt, Pt]>;
  openings: Array<{ a: Pt; b: Pt; kind: 'entry' | 'interior'; swing?: 'left' | 'right' | 'up' | 'down'; pocket?: boolean }>;
  furniture: Array<{ box: Rect; kind: FurnitureKind }>;
  path: Pt[];
  branches?: Pt[][];
  windows?: Array<[Pt, Pt]>;
}
export interface StudyPlate {
  footprint: ScenePolygons;
  units: StudyUnit[];
  corridors: Array<[Pt, Pt]>;
  corridorFt: number;
  cores: Pt[][];
  coreKinds: ConceptCoreKind[];
  services: Pt[][];
  /** The use of each back-of-house room, parallel to services. */
  serviceNames: string[];
}
const FT = 0.3048;
const DEFAULT_CORRIDOR_FT = DEFAULT_CORRIDOR_M / FT;
const distance = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const lerp = (a: Pt, b: Pt, s: number): Pt => [a[0] + (b[0]-a[0])*s, a[1] + (b[1]-a[1])*s];

function project(p: Pt, a: Pt, b: Pt) {
  const dx = b[0]-a[0], dy = b[1]-a[1];
  const l2 = dx*dx+dy*dy;
  return l2 ? ((p[0]-a[0])*dx+(p[1]-a[1])*dy)/l2 : NaN;
}

/** Whether the concept room template for a home type fits a module this wide and deep (ft); the rulebook's template minimums must match it. */
export function templateFits(type: string, w: number, d: number): boolean { return !!template(type, w, d); }

function template(type: string, w: number, d: number): UnitFit | null {
  if (type === '3br') return fitThreeBedroom(w,d);
  const beds = type === 'studio' ? 0 : type === '1br' ? 1 : type === '2br' ? 2 : -1;
  if (beds < 0 || w < [13.5, 22.5, 33][beds]! || d < [21, 25, 25][beds]!) return null;
  const bathW = 6.5, bathD = 8, frontHall = bathW + 1.6, sleepDepth = 11;
  const sideBed = 10.5, secondBath = beds === 2 && w >= 36 && d >= 27;
  const far = d - sleepDepth, west = beds ? sideBed : 0, east = beds >= 2 ? w - sideBed : w;
  const rooms: UnitFit['roomRects'] = [
    { name:'Bath', kind:'bath', box:[0,0,bathW,bathD] },
    { name:'Entry', kind:'entry', box:[bathW,0,w-bathW*(secondBath?2:1),bathD] },
    { name: beds ? 'Living / kitchen' : 'Living / sleep', kind:'living', box:[0,bathD,w,beds ? far-bathD : d-bathD] },
  ];
  const partitions: UnitFit['partitions'] = [];
  const openings: UnitFit['openings'] = [];
  const h = (x1: number,x2: number,y: number) => { if (x2-x1 > 0.05) partitions.push([[x1,y],[x2,y]]); };
  const v = (x: number,y1: number,y2: number) => { if (y2-y1 > 0.05) partitions.push([[x,y1],[x,y2]]); };
  const opening = (a: Pt, b: Pt, kind: 'entry' | 'interior') => openings.push({a,b,kind});
  h(0, frontHall-1.5,0); h(frontHall+1.5,w,0);
  opening([frontHall-1.5,0],[frontHall+1.5,0],'entry');
  v(0,0,d); v(w,0,d);
  h(0,bathW,bathD);
  v(bathW,0,3); v(bathW,6,bathD);
  opening([bathW,3],[bathW,6],'interior');
  const furniture: UnitFit['furniture'] = [
    { kind:'tub', box:[0.5,0.65,2.6,5] },
    { kind:'vanity', box:[0.5,6.25,3.5,1.45] },
    { kind:'wc', box:[3.95,0.55,1.55,2.25] },
  ];
  if (secondBath) {
    const x=w-bathW;
    rooms.push({name:'Bath 2',kind:'bath',box:[x,0,bathW,bathD]});
    h(x,w,bathD); v(x,0,3); v(x,6,bathD);
    openings.push({a:[x,3],b:[x,6],kind:'interior',swing:'right'});
    furniture.push(
      {kind:'tub',box:[w-3.1,0.65,2.6,5]},
      {kind:'vanity',box:[w-4,6.25,3.5,1.45]},
      {kind:'wc',box:[w-5.5,0.55,1.55,2.25]},
    );
  }
  if (beds) {
    rooms.push({name:'Living',kind:'living',box:[west,far,east-west,sleepDepth]});
    const bedroom = (x: number, width: number, number: number) => {
      rooms.push({name: beds > 1 ? 'Bedroom '+number : 'Bedroom',kind:'bed',box:[x,far,width,sleepDepth]});
      const at = x ? x + 1 : x + width - 4;
      h(x,at,far); h(at+3,x+width,far);
      opening([at,far],[at+3,far],'interior');
      furniture.push({kind:'bed',box:[x+(width-5)/2, d-7.15, 5, 6.65]});
    };
    bedroom(0,sideBed,1); v(sideBed,far,d);
    if (beds >= 2) { bedroom(east,w-east,beds); v(east,far,d); }
    furniture.push({kind:'sofa',box:[west+0.55,d-7,2.6,6]}, {kind:'table',box:[west+4.55,d-6,2,3.25]});
    furniture.push({kind:'kitchen',box:[0.5,bathD+0.5,2.15,Math.min(8,far-bathD-1)]});
  } else {
    furniture.push({ kind:'bed', box:[w-5.8,d-7.2,5,6.65] }, {kind:'sofa',box:[0.55,d-7.6,2.6,5.6]});
    furniture.push({kind:'kitchen',box:[0.5,bathD+1.4,2,Math.min(7,d-bathD-4)]});
  }
  const exteriorRooms = rooms.filter(({kind,box}) =>
    (kind==='living'||kind==='bed') && Math.abs(box[1]+box[3]-d)<.001);
  const windows: Array<[Pt,Pt]> = exteriorRooms.map(({box:[x,,roomW]}) => {
    const windowW=Math.min(6,roomW-2);
    return [[x+(roomW-windowW)/2,d],[x+(roomW+windowW)/2,d]];
  });
  return {width:w,depth:d,facadeInsetFt:0, windows, roomRects:rooms,partitions,openings,furniture,
    entry:[frontHall,0],outside:[[0,d],[w,d]],path:[[frontHall,0],[frontHall,bathD-1],[frontHall,beds ? far-1.6 : Math.min(d-8,bathD+5)],...(beds ? [[(west+east)/2,far-1.6],[(west+east)/2,far+1.6]] as Pt[] : [])]};
}

/** Work in true ground feet. Only a full corridor-side edge and actual
 * exterior exposure qualify a module for a fit. No rooms can spill out of the
 * source plate, even when the representative module raster reaches past it. */
export function fitStudyUnit(type: string, points: Pt[], corridors: Array<[Pt, Pt]>, footprint: ScenePolygons, corridorFt=DEFAULT_CORRIDOR_FT): {fit: UnitFit|null; reason: string|null; roomToFloor?: (p: Pt)=>Pt} {
  const unavailable = (reason: string) => ({fit:null,reason});
  if (!['studio','1br','2br','3br'].includes(type)) return unavailable('No test-fit template for this unit type.');
  if (points.length < 4 || points.some(p => !p.every(Number.isFinite))) return unavailable('Unit boundary is incomplete.');
  const ring = points.slice(0,4);
  if (ring.length !== 4 || (points.length > 4 && (points.length !== 5 || distance(points[0]!, points[4]!) > 0.01))) return unavailable('Irregular module needs a custom plan.');
  let best: {i:number; gap:number} | undefined;
  for (let i=0;i<4;i++) {
    const a=ring[i]!, b=ring[(i+1)%4]!, m=lerp(a,b,0.5), span=distance(a,b);
    const inwards=ring[(i+3)%4]!;
    const side=(p:Pt)=>(b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]);
    if (span < 1) continue;
    for (const [u,v] of corridors) {
      const len=distance(u,v);
      if (len < 1) continue;
      const edgeDot=((b[0]-a[0])*(v[0]-u[0])+(b[1]-a[1])*(v[1]-u[1]))/(span*len);
      const q=project(m,u,v);
      const projection=lerp(u,v,q);
      if (side(projection)*side(inwards)>=0) continue;
      const gap=distance(m,projection);
      // Match the clear width used to place the unit banks.
      if (Math.abs(edgeDot) > 0.998 && [0.12,0.88].every(s => {
        const t = project(lerp(a,b,s),u,v); return t >= 0 && t <= 1;
      }) && Math.abs(gap-corridorFt/2)<=.34 && (!best || gap<best.gap)) best={i,gap};
    }
  }
  if (!best) return unavailable('No corridor-facing entry is supported by this plate.');
  const a=ring[best.i]!, b=ring[(best.i+1)%4]!, c=ring[(best.i+2)%4]!, d=ring[(best.i+3)%4]!;
  const w=distance(a,b), depth=distance(a,d);
  if (w < 1 || depth < 1 || Math.abs(distance(b,c)-depth)>0.05 || Math.abs(distance(d,c)-w)>0.05 ||
      Math.abs(((b[0]-a[0])*(d[0]-a[0])+(b[1]-a[1])*(d[1]-a[1]))/(w*depth))>0.012) return unavailable('Irregular module needs a custom plan.');
  // Align the boolean check with the module and remove sub-millimetre
  // jitter before clipping. Canonical plates can carry a slightly skewed
  // exterior edge. For that case inset only the exterior, by at most 1.5 in.
  // The entry edge and corridor do not move, and larger conflicts still fail.
  const norm:Pt=[(d[0]-a[0])/depth,(d[1]-a[1])/depth];
  const tangent:Pt=[(b[0]-a[0])/w,(b[1]-a[1])/w];
  const round=(n:number)=>Math.round(n*10000)/10000;
  const local=(p:Pt):Pt=>{
    const dx=p[0]-a[0], dy=p[1]-a[1];
    return [round(dx*tangent[0]+dy*tangent[1]),round(dx*norm[0]+dy*norm[1])];
  };
  const envelope=footprint.map(p=>p.map(r=>r.map(local)));
  // A module at the end of a bar can meet a building end wall with the same
  // slight skew; trim its side walls by the same 1.5 in at most.
  const steps=[0,1/32,2/32,3/32,4/32];
  const trims=steps.flatMap(n=>steps.flatMap(l=>steps.map(r=>[n,l,r] as const))).sort((x,y)=>x[0]+x[1]+x[2]-(y[0]+y[1]+y[2]));
  let trim: readonly [number,number,number]|undefined;
  try {
    trim=trims.find(([n,l,r])=>{
      const section:Pt[]=[[round(l),0],[round(w-r),0],[round(w-r),round(depth-n)],[round(l),round(depth-n)],[round(l),0]];
      return !clipping.difference([section],envelope).some(p=>polygonArea(p)>0.002);
    });
  } catch { return unavailable('Floor boundary could not be validated.'); }
  if (trim == null) return unavailable('Part of the module falls outside its floor plate.');
  const [inset,left,right]=trim;
  // Require near-full façade frontage. Sample both sides of the edge rather
  // than guessing which side of a rotated or mirrored courtyard is outdoors.
  const inside = (p: Pt) => footprint.some(poly=>pointInPolygon(p[0],p[1],poly));
  if (![0.12,0.32,0.5,0.68,0.88].every(s=>{
    const [x,y]=lerp(d,c,s);
    return inside([x-norm[0]*0.4,y-norm[1]*0.4]) && !inside([x+norm[0]*1.1,y+norm[1]*1.1]);
  })) return unavailable('This module does not have a clear exterior side for the template.');
  const fit=template(type,w-left-right,depth-inset);
  return fit ? {fit:{...fit,facadeInsetFt:inset},reason:null,roomToFloor:([x,y])=>[a[0]+tangent[0]*(x+left)+norm[0]*y,a[1]+tangent[1]*(x+left)+norm[1]*y]} : unavailable('This footprint is too narrow or shallow for the template.');
}

export function residentialStoryCount(building: SceneBuilding) {
  return Math.max(1, building.floors.value-building.parkingLevels);
}

const studyCache = new WeakMap<SceneBuilding, StudyPlate | null>();
export function makeUnitStudy(building: SceneBuilding): StudyPlate | null {
  const cached = studyCache.get(building);
  if (cached !== undefined) return cached;
  const study = computeUnitStudy(building);
  studyCache.set(building, study);
  return study;
}

function computeUnitStudy(building: SceneBuilding): StudyPlate | null {
  const footprint=building.polygons;
  const first=footprint[0]?.[0];
  if (building.use!=='apartments' || !building.unitMix?.length || footprint.length!==1 || !first) return null;
  const m=(ring:Pt[])=>ring.map(([x,y])=>[x*FT,y*FT]);
  const f=(p:number[]):Pt=>[p[0]!/FT,p[1]!/FT];
  const plate=computeFloorplate(m(first),building.unitMix,residentialStoryCount(building),footprint[0]!.slice(1).map(m),building.apartmentBrief,building.buildingCode);
  if (!plate.units.length) return null;
  const corridors=plate.corridors.map(([a,b]):[Pt,Pt]=>[f(a),f(b)]);
  const corridorFt=building.apartmentBrief?.corridorFt??DEFAULT_CORRIDOR_FT;
  return {footprint,corridors,corridorFt,cores:plate.cores.map(c=>c.ring.map(f)),coreKinds:plate.cores.map(c=>c.kind),services:plate.services.map(c=>c.ring.map(f)),serviceNames:plate.services.map(c=>c.name??'Service'),units:plate.units.map((u,key)=>{
    const ring=u.ring.map(f);
    return {key,ring,type:u.type,label:u.label==='?'?u.type:u.label,...fitStudyUnit(u.type,ring,corridors,footprint,corridorFt)};
  })};
}

/** The ground floor's resident spaces (owner, 12-08: "You would only have one larger amenity space on one floor, or
 *  multiple on the 1st floor + leasing office, etc. You wouldn't carry an amenity stack all the way through a building").
 *  Every building's lobby and mail room take the home nearest its elevators; the building with the leasing office also
 *  gives its next homes to one resident amenity space, about 20 SF a home on the site (1,000 to 5,000 SF). Upper floors
 *  are all homes. A concept programme, not a leasing or amenity study. */
export const AMENITY_SF_PER_HOME = 20;
export const AMENITY_MIN_SF = 1000;
export const AMENITY_MAX_SF = 5000;
export const LOBBY_ROOM = 'Lobby / mail';
export const LEASING_ROOM = 'Lobby / leasing office';
/** A walk-up has no lobby: its stairs open off the corridor or a breezeway; the leasing office is a room of its own. */
export const LEASING_WALKUP_ROOM = 'Leasing office';
/** An elevator building whose ground floor has no strip for them keeps its mechanical and electrical with the lobby. */
export const LOBBY_MECHANICAL_ROOM = 'Lobby / mail / mechanical';
export const AMENITY_ROOM = 'Resident amenity';
export const RESIDENT_ROOMS = new Set([LOBBY_ROOM, LEASING_ROOM, LEASING_WALKUP_ROOM, LOBBY_MECHANICAL_ROOM, AMENITY_ROOM]);
/** A ground-floor home along buried first-floor wall becomes this room (owner, 12-09: "you just can't have units along the
 *  underground area"); the engine already counts the floor area without homes (nonunit_sf). */
export const BELOW_GRADE_ROOM = 'Storage / mechanical (below grade)';
/** A home loses its place when at least this much of its wall runs along buried wall, ft: about one window bay
 *  (assumption). Wall within BURIED_WALL_NEAR_FT of the engine's buried line counts as along it. */
export const BURIED_WALL_MIN_FT = 4;
const BURIED_WALL_NEAR_FT = 2.5;
const segDist = (p: Pt, a: Pt, b: Pt) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
};
/** Feet of a ring's edges that run along a buried line: within BURIED_WALL_NEAR_FT of it and within 45° of its direction,
 *  so a party wall meeting the buried wall end-on does not count (sampled every foot). */
export function wallAlongBuried(ring: Pt[], buried: Pt[][]): number {
  let ft = 0;
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i - 1]!, b = ring[i]!, len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(len));
    if (len < 1e-6) continue;
    const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len;
    for (let k = 0; k < n; k++) {
      const f = (k + 0.5) / n, q: Pt = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
      if (buried.some(l => l.some((v, j) => {
        if (j === 0) return false;
        const w = l[j - 1]!, sl = Math.hypot(v[0] - w[0], v[1] - w[1]);
        if (sl <= 1e-6 || Math.abs((ux * (v[0] - w[0]) + uy * (v[1] - w[1])) / sl) < Math.SQRT1_2) return false;
        // alongside the buried stretch, not just near its end
        const t = ((q[0] - w[0]) * (v[0] - w[0]) + (q[1] - w[1]) * (v[1] - w[1])) / (sl * sl);
        return t >= 0 && t <= 1 && segDist(q, w, v) <= BURIED_WALL_NEAR_FT;
      }))) ft += len / n;
    }
  }
  return ft;
}

const centreOf = (ring: Pt[]): Pt => { const open = ring.length > 1 && ring[0]![0] === ring[ring.length - 1]![0] && ring[0]![1] === ring[ring.length - 1]![1] ? ring.slice(0, -1) : ring; return open.reduce<Pt>((t, p) => [t[0] + p[0] / open.length, t[1] + p[1] / open.length], [0, 0]); };

/** The apartment building that holds the leasing office: the largest by footprint. */
export function leasingBuildingId(buildings: readonly SceneBuilding[]): string | null {
  let best: { id: string; sf: number } | null = null;
  for (const b of buildings) if (b.use === 'apartments') { const sf = b.polygons.reduce((t, rings) => t + polygonArea(rings), 0); if (!best || sf > best.sf) best = { id: b.id, sf }; }
  return best?.id ?? null;
}

/** The homes the site schedules across its apartment buildings: the amenity is sized on them. */
export function scheduledHomes(buildings: readonly SceneBuilding[]): number {
  return buildings.filter(b => b.use === 'apartments').reduce((t, b) => t + (b.unitMix ?? []).reduce((s, m) => s + (Number.isFinite(m.count) ? m.count : 0), 0), 0);
}

export function groundFloorPlate(plate: StudyPlate, opts: { leasing: boolean; siteHomes: number; buriedWallFt?: Pt[][] }): StudyPlate {
  if (!plate.units.length) return plate;
  // homes along buried first-floor wall come off first: that floor area is below grade
  const buried = (opts.buriedWallFt ?? []).filter(l => l.length >= 2);
  if (buried.length) {
    const below = plate.units.filter(u => wallAlongBuried(u.ring, buried) >= BURIED_WALL_MIN_FT);
    if (below.length) {
      const gone = new Set(below.map(u => u.key));
      plate = { ...plate, units: plate.units.filter(u => !gone.has(u.key)),
        services: [...plate.services, ...below.map(u => u.ring)], serviceNames: [...plate.serviceNames, ...below.map(() => BELOW_GRADE_ROOM)] };
      if (!plate.units.length) return plate;
    }
  }
  const elevatorBuilding = plate.coreKinds.includes('elevator-bank');
  const core = plate.cores[plate.coreKinds.indexOf('elevator-bank')] ?? plate.cores[0];
  const anchor = core ? centreOf(core) : centreOf(plate.footprint[0]![0]!);
  // the back-of-house rooms are the ground floor's (owner, 12-09: "use the first floor space for mechanical"): the strips
  // the typical floor keeps as tenant storage take the trash, electrical and mechanical program here, nearest the core
  const strips = plate.services.map((ring, i) => ({ i, d: distance(centreOf(ring), anchor) })).filter(x => plate.serviceNames[x.i] === 'Resident storage').sort((a, b) => a.d - b.d);
  const serviceNames = [...plate.serviceNames];
  strips.forEach((x, k) => { serviceNames[x.i] = SERVICE_PROGRAM[k] ?? 'Resident storage'; });
  const near = [...plate.units].sort((a, b) => distance(centreOf(a.ring), anchor) - distance(centreOf(b.ring), anchor));
  const rooms: Array<{ unit: StudyUnit; name: string }> = [];
  // a lobby where there are elevators to wait for; a walk-up's stairs need none
  if (elevatorBuilding) rooms.push({ unit: near[0]!, name: opts.leasing ? LEASING_ROOM : strips.length ? LOBBY_ROOM : LOBBY_MECHANICAL_ROOM });
  else if (opts.leasing) rooms.push({ unit: near[0]!, name: LEASING_WALKUP_ROOM });
  if (opts.leasing) {
    const target = Math.min(AMENITY_MAX_SF, Math.max(AMENITY_MIN_SF, AMENITY_SF_PER_HOME * opts.siteHomes));
    // at least half the floor stays homes
    const most = Math.max(0, Math.floor(plate.units.length / 2) - 1);
    let sf = 0;
    for (const unit of near.slice(rooms.length, rooms.length + most)) {
      if (sf >= target) break;
      rooms.push({ unit, name: AMENITY_ROOM }); sf += polygonArea([unit.ring]);
    }
  }
  const taken = new Set(rooms.map(r => r.unit.key));
  return { ...plate, units: plate.units.filter(u => !taken.has(u.key)),
    services: [...plate.services, ...rooms.map(r => r.unit.ring)], serviceNames: [...serviceNames, ...rooms.map(r => r.name)] };
}

const groundCache = new WeakMap<SceneBuilding, Map<string, StudyPlate | null>>();
/** The ground residential floor of a building, its resident spaces in place of the homes nearest the elevators. */
export function makeGroundFloorStudy(building: SceneBuilding, opts: { leasing: boolean; siteHomes: number }): StudyPlate | null {
  const key = `${opts.leasing}:${opts.siteHomes}`;
  let m = groundCache.get(building);
  if (!m) { m = new Map(); groundCache.set(building, m); }
  if (m.has(key)) return m.get(key)!;
  const typical = makeUnitStudy(building);
  const plate = typical ? groundFloorPlate(typical, { ...opts, ...(building.buriedWallFt ? { buriedWallFt: building.buriedWallFt } : {}) }) : null;
  m.set(key, plate);
  return plate;
}
