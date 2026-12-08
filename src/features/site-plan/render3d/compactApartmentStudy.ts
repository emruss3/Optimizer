import { apartmentMixTrials } from '../code/apartmentRecovery';
import { draftMultifamilyFloorRoutes, ordinaryIbc2024ReturnStair } from './multifamilyFloorRoutes';
import { apartmentStudyEgress } from './apartmentStudyEgress';
import { polygonArea, type Pt } from '../scene/frame';
import type { SceneBuilding } from '../scene/types';
import { wrappedTwoBedroom } from './wrappedTwoBedroom';
import { fitStudyUnit, type StudyPlate } from './unitStudy';

const TYPES = ['studio', '1br', '2br', '3br'] as const;
const LABELS = ['Studio', '1 bed', '2 beds', '3 beds'];
const MIN_W = [13.5, 22.5, 33, 49.5];
const MIN_D = [21, 25, 25, 28.5];
const tuple = (f: (i: number) => number) => TYPES.map((_, i) => f(i));
const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
const ft = (x: number) => Math.ceil(x * 20) / 20;
const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1];
const delta = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];

type Span = { x: number; end: number; bank: number; story: number };
export interface CompactApartmentStudy {
  floors: StudyPlate[];
  egress: ReturnType<typeof apartmentStudyEgress>[];
  doorRoutes: ReturnType<typeof draftMultifamilyFloorRoutes>[];
  schedule: { type: string; label: string; target: number; fit: number; moduleSf: number; frontageFt: number }[];
  target: number;
  fitted: number;
  wrapped: number;
  frontageRequiredFt: number;
  frontageAvailableFt: number;
  grossSf: number;
  assignedModuleSf: number;
  unassignedSf: number;
}

/** Four-story, double-loaded concept only. Never substitute it for a saved plan or
 * use it to infer egress, shaft sizing, accessibility, rentable SF or pricing. */
const caches = [new WeakMap<SceneBuilding, CompactApartmentStudy | null>(), new WeakMap<SceneBuilding, CompactApartmentStudy | null>()];
export function compactApartmentStudy(building: SceneBuilding, allowWrap = false) {
  const cache = caches[Number(allowWrap)]!;
  if (cache.has(building)) return cache.get(building) ?? null;
  const study = compute(building, allowWrap);
  cache.set(building, study);
  return study;
}

