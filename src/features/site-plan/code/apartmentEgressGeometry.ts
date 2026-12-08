import { buildEgressNetwork, routeLengthFt, type EgressNetwork } from './egressNetwork';
import type { Pt } from '../scene/frame';

export interface StraightHallGeometry {
  footprint: readonly Pt[];
  hall: readonly [Pt,Pt];
  nominalWidthFt: number;
  stairReservations: readonly (readonly Pt[])[];
  /** Actual authored unit door openings, not a synthetic entry for every outline. */
  unitDoors: readonly Pt[];
}

const dist=(a:Pt,b:Pt)=>Math.hypot(a[0]-b[0],a[1]-b[1]);

/** One straight corridor only. This reports measurable geometry without
 * converting reservation edges into actual stair doors or exit discharges. */
export function measureStraightHall(g:StraightHallGeometry) {
  const [a,b]=g.hall;
  const lengthFt=dist(a,b);
  if (!Number.isFinite(lengthFt)||lengthFt<1||!Number.isFinite(g.nominalWidthFt)||g.nominalWidthFt<=0) return null;
  const along=(p:Pt)=>((p[0]-a[0])*(b[0]-a[0])+(p[1]-a[1])*(b[1]-a[1]))/lengthFt;
  const across=(p:Pt)=>((p[0]-a[0])*(b[1]-a[1])-(p[1]-a[1])*(b[0]-a[0]))/lengthFt;
  const onFace=(p:Pt)=>Math.abs(Math.abs(across(p))-g.nominalWidthFt/2)<=.15 &&
    along(p)>=-.15 && along(p)<=lengthFt+.15;
  const projected = g.stairReservations.flatMap(ring=>{
    const edges=ring.flatMap((p,i)=>{
      const q=ring[(i+1)%ring.length]!;
      return dist(p,q)>1 && onFace(p) && onFace(q) && Math.sign(across(p))===Math.sign(across(q))
        ? [[(p[0]+q[0])/2,(p[1]+q[1])/2] as Pt] : [];
    });
    return edges.length===1 ? edges : [];
  });
  const stations=projected.map(along).sort((x,y)=>x-y);
  const connectedDoors=g.unitDoors.filter(onFace);
  const separationFt=projected.length===2?dist(projected[0]!,projected[1]!):null;
  const diagonalFt=g.footprint.reduce((max,p)=>Math.max(max,...g.footprint.map(q=>dist(p,q))),0);
  const endBranchesFt=stations.length===2
    ? [Math.max(0,stations[0]!),Math.max(0,lengthFt-stations[1]!)] : null;
  const doorRoutes=connectedDoors.map(door=>({
    door, nearestReservationFt:stations.length?g.nominalWidthFt+Math.min(...stations.map(s=>Math.abs(s-along(door)))):null,
  }));
  const runs=doorRoutes.flatMap(d=>d.nearestReservationFt==null?[]:[d.nearestReservationFt]);
  return {lengthFt,nominalWidthFt:g.nominalWidthFt,diagonalFt,projectedStairApproaches:projected,
    separationFt, endBranchesFt, connectedDoors:connectedDoors.length, doorRoutes,
    longestDoorToStairReservationFt:runs.length?Math.max(...runs):null,
    // §1007.1.1 straight-line comparison only, not the approved measurement basis.
    baselineSeparationFt:diagonalFt/2, qualifyingSprinklerSeparationFt:diagonalFt/3,
    verified:false as const};
}

export interface AuthoredExitRoute {
  id: string;
  door: Pt;
  /** Authored stair/landing geometry has been checked against the applicable profile. */
  stairAndLandingChecked: boolean | null;
  /** Checked continuity through discharge to a public way, including at grade. */
  dischargeChecked: boolean | null;
}
export interface AuthoredFloorEgress {
  gradeStory: number;
  areaServed: readonly Pt[];
  exits: readonly AuthoredExitRoute[];
  units: readonly { id:string; paths:readonly { exitId:string; points:readonly Pt[] }[] }[];
  /** Actual corridor ends measured on the egress network, excluding non-egress spurs. */
  deadEndsFt: readonly number[] | null;
  /** Optional drawn graph. When supplied it takes precedence over hand-entered paths. */
  network?: EgressNetwork;
  unitOriginNodes?: Readonly<Record<string,string>>;
  /** Code authority supplies limits for the occupancy, sprinklers and configuration. */
  limits: { exitTravelFt:number; deadEndFt:number; separationFraction:number } | null;
  /** Includes path obstruction, common path, distinct paths, correct door basis,
   * accessible means of egress and the completeness of occupied origin points. */
  routeGeometryChecked: boolean | null;
}

