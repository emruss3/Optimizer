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

export interface UnitPoly {
  /** Closed ring, world metres */
  ring: number[][];
  /** 'studio' | '1br' | '2br' | '3br' (matches the engine mix) */
  type: string;
  /** Optional corridor-side annex study. Not counted in the room fit or unit area. */
  annexes?: number[][][];
  /** Unit-type tag drawn on the plate: Studio / 1 Bed / 2 Bed / 3 Bed */
  label: string;
  /** Label anchor (unit centre) */
  center: [number, number];
}

export type ConceptCoreKind = 'stair' | 'elevator-bank';

export interface Floorplate {
  units: UnitPoly[];
  cores: Array<{ ring: number[][]; center: [number, number]; location: 'junction' | 'inboard'; kind: ConceptCoreKind }>;
  services: Array<{ ring: number[][]; center: [number, number] }>;
  /** one corridor centreline per double-loaded bar, world metres */
  corridors: Array<[number[], number[]]>;
  /** the bars the footprint was read as (closed world rings) */
  bars: number[][][];
}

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

const SQFT_PER_SQM = 10.7639;
export const DEFAULT_CORRIDOR_M = 1.7; // ~5.5 ft double-loaded corridor
/**
 * The frontage each type needs on the outside wall (owner, 12-04: "every unit has a window in the living room and
 * bedroom(s)"). Every habitable room needs exterior glazing of at least 8% of its floor area (IBC 1204.2), so the living
 * room (~12-14 ft) and each bedroom (~10-11 ft) sit side by side on the window wall: about 14 / 24 / 34 / 44 ft.
 */
