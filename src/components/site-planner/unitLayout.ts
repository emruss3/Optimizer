/**
 * Unit-level floorplate layout — the TestFit look.
 *
 * Slices a building footprint into a representative GROUND-FLOOR plate:
 * typed unit modules along a double-loaded corridor, with concept cores and service rooms near
 * corridor junctions. The building's unit mix sets the TYPE PROPORTIONS and each type's
 * fixed area (Studio 550 / 1 Bed 700 / 2 Bed 1,100 / 3 Bed 1,600 SF by
 * default); the actual unit count re-derives from the current footprint, so
 * moving/resizing a building re-fills the plate live — grow the bar and more
 * units appear, shrink it and the excess drop off. Pure world-space geometry;
 * the canvas just fills polygons.
 *
 * 2026-09-04 (Eric, 2622 W Heiman: "the internal space in the building
 * doesn't have corridors, room sizes are wrong"): the plate used to be sliced
 * across the bounding box of the WHOLE footprint, so an E-shaped bar became
 * one 324 × 220 ft box with units 107 ft deep and a few feet wide and a
 * corridor through the courtyards. The footprint is now read as the BARS it
 * is made of (a strip sweep in the oriented frame, merged where the span
 * holds, along whichever axis reads it in fewer bars), and every bar gets its
 * own double-loaded corridor and units that are as
 * deep as the bar's bank — the plan a civil would recognise.
 */
import { longestEdgeAngle } from './planRendering';
import { DEFAULT_INTERIOR_RULES, type HomeType, type InteriorRules } from './interiorRules';

export interface UnitPoly {
  /** Closed ring, world metres */
  ring: number[][];
  /** 'studio' | '1br' | '2br' | '3br' (matches the engine mix) */
  type: string;
  /** Unit-type tag drawn on the plate: Studio / 1 Bed / 2 Bed / 3 Bed */
  label: string;
  /** Label anchor (unit centre) */
  center: [number, number];
}

export type ConceptCoreKind = 'stair' | 'elevator-bank';

export interface Floorplate {
  units: UnitPoly[];
  cores: Array<{ ring: number[][]; center: [number, number]; location: 'junction' | 'inboard'; kind: ConceptCoreKind }>;
  /** Back-of-house rooms: every pocket of the plate that holds no home, core or corridor gets a named use. */
  services: Array<{ ring: number[][]; center: [number, number]; name?: string }>;
  /** one corridor centreline per double-loaded bar, or walkway centreline per single-loaded bar, world metres */
  corridors: Array<[number[], number[]]>;
  /** parallel to corridors: true where it is an open-air breezeway along one side of a single-loaded bar */
  breezeways?: boolean[];
  /** the bars the footprint was read as (closed world rings) */
  bars: number[][][];
  /** exit stairs the building's code program asks for that the plate could not place (0 or absent: all placed) */
  stairsShort?: number;
}

/** The engine's code program for one building (fn_mf_building_code): the plate draws these, not its own defaults. */
export interface FloorplateCode { exitStairs: number; elevator: boolean; elevatorCars?: number | null }

export const UNIT_COLORS: Record<string, string> = {
  studio: '#C4B5FD', // violet
  '1br': '#86EFAC', // green
  '2br': '#93C5FD', // blue
  '3br': '#5EEAD4', // teal
  townhome: '#A7D8B9', // sage — party-wall dwellings, distinct from flat types
};

const UNIT_LABELS: Record<string, string> = {
  studio: 'Studio',
  '1br': '1 Bed',
  '2br': '2 Bed',
  '3br': '3 Bed',
};

/** The plan's corridor and core sizes and its interior rulebook (apartmentFloorplateBrief). */
export interface Circulation { corridorFt: number; coreWidthFt: number | null; coreLengthFt: number | null; rules?: InteriorRules }
const SQFT_PER_SQM = 10.7639;
export const DEFAULT_CORRIDOR_M = 1.7; // ~5.5 ft double-loaded corridor
/**
 * The frontage each type needs on the outside wall (owner, 12-04: "every unit has a window in the living room and
 * bedroom(s)"). Every habitable room needs exterior glazing of at least 8% of its floor area (IBC 1204.2), so the living
 * room (~12-14 ft) and each bedroom (~10-11 ft) sit side by side on the window wall: about 14 / 24 / 34 / 44 ft.
 */
// The frontages, the elevator rule and the bank depth come from the shared interior rulebook (interiorRules.ts), the
// same values the site engine counts homes with; a plan's brief carries them, DEFAULT_INTERIOR_RULES otherwise.
/** Back-of-house rooms are split to about this width along the corridor, each with its own door on it. */
/** An elevator hoistway's width, m: one 3,500 lb car that takes a stretcher (IBC 3002.4, required at four stories and
 *  more), about 8 ft 6 in clear (owner, 12-09: "The elevators in this are way too big, measure to size"). */
/** A building of this many stories or more gets an elevator; a three-story walk-up does not (owner, 12-09: "You don't
 *  need an elevator if you only have 3 stories"; the Fair Housing Act then asks for accessible ground-floor homes). */