function compute(building: SceneBuilding, allowWrap: boolean): CompactApartmentStudy | null {
  const { polygons, unitMix } = building;
  if (building.use !== 'apartments' || building.parkingLevels !== 0 || building.floors.value !== 4 ||
      polygons.length !== 1 || polygons[0]?.length !== 1 || !unitMix?.length) return null;
  if (new Set(unitMix.map(m => m.type)).size !== unitMix.length || unitMix.some(m =>
    !TYPES.some(t => t === m.type) || !Number.isSafeInteger(m.count) || m.count < 0 ||
    !Number.isFinite(m.avgSqft) || m.avgSqft <= 0)) return null;
  const target = TYPES.map(t => unitMix.find(m => m.type === t)?.count ?? 0);
  const area = TYPES.map(t => unitMix.find(m => m.type === t)?.avgSqft ?? 0);
  // Bound the synchronous search to small buildings. Larger studies need a worker.
  if (sum(target) < 1 || sum(target) > 40) return null;
  const ring = polygons[0][0]!;
  const corners = ring.length === 5 && Math.hypot(...delta(ring[0]!, ring[4]!)) < .01 ? ring.slice(0, 4) : ring;
  if (corners.length !== 4 || corners.some(p => !p.every(Number.isFinite))) return null;
  const axisIndex = corners.reduce((best, p, i) =>
    Math.hypot(...delta(corners[(i + 1) % 4]!, p)) >
    Math.hypot(...delta(corners[(best + 1) % 4]!, corners[best]!)) ? i : best, 0);
  const a = corners[axisIndex]!, b = corners[(axisIndex + 1) % 4]!;
  const c = corners[(axisIndex + 2) % 4]!, d = corners[(axisIndex + 3) % 4]!;
  const edge = delta(b, a), length = Math.hypot(...edge);
  if (length < 60 || length > 160) return null;
  const u: Pt = [edge[0] / length, edge[1] / length];
  const v: Pt = [-u[1], u[0]];
  if (dot(delta(d, a), v) < 0) { v[0] *= -1; v[1] *= -1; }
  const depth = Math.min(dot(delta(d, a), v), dot(delta(c, b), v));
  if (Math.abs(dot(delta(d, a), u)) > .06 || Math.abs(dot(delta(c, b), u)) > .06 ||
      Math.abs(dot(delta(c, b), v) - dot(delta(d, a), v)) > .06 || depth < 55 || depth > 90) return null;

  const xy = (x: number, y: number): Pt => [a[0] + u[0] * x + v[0] * y, a[1] + u[1] * x + v[1] * y];
  const box = (x: number, y: number, w: number, h: number): Pt[] =>
    [xy(x, y), xy(x + w, y), xy(x + w, y + h), xy(x, y + h)];
  const corridorFt = Math.max(6, building.apartmentBrief?.corridorFt ?? 0);
  const bankDepth = (depth - corridorFt) / 2;
  if (bankDepth < 19) return null;
  const startB = bankDepth + corridorFt;
  const corridors: StudyPlate['corridors'] = [[xy(0, depth / 2), xy(length, depth / 2)]];
  // A tenth-foot fitting allowance covers the sampled perimeter tolerance and
  // keeps widths at template minima from passing on floating-point luck.
  const width = tuple(i => ft(Math.max(MIN_W[i]!, area[i]! / (bankDepth - .1)) + .1));
  const fitsDepth = tuple(i => bankDepth - .1 >= MIN_D[i]! ? target[i]! : 0);
  const stairW = 9, stairD = 19, liftW = 16, liftD = 10, liftX = length * (allowWrap ? .46 : .40);
  const lobbyW = 12;
  const cores = [
    box(0, bankDepth - stairD, stairW, stairD),
    box(length - stairW, startB, stairW, stairD),
    box(liftX, bankDepth - liftD, liftW, liftD),
  ];
  // Keep opposing stairs and the lift shafts fixed on all floors. The lobby
  // takes a full bay out of the ground floor, even though its depth is smaller.
  const spans: Span[] = Array.from({ length: 4 }, (_, story) => [
    { x: stairW, end: liftX, bank: 0, story },
    { x: liftX + liftW + (story === 0 ? lobbyW : 0), end: length, bank: 0, story },
    { x: 0, end: length - stairW, bank: 1, story },
  ]).flat();
  const optionsByWidth = new Map<number, number[][]>();
  const options = (capacity: number) => {
    const existing = optionsByWidth.get(capacity);
    if (existing) return existing;
    const rows: number[][] = [];
    const fill = (prefix: number[], left: number) => {
      const i = prefix.length;
      if (i === TYPES.length) { rows.push(prefix); return; }
      for (let n = 0; n <= fitsDepth[i]! && n * width[i]! <= left + 1e-7; n++)
        fill([...prefix, n], left - n * width[i]!);
    };
    fill([], capacity);
    optionsByWidth.set(capacity, rows);
    return rows;
  };
  const wingDepth = bankDepth - liftD;
  const wrapWidth = ft(Math.max(23.15, (area[2]! - liftW * wingDepth) / bankDepth + .05));
  const wrapAt = (right: boolean) => allowWrap && target[2]! > 0
    ? wrappedTwoBedroom({
      bodyWidth:wrapWidth, depth:bankDepth, wingWidth:liftW, wingDepth,
      toFloor:([x,y])=>xy(right?liftX+liftW+wrapWidth-x:liftX-wrapWidth+x,bankDepth-y),
      footprint:polygons, corridors, corridorFt, reserved:cores, areaSf:area[2]!,
    }) : null;
  const wraps = [wrapAt(false),wrapAt(true)];
  type Row = { counts: number[]; regular: number[]; wrap: boolean };
  const spanOptions = spans.map((s,i):Row[] => [
    ...(i%3<2 && wraps[i%3] && !(s.story===0 && i%3===1)
      ? options(s.end-s.x-wrapWidth).map(regular=>({counts:regular.map((n,t)=>t===2?n+1:n),regular,wrap:true}))
      : []),
    ...options(s.end-s.x).map(regular=>({counts:regular,regular,wrap:false})),
  ]);
  // Exact bounded search over counts, not a typical unit mix multiplied by four.
  // The wrap scenario keeps the scheduled 3BR before maximizing count. Among equal totals, preserve
  // the requested types where possible, then match the mix.
  const remainingKey = (r: number[]) => r.reduce((key, n, i) => key * (target[i]! + 1) + n, 0);
  type Choice = { row: Row; score: number };
  const memo = spans.map(() => new Map<number, Choice>());
  const penalty = (r: number[]) => r.reduce((s, n, i) => s + n * n / (target[i] || 1), 0);
  const score = (r: number[]) => -(allowWrap?(r[3]??0)*2e6:0) -sum(r) * 1e6 - r.filter((n, i) => n > 0 && n === target[i]).length * 1e4 - penalty(r) * 100 - r.reduce((s, n, i) => s + n * area[i]!, 0) / 1e4;
  const search = (i: number, remaining: number[], liftUsed = false): number => {
    if (i === spans.length || !sum(remaining)) return score(remaining);
    const key = remainingKey(remaining)*2+Number(liftUsed), found = memo[i]!.get(key);
    if (found) return found.score;
    let best: Choice | undefined;
    for (const row of spanOptions[i]!) {
      if ((row.wrap&&liftUsed) || row.counts.some((n, t) => n > remaining[t]!)) continue;
      const next = search(i + 1, remaining.map((n, t) => n - row.counts[t]!), i%3===0&&row.wrap) + Number(row.wrap) * .001;
      if (!best || next > best.score) best = { row, score: next };
      if (next >= 0) break;
    }
    memo[i]!.set(key, best!);
    return best!.score;
  };
  search(0, target);

  const floors: StudyPlate[] = Array.from({ length: 4 }, (_, story) => ({
    footprint: polygons, corridors, corridorFt, cores, coreKinds: ['stair', 'stair', 'elevator-bank'],
    units: [], services: story === 0 ? [box(liftX + liftW, bankDepth - 16, lobbyW, 16)] : [],
    serviceNames: story === 0 ? ['Entry lobby'] : [],
  }));
  let remaining = target, liftUsed=false;
  for (const [i, span] of spans.entries()) {
    const row: Row | undefined = memo[i]!.get(remainingKey(remaining)*2+Number(liftUsed))?.row;
    if (!row) break;
    remaining = remaining.map((n, t) => n - row.counts[t]!);
    liftUsed=i%3===0&&row.wrap;
    let x = span.x+(row.wrap&&i%3===1?wrapWidth:0);
    const floor = floors[span.story]!;
    const wrap=wraps[i%3];
    if (row.wrap && wrap) floor.units.push({...wrap,key:floor.units.length});
    for (const t of [3, 2, 1, 0]) {
      for (let n = 0; n < row.regular[t]!; n++) {
        const outline = box(x, span.bank === 0 ? 0 : startB, width[t]!, bankDepth);
        const fit = fitStudyUnit(TYPES[t]!, outline, corridors, polygons, corridorFt);
        const validated = fit.fit && fit.fit.width * fit.fit.depth + .001 >= area[t]!;
        floor.units.push({
          ...fit, key: floor.units.length, ring: outline, type: TYPES[t]!, label: LABELS[t]!,
          fit: validated ? fit.fit : null,
          reason: validated ? null : fit.reason ?? 'Usable module area falls below the scheduled area.',
        });
        x += width[t]!;
      }
    }
  }
  const placed = floors.flatMap(f => f.units).filter(u => u.fit);
  const assignedModuleSf = placed.reduce((s, unit) => s + polygonArea([unit.ring]), 0);
  const grossSf = polygonArea(polygons[0]) * floors.length;
  const reservedSf = floors.reduce((s, floor) =>
    s + length * corridorFt + [...floor.cores, ...floor.services].reduce((acc, p) => acc + polygonArea([p]), 0), 0);
  // SceneHeight holds story tops, including the roof. Stair departures sit
  // at the floor bases and the roof is not an occupied egress level.
  const storyTops=building.height?.levelsFt??[];
  const floorBases=[0,...storyTops.slice(0,-1)];
  const hasStoryStack=storyTops.length===floors.length&&
    storyTops.every((z,i)=>Number.isFinite(z)&&z>floorBases[i]!);
  const controllingRiseFt=hasStoryStack
    ? Math.max(...floorBases.slice(1).map((z,i)=>z-floorBases[i]!)) : NaN;
  return {
    floors, egress: floors.map(apartmentStudyEgress),
    doorRoutes:floors.map((p,i)=>hasStoryStack?draftMultifamilyFloorRoutes(p,{floorId:`${building.id}:study:${i+1}`,
      levelFt:floorBases[i]!,isDischargeFloor:i===0,controllingRiseFt,criteria:ordinaryIbc2024ReturnStair}):null),
    schedule: TYPES.map((type, i) => ({
      type, label: LABELS[i]!, target: target[i]!, fit: placed.filter(u => u.type === type).length,
      moduleSf: area[i]!, frontageFt: width[i]!,
    })),
    target: sum(target), fitted: placed.length, wrapped: placed.filter(u=>u.fit?.perimeter).length, grossSf, assignedModuleSf,
    frontageRequiredFt: sum(width.map((w, i) => w * target[i]!)),
    frontageAvailableFt: sum(spans.map(s => s.end - s.x)),
    unassignedSf: grossSf - assignedModuleSf - reservedSf,
  };
}