const MIN_FRONTAGE_M: Record<string, number> = { studio: 14 * 0.3048, '1br': 24 * 0.3048, '2br': 34 * 0.3048, '3br': 44 * 0.3048 };
const SERVICE_WIDTH_M = 2.4, SERVICE_DEPTH_M = 3; // one illustrative allowance, not a building systems calculation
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
  circulation?: { corridorFt: number; coreWidthFt: number | null; coreLengthFt: number | null } | null,
): Floorplate {
  const corridorM = circulation ? circulation.corridorFt*.3048 : DEFAULT_CORRIDOR_M;
  const stairWidthM = circulation?.coreWidthFt != null ? circulation.coreWidthFt*.3048 : CORE_M;
  const stairDepthM = (circulation?.coreLengthFt ?? 0)*.3048;
  const bankWidthM = CORE_M+1; // a shared concept allowance, not a car count
  const empty: Floorplate = { units: [], cores: [], services: [], corridors: [], bars: [] };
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
  const services: Floorplate['services'] = [];
  const serviceOptions: Floorplate['services'] = [];
  const longAxisX = (r: Rect) => r.x2 - r.x1 >= r.y2 - r.y1;
  const span = (r: Rect, x: boolean): [number, number] => x ? [r.x1, r.x2] : [r.y1, r.y2];
  // A square courtyard endcap is a link between the long apartment bars,
  // not an isolated third bar. Follow its two junctions instead of the
  // nominal longest side, which can make both window banks look buried.
  const orientations=new Map(rects.map(r=>{
    const axis=longAxisX(r);
    const [lo,hi]=span(r,!axis);
    const [a,b]=span(r,axis);
    if(b-a>(hi-lo)*1.35)return [r,axis] as const;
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
    return hi - lo >= 2 * MIN_BANK_D + corridorM;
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
      const pockets: Array<[number,number]>=connects ? [[a, Math.min(b,mid-corridorM/2)], [Math.max(a,mid+corridorM/2),b]] : [[a,b]];
      return [{a,b,connects,pockets:pockets.filter(([x,y])=>y-x>=.9)}];
    });
  }
  // This is a concept placement brief, not an egress or elevator count
  // calculation. Keep the building-wide intent independent of bar count.
  const stairTarget=2;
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
  let inboardQuota=stairTarget-selected.size;
  const centerX=rects.reduce((sum,r)=>sum+(r.x1+r.x2)/2,0)/(rects.length||1);
  const centerY=rects.reduce((sum,r)=>sum+(r.y1+r.y2)/2,0)/(rects.length||1);
  const elevator=f>1?candidates.filter(c=>!selected.has(c.key)&&c.width>=bankWidthM)
    .sort((a,b)=>Math.hypot(a.x-centerX,a.y-centerY)-Math.hypot(b.x-centerX,b.y-centerY)||b.width-a.width)[0]:undefined;
  if(elevator)selected.set(elevator.key,'elevator-bank');
  let needsElevator=f>1&&!elevator;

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

    // Banks: double-loaded when deep enough, otherwise one full-depth bank.
    const doubleLoaded = v2 - v1 >= 2 * MIN_BANK_D + corridorM;
    const banks: Array<{ v1: number; v2: number }> = doubleLoaded
      ? [
          { v1: vm + corridorM / 2, v2 },
          { v1, v2: vm - corridorM / 2 },
        ]
      : [{ v1, v2 }];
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
    }
    // where another bar meets this one's side, that stretch of the bank has no outside wall: no unit there (its
    // window would face the inside of the building), and the meeting bar's corridor comes through it
    const outerOf = (bank: { v1: number; v2: number }) => (bank.v2 >= v2 - 1e-6 ? { v: v2, s: 1 } : { v: v1, s: -1 });
    const unused = banks.map(()=>[] as Array<[number,number]>);
    const blocked = banks.map((bank, bankIdx) => {
      const { v, s } = outerOf(bank);
      const junctions=junctionPockets(r,v,s);
      const out: Array<[number,number]>=junctions.map(j=>[j.a,j.b]);
      const reserve=(a:number,b:number,location:'junction'|'inboard',kind:ConceptCoreKind='stair')=>{
        cores.push({ring:rect(a,bank.v1,b,bank.v2),center:centerOf(a,bank.v1,b,bank.v2),location,kind});
      };
      for(const j of doubleLoaded?junctions:[]) {
        for(const [a,b] of j.pockets){
          const kind=selected.get(pocketKey(r,s,a,b));
          if(kind)reserve(a,b,'junction',kind);
          else if(j.connects)unused[bankIdx]!.push([a,b]);
        }
      }
      // A straight wing may not have a buried junction. Keep the façade
      // corners open for homes and set the fallback core one bay in.
      const corner = Math.max(MIN_FRONTAGE_M['1br']!,550/SQFT_PER_SQM/(bank.v2-bank.v1));
      const end = bankIdx===0 ? u1+corner : u2-corner-stairWidthM;
      if(doubleLoaded&&inboardQuota>0&&bank.v2-bank.v1>=stairDepthM&&u2-u1>=2*corner+stairWidthM&&!junctions.some(j=>end<j.b&&end+stairWidthM>j.a)){
        out.push([end,end+stairWidthM]); reserve(end,end+stairWidthM,'inboard'); inboardQuota--;
      }
      // Straight bars need a single bank, not distributed elevator symbols.
      const bankWidth=bankWidthM;
      const midpoint=(u1+u2-bankWidth)/2;
      if(doubleLoaded&&needsElevator&&u2-u1>=2*corner+bankWidth&&
        !out.some(([a,b])=>midpoint<b&&midpoint+bankWidth>a)){
        out.push([midpoint,midpoint+bankWidth]);
        reserve(midpoint,midpoint+bankWidth,'inboard','elevator-bank');
        needsElevator=false;
      }
      return out.sort((a,b)=>a[0]-b[0]);
    });

    // Fill banks, least-filled first, cycling the proportion sequence until
    // the bar length is exhausted; `misses` counts consecutive types that fit
    // nowhere — a full cycle of misses means even the narrowest is out of room.
    const cursors = banks.map(() => usable1);
    const widthIn = (m: Mix, bank: { v1: number; v2: number }) =>
      Math.max(MIN_UNIT_W, MIN_FRONTAGE_M[m.type] ?? 0, m.avgSqft / SQFT_PER_SQM / (bank.v2 - bank.v1));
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
        // Give a small remainder to its neighbor rather than show a sliver
        // as a room. Bound the expansion so the nominal mix stays meaningful.
        const left=occupancy[i]!.find(u=>Math.abs(u.b-cursor)<1e-5);
        const right=occupancy[i]!.find(u=>Math.abs(u.a-end)<1e-5);
        const adjacent=[left,right].find(u=>u&&end-cursor<=(u.b-u.a)*.08);
        if(adjacent&&end-cursor>.05){
          if(adjacent===left)adjacent.b=end;
          else adjacent.a=cursor;
          adjacent.unit.ring=rect(adjacent.a,bank.v1,adjacent.b,bank.v2);
          adjacent.unit.center=centerOf(adjacent.a,bank.v1,adjacent.b,bank.v2);
        }
      };
      for(const item of gaps){if(item.a>cursor)fill(item.a);cursor=Math.max(cursor,item.b);}
      if(cursor<u2)fill(u2);
      const depth=Math.min(SERVICE_DEPTH_M,(bank.v2-bank.v1)*.45);
      const vA=i===0?bank.v1:bank.v2-depth;
      if(depth<1.5)return;
      for(const [a,b] of unused[i]!){
        // Reuse only a pocket with a shared edge to the neighboring apartment.
        // Keep the main apartment rectangle (and its window wall) intact.
        const left=occupancy[i]!.find(u=>Math.abs(u.b-a)<1e-5&&!u.unit.annexes);
        const right=occupancy[i]!.find(u=>Math.abs(u.a-b)<1e-5&&!u.unit.annexes);
        const adjacent=left??right;
        const width=Math.min(SERVICE_WIDTH_M,b-a);
        if(adjacent&&width>=1.5){
          const u=adjacent===left?a:b-width;
          adjacent.unit.annexes=[rect(u,vA,u+width,vA+depth)];
        }else if(b-a>=SERVICE_WIDTH_M&&depth>=2){
          const u=(a+b-SERVICE_WIDTH_M)/2;
          serviceOptions.push({ring:rect(u,vA,u+SERVICE_WIDTH_M,vA+depth),
            center:centerOf(u,vA,u+SERVICE_WIDTH_M,vA+depth)});
        }
      }
    });

  }

  // Leftover geometry is not a program requirement. Reserve at most one
  // compact common-service space, favoring proximity to the elevator bank.
  const anchor=cores.find(c=>c.kind==='elevator-bank')?.center??cores[0]?.center;
  if(anchor&&serviceOptions.length){
    const distance=(room:Floorplate['services'][number])=>Math.hypot(room.center[0]-anchor[0],room.center[1]-anchor[1]);
    serviceOptions.sort((a,b)=>distance(a)-distance(b));
    services.push(serviceOptions[0]!);
  }
  return { units, cores, services, corridors, bars };
}