export const ELEVATOR_MIN_STORIES = DEFAULT_INTERIOR_RULES.elevatorMinStories;
/** Dwellings one car serves before a second is added (a concept count, not a traffic study). */
/** Uses given to windowless back-of-house rooms, nearest the elevator first. A concept programme, not a systems calculation. */
export const SERVICE_PROGRAM = ['Trash / recycling', 'Electrical / telecom', 'Mechanical', 'Resident storage', 'Bike storage'];
const CORE_M = 3.0; // minimum frontage for a concept core reservation
const MIN_UNIT_W = 3.0;
const MIN_BANK_D = 4.0; // a bank shallower than this is not a dwelling
/** vertices closer than this share an axis line */
const SNAP = 0.5;
/** strip spans within this of each other (both ends) belong to one bar —
 *  bar ends clipped to a parcel line drift by a few feet per strip */
const MERGE = 2.0;
/** a bar must carry two cores and a unit, and a bank */
const MIN_BAR_LONG = CORE_M * 2 + MIN_UNIT_W;
const MIN_BAR_SHORT = MIN_BANK_D;

interface Mix {
  type: string;
  count: number;
  avgSqft: number;
}

/** axis-aligned rectangle in the oriented (local) frame */
interface Rect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function levels(vals: number[]): number[] {
  const s = [...vals].sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of s) if (out.length === 0 || v - out[out.length - 1] > SNAP) out.push(v);
  return out;
}

/** Interior x-intervals of closed rings (an outer ring and its holes) on the line y = yy (even-odd rule). */
function spansAt(rings: number[][][], yy: number): Array<[number, number]> {
  const xs: number[] = [];
  for (const pts of rings) {
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1];
      const [x1, y1] = pts[i];
      if ((y0 <= yy) === (y1 <= yy)) continue; // half-open: no crossing
      xs.push(x0 + ((yy - y0) / (y1 - y0)) * (x1 - x0));
    }
  }
  xs.sort((a, b) => a - b);
  const out: Array<[number, number]> = [];
  for (let i = 0; i + 1 < xs.length; i += 2) {
    if (xs[i + 1] - xs[i] > SNAP) out.push([xs[i], xs[i + 1]]);
  }
  return out;
}

/**
 * Strip sweep along y: the polygon is cut at every vertex level, each strip's
 * interior spans become rectangles, and a rectangle continues into the next
 * strip when its span holds (within MERGE, keeping the inner span so a
 * slanted end never widens a bar).
 */
function stripDecompose(rings: number[][][]): Rect[] {
  const ys = levels(rings.flat().map(p => p[1]));
  let open: Rect[] = [];
  const done: Rect[] = [];
  for (let i = 0; i + 1 < ys.length; i++) {
    const y1 = ys[i];
    const y2 = ys[i + 1];
    const spans = spansAt(rings, (y1 + y2) / 2);
    const next: Rect[] = [];
    const used = new Set<Rect>();
    for (const [x1, x2] of spans) {
      const prev = open.find(r => !used.has(r) && Math.abs(r.x1 - x1) <= MERGE && Math.abs(r.x2 - x2) <= MERGE);
      if (prev) {
        used.add(prev);
        prev.x1 = Math.max(prev.x1, x1);
        prev.x2 = Math.min(prev.x2, x2);
        prev.y2 = y2;
        next.push(prev);
      } else {
        next.push({ x1, y1, x2, y2 });
      }
    }
    for (const r of open) if (!used.has(r)) done.push(r);
    open = next;
  }
  done.push(...open);
  return done.filter(r => r.x2 - r.x1 > SNAP && r.y2 - r.y1 > SNAP);
}

function ringArea(pts: number[][]): number {
  let a = 0;
  for (let i = 1; i < pts.length; i++) a += pts[i - 1][0] * pts[i][1] - pts[i][0] * pts[i - 1][1];
  return Math.abs(a) / 2;
}

const isBar = (r: Rect): boolean => {
  const w = r.x2 - r.x1;
  const d = r.y2 - r.y1;
  return Math.max(w, d) >= MIN_BAR_LONG && Math.min(w, d) >= MIN_BAR_SHORT;
};

/**
 * Read a footprint (oriented frame) as bars: sweep along y and along x, keep
 * whichever reading needs fewer bars (an E-shape is one spine and three arms
 * along x, five overlapping pieces along y); a reading that covers under 60%
 * of the footprint, or none at all, falls back to the bounding box — the old
 * behaviour, for genuinely angled shapes.
 */
