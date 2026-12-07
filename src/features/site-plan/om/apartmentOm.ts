/** Apartment OM inputs are a serializable, revision-bound projection of the planner and monthly model. */
import { byYear, runModel, UNIT_TYPES } from '../finance/devModel';
import { caseValues, editedBasis, type CaseName, type FinanceBasis } from '../finance/inputs';
import type { Overrides } from '../finance/FinancialsV5';
import type { DrawingScene, ScenePolygons } from '../scene/types';
import type { Pt } from '../scene/frame';
import { parkingSupplyTruth } from '../api/parkingFacility';
import { buildingLevels, garageOverlaidBy, type StackParking } from '../render3d/buildingStack';
import { makeUnitStudy, residentialStoryCount, type StudyPlate, type StudyUnit } from '../render3d/unitStudy';

export const APARTMENT_OM_VERSION = 'apartment-om-v1';
export interface OmRevision {
  parcel: string;
  scheme: string;
  revision: string;
  context: string | null;
  pricingKey: string;
  pricingVersion: string | null;
  mediaRevision: string;
  sourceRelease: string | null;
  assumptionSet: string | null;
  pricingOptions: { hold_years?: number; refinance?: boolean; use_market_stats?: boolean };
}

export function monthlyOmCase(basis: FinanceBasis, name: CaseName, overrides: Overrides, limits: { accepted: number | null; site: number | null }) {
  const edited = editedBasis(basis, overrides.program);
  const program = edited.program;
  const units = UNIT_TYPES.reduce((sum, type) => sum + program.units[type], 0);
  const rejected = !limits.accepted || !limits.site || units <= 0 || units > limits.accepted || units > limits.site
    || !UNIT_TYPES.every(t => Number.isSafeInteger(program.units[t]) && program.units[t] >= 0)
    || !(Number.isFinite(program.gsf) && program.gsf > 0);
  if (rejected) return { ready: false as const, reason: 'The Financials program is missing or exceeds the current site or engine count. Resolve the program in Financials before using this case.' };
  const values = caseValues(edited, name, overrides);
  if (Object.values(values).some(v => !Number.isFinite(v))) return { ready: false as const, reason: 'The selected case contains an incomplete assumption.' };
  if (UNIT_TYPES.some(t=>program.units[t]>0 && !(Number.isFinite(program.netSf[t]) && program.netSf[t]>0 && values[`rent_${t}`]>0))
    || !(values.hard_cost_psf>0 && values.exit_cap>0)) {
    return { ready: false as const, reason: 'A priced unit type lacks a rent or net area, or the case lacks a positive construction cost or exit cap.' };
  }
  const result = runModel(program, values);
  const { months: _months, waterfall: { rows: _rows, ...waterfall }, ...model } = result;
  if (model.checks.some(c => !c.ok)) return { ready: false as const, reason: 'The monthly case has an unresolved model tie-out. Review Financials.' };
  return {
    ready: true as const, model: { ...model, waterfall }, annual: byYear(result),
    values, programNote: edited.programNote,
    sources: Object.values(edited.inputs).map(s => ({ key: s.key, label: s.label, unit: s.unit, ref: s.source.ref, asOf: s.source.asOf ?? null,
      edited: s.key === 'land' ? (overrides[name]?.land != null || overrides.purchasePrice != null || overrides['Base case']?.land != null || overrides.askingPrice != null)
        : overrides[name]?.[s.key] != null,
      proxy: !!s.source.proxy })),
  };
}

export type MonthlyOmCase = ReturnType<typeof monthlyOmCase>;
export type OmGeometry = ReturnType<typeof collectApartmentOmGeometry>;
export interface ApartmentOmPackage {
  identity: OmRevision;
  caseName: CaseName;
  selectedBasis: 'Site program' | 'Typical-floor test fit';
  siteUnits: number | null;
  /** Historical candidate count, separate from current market sizing on the plan. */
  savedUnits?: number;
  siteGsf: number | null;
  requested: number | null;
  accepted: number | null;
  cap: string | null;
  takeoff: { units: number; outlines: number; canPrice: boolean } | null;
  monthly: MonthlyOmCase;
  geometry: OmGeometry;
}

export function guardApartmentOmExport(captured: unknown, current: unknown) {
  if (captured !== current) throw new Error('The plan or underwriting case changed while the deck was being built. Open the refreshed preview and download again.');
}