/** Screen the authored evidence. Do not supply from reservation midpoint proxies. */
export function screenAuthoredFloorEgress(floor:AuthoredFloorEgress, expectedUnits:number, minimumExits:number|null) {
  const failures:string[]=[], pending:string[]=[];
  const fact=(x:boolean|null,label:string)=>{if(x===false)failures.push(label);if(x==null)pending.push(label);};
  const limit=floor.limits;
  const finitePoint=(p:Pt)=>p.every(Number.isFinite);
  const usableExits=floor.exits.filter(x=>finitePoint(x.door));
  const byId=new Map(usableExits.map(x=>[x.id,x]));
  fact(usableExits.length===floor.exits.length&&byId.size===usableExits.length,'Distinct authored exit doors');
  fact(minimumExits==null?null:byId.size>=minimumExits,'Required number of exits');
  fact(floor.units.length===expectedUnits&&new Set(floor.units.map(u=>u.id)).size===expectedUnits,'Complete unit route inventory');
  fact(floor.routeGeometryChecked,'Continuous routes, common path and accessible egress');
  const graph=floor.network?buildEgressNetwork(floor.network):null;
  if(graph?.issues.length) failures.push(...graph.issues);
  for (const exit of usableExits) {
    fact(exit.stairAndLandingChecked,`${exit.id} stair and landing`);
    fact(exit.dischargeChecked,`${exit.id} discharge to the public way`);
    if(graph) {
      const node=floor.network!.nodes.find(n=>n.id===exit.id);
      const aligned=node&&dist([node.at[0],node.at[1]],exit.door)<=.05;
      fact(!!aligned&&graph.trace(exit.id,true).length>0,`${exit.id} drawn path to a public way`);
    }
  }
  if (!limit || !Object.values(limit).every(n=>Number.isFinite(n)&&n>0)) pending.push('Adopted exit-travel, dead-end and remoteness limits');
  else {
    if (!floor.deadEndsFt) pending.push('Measured dead ends');
    else fact(floor.deadEndsFt.every(n=>Number.isFinite(n)&&n>=0&&n<=limit.deadEndFt),'Dead-end length');
    if ((minimumExits??0)===2) {
      const diagonal=floor.areaServed.every(finitePoint)?Math.max(0,...floor.areaServed.flatMap(p=>floor.areaServed.map(q=>dist(p,q)))):0;
      // Only the ordinary two-exit straight-line separation case is supported here.
      if (diagonal<=0 || usableExits.length!==2) pending.push('Applicable two-exit separation geometry');
      else fact(dist(usableExits[0]!.door,usableExits[1]!.door)>=diagonal*limit.separationFraction,'Exit remoteness');
    } else if ((minimumExits??0)>2) pending.push('Three-or-more exit separation geometry');
  }
  for (const u of floor.units) {
    const origin=floor.unitOriginNodes?.[u.id];
    const lengths=graph?(origin?graph.trace(origin).filter(p=>byId.has(p.target)).map(p=>p.distanceFt):[]):u.paths.flatMap(({exitId,points})=>{
      const exit=byId.get(exitId);
      if (!exit || points.length<2 || !points.every(finitePoint) || dist(points.at(-1)!,exit.door)>.05) return [];
      const length=routeLengthFt(points); return length==null?[]:[length];
    });
    if (!lengths.length) pending.push(`${u.id} path to an authored exit`);
    else if (limit) fact(Math.min(...lengths)<=limit.exitTravelFt,`${u.id} exit access travel`);
  }
  return {failures,pending,status:failures.length?'reject' as const:pending.length?'review' as const:'screened' as const};
}