export function decomposeBars(local: number[][], holes: number[][][] = []): Rect[] {
  // a courtyard is a hole: the bars run around it, never across it (owner, 12-01: "The 3d view has a courtyard in
  // the center, and the 2D views show that as rooms")
  const area = ringArea(local) - holes.reduce((a, h) => a + ringArea(h), 0);
  const rings = [local, ...holes];
  const h = stripDecompose(rings);
  const v = stripDecompose(rings.map(r => r.map(p => [p[1] ?? 0, p[0] ?? 0]))).map(r => ({ x1: r.y1, y1: r.x1, x2: r.y2, y2: r.x2 }));
  const cover = (rs: Rect[]) => rs.reduce((s, r) => s + (r.x2 - r.x1) * (r.y2 - r.y1), 0);
  const candidates = [h, v]
    .map(rs => ({ bars: rs.filter(isBar), all: rs }))
    .filter(c => c.bars.length > 0 && cover(c.all) >= 0.6 * area);
  if (candidates.length === 0) {
    // the bounding box would run across the courtyard: draw no plate rather than units in open space
    if (holes.length) return [];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of local) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    return [{ x1: minX, y1: minY, x2: maxX, y2: maxY }];
  }
  candidates.sort((a, b) => {
    if (a.bars.length !== b.bars.length) return a.bars.length - b.bars.length;
    const minA = Math.min(...a.bars.map(r => (r.x2 - r.x1) * (r.y2 - r.y1)));
    const minB = Math.min(...b.bars.map(r => (r.x2 - r.x1) * (r.y2 - r.y1)));
    return minB - minA;
  });
  return candidates[0].bars;
}

/**
 * Compute the floorplate for one building.
 * @param coords footprint outer ring (world metres, closed)
 * @param unitMix building unit mix — sets type proportions and per-type areas;
 *   the drawn count re-derives from the current footprint (dynamic re-fill)
 * @param floors floor count (per-floor proportions = total / floors)
 * @param holes the footprint's inner rings (courtyards), same frame as coords: no unit is placed in them
 */
export function computeFloorplate(
  coords: number[][],
  unitMix: Mix[] | undefined,
  floors: number,
  holes: number[][][] = [],
  circulation?: Circulation | null,
  code?: FloorplateCode | null,
): Floorplate {
  // the elevators against a stair, one core (owner, 12-08: "put the stairs next to the elevator, not try and jam a room
  // between"), unless the bar holds more homes with the elevators at its middle and homes between them and the stairs
  // (a strip too short for a home there, the jammed room, never holds more)
  const beside = layoutFloorplate(coords, unitMix, floors, holes, circulation, true, code);
  if (!beside.grouped) return beside.plate;
  const middle = layoutFloorplate(coords, unitMix, floors, holes, circulation, false, code);
  return middle.plate.units.length > beside.plate.units.length ? middle.plate : beside.plate;
}