// Geometry paths preserve inner courts/voids, exact wall gaps, and model feet. No picture-based tracing.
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
function svg(polygons: ScenePolygons, content: string, opts: { padding?: number; key?: boolean } = {}) {
  const points = polygons.flat(2);
  if (!points.length) return null;
  const xs = points.map(v => v[0]), ys = points.map(v => -v[1]);
  const l = Math.min(...xs), r = Math.max(...xs), t = Math.min(...ys), b = Math.max(...ys);
  const pad = opts.padding ?? Math.max(5, Math.max(r-l,b-t)*.055);
  const w = r-l+2*pad, h = b-t+2*pad;
  const north = opts.key
    ? `<g stroke="#31584d" stroke-width="${pad*.08}"><path d="M ${l} ${t} v ${-pad*.64} l ${-pad*.13} ${pad*.23} m ${pad*.13} ${-pad*.23} l ${pad*.13} ${pad*.23}" fill="none"/></g>${label([l+pad*.35,-t+pad*.55],'N',pad*.28)}`
    : '';
  const scale = [100,50,25,10,5].find(length => length <= w *.26);
  const bar = scale ? `${segment([r-scale,-b-pad*.34],[r,-b-pad*.34],'#31584d',pad*.08)}${label([r-scale/2,-b-pad*.64],`${scale} ft`,pad*.27)}` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(l-pad)} ${n(t-pad)} ${n(w)} ${n(h)}"><rect x="${n(l-pad)}" y="${n(t-pad)}" width="${n(w)}" height="${n(h)}" fill="#fffdf7"/>${content}${north}${bar}</svg>`;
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

export function emptyApartmentOmGeometry(): OmGeometry {
  return { site:null, buildings:[], facilities:[], supply:parkingSupplyTruth([],null), surface:[] };
}