/** Explicit opt-in alternate. Stable slot IDs stay under a separate study
 * identity. The saved building and its economic case are never edited. */
export function compactApartmentRecoveryStudy(building:SceneBuilding, revision:string) {
  const original=building.unitMix;
  if(!original?.length)return null;
  const mix=Object.fromEntries(original.map(m=>[m.type,m.count]));
  const fixed=Object.fromEntries(Object.keys(mix).map(k=>[k,{min:mix[k]!,max:mix[k]!}]));
  const ranges={...fixed};
  if(mix['2br']!=null&&mix['1br']!=null&&mix.studio!=null) {
    ranges['2br']={min:Math.max(1,mix['2br']!-4),max:mix['2br']!};
    ranges['1br']={min:mix['1br']!,max:mix['1br']!+4};
    ranges.studio={min:mix.studio,max:mix.studio+4};
  }
  const trials=apartmentMixTrials(mix,ranges,4,32);
  for(const trial of trials.slice(1)){
    const id=`${building.id}:recovery:${revision}:${Object.keys(trial).sort().map(k=>`${k}=${trial[k]}`).join(',')}`;
    const candidate={...building,id,unitMix:original.map(m=>({...m,count:trial[m.type]??0}))};
    const result=compactApartmentStudy(candidate,true);
    if(result&&result.fitted===result.target&&result.doorRoutes.every(f=>f&&f.connectedToBoth===f.unitDoors.length)&&
      result.doorRoutes.reduce((n,f)=>n+(f?.connectedToBoth??0),0)===result.target)
      return {id,mix:trial,study:result,releaseStatus:'unverified' as const};
  }
  return null;
}