function layoutFloorplate(
  coords: number[][],
  unitMix: Mix[] | undefined,
  floors: number,
  holes: number[][][],
  circulation: Circulation | null | undefined,
  besideStair: boolean,
  code?: FloorplateCode | null,
): { plate: Floorplate; grouped: boolean } {
  let grouped = false;
  const plate = ((): Floorplate => {
  const corridorM = circulation ? circulation.corridorFt*.3048 : DEFAULT_CORRIDOR_M;
  const stairWidthM = circulation?.coreWidthFt != null ? circulation.coreWidthFt*.3048 : CORE_M;
  const stairDepthM = (circulation?.coreLengthFt ?? 0)*.3048;
  const dwellings = (unitMix ?? []).reduce((t, m) => t + (Number.isFinite(m.count) ? m.count : 0), 0);
  const rules = circulation?.rules ?? DEFAULT_INTERIOR_RULES;
  const minFrontageM = (type: string) => (rules.minFrontageFt[type as HomeType] ?? 0) * 0.3048;
  // a row of homes is as deep as the shallowest room template the building's mix holds (and never under the bare bank
  // minimum): two 13 ft banks in a 33 ft bar held no home, where one 27 ft row off a breezeway holds them (the engine's
  // fn_mf_floor_fit uses the same test)
  const mixTemplateDepths = (unitMix ?? []).map(m => rules.templateMinDepthFt[m.type as HomeType]).filter((d): d is number => Number.isFinite(d));
  const minBankM = Math.max(rules.minBankDepthFt, mixTemplateDepths.length ? Math.min(...mixTemplateDepths) : 0) * 0.3048;
  // measured to the cars it holds: the engine's car count for the structure where it gives one, else one per dwellingsPerCar
  const cars = code?.elevatorCars != null && code.elevatorCars > 0 ? Math.round(code.elevatorCars) : (dwellings > rules.dwellingsPerCar ? 2 : 1);
  const bankWidthM = rules.elevatorHoistwayFt * 0.3048 * cars;
  const wantsElevator = (f: number) => (code ? code.elevator : f >= rules.elevatorMinStories);
  const empty: Floorplate = { units: [], cores: [], services: [], corridors: [], breezeways: [], bars: [] };
  if (!coords || coords.length < 4 || !unitMix || unitMix.length === 0) return empty;

  const f = Math.max(1, Math.floor(floors || 1));

  // Oriented frame: x along the longest edge, y across it.
  const angle = longestEdgeAngle(coords);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const local = coords.map(([x, y]) => [x * cos + y * sin, -x * sin + y * cos]);
  const toWorld = (lx: number, ly: number): number[] => [lx * cos - ly * sin, lx * sin + ly * cos];

  const rects = decomposeBars(local, holes.filter(h => h.length >= 4).map(h => h.map(p => { const x = p[0] ?? 0, y = p[1] ?? 0; return [x * cos + y * sin, -x * sin + y * cos]; })));
  const inside = (r: Rect, x: number, y: number) => x > r.x1 - 0.1 && x < r.x2 + 0.1 && y > r.y1 - 0.1 && y < r.y2 + 0.1;

  // The mix defines type PROPORTIONS + per-type areas; the plate re-derives
  // the actual count from its current geometry, so a moved/resized building
  // dynamically gains or loses units instead of freezing the original count.
  const perFloor: Mix[] = unitMix
    .map(m => ({ ...m, count: Math.max(1, Math.round(m.count / f)) }))
    .filter(m => m.avgSqft > 0 && m.count > 0);
  const queue: Mix[] = [];
  const remaining = perFloor.map(m => ({ ...m }));
  while (remaining.some(m => m.count > 0)) {
    for (const m of remaining) {
      if (m.count > 0) {
        queue.push(m);
        m.count--;
      }
    }
  }

  const units: UnitPoly[] = [];
  const cores: Floorplate['cores'] = [];
  const corridors: Floorplate['corridors'] = [];
  const breezeways: boolean[] = [];
  const services: Floorplate['services'] = [];
  const longAxisX = (r: Rect) => r.x2 - r.x1 >= r.y2 - r.y1;
  const span = (r: Rect, x: boolean): [number, number] => x ? [r.x1, r.x2] : [r.y1, r.y2];
  // A square courtyard endcap is a link between the long apartment bars,
  // not an isolated third bar. Follow its two junctions instead of the
  // nominal longest side, which can make both window banks look buried.
  const orientations=new Map(rects.map(r=>{
    const axis=longAxisX(r);
    const [lo,hi]=span(r,!axis);
    const [a,b]=span(r,axis);
    // a link between two parallel bars runs across them even when it is longer than deep (2622 W Heiman, Building A: a
    // 67 by 40 ft link set along the bars buried both its banks, and 20 back-of-house rooms filled it; owner, 12-08: "You
    // designed way too many stairs or whatever those grey boxes"); a bar more than three times its depth stays a bar
    if(b-a>(hi-lo)*3)return [r,axis] as const;
    const center=(a+b)/2;
    const joins=(edge:number,side:number)=>rects.some(o=>{
      if(o===r||longAxisX(o)!==axis)return false;
      const [x,y]=span(o,axis), [near,far]=span(o,!axis);
      return center>x+.1&&center<y-.1&&edge+side*.15>near&&edge+side*.15<far;
    });
    return [r,joins(lo,-1)&&joins(hi,1)?!axis:axis] as const;
  }));
  const isAlongX = (r:Rect)=>orientations.get(r)??longAxisX(r);
  const hasBanks = (r: Rect) => {
    const [lo, hi] = span(r, !isAlongX(r));
    return hi - lo >= 2 * minBankM + corridorM;
  };
  // Interior stretches where a perpendicular wing takes away the window wall.
  // Keep the entire width of its connecting hall clear, not just its centerline.
  function junctionPockets(r: Rect, facade: number, side: number) {
    const axis = isAlongX(r);
    const [lo, hi] = span(r, axis);
    return rects.flatMap(other => {
      if(other===r) return [];
      const [v0,v1] = span(other,!axis);
      const probe = facade + side * .12;
      if(probe<=v0 || probe>=v1) return [];
      const [o0,o1] = span(other,axis);
      const a=Math.max(lo,o0), b=Math.min(hi,o1);
      if(b-a<.25) return [];
      const connects = isAlongX(other)!==axis && hasBanks(other);
      const mid=(o0+o1)/2;
      const all: Array<[number,number]>=connects ? [[a, Math.min(b,mid-corridorM/2)], [Math.max(a,mid+corridorM/2),b]] : [[a,b]];
      return [{a,b,connects,all:all.filter(([x,y])=>y-x>.05),pockets:all.filter(([x,y])=>y-x>=.9)}];
    });
  }
  // This is a concept placement brief, not an egress or elevator count
  // calculation. Keep the building-wide intent independent of bar count.
  // the engine's exit count where the plan carries its building code (IBC 1006.3.3/1006.3.4: one exit at three stories and
  // four homes a floor or fewer, else two), so the plate and the engine agree; two otherwise
  const stairTarget=code ? Math.max(0,Math.round(code.exitStairs)) : 2;
  const pocketKey=(r:Rect,side:number,a:number,b:number)=>[rects.indexOf(r),side,a,b].join(':');
  const candidates=rects.flatMap(r=>{
    if(!hasBanks(r))return [];
    const axis=isAlongX(r);
    const [v1,v2]=span(r,!axis);
    return ([-1,1] as const).flatMap(side=>junctionPockets(r,side===-1?v1:v2,side)
      .filter(j=>j.connects).flatMap(j=>{
        const pockets=j.pockets.filter(([a,b])=>b-a>=Math.min(stairWidthM,bankWidthM));
        const hall=(v1+v2)/2;
        return pockets.map(([a,b],i)=>({
          key:pocketKey(r,side,a,b),
          junction:pocketKey(r,side,j.a,j.b),
          x:axis?(a+b)/2:hall,
          y:axis?hall:(a+b)/2,
          width:b-a,
          alternate:i,
          stairFits:b-a>=stairWidthM&&(v2-v1-corridorM)/2>=stairDepthM,
        }));
      }));
  });
  const selected=new Map<string,ConceptCoreKind>();
  const primary=candidates.filter(c=>c.alternate===0&&c.stairFits);
  if(primary.length===1)selected.set(primary[0]!.key,'stair');
  let mostSeparated=-1;
  for(const [i,a] of primary.entries())for(const b of primary.slice(i+1)){
    if(a.junction===b.junction)continue;
    const separation=(a.x-b.x)**2+(a.y-b.y)**2;
    if(separation<=mostSeparated)continue;
    mostSeparated=separation;
    selected.clear();
    selected.set(a.key,'stair');
    selected.set(b.key,'stair');
  }
  // two exit stairs at least a third of the building's diagonal apart (IBC 1007.1.1, sprinklered): junction stairs
  // nearer than that (a short link between two wings puts both its junctions near the middle) give way to stairs set
  // in from the bars' ends
  const xsAll=rects.flatMap(r=>[r.x1,r.x2]), ysAll=rects.flatMap(r=>[r.y1,r.y2]);
  const diagonal=Math.hypot(Math.max(...xsAll)-Math.min(...xsAll),Math.max(...ysAll)-Math.min(...ysAll));
  const stairPicks=candidates.filter(c=>selected.get(c.key)==='stair');
  if(stairPicks.length===2&&Math.hypot(stairPicks[0]!.x-stairPicks[1]!.x,stairPicks[0]!.y-stairPicks[1]!.y)<diagonal/3)
    for(const c of stairPicks)selected.delete(c.key);
  // never more stairs than the building's exits
  for(const c of candidates.filter(c=>selected.get(c.key)==='stair').slice(stairTarget))selected.delete(c.key);
  let inboardQuota=stairTarget-selected.size;
  const centerX=rects.reduce((sum,r)=>sum+(r.x1+r.x2)/2,0)/(rects.length||1);
  const centerY=rects.reduce((sum,r)=>sum+(r.y1+r.y2)/2,0)/(rects.length||1);
  // the elevators beside a stair, one core (owner, 12-08: "You would also probably put the stairs next to the elevator,
  // not try and jam a room between"): a pocket at a stair's junction first, then the one nearest the middle
  const stairJunctions=new Set(candidates.filter(c=>selected.get(c.key)==='stair').map(c=>c.junction));
  const elevator=wantsElevator(f)?candidates.filter(c=>!selected.has(c.key)&&c.width>=bankWidthM)
    .sort((a,b)=>Number(stairJunctions.has(b.junction))-Number(stairJunctions.has(a.junction))||Math.hypot(a.x-centerX,a.y-centerY)-Math.hypot(b.x-centerX,b.y-centerY)||b.width-a.width)[0]:undefined;
  if(elevator)selected.set(elevator.key,'elevator-bank');
  let needsElevator=wantsElevator(f)&&!elevator;

  const bars: number[][][] = [];
  const MAX_UNITS = 400;
  let qi = 0; // the proportion sequence runs on across bars

  for (const r of rects) {
    const w = r.x2 - r.x1;
    const d = r.y2 - r.y1;
    if (Math.max(w, d) < MIN_BAR_LONG || Math.min(w, d) < MIN_BAR_SHORT) continue;
    // Bar frame: u along the bar's own long axis, v across its depth.
    const alongX = isAlongX(r);
    const u1 = alongX ? r.x1 : r.y1;
    const u2 = alongX ? r.x2 : r.y2;
    const v1 = alongX ? r.y1 : r.x1;
    const v2 = alongX ? r.y2 : r.x2;
    const toLocal = (u: number, v: number): [number, number] => (alongX ? [u, v] : [v, u]);
    const rect = (ua: number, va: number, ub: number, vb: number): number[][] => {
      const ring = [toWorld(...toLocal(ua, va)), toWorld(...toLocal(ub, va)), toWorld(...toLocal(ub, vb)), toWorld(...toLocal(ua, vb))];
      ring.push([ring[0][0], ring[0][1]]);
      return ring;
    };
    const centerOf = (ua: number, va: number, ub: number, vb: number): [number, number] => {
      const c = toWorld(...toLocal((ua + ub) / 2, (va + vb) / 2));
      return [c[0], c[1]];
    };
    bars.push(rect(u1, v1, u2, v2));

    // A bar end that meets another bar is a junction — the corridor runs on,
    // no core there.
    const vm = (v1 + v2) / 2;
    const abutsStart = rects.some(o => o !== r && inside(o, ...toLocal(u1 - 0.6, vm)));
    const abutsEnd = rects.some(o => o !== r && inside(o, ...toLocal(u2 + 0.6, vm)));
    const usable1 = u1, usable2 = u2;
    if (queue.length === 0) continue;

    // Banks: double-loaded when deep enough; a bar too shallow for two rows but deep enough for one is single-loaded, its
    // homes entered from an open-air breezeway along one side (owner, 12-09: allow breezeways, the garden walk-up form);
    // otherwise one full-depth bank, which no home template can enter.
    const doubleLoaded = v2 - v1 >= 2 * minBankM + corridorM;
    const singleLoaded = !doubleLoaded && rules.singleLoadedAllowed && v2 - v1 >= minBankM + corridorM;
    const banks: Array<{ v1: number; v2: number }> = doubleLoaded
      ? [
          { v1: vm + corridorM / 2, v2 },
          { v1, v2: vm - corridorM / 2 },
        ]
      : singleLoaded ? [{ v1: v1 + corridorM, v2 }] : [{ v1, v2 }];
    if (singleLoaded) {
      corridors.push([toWorld(...toLocal(u1, v1 + corridorM / 2)), toWorld(...toLocal(u2, v1 + corridorM / 2))]);
      breezeways.push(true);
    }
    if (doubleLoaded) {
      // a bar that runs into another runs its corridor on to that bar's corridor (owner, 12-04: "All corridors need to
      // connect"): one corridor system, not separate buildings inside one building
      const meet = (u: number): number => {
        const o = rects.find(q => q !== r && inside(q, ...toLocal(u, vm)));
        if (!o) return u;
        const oAlongX = isAlongX(o);
        if (oAlongX === alongX) return u;
        return alongX ? (o.x1 + o.x2) / 2 : (o.y1 + o.y2) / 2;
      };
      const cu1 = abutsStart ? meet(u1 - 0.6) : u1;
      const cu2 = abutsEnd ? meet(u2 + 0.6) : u2;
      corridors.push([toWorld(...toLocal(cu1, vm)), toWorld(...toLocal(cu2, vm))]);
      breezeways.push(false);
    }
    // where another bar meets this one's side, that stretch of the bank has no outside wall: no unit there (its
    // window would face the inside of the building), and the meeting bar's corridor comes through it
    const outerOf = (bank: { v1: number; v2: number }) => (bank.v2 >= v2 - 1e-6 ? { v: v2, s: 1 } : { v: v1, s: -1 });
    // Junction stretches that hold no core or corridor become back-of-house rooms, full bank deep.
    const unused = banks.map(()=>[] as Array<[number,number]>);
    const blocked = banks.map((bank, bankIdx) => {
      const { v, s } = outerOf(bank);
      const junctions=junctionPockets(r,v,s);
      const out: Array<[number,number]>=junctions.map(j=>[j.a,j.b]);
      const reserve=(a:number,b:number,location:'junction'|'inboard',kind:ConceptCoreKind='stair')=>{
        cores.push({ring:rect(a,bank.v1,b,bank.v2),center:centerOf(a,bank.v1,b,bank.v2),location,kind});
      };
      for(const j of doubleLoaded?junctions:[]) {
        for(const [a,b] of j.all){
          const kind=b-a>=.9?selected.get(pocketKey(r,s,a,b)):undefined;
          if(kind)reserve(a,b,'junction',kind);
          else unused[bankIdx]!.push([a,b]);
        }
      }
      // A straight wing may not have a buried junction. Keep the façade
      // corners open for homes and set the fallback core one bay in.
      // the corner is a home (owner, 12-09: "You should never use an exterior corner unit space to put those things"):
      // it is as wide as the narrowest home this building's mix holds, so one always fits outboard of the stair
      const corner = Math.max(minFrontageM('1br'), Math.min(...(unitMix ?? []).map(m => Math.max(MIN_UNIT_W, minFrontageM(m.type), m.avgSqft/SQFT_PER_SQM/(bank.v2-bank.v1)))));
      const end = bankIdx===0 ? u1+corner : u2-corner-stairWidthM;
      let stairHere=false;
      if(doubleLoaded&&inboardQuota>0&&bank.v2-bank.v1>=stairDepthM&&u2-u1>=2*corner+stairWidthM&&!junctions.some(j=>end<j.b&&end+stairWidthM>j.a)){
        out.push([end,end+stairWidthM]); reserve(end,end+stairWidthM,'inboard'); inboardQuota--; stairHere=true;
      }
      // Straight bars need a single bank, not distributed elevator symbols: set against this bank's stair on its inboard
      // side, one core, where the middle of the bar left a strip between them too short for a home (owner, 12-08: "put
      // the stairs next to the elevator, not try and jam a room between"); at the middle where the bank has no stair.
      const bankWidth=bankWidthM;
      const atStair=besideStair&&stairHere, at=atStair ? (bankIdx===0 ? end+stairWidthM : end-bankWidth) : (u1+u2-bankWidth)/2;
      if((doubleLoaded||singleLoaded)&&needsElevator&&u2-u1>=2*corner+bankWidth+(atStair?stairWidthM:0)&&
        !out.some(([a,b])=>at<b-1e-6&&at+bankWidth>a+1e-6)){
        out.push([at,at+bankWidth]);
        reserve(at,at+bankWidth,'inboard','elevator-bank');
        needsElevator=false; if(atStair)grouped=true;
      }
      return out.sort((a,b)=>a[0]-b[0]);
    });

    // Fill banks, least-filled first, cycling the proportion sequence until
    // the bar length is exhausted; `misses` counts consecutive types that fit
    // nowhere — a full cycle of misses means even the narrowest is out of room.
    const cursors = banks.map(() => usable1);
    const widthIn = (m: Mix, bank: { v1: number; v2: number }) =>
      Math.max(MIN_UNIT_W, minFrontageM(m.type), m.avgSqft / SQFT_PER_SQM / (bank.v2 - bank.v1));
    // the first place along the bank a unit this wide fits clear of the stretches with no outside wall
    const clearAt = (bankIdx: number, uw: number): number => {
      let c = cursors[bankIdx];
      for (const [a, b] of blocked[bankIdx]) if (c < b && c + uw > a) c = b;
      return c;
    };
    const occupancy=banks.map(()=>[] as Array<{a:number;b:number;unit:UnitPoly}>);
    const place = (m: Mix, bankIdx: number, uw: number) => {
      const bank = banks[bankIdx];
      const unit:UnitPoly={
        ring: rect(cursors[bankIdx], bank.v1, cursors[bankIdx] + uw, bank.v2),
        type: m.type,
        label: UNIT_LABELS[m.type] ?? '?',
        center: centerOf(cursors[bankIdx], bank.v1, cursors[bankIdx] + uw, bank.v2),
      };
      units.push(unit);
      occupancy[bankIdx]!.push({a:cursors[bankIdx]!,b:cursors[bankIdx]!+uw,unit});
      cursors[bankIdx] += uw;
    };
    let misses = 0;
    while (units.length < MAX_UNITS && misses < queue.length) {
      const m = queue[qi % queue.length];
      qi++;
      const bankIdx = cursors.indexOf(Math.min(...cursors));
      const uw = widthIn(m, banks[bankIdx]);
      const at = clearAt(bankIdx, uw);
      if (at + uw <= usable2 + 0.001) {
        cursors[bankIdx] = at;
        place(m, bankIdx, uw);
        misses = 0;
        continue;
      }
      if (banks.length > 1) {
        const other = 1 - bankIdx;
        const ow = widthIn(m, banks[other]);
        const oat = clearAt(other, ow);
        if (oat + ow <= usable2 + 0.001) {
          cursors[other] = oat;
          place(m, other, ow);
          misses = 0;
          continue;
        }
      }
      misses++;
    }
    // The least a home of a type may be: its window wall, or 97% of its floor area.
    const narrowest=(m:Mix,bank:{v1:number;v2:number})=>Math.max(MIN_UNIT_W,minFrontageM(m.type),.97*m.avgSqft/SQFT_PER_SQM/(bank.v2-bank.v1));
    const repack=(run:Array<{a:number;b:number;unit:UnitPoly}>,lo:number,hi:number,bank:{v1:number;v2:number})=>{
      const length=hi-lo, types=perFloor, had=types.map(t=>run.filter(o=>o.unit.type===t.type).length);
      const nominal=types.map(t=>widthIn(t,bank)), least=types.map(t=>narrowest(t,bank));
      let best:{counts:number[];score:number}|undefined;
      const counts=types.map(()=>0);
      const walk=(k:number,width:number,min:number,n:number)=>{
        if(min>length+1e-6||n>run.length+8)return;
        if(k===types.length){
          if(n<run.length||width<=0)return;
          const score=Math.abs(length/width-1)+.02*counts.reduce((sum,c,j)=>sum+Math.abs(c-had[j]!),0);
          if(!best||score<best.score-1e-9)best={counts:[...counts],score};
          return;
        }
        for(let c=0;min+c*least[k]!<=length+1e-6;c++){
          counts[k]=c;walk(k+1,width+c*nominal[k]!,min+c*least[k]!,n+c);
        }
        counts[k]=0;
      };
      walk(0,0,0,0);
      if(!best)return;
      // Keep homes whose type survives in place; retype or add the rest.
      const want=[...best.counts];
      const keep=run.filter(o=>{const j=types.findIndex(t=>t.type===o.unit.type);if(j>=0&&want[j]!>0){want[j]!--;return true;}return false;});
      const spare=run.filter(o=>!keep.includes(o));
      const extra=types.flatMap((t,j)=>Array.from({length:want[j]!},()=>t));
      for(const o of spare){
        const t=extra.shift();
        if(t){o.unit.type=t.type;o.unit.label=UNIT_LABELS[t.type]??'?';keep.push(o);continue;}
        units.splice(units.indexOf(o.unit),1);
        occupancy[banks.indexOf(bank)]!.splice(occupancy[banks.indexOf(bank)]!.indexOf(o),1);
      }
      for(const t of extra){
        const unit:UnitPoly={ring:[],type:t.type,label:UNIT_LABELS[t.type]??'?',center:[0,0]};
        units.push(unit);
        const item={a:hi,b:hi,unit};
        occupancy[banks.indexOf(bank)]!.push(item);keep.push(item);
      }
      // Lay them out at nominal width in their old order; the caller fits the remainder.
      keep.sort((x,y)=>x.a-y.a);
      let at=lo;
      for(const o of keep){const m=types.find(t=>t.type===o.unit.type)!;o.a=at;o.b=at+widthIn(m,bank);at=o.b;}
      run.splice(0,run.length,...keep);
    };
    // A larger type can skip a narrow but daylit corner. Revisit the
    // remaining intervals with the smaller types already in this scheme.
    banks.forEach((bank,i)=>{
      const gaps=[...blocked[i]!.map(([a,b])=>({a,b})),...occupancy[i]!].sort((a,b)=>a.a-b.a);
      const types=[...perFloor].sort((a,b)=>widthIn(b,bank)-widthIn(a,bank));
      let cursor=u1;
      const fill=(end:number)=>{
        while(units.length<MAX_UNITS){
          const m=types.find(t=>widthIn(t,bank)<=end-cursor+1e-6);
          if(!m)break;
          cursors[i]=cursor;place(m,i,widthIn(m,bank));cursor=cursors[i]!;
        }
      };
      for(const item of gaps){if(item.a>cursor)fill(item.a);cursor=Math.max(cursor,item.b);}
      if(cursor<u2)fill(u2);
      // No unused room on a floor: the homes in each stretch between cores and
      // junctions widen evenly to meet them, so no strip of window wall is left
      // over. A stretch too short for any home becomes a back-of-house room (an amenity is not stacked through every
      // floor; owner, 12-08: "You would only have one larger amenity space on one floor").
      const room=(a:number,b:number,name?:string)=>{
        if(b-a<=.05)return;
        // A strip too narrow for a room is a vertical shaft for pipes and ducts.
        if(b-a<1.5)name='Shaft / chase';
        // one room a strip: a run of back-of-house rooms down a whole bank is space no building gives up
        const n=1;
        for(let k=0;k<n;k++){
          const x=a+(b-a)*k/n, y=a+(b-a)*(k+1)/n;
          services.push({ring:rect(x,bank.v1,y,bank.v2),center:centerOf(x,bank.v1,y,bank.v2),...(name?{name}:{})});
        }
      };
      let lo=u1;
      for(const [a,b] of [...blocked[i]!,[u2,u2] as [number,number]]){
        const hi=Math.min(a,u2);
        if(hi-lo>.05){
          const run=occupancy[i]!.filter(o=>o.a>=lo-1e-6&&o.b<=hi+1e-6).sort((x,y)=>x.a-y.a);
          // Re-pack the stretch: the set of this scheme's types that fills it
          // closest to nominal size, never with fewer homes than before.
          if(run.length)repack(run,lo,hi,bank);
          const total=run.reduce((sum,o)=>sum+o.b-o.a,0);
          if(run.length&&total>0){
            // Widen evenly; when the stretch is a little short, narrow only the
            // floor area each home has above its window-wall minimum.
            const floor=run.map(o=>{const m=perFloor.find(t=>t.type===o.unit.type);return m?narrowest(m,bank):o.b-o.a;});
            const minTotal=floor.reduce((x,y)=>x+y,0);
            const squeeze=total>hi-lo&&total>minTotal?(total-(hi-lo))/(total-minTotal):0;
            let at=lo;
            for(const [k,o] of run.entries()){
              const width=squeeze?(o.b-o.a)-((o.b-o.a)-floor[k]!)*squeeze:(o.b-o.a)*(hi-lo)/total;
              o.a=at;o.b=at+width;at+=width;
              o.unit.ring=rect(o.a,bank.v1,o.b,bank.v2);
              o.unit.center=centerOf(o.a,bank.v1,o.b,bank.v2);
            }
          }else room(lo,hi);
        }
        lo=Math.max(lo,b);
      }
      // Windowless junction pockets: named back-of-house rooms, each on the corridor.
      for(const [a,b] of unused[i]!)room(a,b);
    });

  }

  // Name the windowless rooms from the elevator outward: the essentials sit
  // closest to the residents' path, the rest is storage.
  const anchor=cores.find(c=>c.kind==='elevator-bank')?.center??cores[0]?.center??[0,0];
  services.filter(room=>!room.name)
    .sort((a,b)=>Math.hypot(a.center[0]-anchor[0],a.center[1]-anchor[1])-Math.hypot(b.center[0]-anchor[0],b.center[1]-anchor[1]))
    // the typical floor keeps only tenant storage in a strip no home fits; the trash, electrical and mechanical rooms are
    // the ground floor's (owner, 12-09: "You also probably wouldn't need them on every floor"), named there
    .forEach(room=>{room.name='Resident storage';});
  const stairsShort = Math.max(0, stairTarget - cores.filter(c => c.kind === 'stair').length);
  return { units, cores, services, corridors, breezeways, bars, ...(stairsShort > 0 && units.length > 0 ? { stairsShort } : {}) };
  })();
  return { plate, grouped };
}