export function collectApartmentOmGeometry(scene: DrawingScene, parking: StackParking) {
  const facilities = parking.garages.map(({feature, facility, levelPolygons, residentRoutes},i) => {
    const levels = facility.levels.map(l=>{
      const stalls = facility.stalls.filter(s=>s.levelId===l.id);
      const drawn = [...new Map(stalls.filter(s=>s.footprint?.length).map(s=>[s.id,s])).values()].map(s=>[s.footprint!.map(scene.frame.toFeet)]);
      const polys = levelPolygons[l.id] ?? [];
      const openings = l.openings.map(o=>o.coordinates.map(r=>r.map(scene.frame.toFeet)));
      const routeLine = (raw:Array<{x:number;y:number}>, ink:string, width:number) => raw.slice(1).map((q,i) => {
        const prev = raw[i]!;
        return segment(scene.frame.toFeet([prev.x,prev.y]),scene.frame.toFeet([q.x,q.y]),ink,width,'stroke-dasharray="3 2"');
      }).join('');
      const ramps = facility.ramps.filter(r=>r.lowerLandingFt && r.upperLandingFt && (r.fromLevelId===l.id || r.toLevelId===l.id));
      const completeRoutes = (residentRoutes[l.id] ?? []).filter(r=>r.complete);
      const plan = svg(polys,shape(polys,'#e8ece7','#476157',.9)
        + shape(openings,'#fffdf7','#7c9588',.6,'stroke-dasharray="2 1"')
        + shape(drawn,'#c8dcd2','#46675a',.35)
        + ramps.map(r=>routeLine(r.centerlineFt,'#8b5c29',1.15)).join('')
        + completeRoutes.flatMap(r=>r.segments.filter(s=>s.kind==='garage walk')).map(s=>routeLine(s.points,'#367797',1.25)).join(''));
      return {
        id:l.id, label:l.displayLabel ?? (l.index<0?`B${-l.index}`:`P${l.index}`), elevation:l.elevationFt,
        datum:facility.verticalDatum,
        drawn:drawn.length || (polys.length && !stalls.length && !facility.schematic && facility.counts.placed != null ? 0 : null),
        candidate:l.candidateStalls ?? null,
        modeledReachable:facility.counts.reachable == null ? null : stalls.filter(s=>s.reachable===true).length,
        plan, modeledRamps:ramps.length, modeledPedestrianRoutes:completeRoutes.length,
      };
    });
    const drawnLevels = levels.filter(l=>l.drawn != null);
    return {
      key: `G${i+1}`, id:feature.id, name:feature.label ?? feature.name,
      reported:feature.stalls, placed:facility.counts.placed, modeledReachable:facility.counts.reachable,
      candidate:facility.counts.candidate, schematic:facility.schematic, provenance:facility.provenance,
      access: facility.counts.reachable != null && facility.counts.reachable>0 ? 'Modeled street path'
        : facility.accessPoints.some(a=>a.kind==='curb' && !a.assumed) ? 'Curb mapped · path unverified' : 'Street access unresolved',
      drawn: drawnLevels.length ? drawnLevels.reduce((sum,l)=>sum+(l.drawn??0),0) : null,
      drawnPartial: drawnLevels.length>0 && drawnLevels.length<levels.length,
      levels,
      rampPairs:facility.ramps.filter(r=>r.lowerLandingFt && r.upperLandingFt).map(r=>[r.fromLevelId,r.toLevelId]),
    };
  });
  const buildingFit = scene.buildings.map(b => {
    const plate = b.use==='apartments' ? makeUnitStudy(b) : null;
    const floors = b.use==='apartments' ? residentialStoryCount(b) : 0;
    const fitted:Record<string,number> = {};
    const exemplars:Record<string,string> = {};
    const exceptions:Record<string,number> = {};
    for (const u of plate?.units ?? []) {
      if (!u.fit) { const why=u.reason ?? 'Outline only'; exceptions[why]=(exceptions[why] ?? 0)+1; continue; }
      fitted[u.type]=(fitted[u.type] ?? 0)+1;
      if (!exemplars[u.type]) {
        const drawing = unitCloseup(u);
        if (drawing) exemplars[u.type]=drawing;
      }
    }
    const garage = garageOverlaidBy(b,parking.garages);
    const floorSchedule = b.use==='apartments' ? buildingLevels(b,garage).map(l=>({ id:l.id, label:l.label, baseFt:l.baseFt, kind:l.kind, separatesDeck:!!l.garage })) : [];
    return {
      id:b.id, tag:b.tag, name:b.display.title, use:b.display.use,
      apartments:b.use==='apartments',
      stories:b.floors.value, roofFt:b.height.levelsFt[b.height.levelsFt.length-1]??null, storiesBasis:b.floors.authority, residentialStories:floors, podium:b.parkingLevels,
      garage: garage ? facilities.find(g=>g.id===garage.feature.id)?.key ?? null : null,
      siteUnits:b.units?.value ?? null, siteUnitBasis:b.units?.authority ?? null, siteMix:b.unitMix,
      gsf:b.grossSqFt?.value ?? null, areaBasis:b.grossSqFt?.authority ?? null,
      outlines:plate?.units.length ?? null, fit:plate ? Object.values(fitted).reduce((a,c)=>a+c,0) : null,
      fitted, exceptions, floorSchedule, corridor:plate?.corridorFt ?? null,
      stairs:plate?.coreKinds.filter(k=>k==='stair').length ?? null,
      elevatorBanks:plate?.coreKinds.filter(k=>k==='elevator-bank').length ?? null,
      plan:plate ? typical(plate) : null, exemplars,
      usingContext:!!b.apartmentBrief,
    };
  });
  const roads = scene.features.filter(f=>f.role==='drive' || f.role==='street');
  const surface = scene.features.filter(f=>f.role==='parking' && f.styleRole!=='garage' && !facilities.some(g=>g.id===f.id));
  const extent = scene.parcel?.polygons ?? [...scene.buildings.flatMap(b=>b.polygons),...parking.garages.flatMap(g=>g.feature.polygons)];
  const labelSize = Math.max(7,Math.min(32,(scene.extentFt.maxX-scene.extentFt.minX)*.037));
  const site = svg([...extent,...scene.buildings.flatMap(b=>b.polygons),...parking.garages.flatMap(g=>g.feature.polygons)],
    shape(extent,'#eef0e3','#84917d',1)
      + roads.map(f=>shape(f.polygons,'#e2e5e2','#b3beb7',.5)).join('')
      + surface.map(f=>shape(f.polygons,'#e5dece','#a49982',.5)).join('')
      + parking.garages.map(g=>shape(g.feature.polygons,'#d9d4e4','#8b759d',1)).join('')
      + scene.buildings.map(b=>shape(b.polygons,b.use==='apartments'?'#aecabc':'#cfdb9e','#3d6354',1)).join('')
      + parking.garages.map((g,i)=>shape(g.feature.polygons,'none','#77528f',1.6,'stroke-dasharray="5 4"')
        + (g.feature.polygons[0]?.[0]?.length ? label(g.feature.polygons[0][0][0]!,facilities[i]!.key,labelSize*.82,'#583667') : '')).join('')
      + scene.buildings.map(b=>label(b.labelPoint,b.tag,labelSize)).join(''), {key:true});
  return { site, buildings:buildingFit, facilities, supply:parking.supply, surface:surface.map(s=>({ id:s.id, label:s.label ?? s.name, reported:s.stalls })) };
}
